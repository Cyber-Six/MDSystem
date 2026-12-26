const db = require("../../../../../config/query.js");
const { throwGraphQLError, GraphQLError } = require("../../../../../utils/graphql-helper.js");
const logger = require("../../../../../utils/logger.js");
const { ValidateBranchbyUserBranch } = require("../../../../../utils/validator.js");
// Enhanced aggregation: includes medicine name by joining with MedicalItems
// Note: mre."medicineId" stores the MedicalItems.id (the medicine item, not the batch)
const getItemsWithNames = async (requestId, client = db) => {
  const result = await client.query(`
    WITH request AS (
      SELECT id, "transactionId" FROM "MedicineRequestLog" WHERE id = $1
    ), requested AS (
      SELECT MIN(mre.id) AS id, mre."medicineId", SUM(mre.quantity)::int AS quantity
      FROM "MedicineRequestEntity" mre
      WHERE mre."requestId" = $1
      GROUP BY mre."medicineId"
    ), issued AS (
      SELECT MIN(me.id) AS id, mb."medicalItemId" AS "medicineId", COUNT(*)::int AS quantity
      FROM request
      JOIN "MedicineEntity" me ON me."transactionId" = request."transactionId"
      JOIN "MedicineBatch" mb ON mb.id = me."batchId"
      GROUP BY mb."medicalItemId"
    )
    SELECT COALESCE(requested.id::text, 'issued-' || issued.id) AS id,
      COALESCE(requested."medicineId", issued."medicineId") AS "medicineId",
      request.id AS "requestId",
      requested.quantity,
      CASE WHEN request."transactionId" IS NOT NULL THEN COALESCE(issued.quantity, 0) END AS "dispensedQuantity",
      COALESCE(mi.item_name, 'Unknown Medicine') AS "itemName"
    FROM requested FULL JOIN issued USING ("medicineId")
    CROSS JOIN request
    LEFT JOIN "MedicalItems" mi ON mi.id = COALESCE(requested."medicineId", issued."medicineId")
    ORDER BY requested.id NULLS LAST, issued.id
  `, [requestId]);
  return result.rows;
};

// Reused in all request list queries: aggregates request line items as a JSON array
const ITEMS_AGG = `
  COALESCE(
    json_agg(
      json_build_object('id', mre.id, 'batchId', mre."medicineId", 'medicineId', mre."medicineId", 'requestId', mre."requestId", 'quantity', mre.quantity)
    ) FILTER (WHERE mre.id IS NOT NULL),
    '[]'
  ) AS items`.trim();

const Query = {
  _getAvailableMedicine: async (_, { location, allowedLocations, offset = 0, limit = 20 }, { user, res }) => {
    const role = String(user?.role || '').toLowerCase();
    const isStaff = role === 'medical';

    if (isStaff) {
      const sql = `
        SELECT
          mi.id, mi.item_code, mi.item_name, mi.category, mi.description,
          mb.id AS "batchId", mb."batchNumber", mb."dosageUnit", mb."dosageValue", mb."expiryDate", mb.location
        FROM "MedicalItems" mi
        JOIN "MedicineBatch" mb ON mb."medicalItemId" = mi.id
        WHERE
          mi.active = true AND
          mi.category = 'Medicine' AND
          mb."expiryDate" > CURRENT_DATE AND
          mb.location::text = ANY($1::text[]) AND
          EXISTS (
            SELECT 1
            FROM "MedicineEntity" me
            WHERE me."batchId" = mb.id AND me."transactionId" IS NULL
          )
        ORDER BY mi.item_name, mb."expiryDate"
        OFFSET $2 LIMIT $3
      `;

      const result = await db.query(sql, [allowedLocations, offset, limit]);
      return result.rows;
    }

    const patientSql = `
      SELECT DISTINCT ON (mi.id)
        mi.id,
        mi.item_name,
        mi.category
      FROM "MedicalItems" mi
      JOIN "MedicineBatch" mb ON mb."medicalItemId" = mi.id
      WHERE
        mi.active = true AND
        mi.category = 'Medicine' AND
        mb."expiryDate" > CURRENT_DATE AND
        mb.location = COALESCE($1, mb.location) AND
        EXISTS (
          SELECT 1
          FROM "MedicineEntity" me
          WHERE me."batchId" = mb.id AND me."transactionId" IS NULL
        )
      ORDER BY mi.id, mb."expiryDate", mb.id
      OFFSET $2 LIMIT $3
    `;

    const patientResult = await db.query(patientSql, [location, offset, limit]);
    return patientResult.rows;
  },

  _getMedicineStatus: async (_, { patientId, offset = 0, limit = 20 }, { res }) => {
    try {
      const sql = `
        SELECT mrl.*, MAX(mtl."issuedAt") AS dispensed_at, ${ITEMS_AGG}
        FROM "MedicineRequestLog" mrl
        LEFT JOIN "MedicineRequestEntity" mre ON mre."requestId" = mrl.id
        LEFT JOIN "MedicineTransactionLog" mtl ON mtl.id = mrl."transactionId"
        WHERE mrl."patientId" = $1
        GROUP BY mrl.id
        ORDER BY mrl.created_at DESC
        OFFSET $2 LIMIT $3
      `;

      const result = await db.query(sql, [patientId, offset, limit]);
      // Fetch items with names for each request
      for (const request of result.rows) {
        request.items = await getItemsWithNames(request.id);
      }
      return result.rows;
    } catch (error) {
      logger.error("Error in _getMedicineStatus:", error);
      throw error;
    }
  },

  _getMedicineRequestById: async (_, { requestId, patientId, allowedLocations }, { res }) => {
    try {
      const sql = `
        SELECT mrl.*, ${ITEMS_AGG}
        FROM "MedicineRequestLog" mrl
        LEFT JOIN "MedicineRequestEntity" mre ON mre."requestId" = mrl.id
        WHERE mrl.id = $1
          AND mrl."patientId" = $2
          AND ($3::text[] IS NULL OR mrl.location::text = ANY($3::text[]))
        GROUP BY mrl.id
        LIMIT 1
      `;

      const result = await db.query(sql, [requestId, patientId, allowedLocations ?? null]);
      if (result.rows.length === 0) return null;
      
      const request = result.rows[0];
      // Fetch items with medicine names
      request.items = await getItemsWithNames(requestId);
      return request;
    } catch (error) {
      logger.error("Error in _getMedicineRequestById:", error);
      throw error;
    }
  },

  _getMedicineRequests: async (_, { patientId, allowedLocations, offset = 0, limit = 20 }, { res }) => {
    try {
      const sql = `
        SELECT mrl.*, MAX(mtl."issuedAt") AS dispensed_at, ${ITEMS_AGG}
        FROM "MedicineRequestLog" mrl
        LEFT JOIN "MedicineRequestEntity" mre ON mre."requestId" = mrl.id
        LEFT JOIN "MedicineTransactionLog" mtl ON mtl.id = mrl."transactionId"
        WHERE mrl."patientId" = $1
          AND ($4::text[] IS NULL OR mrl.location::text = ANY($4::text[]))
        GROUP BY mrl.id
        ORDER BY mrl.created_at DESC
        OFFSET $2 LIMIT $3
      `;

      const result = await db.query(sql, [patientId, offset, limit, allowedLocations ?? null]);
      // Fetch items with names for each request
      for (const request of result.rows) {
        request.items = await getItemsWithNames(request.id);
      }
      return result.rows;
    } catch (error) {
      logger.error("Error in _getMedicineRequests:", error);
      throw error;
    }
  },

  _getAllMedicineRequests: async (_, { allowedLocations, status, offset = 0, limit = 50 }, { res }) => {
    try {
      const sql = `
        SELECT mrl.*, ${ITEMS_AGG}
        FROM "MedicineRequestLog" mrl
        LEFT JOIN "MedicineRequestEntity" mre ON mre."requestId" = mrl.id
        WHERE 
          mrl.location::text = ANY($1::text[]) AND
          mrl.status = COALESCE($2, mrl.status)
        GROUP BY mrl.id
        ORDER BY mrl.created_at DESC
        OFFSET $3 LIMIT $4
      `;

      const result = await db.query(sql, [allowedLocations, status, offset, limit]);
      // Fetch items with names for each request
      for (const request of result.rows) {
        request.items = await getItemsWithNames(request.id);
      }
      return result.rows;
    } catch (error) {
      logger.error("Error in _getAllMedicineRequests:", error);
      throw error;
    }
  },
};

const Mutation = {
  _createMedicineRequest: async (_, { patientId, input }, { res, user }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    if (!Array.isArray(input.items) || input.items.length === 0) {
      throwGraphQLError(res).message("At least one medicine item is required").status(400).throw();
    }

    const userBranch = await db.getUserBranch(patientId);
    const valid = ValidateBranchbyUserBranch(userBranch, input.location);

    if (!valid) {
      throwGraphQLError(res).message(`Invalid location outside your scope "${input.location}".`).status(400).throw();
    }


    const query = `
      INSERT INTO "MedicineRequestLog" ("patientId", status, location, purpose, notes)
      VALUES ($1, 'Pending', $2, $3, $4)
      RETURNING *
    `;

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      // Serialize even the first request, when there is no pending row to lock yet.
      await client.query('SELECT id FROM "Patients" WHERE id = $1 FOR UPDATE', [patientId]);
      const { rows: pending } = await client.query(
        `SELECT id, location FROM "MedicineRequestLog"
         WHERE "patientId" = $1 AND status = 'Pending' ORDER BY id FOR UPDATE`,
        [patientId],
      );
      const confirmed = new Set((input.replacePendingRequestIds || []).map(String));
      if (!confirmed.size && pending.length) {
        throwGraphQLError(res).message("You already have a pending medicine request. Review it before submitting a replacement.").status(409).throw();
      }
      if (pending.length !== confirmed.size || pending.some(row => !confirmed.has(String(row.id)))) {
        throwGraphQLError(res).message("Your pending requests have changed. Review your request history and try again.").status(409).throw();
      }
      for (const previous of pending) {
        await client.query(`UPDATE "MedicineRequestLog" SET status = 'Cancelled' WHERE id = $1`, [previous.id]);
        await db.setSystemAuditLog({
          client, eventType: 'MEDICINE_REQUESTS', actorId: user.id, actorType: 'Patient',
          targetId: patientId, action: 'UPDATE_MEDICINE_REQUEST_STATUS', changedBy: 'Patient',
          details: JSON.stringify({ requestId: previous.id, previousStatus: 'Pending', newStatus: 'Cancelled' }),
        });
      }

      const result = await client.query(query, [
        patientId, 
        input.location, 
        input.purpose, 
        input.notes || null,
      ]);
      const request = result.rows[0];

      const values = input.items
        .map((_, i) => `($1, $${i * 2 + 2}, $${i * 2 + 3})`)
        .join(', ');
      const params = [
        request.id,
        ...input.items.flatMap((item) => [item.batchId ?? item.medicineId, item.quantity]),
      ];

      await client.query(
        `INSERT INTO "MedicineRequestEntity" ("requestId", "medicineId", quantity)
         VALUES ${values}
         RETURNING id, "requestId", "medicineId" AS "batchId", "medicineId", quantity`,
        params
      );

      request.items = await getItemsWithNames(request.id, client);
      request.replacedRequests = pending;
      await db.setSystemAuditLog({
        client, eventType: 'MEDICINE_REQUESTS', actorId: user.id, actorType: 'Patient',
        targetId: patientId, action: 'SUBMIT_MEDICINE_REQUEST', changedBy: 'Patient',
        details: JSON.stringify({ requestId: request.id, replacedCount: pending.length }),
      });
      await client.query('COMMIT');
      return request;
    } catch (err) {
      await client.query('ROLLBACK');
      if (err instanceof GraphQLError) throw err;
      logger.error("Error in _createMedicineRequest:", err);
      throwGraphQLError(res).message("Database error").status(500).throw();
    } finally {
      client.release();
    }
  },

  _setStatusMedicineRequest: async (_, { requestId, patientId, allowedLocations, status, approvedBy, notes }, { res, user }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const validStatuses = ["Approved", "Rejected", "Cancelled", "Completed"];
    if (!validStatuses.includes(status)) {
      throwGraphQLError(res).message("Invalid status. Must be Approved, Rejected, Cancelled, or Completed").status(400).throw();
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Lock the request row to prevent concurrent status changes
      const current = await client.query(
        `SELECT * FROM "MedicineRequestLog" WHERE id = $1 AND "patientId" = $2
         AND ($3::text[] IS NULL OR location::text = ANY($3::text[])) LIMIT 1 FOR UPDATE`,
        [requestId, patientId, allowedLocations ?? null],
      );
      if (current.rows.length === 0) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message("Medicine request not found").status(404).throw();
      }

      // Allow transitions: Pending -> Approved/Rejected/Cancelled, Approved -> Completed/Rejected/Cancelled
      const currentStatus = current.rows[0].status;
      const allowedTransitions = {
        "Pending": ["Approved", "Rejected", "Cancelled"],
        "Approved": ["Completed", "Rejected", "Cancelled"],
      };

      if (!allowedTransitions[currentStatus]?.includes(status)) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message(`Cannot transition from ${currentStatus} to ${status}`).status(400).throw();
      }

      // Build update query based on whether approvedBy is provided
      let updateSql;
      let params;

      if (approvedBy !== null && approvedBy !== undefined) {
        // Update with approvedBy
        updateSql = `
          UPDATE "MedicineRequestLog"
          SET status = $1, approved_by = $2, notes = COALESCE($3, notes)
          WHERE id = $4
          RETURNING *
        `;
        params = [status, approvedBy, notes, requestId];
      } else {
        // Update without approvedBy (for patient self-cancellation)
        updateSql = `
          UPDATE "MedicineRequestLog"
          SET status = $1, notes = COALESCE($2, notes)
          WHERE id = $3
          RETURNING *
        `;
        params = [status, notes, requestId];
      }

      const result = await client.query(updateSql, params);
      await db.setSystemAuditLog({
        client,
        eventType: "MEDICINE_REQUESTS",
        actorId: user.id,
        actorType: user.role === "patient" ? "Patient" : "Staff",
        targetId: patientId,
        action: "UPDATE_MEDICINE_REQUEST_STATUS",
        details: JSON.stringify({
          requestId,
          previousStatus: currentStatus,
          newStatus: status,
          approvedBy: approvedBy ?? null,
          notes: notes ?? null,
        }),
        changedBy: user.role === "patient" ? "Patient" : "Medical"
      });

      result.rows[0].items = await getItemsWithNames(requestId, client);
      await client.query('COMMIT');
      return result.rows[0];
    } catch (err) {
      await client.query('ROLLBACK');

      // If it's already a GraphQLError, rethrow it directly
      if (err instanceof GraphQLError) {
        throw err;
      }
      
      logger.error("Error in _setStatusMedicineRequest:", err);
      throwGraphQLError(res).message("Database error").status(500).throw();
    } finally {
      client.release();
    }
  },

  // ✅ PART 2: Add medicine to existing request
  _addMedicineToRequest: async (_, { requestId, items }, { res, user }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    if (!Array.isArray(items) || items.length === 0) {
      throwGraphQLError(res).message("At least one medicine item is required").status(400).throw();
    }

    const client = await db.connect();

    try {
      await client.query('BEGIN');

      // Lock and validate the request inside the transaction to avoid races.
      const requestResult = await client.query(
        `SELECT * FROM "MedicineRequestLog" WHERE id = $1 LIMIT 1 FOR UPDATE`,
        [requestId]
      );

      if (requestResult.rows.length === 0) {
        throwGraphQLError(res).message("Medicine request not found").status(404).throw();
      }

      const currentRequest = requestResult.rows[0];
      const patientId = currentRequest.patientId;
      // Only allow adding medicines to Pending requests
      if (currentRequest.status !== 'Pending') {
        throwGraphQLError(res)
          .message(`Cannot add medicines to ${currentRequest.status} request. Only Pending requests can be modified.`)
          .status(400)
          .throw();
      }

      // Insert new medicine request entities
      for (const item of items) {
        const insertSql = `
          INSERT INTO "MedicineRequestEntity" ("requestId", "medicineId", quantity)
          VALUES ($1, $2, $3)
          RETURNING id
        `;
        await client.query(insertSql, [
          requestId,
          item.medicineId || item.batchId,
          item.quantity || 1
        ]);
      }

      await db.setSystemAuditLog({
        client,
        eventType: "MEDICINE_REQUESTS",
        actorId: user.id,
        actorType: "Staff",
        targetId: patientId,
        action: "ADD_MEDICINE_TO_REQUEST",
        details: JSON.stringify({
          requestId,
          addedItemCount: items.length,
          addedItems: items.map((item) => ({
            medicineId: item.medicineId || item.batchId,
            quantity: item.quantity || 1,
          })),
        }),
        changedBy: "Medical"
      });

      await client.query('COMMIT');

      // Fetch and return updated request with all items
      const updatedRequest = await client.query(
        `SELECT * FROM "MedicineRequestLog" WHERE id = $1`,
        [requestId]
      );

      if (updatedRequest.rows.length > 0) {
        updatedRequest.rows[0].items = await getItemsWithNames(requestId);
      }

      return updatedRequest.rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      if (err instanceof GraphQLError) throw err;
      logger.error("Error in _addMedicineToRequest:", err);
      throwGraphQLError(res).message("Failed to add medicine to request").status(500).throw();
    } finally {
      client.release();
    }
  },
};

module.exports = { Query, Mutation };
