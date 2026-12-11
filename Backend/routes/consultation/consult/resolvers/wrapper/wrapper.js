const db  = require("../../../../../config/query.js");
const { getLatestOutcome, getOutcomeData, groupByOutcome, getPatientIdFromOutcomeId } = require("./helper.js");
const { GetIcd, GetTitle, getIcdDetails } = require("../../../../../config/icdapi/icdmain.js");
const { throwGraphQLError, GraphQLError } = require("../../../../../utils/graphql-helper.js");
const logger = require("../../../../../utils/logger.js");
const { notifyDentalGradingCompletion } = require("../../../../../services/notifications/dental-grading.js");
const path = require("path");
const dotenv = require("dotenv");
dotenv.config({ path: path.resolve(__dirname, "../../../../../../.env") });

const Query = {
  _getConsultations: async (_, { patientId, offset, limit }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    try {
      const result = await db.query(`
        SELECT *
        FROM "Consultation"
        WHERE "patientId" = $1
        ORDER BY "updatedAt" DESC
        OFFSET $2
        LIMIT $3;
      `, [patientId, offset || 0, limit || 10]);
      return result.rows;
    } catch (error) {
      logger.error(`Error fetching consultations: ${error.message}`);
      throwGraphQLError(res).message("Failed to fetch consultations").status(500).throw();
    }
  },

  _getOutcomes: async (_, { consultationId, offset = 0, limit = 10 }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    try {
      const outcomeResult = await db.query(`
        SELECT *
        FROM "ConsultationOutcome"
        WHERE "consultationId" = $1
        ORDER BY "recordedAt" DESC
        OFFSET $2
        LIMIT $3;
      `, [consultationId, offset, limit]);

      const outcomes = outcomeResult.rows;
      if (outcomes.length === 0) return [];

      const outcomeIds = outcomes.map(o => o.id);

      const [complaints, peFindings, treatments, diagnoses] = await Promise.all([
        db.query(`SELECT * FROM "ConsultationComplaints" WHERE "outcomeId" = ANY($1);`, [outcomeIds]),
        db.query(`SELECT * FROM "ConsultationPEFindings" WHERE "outcomeId" = ANY($1);`, [outcomeIds]),
        db.query(`SELECT * FROM "ConsultationTreatment" WHERE "outcomeId" = ANY($1);`, [outcomeIds]),
        db.query(`SELECT * FROM "ConsultationDiagnosis" WHERE "outcomeId" = ANY($1);`, [outcomeIds]),
      ]);

      const complaintsMap = groupByOutcome(complaints);
      const peFindingsMap = groupByOutcome(peFindings);
      const treatmentsMap = groupByOutcome(treatments);
      const diagnosesMap = groupByOutcome(diagnoses);

      for (const outcome of outcomes) {
        outcome.complaints = complaintsMap[outcome.id] || [];
        outcome.peFindings = peFindingsMap[outcome.id] || [];
        outcome.treatments = treatmentsMap[outcome.id] || [];
        outcome.diagnoses = diagnosesMap[outcome.id] || [];
      }

      return outcomes;
    } catch (error) {
      logger.error(`Error fetching consultation outcomes: ${error.message}`);
      throwGraphQLError(res).message("Failed to fetch consultation outcomes").status(500).throw();
    }
  },

  _getComplaints: (_, { outcomeId, offset, limit }, { user, res }) => {
    if (!user) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    return getOutcomeData("ConsultationComplaints", outcomeId, offset, limit, res);
  },

  _getPEFindings: (_, { outcomeId, offset, limit }, { user, res }) => {
    if (!user) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    return getOutcomeData("ConsultationPEFindings", outcomeId, offset, limit, res);
  },

  _getTreatments: (_, { outcomeId, offset, limit }, { user, res }) => {
    if (!user) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    return getOutcomeData("ConsultationTreatment", outcomeId, offset, limit, res);
  },

  _getDiagnoses: (_, { outcomeId, offset, limit }, { user, res }) => {
    if (!user) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    return getOutcomeData("ConsultationDiagnosis", outcomeId, offset, limit, res);
  },

  _getIcdViaCode: async (_, { code }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }
    return await GetTitle(code);
  },
 
  _getIcdViaTitle: async (_, { title }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }
    return await GetIcd(title);
  },

  _getIcdDetails: async (_, { id }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }
    const result = await getIcdDetails(id);
    if (!result) {
      throwGraphQLError(res).message("Failed to retrieve ICD details").status(500).throw();
    }
    return result;
  },
};

const Mutation = {
  _createCompleteConsultation: async (_, { consultation, outcome, status, vitalSigns, dentalRecord }, { user, res }) => {
    if (!user) throwGraphQLError(res).message("Unauthorized").status(401).throw();

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const consultationResult = await client.query(`
        INSERT INTO "Consultation" ("followUpId", "patientId", "mode", "type", "status", "notes")
        VALUES ($1, $2, $3, $4, 'Created', $5)
        RETURNING *;
      `, [consultation.followUpId || null, consultation.patientId, consultation.mode, consultation.type, consultation.notes || null]);
      const createdConsultation = consultationResult.rows[0];

      let vitalSignsId = outcome.vitalSignsId || null;
      if (vitalSigns) {
        const vitalResult = await client.query(`
          INSERT INTO "VitalSigns" ("patientId", "height_cm", "weight_kg", "blood_pressure", "heart_rate", "temperature", "notes")
          VALUES ($1, $2, $3, $4, $5, $6, $7)
          RETURNING id;
        `, [consultation.patientId, vitalSigns.height_cm, vitalSigns.weight_kg, vitalSigns.blood_pressure, vitalSigns.heart_rate, vitalSigns.temperature, vitalSigns.notes || null]);
        vitalSignsId = vitalResult.rows[0].id;
      }

      let dentalRecordId = outcome.dentalRecordId || null;
      if (dentalRecord) {
        const dentalResult = await client.query(`
          INSERT INTO "DentalRecord" ("patientId", notes) VALUES ($1, $2) RETURNING id;
        `, [consultation.patientId, dentalRecord.notes || null]);
        dentalRecordId = dentalResult.rows[0].id;
        for (const tooth of dentalRecord.ToothPlacements || []) {
          await client.query(`
            INSERT INTO "ToothPlacement" ("dentalRecordId", "toothIndex", legend) VALUES ($1, $2, $3);
          `, [dentalRecordId, tooth.toothIndex, tooth.legend]);
        }
        for (const finding of dentalRecord.oralFindings || []) {
          await client.query(`
            INSERT INTO "oralFindingRecord" ("dentalRecordId", "oralFindingId", status, notes) VALUES ($1, $2, $3, $4);
          `, [dentalRecordId, finding.oralFindingId, finding.status, finding.notes || null]);
        }
      }

      for (const [recordId, tableName, recordLabel] of [
        [vitalSignsId, 'VitalSigns', 'Vital signs'],
        [dentalRecordId, 'DentalRecord', 'Dental record'],
      ]) {
        if (!recordId) continue;
        const linkedRecord = await client.query(`SELECT "patientId" FROM "${tableName}" WHERE id = $1`, [recordId]);
        if (!linkedRecord.rows[0] || String(linkedRecord.rows[0].patientId) !== String(consultation.patientId)) {
          throw new Error(`${recordLabel} does not belong to this patient`);
        }
      }

      const outcomeResult = await client.query(`
        INSERT INTO "ConsultationOutcome" ("consultationId", "vitalSignsId", "dentalRecordId", "recordedBy", "remarks")
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *;
      `, [createdConsultation.id, vitalSignsId, dentalRecordId, user.id, outcome.remarks || null]);
      const createdOutcome = outcomeResult.rows[0];

      const [complaints, peFindings, treatments, diagnoses] = await Promise.all([
        client.query(`INSERT INTO "ConsultationComplaints" ("outcomeId", complaint) SELECT $1, unnest($2::text[]) RETURNING *`, [createdOutcome.id, outcome.complaints || []]),
        client.query(`INSERT INTO "ConsultationPEFindings" ("outcomeId", finding) SELECT $1, unnest($2::text[]) RETURNING *`, [createdOutcome.id, outcome.peFindings || []]),
        client.query(`INSERT INTO "ConsultationTreatment" ("outcomeId", treatment) SELECT $1, unnest($2::text[]) RETURNING *`, [createdOutcome.id, outcome.treatments || []]),
        client.query(`
          INSERT INTO "ConsultationDiagnosis" ("outcomeId", "diagnosisName", "icdId", "diagnosisType", notes)
          SELECT $1, d."diagnosisName", d."icdId", d."diagnosisType"::"DiagnosisType", d.notes
          FROM jsonb_to_recordset($2::jsonb) AS d("diagnosisName" text, "icdId" int, "diagnosisType" text, notes text)
          RETURNING *;
        `, [createdOutcome.id, JSON.stringify(outcome.diagnoses || [])]),
      ]);

      await client.query('UPDATE "Consultation" SET status = $1, "updatedAt" = NOW() WHERE id = $2', [status, createdConsultation.id]);
      await db.setSystemAuditLog({
        client,
        eventType: 'CONSULTATION_MANAGEMENT',
        actorId: user.id,
        actorType: 'Staff',
        targetId: Number.isInteger(Number(consultation.patientId)) ? Number(consultation.patientId) : null,
        action: 'CREATE_COMPLETE_CONSULTATION',
        details: JSON.stringify({ consultationId: createdConsultation.id, outcomeId: createdOutcome.id, patientId: Number(consultation.patientId), status }),
        changedBy: 'Medical',
      });
      await client.query('COMMIT');

      if (dentalRecord && dentalRecordId) {
        await notifyDentalGradingCompletion({
          patientId: consultation.patientId,
          staffUserId: user.id,
          dentalRecordId,
          toothPlacements: dentalRecord.ToothPlacements || [],
        });
      }

      return {
        ...createdOutcome,
        complaints: complaints.rows,
        peFindings: peFindings.rows,
        treatments: treatments.rows,
        diagnoses: diagnoses.rows,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error(`Error creating complete consultation: ${error.message}`);
      throwGraphQLError(res).message('Failed to save consultation').status(500).throw();
    } finally {
      client.release();
    }
  },

  _createConsultation: async (_, { input }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const query = `
      INSERT INTO "Consultation" ("followUpId", "patientId", "mode", "type", "status", "notes")
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *;
    `;

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(query, [
        input.followUpId || null,
        input.patientId,
        input.mode,
        input.type,
        "Created",
        input.notes || null
      ]);

      await db.setSystemAuditLog({
        client,
        eventType: "CONSULTATION_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: input.patientId != null && Number.isInteger(Number(input.patientId)) ? Number(input.patientId) : null,
        action: "CREATE_CONSULTATION",
        details: JSON.stringify({
          consultationId: result.rows[0].id,
          patientId: Number(input.patientId),
          followUpId: input.followUpId || null,
          mode: input.mode,
          type: input.type,
          status: "Created",
        }),
        changedBy: "Medical",
      });

      await client.query("COMMIT");
      return result.rows[0];
    } catch (error) {
      await client.query("ROLLBACK");
      logger.error(`Error creating consultation: ${error.message}`);
      throwGraphQLError(res).message("Failed to create consultation").status(500).throw();
    } finally {
      client.release();
    }
  },

  _OpenConsultation: async (_, { input, _status }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    // Validate consultation status before proceeding
    const queryResult = await db.query(`
      SELECT status, "patientId"
      FROM "Consultation"
      WHERE id = $1
      LIMIT 1;
    `, [input.consultationId]);

    if (queryResult.rows.length === 0) {
      throwGraphQLError(res).message("Consultation not found").status(404).throw();
    }

    if (!["Created", "Completed", "Referred", "Monitored"].includes(queryResult.rows[0].status)) {
      throwGraphQLError(res).message("Outcome cannot be created in its consultation status").status(400).throw();
    } // protect against creating consultation outcome when consultation is not yet submitted, as consultation outcome should only be created when consultation is submitted

    const patientId = queryResult.rows[0].patientId;

    // Validate vitalSignsId if provided
    let vitalSignsId = null;
    if (input.vitalSignsId) {
      const vsResult = await db.query(`
        SELECT id, "patientId"
        FROM "VitalSigns"
        WHERE id = $1
        LIMIT 1;
      `, [input.vitalSignsId]);

      if (vsResult.rows.length === 0) {
        throwGraphQLError(res).message("VitalSigns not found").status(404).throw();
      }

      if (vsResult.rows[0].patientId !== patientId) {
        throwGraphQLError(res).message("VitalSigns does not belong to this patient").status(403).throw();
      }
      vitalSignsId = input.vitalSignsId;
    }

    // Validate dentalRecordId if provided
    let dentalRecordId = null;
    if (input.dentalRecordId) {
      const drResult = await db.query(`
        SELECT id, "patientId"
        FROM "DentalRecord"
        WHERE id = $1
        LIMIT 1;
      `, [input.dentalRecordId]);

      if (drResult.rows.length === 0) {
        throwGraphQLError(res).message("DentalRecord not found").status(404).throw();
      }
      if (drResult.rows[0].patientId !== patientId) {
        throwGraphQLError(res).message("DentalRecord does not belong to this patient").status(403).throw();
      }
      dentalRecordId = input.dentalRecordId;
    }

    const client = await db.connect();
    try {
      await client.query("BEGIN");

      await client.query(`
        UPDATE "Consultation"
        SET status = $1, "updatedAt" = NOW()
        WHERE id = $2;
      `, [_status, input.consultationId]);
      // protect against creating multiple consultation outcomes for the same consultation by setting consultation status to Open when creating the consultation outcome, as consultation with status Open should not have an outcome, and only consultation with status Completed, Referred or Monitored can have an outcome

      const outcomeResult = await client.query(`
        INSERT INTO "ConsultationOutcome" ("consultationId", "vitalSignsId", "dentalRecordId", "recordedBy", "remarks")
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *;
      `, [
        input.consultationId,
        vitalSignsId,
        dentalRecordId,
        user.id,
        input.remarks || null
      ]);

      const outcomeId = outcomeResult.rows[0].id;

      const complaintsResult = await client.query(`
        INSERT INTO "ConsultationComplaints" ("outcomeId", "complaint")
        SELECT $1, unnest($2::text[]) RETURNING *;
      `, [ outcomeId, input.complaints || [] ]);

      const peFindingsResult = await client.query(`
        INSERT INTO "ConsultationPEFindings" ("outcomeId", "finding")
        SELECT $1, unnest($2::text[]) RETURNING *;
      `, [ outcomeId, input.peFindings || [] ]);

      const treatmentResult = await client.query(`
        INSERT INTO "ConsultationTreatment" ("outcomeId", "treatment")
        SELECT $1, unnest($2::text[]) RETURNING *;
      `, [ outcomeId, input.treatments || [] ]);

      // ✅ Corrected diagnoses insert
      const diagnosisResult = await client.query(`
        INSERT INTO "ConsultationDiagnosis" ("outcomeId", "diagnosisName", "icdId", "diagnosisType", "notes")
        SELECT $1, d."diagnosisName", d."icdId", d."diagnosisType"::"DiagnosisType", d.notes
        FROM jsonb_to_recordset($2::jsonb)
          AS d("diagnosisName" text, "icdId" int, "diagnosisType" text, notes text)
        RETURNING *;
      `, [
        outcomeId,
        JSON.stringify(input.diagnoses)
      ]);

      await db.setSystemAuditLog({
        client,
        eventType: "CONSULTATION_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: patientId != null && Number.isInteger(Number(patientId)) ? Number(patientId) : null,
        action: "OPEN_CONSULTATION",
        details: JSON.stringify({
          consultationId: Number(input.consultationId),
          outcomeId,
          patientId: Number(patientId),
          status: _status,
          recordedBy: user.id,
        }),
        changedBy: "Medical",
      });

      await client.query("COMMIT");
      return {
        ...outcomeResult.rows[0],
        complaints: complaintsResult.rows,
        peFindings: peFindingsResult.rows,
        treatments: treatmentResult.rows,
        diagnoses: diagnosisResult.rows
      };

    } catch (error) {
      await client.query("ROLLBACK");
      logger.error(`Error creating consultation outcome: ${error.message}`);
      throwGraphQLError(res).message("Failed to create consultation outcome").status(500).throw();
    } finally {
      client.release();
    }
  },

  _submitConsultation: async (_, { consultationId, status }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const { rows: [consultation] } = await client.query(
        `SELECT status, "patientId"
         FROM "Consultation"
         WHERE id = $1
         FOR UPDATE;`,
        [consultationId]
      );

      if (!consultation) {
        throwGraphQLError(res).message("Consultation not found").status(404).throw();
      }

      const { status: currentStatus, patientId } = consultation;
      if (!["Open", "ReOpen"].includes(currentStatus)) {
        throwGraphQLError(res).message("Consultation cannot be submitted in its current status").status(400).throw();
      }

      const { rows: [outcome] } = await client.query(
        `SELECT "recordedBy"
         FROM "ConsultationOutcome"
         WHERE "consultationId" = $1
         ORDER BY "recordedAt" DESC, id DESC
         LIMIT 1
         FOR UPDATE;`,
        [consultationId]
      );
      if (!outcome) {
        throwGraphQLError(res).message("Consultation cannot be submitted without an outcome").status(400).throw();
      }
      const { recordedBy } = outcome;

      // Protect against other medical personnel submitting the consultation outcome created by another personnel
      if (recordedBy !== Number(user.id)) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message("Only the medical personnel who created the outcome can submit the consultation").status(403).throw();
      }

      const result = await client.query(
        `UPDATE "Consultation"
         SET status = $1
         WHERE id = $2
         RETURNING *;`,
        [status, consultationId]
      );

      if (result.rows.length === 0) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message("Consultation not found").status(404).throw();
      }

      await db.setSystemAuditLog({
        client,
        eventType: "CONSULTATION_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: patientId != null && Number.isInteger(Number(patientId)) ? Number(patientId) : null,
        action: "SUBMIT_CONSULTATION",
        details: JSON.stringify({
          consultationId,
          patientId: Number(patientId),
          previousStatus: currentStatus,
          newStatus: status,
          recordedBy,
        }),
        changedBy: "Medical",
      });

      await client.query('COMMIT');
      return true;
    } catch (err) {
      await client.query('ROLLBACK');
      if (err instanceof GraphQLError) {
        throw err; // Re-throw known GraphQL errors without modification  
      }
      logger.error(`Error submitting consultation: ${err.message}`);
      throwGraphQLError(res).message("Database error").status(500).throw();
    } finally {
      client.release();
    }
  },

  _updateConsultationNotes: async (_, { consultationId, notes }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Lock the consultation row
      const queryResult = await client.query(
        `SELECT status, "patientId" FROM "Consultation" WHERE id = $1 FOR UPDATE;`,
        [consultationId]
      );

      if (queryResult.rows.length === 0) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message("Consultation not found").status(404).throw();
      }

      if (["Created", "Completed", "Referred", "Monitored"].includes(queryResult.rows[0].status)) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message("Consultation notes cannot be updated in its current status").status(400).throw();
      }

      const result = await client.query(
        `UPDATE "Consultation"
         SET notes = $1
         WHERE id = $2
         RETURNING *;`,
        [notes, consultationId]
      );

      if (result.rows.length === 0) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message("Consultation not found").status(404).throw();
      }

      await db.setSystemAuditLog({
        client,
        eventType: "CONSULTATION_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: queryResult.rows[0].patientId != null && Number.isInteger(Number(queryResult.rows[0].patientId)) ? Number(queryResult.rows[0].patientId) : null,
        action: "UPDATE_CONSULTATION_NOTES",
        details: JSON.stringify({
          consultationId,
          patientId: Number(queryResult.rows[0].patientId),
          notes,
        }),
        changedBy: "Medical",
      });

      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error(`Error updating consultation notes: ${error.message}`);
      throwGraphQLError(res).message("Database error").status(500).throw();
    } finally {
      client.release();
    }
  },

  _updateConsultationFollowUpId: async (_, { consultationId, followUpId }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Lock the consultation row
      const queryResult = await client.query(
        `SELECT status, "patientId" FROM "Consultation" WHERE id = $1 FOR UPDATE;`,
        [consultationId]
      );

      if (queryResult.rows.length === 0) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message("Consultation not found").status(404).throw();
      }

      if (["Created", "Completed", "Referred", "Monitored"].includes(queryResult.rows[0].status)) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message("Consultation follow-up ID cannot be updated in its current status").status(400).throw();
      }

      const result = await client.query(
        `UPDATE "Consultation"
         SET "followUpId" = $1
         WHERE id = $2
         RETURNING *;`,
        [followUpId, consultationId]
      );

      if (result.rows.length === 0) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message("Consultation not found").status(404).throw();
      }

      await db.setSystemAuditLog({
        client,
        eventType: "CONSULTATION_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: queryResult.rows[0].patientId != null && Number.isInteger(Number(queryResult.rows[0].patientId)) ? Number(queryResult.rows[0].patientId) : null,
        action: "UPDATE_CONSULTATION_FOLLOW_UP",
        details: JSON.stringify({
          consultationId,
          patientId: Number(queryResult.rows[0].patientId),
          followUpId: followUpId || null,
        }),
        changedBy: "Medical",
      });

      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error(`Error updating consultation follow-up ID: ${error.message}`);
      throwGraphQLError(res).message("Database error").status(500).throw();
    } finally {
      client.release();
    }
  },

  _updateOutcomeRemarks: async (_, { consultationId, remarks }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const outcome = await getLatestOutcome(consultationId);
    console.log("Latest outcome for consultation", consultationId, "is", outcome);
    if (!outcome) {
      throwGraphQLError(res).message("Consultation outcome not found").status(404).throw();
    }

    else if (outcome.recordedBy !== Number(user.id)) {
      throwGraphQLError(res).message("Only the medical personnel who created the outcome can update the remarks").status(403).throw();
    } // protect against other medical personnel updating the consultation outcome created by another personnel

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const patientId = await getPatientIdFromOutcomeId(outcome.id);
      const result = await client.query(`
        UPDATE "ConsultationOutcome"
        SET remarks = $1
        WHERE id = $2
        RETURNING *;
      `, [remarks, outcome.id]);

      if (result.rows.length === 0) {
        throwGraphQLError(res).message("Consultation outcome not found").status(404).throw();
      }

      await db.setSystemAuditLog({
        client,
        eventType: "CONSULTATION_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: patientId != null && Number.isInteger(Number(patientId)) ? Number(patientId) : null,
        action: "UPDATE_OUTCOME_REMARKS",
        details: JSON.stringify({
          consultationId,
          outcomeId: outcome.id,
          patientId: Number(patientId),
          remarks,
        }),
        changedBy: "Medical",
      });
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      logger.error(`Error updating consultation outcome remarks: ${error.message}`);
      throwGraphQLError(res).message("Failed to update consultation outcome remarks").status(500).throw();
    } finally {
      client.release();
    }
  },

  _updateComplaints: async (_, { consultationId, complaints }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const outcome = await getLatestOutcome(consultationId);
    if (!outcome) {
      throwGraphQLError(res).message("Consultation outcome not found").status(404).throw();
    }

    else if (outcome.recordedBy !== Number(user.id)) {
      throwGraphQLError(res).message("Only the medical personnel who created the outcome can update the complaints").status(403).throw();
    } // protect against other medical personnel updating the consultation outcome created by another personnel

    const outcomeId = outcome.id;
    const patientId = await getPatientIdFromOutcomeId(outcomeId);
    const client = await db.connect();
    try {
      await client.query("BEGIN");

      await client.query(`
        DELETE FROM "ConsultationComplaints"
        WHERE "outcomeId" = $1;
      `, [outcomeId]);

      const result = await client.query(`
        INSERT INTO "ConsultationComplaints" ("outcomeId", "complaint")
        SELECT $1, unnest($2::text[])
        RETURNING *;
      `, [ outcomeId, complaints || [] ]);

      await db.setSystemAuditLog({
        client,
        eventType: "CONSULTATION_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: patientId != null && Number.isInteger(Number(patientId)) ? Number(patientId) : null,
        action: "UPDATE_COMPLAINTS",
        details: JSON.stringify({
          consultationId,
          outcomeId,
          patientId: Number(patientId),
          complaints: complaints || [],
        }),
        changedBy: "Medical",
      });

      await client.query("COMMIT");

      return result.rows;
    } catch (error) {
      await client.query("ROLLBACK");
      logger.error(`Error updating complaints: ${error.message}`);
      throwGraphQLError(res).message("Failed to update complaints").status(500).throw();
    } finally {
      client.release();
    }
  },
  
  _updatePEFindings: async (_, { consultationId, findings }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }
    const outcome = await getLatestOutcome(consultationId);
    if (!outcome) {
      throwGraphQLError(res).message("Consultation outcome not found").status(404).throw();
    }

    else if (outcome.recordedBy !== Number(user.id)) {
      throwGraphQLError(res).message("Only the medical personnel who created the outcome can update the PE findings").status(403).throw();
    } // protect against other medical personnel updating the consultation outcome created by another personnel

    const outcomeId = outcome.id;
    const patientId = await getPatientIdFromOutcomeId(outcomeId);
    const client = await db.connect();
    try {
      await client.query("BEGIN");

      await client.query(`
        DELETE FROM "ConsultationPEFindings"
        WHERE "outcomeId" = $1;
      `, [outcomeId]);

      const result = await client.query(`
        INSERT INTO "ConsultationPEFindings" ("outcomeId", "finding")
        SELECT $1, unnest($2::text[])
        RETURNING *;
      `, [ outcomeId, findings || [] ]);

      await db.setSystemAuditLog({
        client,
        eventType: "CONSULTATION_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: patientId != null && Number.isInteger(Number(patientId)) ? Number(patientId) : null,
        action: "UPDATE_PE_FINDINGS",
        details: JSON.stringify({
          consultationId,
          outcomeId,
          patientId: Number(patientId),
          findings: findings || [],
        }),
        changedBy: "Medical",
      });

      await client.query("COMMIT");

      return result.rows;
    } catch (error) {
      await client.query("ROLLBACK");
      logger.error(`Error updating PE findings: ${error.message}`);
      throwGraphQLError(res).message("Failed to update PE findings").status(500).throw();
    } finally {
      client.release();
    }
  },
  
  _updateTreatments: async (_, { consultationId, treatments }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }
    const outcome = await getLatestOutcome(consultationId);
    if (!outcome) {
      throwGraphQLError(res).message("Consultation outcome not found").status(404).throw();
    }

    else if (outcome.recordedBy !== Number(user.id)) {
      throwGraphQLError(res).message("Only the medical personnel who created the outcome can update the treatment").status(403).throw();
    } // protect against other medical personnel updating the consultation outcome created by another personnel

    const outcomeId = outcome.id;
    const patientId = await getPatientIdFromOutcomeId(outcomeId);
    const client = await db.connect();
    try {
      await client.query("BEGIN");

      await client.query(`
        DELETE FROM "ConsultationTreatment"
        WHERE "outcomeId" = $1;
      `, [outcomeId]);

      const result = await client.query(`
        INSERT INTO "ConsultationTreatment" ("outcomeId", "treatment")
        SELECT $1, unnest($2::text[])
        RETURNING *;
      `, [ outcomeId, treatments || [] ]);

      await db.setSystemAuditLog({
        client,
        eventType: "CONSULTATION_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: patientId != null && Number.isInteger(Number(patientId)) ? Number(patientId) : null,
        action: "UPDATE_TREATMENTS",
        details: JSON.stringify({
          consultationId,
          outcomeId,
          patientId: Number(patientId),
          treatments: treatments || [],
        }),
        changedBy: "Medical",
      });

      await client.query("COMMIT");

      return result.rows;
    } catch (error) {
      await client.query("ROLLBACK");
      logger.error(`Error updating treatments: ${error.message}`);
      throwGraphQLError(res).message("Failed to update treatments").status(500).throw();
    } finally {
      client.release();
    }
  },
  
  _updateDiagnoses: async (_, { consultationId, diagnoses }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }
    const outcome = await getLatestOutcome(consultationId);
    if (!outcome) {
      throwGraphQLError(res).message("Consultation outcome not found").status(404).throw();
    }

    else if (outcome.recordedBy !== Number(user.id)) {
      throwGraphQLError(res).message("Only the medical personnel who created the outcome can update the diagnosis").status(403).throw();
    } // protect against other medical personnel updating the consultation outcome created by another personnel

    const outcomeId = outcome.id;
    const patientId = await getPatientIdFromOutcomeId(outcomeId);
    const client = await db.connect();
    try {
      await client.query("BEGIN");

      await client.query(`
        DELETE FROM "ConsultationDiagnosis"
        WHERE "outcomeId" = $1;
      `, [outcomeId]);

      const result = await client.query(`
        INSERT INTO "ConsultationDiagnosis" ("outcomeId", "diagnosisName", "icdId", "diagnosisType", "notes")
        SELECT $1, d."diagnosisName", d."icdId", d."diagnosisType"::"DiagnosisType", d.notes
        FROM jsonb_to_recordset($2::jsonb)
          AS d("diagnosisName" text, "icdId" int, "diagnosisType" text, notes text)
        RETURNING *;
      `, [
        outcomeId,
        JSON.stringify(diagnoses)
      ]);

      await db.setSystemAuditLog({
        client,
        eventType: "CONSULTATION_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: patientId != null && Number.isInteger(Number(patientId)) ? Number(patientId) : null,
        action: "UPDATE_DIAGNOSES",
        details: JSON.stringify({
          consultationId,
          outcomeId,
          patientId: Number(patientId),
          diagnoses: diagnoses || [],
        }),
        changedBy: "Medical",
      });

      await client.query("COMMIT");

      return result.rows;
    } catch (error) {
      await client.query("ROLLBACK");
      logger.error(`Error updating diagnoses: ${error.message}`);
      throwGraphQLError(res).message("Failed to update diagnoses").status(500).throw();
    } finally {
      client.release();
    }
  },

};  


module.exports = { Query, Mutation };
