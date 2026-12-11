const db  = require("../../../../config/query.js");
const { validatePersonalInput } = require('../../personal-input');
const { validateIdentifier } = require('../../identifier');

const { throwGraphQLError, GraphQLError } = require("../../../../utils/graphql-helper.js");
const logger = require("../../../../utils/logger.js");
const path = require("path");
const dotenv = require("dotenv");
dotenv.config({ path: path.resolve(__dirname, "../../../../../.env") });

const UPDATE_TICKET_EXPIRY_SEC = parseInt(process.env.UPDATE_TICKET_EXPIRY_SEC, 10) || 604800; // default 7 days
const DEFAULT_DATE_STRING = '1970-01-01T00:00:00Z';

const Query = {
  _getUserPersonalRecord: async (_, { userId }, { user, res }) => {
    if (!userId) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const result = await db.query(
       `SELECT up.*, uc.email
        FROM "UsersPersonal" AS up
        JOIN "UserCredentials" AS uc
          ON up.id = uc.id
        WHERE up."id" = $1
        ORDER BY uc.created_at DESC
        LIMIT 1;
        `,
      [userId]
      );

    // Initial registration creates an identity-only row. Personal details stay
    // in the Pending log until approval; that placeholder is not a profile.
    const record = result.rows[0];
    return record?.first_name == null ? null : record;
    },

  _getUserPersonalRecordLogStatus: async (_, { userId }, { user, res }) => {
    if (!userId) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const result = await db.query(
       `SELECT upl.id, upl.status, upl.created_at
        FROM "UsersPersonalLog" AS upl
        WHERE upl."user_id" = $1
        ORDER BY upl.created_at DESC
        LIMIT 1;
        `,
      [userId]
      );

    const ticket = result.rows[0];
    logger.debug("Fetched Update Personal Ticket:", ticket);
    if (ticket && ticket.status === "Pending") {
      const cutoff = Date.now() - UPDATE_TICKET_EXPIRY_SEC * 1000;
      const createdAt = new Date(ticket.created_at).getTime();

      if (createdAt >= cutoff || !(await db.isUserValidated(userId))) {
        return {id: ticket.id, patientId: userId, status: "Pending"}; 
        } // still valid until nth days or the first ticket

      await db.setExpiredPersonalTickets(ticket.id); // mark expired
      return {id: ticket.id, patientId: userId, status: "Expired"};
    }

    return {id: ticket?.id, patientId: userId, status: ticket?.status}; // return scalar ID
  },

  _getUserPersonalRecordLog: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit }, { user, res }) => {
    if (!userId) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const query = `
      SELECT upl.*, up.branch, up.identifier
      FROM "UsersPersonalLog" AS upl
      JOIN "UsersPersonal" AS up ON up.id = upl.user_id
      WHERE upl."user_id" = $1
        AND upl.created_at >= $2
      ORDER BY upl.created_at DESC
      OFFSET $3 LIMIT $4;
    `;

    const result = await db.query(query, [
      userId,
      new Date(from), // parse DEFAULT_DATE_STRING or provided date
      offset || 0,
      limit || 10
    ]);

    if (result.rows.length === 0) return [];
    return result.rows;
  },

  _getBranchIdentifier: async (_, { userId }, { user, res }) => {
    if (!userId) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const result = await db.query(
       `SELECT up.identifier, up.branch
        FROM "UsersPersonal" AS up
        JOIN "UserCredentials" AS uc
          ON up.id = uc.id
        WHERE up.id = $1
        ORDER BY uc.created_at DESC
        LIMIT 1;
        `,
      [userId]
      );
    return result.rows[0] || null;
    },

  _getUserCredentialStatus: async (_, { userId }, { user, res }) => {
    if (!userId) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }
    const sql = `
      SELECT credentials_status AS status
      FROM "UserCredentials"
      WHERE id = $1
      LIMIT 1;
    `;
    const status = await db.query(sql, [userId]);
    return status.rows[0]?.status || null;
  },

  _getUserLoginCredentials: async (_, { userId }, { user, res }) => {
    if (!userId) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }
    const sql = `
      SELECT
        email,
        credentials_status,
        NULL::timestamp AS locked_until
      FROM "UserCredentials" uc
      WHERE uc.id = $1
      LIMIT 1;
    `;
    const result = await db.query(sql, [userId]);
    return result.rows[0] || null;
  },

};

const Mutation = {
  //continuation
  _PersonalRecordLog: async (_, { client = db.db(), userId, input }, { user, res }) => {
    validatePersonalInput(input, res);
    const query = `
      INSERT INTO "UsersPersonalLog" (
        user_id,
        first_name, middle_name, last_name, suffix,
        date_of_birth, sex, civil_status, nationality, religion,
        "contactNumber",
        present_address, province_address,
        status
        )
      VALUES (
        $1,
        $2, $3, $4, $5,
        $6, $7, $8, $9, $10,
        $11,
        $12, $13,
        $14
      )
      RETURNING *;
    `;

    const pending = "Pending";
    const values = [
      userId,
      input.first_name, input.middle_name, input.last_name, input.suffix,
      input.date_of_birth, input.sex, input.civil_status, input.nationality, input.religion,
      input.contactNumber,
      input.present_address, input.province_address,
      pending
    ];

    try {
      const { rows } = await db.queryClient(client, query, values);


      return rows[0];
    } catch (err) {
      logger.error("Error in _PersonalRecordLog:", err);
      throwGraphQLError(res).message("Database error").status(500).throw();
    }
  },

  _UpdatePersonalRecordLog: async (_, { client = db.db(), userId, ticketId, input }, { user, res }) => {
    validatePersonalInput(input, res);
    const fields = [];
    const values = [];
    let idx = 1;

    for (const [key, value] of Object.entries(input)) {
      if (value !== null && value !== undefined) {
        fields.push(`"${key}" = $${idx}`);
        values.push(value);
        idx++;
      }
    }

    if (fields.length === 0) {
      throwGraphQLError(res).message("No fields to update.").status(400).throw();
    }

    // The initial approval flow applies a Pending personal log after EMR approval.
    fields.push(`"status" = $${idx}`);
    values.push("Pending");
    idx++;

    values.push(userId);
    values.push(ticketId);

    const query = `
      UPDATE "UsersPersonalLog"
      SET ${fields.join(", ")}
      WHERE user_id = $${idx} AND id = $${idx + 1}
      RETURNING *;
    `;

    try {
      const { rows } = await db.queryClient(client, query, values);

      if (rows.length === 0) {
        throwGraphQLError(res).message("No record found to update").status(404).throw();
      }


      return rows[0];
    } catch (err) {
      logger.error("Error in _UpdatePersonalRecordLog:", err);
      throwGraphQLError(res).message("Database error").status(500).throw();
    }
  },

  _UserBranchIdentifier: async (_, { client = db.db(), userId, input }, { user, res }) => {
    if (!input.identifier || !input.branch) {
      throwGraphQLError(res).message("Both identifier and branch are required.").status(400).throw();
    }

    const identifier = validateIdentifier(input.identifier, res);
    if (!['Manila', 'QuezonCity', 'Both'].includes(input.branch)) {
      throwGraphQLError(res).message('Invalid branch.').status(400).throw();
    }

    const query = `
      INSERT INTO "UsersPersonal" (id, identifier, branch)
      VALUES ($1, $2, $3)
      ON CONFLICT (id) DO UPDATE SET
        identifier = COALESCE(EXCLUDED.identifier, "UsersPersonal".identifier),
        branch = COALESCE(EXCLUDED.branch, "UsersPersonal".branch)
      RETURNING *;
    `;

    // Both values are validated as required above; the former `|| null`
    // fallbacks were unreachable and obscured that contract.
    const values = [
      userId,
      identifier,
      input.branch
    ];

    try {
      const { rows } = await client.query(query, values);
      return rows[0];
    } catch (err) {
      logger.error("Error in _UserBranchIdentifier:", err);
      throwGraphQLError(res).message("Database error").status(500).throw();
    }
  },

  _setPersonalRecordLog: async (_, { userId, status }, { user, res }) => {
    const BI = await Query._getBranchIdentifier(_, { userId }, { user, res });
    if (!(BI?.identifier && BI?.branch)) {
      throwGraphQLError(res).message("Branch identifier not set. Please notify the patient to set their branch identifier.").status(400).throw();
    }

    const query = `
      UPDATE "UsersPersonalLog"
      SET status = $1
      WHERE user_id = $2 AND status = 'Pending'
      RETURNING *;
    `;

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(query, [status, userId]);
      if (rows.length === 0) {
        await client.query('ROLLBACK');
        return null;
      }

      if (status === "Approved") {
        logger.info(`Applying approved personal record update for user ${userId}, log ID ${rows[0].id}`);
        await Mutation._reloadCredentialStatus(_, { userId, client }, { user, res }); // reload credential status after approval
        await applyUpdatePersonalRecord(_, { userId, input: rows[0], client }, { res, db });
        }

      await db.setSystemAuditLog({ client, eventType: 'RECORD_REQUEST', actorId: user.id, actorType: 'Staff', targetId: userId, action: `SET_PERSONAL_RECORD_${String(status).toUpperCase()}`, details: JSON.stringify({ recordLogId: rows[0].id }), changedBy: 'Medical' });
      await client.query('COMMIT');

      return rows[0].status;
    } catch (err) {
      await client.query('ROLLBACK');
      logger.error("Error in _setPersonalRecordLog:", err);
      if (GraphQLError && err instanceof GraphQLError) throw err;
      throwGraphQLError(res).message("Database error").status(500).throw();
    } finally {
      client.release();
    }
  },

  _reloadCredentialStatus: async (_, { userId, client=db, caller="profile" }, { user, res }) => {
    const checkQuery = `
      SELECT EXISTS (
        SELECT 1
        FROM "UsersPersonalLog" upl
        JOIN "patientUpdateLog" pul
          ON upl.user_id = pul."patientId"
        WHERE upl.user_id = $1
          AND upl.status = 'Approved'
          AND pul.status = 'Approved'
      );
    `;

    const result = await client.query(checkQuery, [userId]);
    if (result.rows[0].exists) {
      const updateQuery = `
        UPDATE "UserCredentials"
        SET credentials_status = 'Active'
        WHERE id = $1
        ${caller === "emr" ? "" : "AND credentials_status != 'Inactive'"}
        ;
      `;
      await client.query(updateQuery, [userId]);
      return { success: true, message: "Credential status updated to Active." };
    } else {
      return { success: false, message: "User is not yet verified. Submit account and medical/dental information." };
    }
  },

  _cancelPersonalRecordLog: async (_, { userId }, { user, res }) => {
    const query = `
      UPDATE "UsersPersonalLog"
      SET status = 'Cancelled'
      WHERE user_id = $1 AND status = 'Pending'
      RETURNING status;
    `;

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(query, [userId]);
      if (rows.length === 0) {
        throwGraphQLError(res).message("No pending log found to cancel").status(404).throw();
      }
      await db.setSystemAuditLog({ client, eventType: 'RECORD_REQUEST', actorId: user.id, actorType: 'Patient', targetId: userId, action: 'CANCEL_PERSONAL_RECORD_UPDATE', details: JSON.stringify({ status: rows[0].status }), changedBy: 'Patient' });
      await client.query('COMMIT');
      return rows[0].status;
    } catch (err) {
      await client.query('ROLLBACK');
      logger.error("Error in _cancelPersonalRecordLog:", err);
      if (GraphQLError && err instanceof GraphQLError) throw err;
      throwGraphQLError(res).message("Database error").status(500).throw();
    } finally {
      client.release();
    }
  },

  _StaffUpdatePersonalRecordLog: async (_, { userId, id, input }, { user, res }) => {
    // Build dynamic SET clauses based on non-null input fields
    const fields = [];
    const values = [];
    let idx = 1;

    for (const [key, value] of Object.entries(input)) {
      if (value !== null && value !== undefined) {
        fields.push(`"${key}" = $${idx}`);
        values.push(value);
        idx++;
      }
    }

    if (fields.length === 0) {
      return { success: false, message: "No fields to update." };
    }

    // Add userId at the end for WHERE clause
    values.push(userId);
    values.push(id);
    const query = `
      UPDATE "UsersPersonalLog"
      SET ${fields.join(", ")}
      WHERE user_id = $${idx} AND id = $${idx + 1}
      RETURNING *;
    `;

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(query, values);
      if (rows.length === 0) {
        throwGraphQLError(res).message("No record found to update").status(404).throw();
      }
      await db.setSystemAuditLog({
        client,
        eventType: 'RECORD_REQUEST',
        actorId: user.id,
        actorType: 'Staff',
        targetId: userId,
        action: 'EDIT_PERSONAL_RECORD_UPDATE',
        details: JSON.stringify({ recordLogId: id, changedFields: Object.keys(input).filter(key => input[key] !== null && input[key] !== undefined) }),
        changedBy: 'Medical',
      });
      await client.query('COMMIT');
      return rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      logger.error("Error in _StaffUpdatePersonalRecordLog:", err);
      if (GraphQLError && err instanceof GraphQLError) throw err;
      throwGraphQLError(res).message("Database error").status(500).throw();
    } finally {
      client.release();
    }
  },

  _staffSetCredentialStatus: async (_, { userId, status }, { user, res }) => {
    const validStatuses = ["Locked", "Active"];
    if (!validStatuses.includes(status)) {
      throwGraphQLError(res).message("Invalid credential status").status(400).throw();
    }

    let query, params;
    console.log("Executing _staffSetCredentialStatus with params:", params);

    if (status === "Locked") {
      query = `
        UPDATE "UserCredentials"
        SET credentials_status = $1
        WHERE id = $2
        AND credentials_status != 'Unverified'
        RETURNING credentials_status, NULL::timestamp AS locked_until;
      `;
      params = [status, userId];
    } else {
      // status = "Active"
      query = `
        UPDATE "UserCredentials"
        SET credentials_status = $1
        WHERE id = $2
        AND credentials_status != 'Unverified'
        RETURNING credentials_status, NULL::timestamp AS locked_until;
      `;
      params = [status, userId];
    }


    try {
      const { rows } = await db.query(query, params);
      if (rows.length === 0) {
        throwGraphQLError(res).message("User not found").status(404).throw();
      }
      return rows[0];
    } catch (err) {
      logger.error("Error in _staffSetCredentialStatus:", err);
      throwGraphQLError(res).message("Database error").status(500).throw();
    }
  },

};

const applyUpdatePersonalRecord = async (_, { userId, input, client }, { user, res }) => {

  // Whitelist of allowed fields
  const allowedFields = [
    "first_name",
    "middle_name",
    "last_name",
    "suffix",
    "date_of_birth",
    "sex",
    "civil_status",
    "nationality",
    "religion",
    "contactNumber",
    "present_address",
    "province_address"
  ];

  const fields = [];
  const values = [];
  let idx = 1;

  for (const [key, value] of Object.entries(input)) {
    if (allowedFields.includes(key) && value !== null && value !== undefined) {
      fields.push(`"${key}" = $${idx}`);
      values.push(value);
      idx++;
    }
  }

  if (fields.length === 0) {
    throwGraphQLError(res).message("No valid fields to update").status(400).throw();
  }

  // Add userId for WHERE clause
  values.push(userId);

  const updateQuery = `
    UPDATE "UsersPersonal"
    SET ${fields.join(", ")}
    WHERE "id" = $${idx}
    RETURNING *;
  `;

  try {
    const result = await client.query(updateQuery, values);

    if (result.rows.length === 0) {
      // No row found → insert new record with only allowed fields
      const insertFields = ["id", ...Object.keys(input)
        .filter(k => allowedFields.includes(k) && input[k] !== null && input[k] !== undefined)];
      const insertValues = [userId, ...insertFields.slice(1).map(f => input[f])];
      const placeholders = insertValues.map((_, i) => `$${i + 1}`);

      const insertQuery = `
        INSERT INTO "UsersPersonal" (${insertFields.map(f => `"${f}"`).join(", ")})
        VALUES (${placeholders.join(", ")})
        RETURNING *;
      `;

      const insertResult = await client.query(insertQuery, insertValues);
      return insertResult.rows[0];
    }

    return result.rows[0];
  } catch (err) {
    logger.error("Error in applyUpdatePersonalRecord:", err);
    throwGraphQLError(res).message("Database error").status(500).throw();
  }
};


module.exports = { Query, Mutation };
