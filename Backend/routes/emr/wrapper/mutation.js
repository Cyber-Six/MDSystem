const { recordPatientAction, withPatientAudit } = require('../../../services/patient-audit');
const db  = require("../../../config/query.js");
const { promoteFile, deleteFile } = require("../../../config/multer.js");
const { upsertEmergencyNumber } = require("../query/upsert.js");

const anchor = require("../query/anchor.js");
const { decodeOralApplianceNotes, roleForStorage } = require("../custom-choice-storage.js");
const remove = require("../query/delete.js");

const { throwGraphQLError } = require("../../../utils/graphql-helper.js");
const logger = require("../../../utils/logger.js");
const { generateDomainCodes, normalizeName } = require("../../../utils/validator.js");

const { Mutation: { _reloadCredentialStatus: reloadCredentialStatus } } = 
    require("../../profile/resolvers/wrapper/wrapper.js");

const { validateUpdateTicket } = require("../resolvers/record-validator.js");

const patientAccountId = (user, args) => user.role === "medical" ? args.userId : user.id;

const auditForRecord = (user, args) => user.role === "medical"
  ? { actorType: "Staff", changedBy: "Medical", targetId: args.userId }
  : { actorType: "Patient", changedBy: "Patient", targetId: user.id };

const isValidRecordDate = (value) => {
  if (typeof value !== 'string' && !(value instanceof Date)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) &&
    (typeof value !== 'string' || date.toISOString().slice(0, 10) === value.slice(0, 10));
};

// Staff update inputs are partial. UPDATE only supplied columns so omitted
// booleans and dates are preserved, while explicit null still clears a field.
const updateExistingFields = async (table, fields, recordId, input, res) => {
  const supplied = fields.filter(field => input[field] !== undefined);
  if (!supplied.length) throwGraphQLError(res).status(400).message("No fields to update.").throw();
  const result = await db.query(
    `UPDATE "${table}" SET ${supplied.map((field, index) => `"${field}" = $${index + 2}`).join(', ')} WHERE id = $1 RETURNING *;`,
    [recordId, ...supplied.map(field => input[field])]
  );
  if (!result.rows.length) throwGraphQLError(res).status(404).message("Record not found.").throw();
  return result;
};

const Mutation = {
  _StaffUpdateTicket: async (_, {args, recordId, scope, expectedStatus}, { user, res }) => {
    let newStatus = args.status;
    if (newStatus !== "Approved" && newStatus !== "Revision" && newStatus !== "Rejected") {
      throwGraphQLError(res)
        .status(400)
        .message("Invalid status. Must be 'Approved', 'Revision', or 'Rejected'.")
        .throw();
      }

    if (newStatus === 'Approved') { // approval require check again
      const missingRecords = await validateUpdateTicket(recordId, scope);
      if (missingRecords.length > 0) {
        throwGraphQLError(res)
          .status(400)
          .message(`Cannot submit update ticket. Required records are missing or incomplete: ${missingRecords.join(", ")}`)
          .throw();
        }
      }
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `UPDATE "patientUpdateLog" SET status = $1, notes = $2
         WHERE id = $3 AND "patientId" = $4 AND status = $5;`,
        [newStatus, args.notes, recordId, args.userId, expectedStatus]
      );
      if (!result.rowCount) {
        await client.query('ROLLBACK');
        return null;
      }

      if (newStatus === 'Approved') {
        await client.query(
          `UPDATE "EmergencyNumber" en
           SET "isVerified" = true
           FROM "EmergencyContact" ec
           WHERE (en.id = ec."firstNumber" OR en.id = ec."secondNumber")
             AND ec.id = $1;`,
          [recordId]
        );

        // Only Approved should trigger credential re-evaluation.
        // Running this on Revision/Rejected can incorrectly reactivate
        // users that were intentionally marked Inactive.
        await reloadCredentialStatus(_, { userId: args.userId, client, caller:"emr" }, { user, res });
      }

      await db.setSystemAuditLog({
        client,
        eventType: "TICKET_STATUS_UPDATE",
        actorId: user.id,
        actorType: "Staff",
        targetId: args.userId,
        action: "UPDATE_TICKET_STATUS",
        details: JSON.stringify({ ticketId: recordId, newStatus, scope }),
        changedBy: "Medical"
      });

      await client.query('COMMIT');
      logger.info(`User ID ${user.id} updated ticket ID ${recordId} to status ${newStatus}`);

      return newStatus;
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error('Error updating ticket status', { code: error.code });
      throwGraphQLError(res).message("Internal server error").status(500).throw();
    } finally {
      client.release();
    }
  },

  _StudentProfile: async (_, {args, recordId}, { user, res }) => {
    let identity = await db.getUserIdentity(patientAccountId(user, args));
    if (identity !== "Student") {
      throwGraphQLError(res)
        .status(400)
        .message("User identity mismatch. Only students can create student profiles.")
        .throw();
      }

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO "profileRecord" (id, profile_type) VALUES ($1, $2)
          ON CONFLICT (id) DO UPDATE SET profile_type = EXCLUDED.profile_type;`,
        [recordId, identity]
      );

      let input = args.input;
      if (user.role === "medical") {
        const existing = await client.query(
          `SELECT "programId", year FROM "student_profile" WHERE "profileId" = $1 FOR UPDATE;`,
          [recordId]
        );
        input = { ...existing.rows[0], ...input };
      }

      const result = await client.query(
        `INSERT INTO "student_profile"
          ("profileId", "programId", year)
         VALUES ($1, $2, $3)
         ON CONFLICT ("profileId") DO UPDATE
           SET "programId" = COALESCE(EXCLUDED."programId", "student_profile"."programId"),
               year = COALESCE(EXCLUDED.year, "student_profile".year)
               RETURNING *;`,
        [recordId, input.programId, input.year]
      );
      logger.debug("Upserted Student Profile:", result.rows[0]);

      await db.setSystemAuditLog({
        client,
        eventType: "PROFILE_UPDATE",
        actorId: user.id,
        ...auditForRecord(user, args),
        action: "UPSERT_STUDENT_PROFILE",
        details: JSON.stringify({ ticketId: recordId, changedFields: Object.keys(args.input || {}) }),
      });

      await client.query('COMMIT');
      return {...result.rows[0], id: recordId, archived_at: null};
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  _EmployeeProfile: async (_, {args, recordId}, { user, res }) => {
    let identity = await db.getUserIdentity(patientAccountId(user, args));
    // Allow override via environment variable for testing or special cases, but default to strict check
    if (identity !== "Employee") {
      throwGraphQLError(res)
        .status(400)
        .message("User identity mismatch. Only employees can create employee profiles.")
        .throw();
      }

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO "profileRecord" (id, profile_type) VALUES ($1, $2)
          ON CONFLICT (id) DO UPDATE SET profile_type = EXCLUDED.profile_type;`,
        [recordId, "Employee"]
      );

      const submitted = args.input;
      let input = submitted;
      if (user.role === "medical") {
        const existing = await client.query(
          `SELECT department, role, position, "employmentCategoryOther", "departmentId", "positionId" FROM "employee_profile" WHERE "profileId" = $1 FOR UPDATE;`,
          [recordId]
        );
        input = { ...existing.rows[0], ...input };
      }

      function catalogId(field) {
        const key = `${field}Id`;
        const id = Object.hasOwn(submitted, field) && !Object.hasOwn(submitted, key) ? null : input[key];
        if (id != null && (!/^[1-9]\d*$/.test(String(id)) || Number(id) > 2147483647)) {
          throwGraphQLError(res).status(400).message(`Invalid ${field} selection.`).throw();
        }
        return id ?? null;
      }
      const departmentId = catalogId("department");
      const positionId = catalogId("position");
      const department = Object.hasOwn(submitted, "departmentId") ? null : input.department?.trim().replace(/\s+/g, " ");
      const position = Object.hasOwn(submitted, "positionId") ? null : input.position?.trim().replace(/\s+/g, " ");
      if ((user.role !== "medical" || Object.hasOwn(submitted, "department") || Object.hasOwn(submitted, "departmentId"))
          && !departmentId && !department) {
        throwGraphQLError(res).status(400).message("Department is required.").throw();
      }
      if ([department, position].some(label => label?.length > 50)) {
        throwGraphQLError(res).status(400).message("Department and position labels must be at most 50 characters.").throw();
      }

      const result = await client.query(
        `INSERT INTO "employee_profile"
         ("profileId", department, role, position, "employmentCategoryOther", "departmentId", "positionId")
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT ("profileId") DO UPDATE
           SET department = EXCLUDED.department,
               role = EXCLUDED.role,
               position = EXCLUDED.position,
               "departmentId" = EXCLUDED."departmentId",
               "positionId" = EXCLUDED."positionId",
               "employmentCategoryOther" = EXCLUDED."employmentCategoryOther"
               RETURNING *;`,
        [
          recordId,
          department,
          roleForStorage(input.role),
          position,
          input.role === "Other" ? input.employmentCategoryOther?.trim() || null : null,
          departmentId,
          positionId,
        ]
      );

      await db.setSystemAuditLog({
        client,
        eventType: "PROFILE_UPDATE",
        actorId: user.id,
        ...auditForRecord(user, args),
        action: "UPSERT_EMPLOYEE_PROFILE",
        details: JSON.stringify({ ticketId: recordId, changedFields: Object.keys(args.input || {}) }),
      });

      await client.query('COMMIT');
      return { ...input, ...result.rows[0], role: input.role, id: recordId, profile_type: "Employee", archived_at: null };
    } catch (error) {
      await client.query('ROLLBACK');
      if (err.code === "23503" && err.message === "Selected employee catalog entry is unavailable") {
        throwGraphQLError(res).status(400).message(err.message).throw();
      }
      throw error;
    } finally {
      client.release();
    }
  },

  _VitalSigns: async (_, { args, recordId }, { user, res }) => {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET CONSTRAINTS ALL DEFERRED');

      const result = await db.queryClient(
        client,
        `WITH inserted AS (
           INSERT INTO "VitalSigns"
             ("height_cm", "weight_kg", "blood_pressure", "heart_rate",
              "temperature", "notes")
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id
         )
         UPDATE "patientUpdateLog"
         SET "vitalSignsId" = inserted.id
         FROM inserted
         WHERE "patientUpdateLog".id = $7
         RETURNING "patientUpdateLog".*, inserted.id AS vitalSignsId;`,
        [
          args.input.height_cm,
          args.input.weight_kg,
          args.input.blood_pressure,
          args.input.heart_rate,
          args.input.temperature,
          args.input.notes,
          recordId
        ]
      );

      await db.setSystemAuditLog({
        client,
        eventType: "VITAL_SIGNS_UPDATE",
        actorId: user.id,
        ...auditForRecord(user, args),
        action: "UPSERT_VITAL_SIGNS",
        details: JSON.stringify({ ticketId: recordId, changedFields: Object.keys(args.input || {}), recordId: result.rows[0].vitalSignsId })
      });

      await client.query('COMMIT');

      return {
        ...(args.input),
        id: result.rows[0].vitalSignsId,
        archived_at: null
      };
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error('Error inserting Vital Signs', { code: error.code });
      throwGraphQLError(res)
        .status(400)
        .message(`Failed to save edits: Vital signs: ${error.message}`)
        .throw();
    } finally {
      client.release();
    }
  },

  _DentalRecord: async (_, { args, recordId }, { user, res }) => {
    const client = await db.connect();
    let dentalRecordId;
    let toothPlacementsResult = { rows: [] };
    let oralFindingsResult = [];

    try {
      await client.query('BEGIN');

      const dentalRecordResult = await db.queryClient(
        client,
        `WITH inserted AS (
           INSERT INTO "DentalRecord" ("notes")
           VALUES ($1)
           RETURNING id
         )
         UPDATE "patientUpdateLog"
         SET "dentalRecordId" = inserted.id
         FROM inserted
         WHERE "patientUpdateLog".id = $2
         RETURNING "patientUpdateLog".*, inserted.id AS dentalRecordId;`,
        [args.input.notes, recordId]
      );

      dentalRecordId = dentalRecordResult.rows[0].dentalRecordId;

      // Tooth Placements
      if (args.input.ToothPlacements?.length) {
        const values = [];
        const params = [];
        args.input.ToothPlacements.forEach((tooth, i) => {
          const baseIndex = i * 3;
          values.push(`($${baseIndex + 1}, $${baseIndex + 2}, $${baseIndex + 3})`);
          params.push(dentalRecordId, tooth.toothIndex, tooth.legend);
        });

        const query = `
          INSERT INTO "ToothPlacement" ("dentalRecordId", "toothIndex", "legend")
          VALUES ${values.join(", ")}
          RETURNING *;
        `;
        toothPlacementsResult = await db.queryControlledClient(client, query, params);

      }

      // Oral Findings
      for (const finding of args.input.oralFindings || []) {
        const resultFinder = await db.queryControlledClient(
          client,
          `INSERT INTO "oralFindingRecord"
            ("dentalRecordId", "oralFindingId", "status", "notes")
           VALUES ($1, $2, $3, $4)
           RETURNING *;`,
          [
            dentalRecordId,
            finding.oralFindingId,
            finding.status,
            finding.notes || null
          ]
        );
        oralFindingsResult.push(resultFinder.rows[0]);
      }

      await db.setSystemAuditLog({
        client,
        eventType: "DENTAL_RECORD_UPDATE",
        actorId: user.id,
        ...auditForRecord(user, args),
        action: "UPSERT_DENTAL_RECORD",
        details: JSON.stringify({ ticketId: recordId, changedSections: ['notes', 'toothPlacements', 'oralFindings'], toothPlacementCount: args.input.ToothPlacements?.length || 0, oralFindingCount: args.input.oralFindings?.length || 0 })
      });

      await client.query('COMMIT');
      return {
        ...args.input,
        id: dentalRecordId,
        archived_at: null,
        toothPlacements: toothPlacementsResult.rows,
        oralFindings: oralFindingsResult
      };
    } catch (err) {
      await client.query('ROLLBACK');

      logger.error("Error inserting Dental Record", { code: err.code });
      if (err.code === '23503') { // foreign key violation
        throwGraphQLError(res)
          .status(400)
          .message(`You've provided an invalid oralFindingId. check again.`)
          .throw();
      }

      throwGraphQLError(res)
        .status(400)
        .message(`Failed to insert DentalRecord: ${err.message}`)
        .throw();
    } finally {
      client.release();
    }
  },

  _DentalHistory: async (_, {args, recordId}, { user, res }) => {
    const result = user.role === "medical"
      ? await updateExistingFields("DentalHistory", ["seenByDentist", "lastDentalCleaning", "purpose", "lastVisitDate"], recordId, args.input, res)
      : await db.query(
      `INSERT INTO "DentalHistory" 
        ("id","seenByDentist", "lastDentalCleaning", "purpose", "lastVisitDate")
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE
         SET "seenByDentist" = EXCLUDED."seenByDentist",
             "lastDentalCleaning" = EXCLUDED."lastDentalCleaning",
             "purpose" = EXCLUDED."purpose",
             "lastVisitDate" = EXCLUDED."lastVisitDate"
             RETURNING *;`,
      [
        recordId,
        args.input.seenByDentist,
        args.input.lastDentalCleaning,
        args.input.purpose,
        args.input.lastVisitDate
      ]
    );  

    await db.setSystemAuditLog({
      eventType: "DENTAL_HISTORY_UPDATE",
      actorId: user.id,
      ...auditForRecord(user, args),
      action: "UPSERT_DENTAL_HISTORY",
      details: JSON.stringify({ ticketId: recordId, changedFields: Object.keys(args.input || {}) })
    });

    logger.debug("Upserted Dental History:", result.rows[0]);
    return {...result.rows[0], id: recordId, archived_at: null};
  },

  _ObgynHistory: async (_, {args, recordId}, { user, res }) => {
    const result = user.role === "medical"
      ? await updateExistingFields("ObGynHistory", ["lastMenstrualPeriod", "hasDysmenorrhea", "notes"], recordId, args.input, res)
      : await db.query(
      `INSERT INTO "ObGynHistory" 
        ("id", "lastMenstrualPeriod", "hasDysmenorrhea", "notes")
        VALUES ($1, $2, $3, $4) 
        ON CONFLICT (id) DO UPDATE
          SET "lastMenstrualPeriod" = EXCLUDED."lastMenstrualPeriod",
              "hasDysmenorrhea" = EXCLUDED."hasDysmenorrhea",
              "notes" = EXCLUDED."notes"
              RETURNING *;`,
        [
          recordId,
          args.input.lastMenstrualPeriod,
          args.input.hasDysmenorrhea,
          args.input.notes
        ]
      );

    await db.setSystemAuditLog({
      eventType: "OBGYN_HISTORY_UPDATE",
      actorId: user.id,
      ...auditForRecord(user, args),
      action: "UPSERT_OBGYN_HISTORY",
      details: JSON.stringify({ ticketId: recordId, changedFields: Object.keys(args.input || {}) })
    });

    logger.debug("Upserted ObGynHistory:", result.rows[0]);
    return {...result.rows[0], id: recordId, archived_at: null};
  },

  _Lifestyle: async (_, {args, recordId}, { user, res }) => {
    const result = user.role === "medical"
      ? await updateExistingFields("Lifestyle", ["smoker", "numberOfCigarettesPerDay", "yearsSmoked", "alcoholConsumer", "frequencyOfAlcoholConsumption", "vapeUser", "vapeType", "vapeFrequency", "yearsVaping"], recordId, args.input, res)
      : await db.query(
      `INSERT INTO "Lifestyle" 
        ("id", "smoker", "numberOfCigarettesPerDay", "yearsSmoked", 
        "alcoholConsumer", "frequencyOfAlcoholConsumption", 
        "vapeUser", "vapeType", "vapeFrequency", "yearsVaping")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (id) DO UPDATE
         SET "smoker" = EXCLUDED."smoker",
             "numberOfCigarettesPerDay" = EXCLUDED."numberOfCigarettesPerDay",
             "yearsSmoked" = EXCLUDED."yearsSmoked",
             "alcoholConsumer" = EXCLUDED."alcoholConsumer",
             "frequencyOfAlcoholConsumption" = EXCLUDED."frequencyOfAlcoholConsumption",
             "vapeUser" = EXCLUDED."vapeUser",
             "vapeType" = EXCLUDED."vapeType",
             "vapeFrequency" = EXCLUDED."vapeFrequency",
             "yearsVaping" = EXCLUDED."yearsVaping"
             RETURNING *;`,
      [
        recordId,
        args.input.smoker,
        args.input.numberOfCigarettesPerDay,
        args.input.yearsSmoked,
        args.input.alcoholConsumer,
        args.input.frequencyOfAlcoholConsumption,
        args.input.vapeUser,
        args.input.vapeType,
        args.input.vapeFrequency,
        args.input.yearsVaping,
      ]
    );

    await db.setSystemAuditLog({
      eventType: "LIFESTYLE_UPDATE",
      actorId: user.id,
      ...auditForRecord(user, args),
      action: "UPSERT_LIFESTYLE",
      details: JSON.stringify({ ticketId: recordId, changedFields: Object.keys(args.input || {}) })
    });

    return {...result.rows[0], id: recordId, archived_at: null};
  },

  _DentalPhotoRecord: async (_, {args, recordId}, { user, res }) => {
    // check existing
    const existing = await db.query(
      `SELECT "id", "upperTeeth", "lowerTeeth" FROM "DentalPhotoRecord" WHERE "id" = $1;`,
      [recordId]
      );

    const photos = existing.rows[0];
    if ((!args.input.upperTeeth && !photos?.upperTeeth) || (!args.input.lowerTeeth && !photos?.lowerTeeth)) {
      throwGraphQLError(res).message("Both upper and lower teeth photos are required.").status(400).throw();
    }
    const upperUUID = args.input.upperTeeth ? await promoteFile(user.id, args.input.upperTeeth, "dentalPhoto") : null;
    const lowerUUID = args.input.lowerTeeth ? await promoteFile(user.id, args.input.lowerTeeth, "dentalPhoto") : null;
    if (upperUUID && photos?.upperTeeth) await deleteFile("dentalPhoto", photos.upperTeeth);
    if (lowerUUID && photos?.lowerTeeth) await deleteFile("dentalPhoto", photos.lowerTeeth);

    // insert
    const result = await db.query(
      `INSERT INTO "DentalPhotoRecord" ("id", "upperTeeth", "lowerTeeth")
        VALUES ($1, $2, $3)
        ON CONFLICT (id) DO UPDATE
          SET "upperTeeth" = COALESCE(EXCLUDED."upperTeeth", "DentalPhotoRecord"."upperTeeth"),
              "lowerTeeth" = COALESCE(EXCLUDED."lowerTeeth", "DentalPhotoRecord"."lowerTeeth")
        RETURNING *;
`,
      [
        recordId,
        upperUUID,
        lowerUUID
        ]
      );
    
    await db.setSystemAuditLog({
      eventType: "DENTAL_PHOTO_UPDATE",
      actorId: user.id,
      ...auditForRecord(user, args),
      action: "UPSERT_DENTAL_PHOTO",
      details: JSON.stringify({ ticketId: recordId, upperTeeth: upperUUID, lowerTeeth: lowerUUID })
    });

    const record = result.rows[0];
    return {...record, id: recordId, isValid: result.rows[0].isValid, archived_at: null};
  },

  _OralApplianceProfile: async (_, {args, recordId}, { user, res }) => {
    const profile = await anchor.OralAppliance(recordId, args.input.notes, {
      otherDescription: args.input.otherDescription,
      otherArch: args.input.otherArch,
    });
    await remove.OralApplianceRecord(recordId);

    if (args.input.appliances.length === 0) {
      await remove.OralApplianceRecord(recordId);
      return {
        id: recordId,
        appliances: [],
        ...decodeOralApplianceNotes(profile?.notes),
        archived_at: null
        };
      }
    const inserted = [];
    for (const appliance of args.input.appliances) {
      try {
        const result = await db.queryControlled(
          `INSERT INTO "OralApplianceRecord"
            ("applianceId", "tagId", "status", "dateIssued", "arch")
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *;`,
          [
            recordId,
            appliance.tagId,
            appliance.status,
            appliance.dateIssued,
            appliance.arch
            ]
          );

        inserted.push(result.rows[0]);
      } catch (err) {
        if (err.code === '23503') { // foreign key violation
          throwGraphQLError(res)
            .status(400)
            .message(`Invalid tagId: ${appliance.tagId}`)
            .throw();
          }
        else throw err;
      }
    }

    await db.setSystemAuditLog({
      eventType: "ORAL_APPLIANCE_UPDATE",
      actorId: user.id,
      ...auditForRecord(user, args),
      action: "UPSERT_ORAL_APPLIANCE",
      details: JSON.stringify({ ticketId: recordId, changedFields: Object.keys(args.input || {}), itemCount: args.input.appliances?.length || 0 })
    });

    logger.warn("Inserted Oral Appliances:", inserted);
    return {
      id: recordId,
      appliances: inserted,
      ...decodeOralApplianceNotes(profile?.notes),
      archived_at: null
    };
  },

  _EmergencyContact: async (_, {args, recordId}, { user, res }) => {
    const firstNumber = await upsertEmergencyNumber(args.input.firstContact);
    const secondNumber = await upsertEmergencyNumber(args.input.secondContact);

    // Link them
    const result = await db.query(
      `INSERT INTO "EmergencyContact"
        ("id", "firstNumber", "secondNumber")
       VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE
         SET "firstNumber" = EXCLUDED."firstNumber",
             "secondNumber" = EXCLUDED."secondNumber"
       RETURNING *;`,
      [recordId, firstNumber.id, secondNumber.id]
    );
    logger.debug("Upserted Emergency Contact:", result.rows[0]);

    await db.setSystemAuditLog({
      eventType: "EMERGENCY_CONTACT_UPDATE",
      actorId: user.id,
      ...auditForRecord(user, args),
      action: "UPSERT_EMERGENCY_CONTACT",
      details: JSON.stringify({ ticketId: recordId, changedFields: ['firstContact', 'secondContact'] })
    });

    return {
      id: recordId,
      firstContact: firstNumber,
      secondContact: secondNumber,
      archived_at: null
    };
  },

  _VisualAcuityProfile: async (_, { args, recordId }, { user, res }) => {
    const acuity = args.input.acuity;
    if (acuity) {
      const validGrade = value => {
        if (typeof value !== 'string' && typeof value !== 'number') return false;
        const s = String(value).trim();
        if (s === '' || s === 'N/A') return true;
        if (s.length > 32) return false;
        if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return Math.abs(Number(s)) <= 9999;
        const ratio = /^(\d+)\/(\d+)$/.exec(s);
        return !!ratio && Number(ratio[1]) > 0 && Number(ratio[1]) <= 9999 && Number(ratio[2]) > 0 && Number(ratio[2]) <= 9999;
      };
      let valid = validGrade(acuity.left_eye) && validGrade(acuity.right_eye);
      const storedNotes = acuity.notes ?? args.input.notes;
      if (typeof storedNotes === 'string' && storedNotes.startsWith('VA_META::')) {
        try {
          const meta = JSON.parse(storedNotes.slice('VA_META::'.length));
          for (const kind of ['eyeglasses', 'contactLenses']) {
            for (const eye of ['od', 'os']) {
              const value = meta?.grades?.[kind]?.[eye];
              if (value != null && !validGrade(value)) valid = false;
            }
          }
        } catch { valid = false; }
      }
      if (!valid) throwGraphQLError(res).status(400).message('Invalid visual acuity grade. Use a number from -9999 to 9999 or a ratio with parts from 1 to 9999.').throw();
    }
    // Anchor and cleanup existing records
    await anchor.VisualAcuity(recordId);
    await remove.VisualAcuityRecord(recordId);

    // If no acuity input provided, return with acuity = null
    if (!args.input.acuity) {
      return {
        id: recordId,
        acuity: null,
        archived_at: null
      };
    }

    try {
      // Upsert the visual acuity record
      const result = await db.queryControlled(
        `INSERT INTO "VisualAcuityRecord" 
          ("id", "acuityId", "recorded_at", "left_eye", "right_eye", "notes")
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO UPDATE
           SET "acuityId"   = EXCLUDED."acuityId",
               "recorded_at"= EXCLUDED."recorded_at",
               "left_eye"   = EXCLUDED."left_eye",
               "right_eye"  = EXCLUDED."right_eye",
               "notes"      = EXCLUDED."notes"
         RETURNING *;`,
        [
          recordId,
          args.input.acuity.acuityId,
          args.input.acuity.recorded_at,
          args.input.acuity.left_eye,
          args.input.acuity.right_eye,
          args.input.acuity.notes ?? args.input.notes ?? null
        ]
      );

      const acuityRecord = result.rows[0];

      await db.setSystemAuditLog({
        eventType: "VISUAL_ACUITY_UPDATE",
        actorId: user.id,
        ...auditForRecord(user, args),
        action: "UPSERT_VISUAL_ACUITY",
        details: JSON.stringify({ ticketId: recordId, changedFields: Object.keys(args.input || {}) })
      });

      // Return the proper shape expected by GraphQL
      return {
        id: recordId,
        archived_at: null,
        acuity: acuityRecord
      };
    } catch (err) {
      if (err.code === '23503' && err.constraint === 'VisualAcuityRecord_acuityId_fkey') {
        throwGraphQLError(res)
          .status(400)
          .message(`Invalid acuityId: ${args.input.acuity.acuityId}`)
          .throw();
      } else {
        throw err;
      }
    }
  },

  _MedicalHistory: async (_, {args, recordId}, { user, res, client }) => {
    const execute = client ? db.queryControlledClient.bind(null, client) : db.queryControlled;
    const { conditions, noSelfConditions, noFamilyConditions } = args.input;
    if (conditions.some(condition => condition.relationship ? noFamilyConditions : noSelfConditions)) {
      throwGraphQLError(res).status(400).message('N/A cannot be combined with conditions in the same history.').throw();
    }
    await anchor.MedicalHistory(recordId, undefined, client);
    const history = await execute(
      `UPDATE "MedicalHistory"
       SET "noSelfConditions" = CASE WHEN $2 THEN NULL WHEN $3 THEN TRUE WHEN $4 THEN NULL ELSE "noSelfConditions" END,
           "noFamilyConditions" = CASE WHEN $5 THEN NULL WHEN $6 THEN TRUE WHEN $7 THEN NULL ELSE "noFamilyConditions" END
       WHERE id = $1 RETURNING "noSelfConditions", "noFamilyConditions"`,
      [recordId, conditions.some(condition => !condition.relationship), noSelfConditions === true, noSelfConditions === false,
        conditions.some(condition => !!condition.relationship), noFamilyConditions === true, noFamilyConditions === false],
    );
    await remove.MedicalCondition(recordId, client);

    const inserted = [];
    for (const condition of args.input.conditions) {
      try {
        const result = await execute(
          `INSERT INTO "MedicalCondition"
            ("medicalHistoryId", "conditionId", "relationship", "description", "diagnosedDate")
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *;`,
          [
            recordId,
            condition.conditionId,
            condition.relationship || null,
            condition.description || null,
            condition.diagnosedDate || null
            ]
          );

        inserted.push(result.rows[0]);
      } catch (err) {
        throw err;
      }
    }

    return {
      id: recordId,
      conditions: inserted,
      ...history.rows[0],
      archived_at: null
    };
  },

  _HospitalizationProfile: async (_, {args, recordId}, { user, res, client }) => {
    const execute = client ? db.queryControlledClient.bind(null, client) : db.queryControlled;

    await anchor.Hospitalization(recordId, undefined, client);
    await remove.HospitalizationRecord(recordId, client);

    if (args.input.hospitalizations.length === 0) {
      return {
        id: recordId,
        hospitalizations: [],
        archived_at: null
        };
      }

    const inserted = [];
    const hospitalizationInputs = args.input.hospitalizations.map((hospitalization, index) => ({
      ...hospitalization,
      notes: hospitalization.notes ?? (index === 0 ? args.input.notes ?? null : null),
    }));
    for (const hospitalization of hospitalizationInputs) {
      try {
        const result = await execute(
          `INSERT INTO "HospitalizationRecord"
            ("hospitalizationId", "conditionId", "admissionDate", "dischargeDate", "notes")
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *;`,
          [
            recordId,
            hospitalization.conditionId,
            hospitalization.admissionDate ?? null,
            hospitalization.dischargeDate || null,
            hospitalization.notes || null
            ]
          );

        inserted.push(result.rows[0]);
      } catch (err) {
        throw err;
      }
    }

    return {
      id: recordId,
      hospitalizations: inserted,
      archived_at: null
    };
  },

  _OperationProfile: async (_, {args, recordId}, { user, res, client }) => {
    const execute = client ? db.queryControlledClient.bind(null, client) : db.queryControlled;

    if (args.input.operations.some(({ operationDate }) => operationDate != null && !isValidRecordDate(operationDate))) {
      throwGraphQLError(res).status(400).message('Enter a valid operation date.').throw();
    }

    await anchor.Operation(recordId, undefined, client);
    await remove.OperationRecord(recordId, client);

    if (args.input.operations.length === 0) {
      return {
        id: recordId,
        operations: [],
        archived_at: null
        };
      }
    const inserted = [];
    const operationInputs = args.input.operations.map((operation, index) => ({
      ...operation,
      notes: operation.notes ?? (index === 0 ? args.input.notes ?? null : null),
    }));
    for (const operation of operationInputs) {
      try {
        const result = await execute(
          `INSERT INTO "OperationRecord"
            ("operationId", "procedureId", "operationDate", "notes")
           VALUES ($1, $2, $3, $4)
           RETURNING *;`,
          [
            recordId,
            operation.procedureId,
            operation.operationDate ?? null,
            operation.notes || null
            ]
          );

        inserted.push(result.rows[0]);
      } catch (err) {
        throw err;
      }
    }
    return {
      id: recordId,
      operations: inserted,
      archived_at: null
    };
  },

  _ImmunizationProfile: async (_, {args, recordId}, { user, res, client }) => {
    const execute = client ? db.queryControlledClient.bind(null, client) : db.queryControlled;
    await anchor.Immunization(recordId, undefined, client);
    await remove.ImmunizationRecord(recordId, client);

    const inserted = [];
    for (const immunization of args.input.immunizations) {
      try {
        const result = await execute(
          `INSERT INTO "ImmunizationRecord"
            ("immunizationId", "vaccineTypeId", "immunizationDate", "doseNumber")
           VALUES ($1, $2, $3, $4)
           RETURNING *;`,
          [
            recordId,
            immunization.vaccineTypeId,
            immunization.immunizationDate,
            immunization.doseNumber
            ]
          );

        inserted.push(result.rows[0]);
      } catch (err) {
        throw err;
      }
    }
    return {
      id: recordId,
      immunizations: inserted,
      archived_at: null
    };
  },

  _DentalProcedureProfile: async (_, {args, recordId}, { user, res, client }) => {
    const execute = client ? db.queryControlledClient.bind(null, client) : db.queryControlled;

    for (const procedure of args.input.procedures) {
      const { procedureDate, procedureMonth } = procedure;
      if (procedureMonth != null && (procedureDate != null || !/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(procedureMonth))) {
        throwGraphQLError(res).status(400).message('Enter a full date or a valid month and year for each selected dental procedure.').throw();
      }
      if (procedureDate != null && !isValidRecordDate(procedureDate)) {
        throwGraphQLError(res).status(400).message('Enter a valid date for each selected dental procedure.').throw();
      }
    }
    await anchor.DentalProcedure(recordId, undefined, client);
    await remove.DentalProcedureRecord(recordId, client);

    if (args.input.procedures.length === 0) {
      return {
        id: recordId,
        procedures: [],
        archived_at: null
        };
      }

    const inserted = [];
    for (const procedure of args.input.procedures) {
      try {
        const result = await execute(
          `INSERT INTO "DentalProcedureRecord"
            ("dentalProcedureId", "procedureTypeId", "procedureDate", "procedureMonth")
           VALUES ($1, $2, $3, $4)
           RETURNING *;`,
          [
            recordId,
            procedure.procedureTypeId,
            procedure.procedureDate ?? null,
            procedure.procedureMonth ?? null
            ]
          );

        inserted.push(result.rows[0]);
      } catch (err) {
        if (err.code === '23503') { // foreign key violation
          throwGraphQLError(res)
            .status(400)
            .message(`Invalid procedureTypeId: ${procedure.procedureTypeId}`)
            .throw();
            }
        else throw err;
      }
    }
    return {
      id: recordId,
      procedures: inserted,
      archived_at: null
    };
  },

  _AllergyProfile: async (_, {args, recordId}, { user, res, client }) => {
    const execute = client ? db.queryControlledClient.bind(null, client) : db.queryControlled;

    if (args.input.allergies.some(item => typeof item.status !== 'string' || !item.status.trim() || !['Mild', 'Moderate', 'Severe'].includes(item.severity))) {
      throwGraphQLError(res).status(400).message('Select Mild, Moderate, or Severe severity and a status for each allergy.').throw();
    }

    await anchor.Allergy(recordId, undefined, client);
    await remove.AllergyRecord(recordId, client);

    if (args.input.allergies.length === 0) {
      return {
        id: recordId,
        allergies: [],
        archived_at: null
        };
      }
    const inserted = [];
    const allergyInputs = args.input.allergies.map((allergy, index) => ({
      ...allergy,
      notes: allergy.notes ?? (index === 0 ? args.input.notes ?? null : null),
    }));
    for (const allergy of allergyInputs) {
      try {
        const result = await execute(
          `INSERT INTO "AllergyRecord"
            ("allergyId", "allergenCatalogId", "status", "severity", "notes", "date_identified")
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING *;`,
          [
            recordId,
            allergy.allergenCatalogId,
            allergy.status,
            allergy.severity,
            allergy.notes || null,
            allergy.date_identified || null
            ]
          );

        inserted.push(result.rows[0]);
      } catch (err) {
        if (err.code === '23503') { // foreign key violation
          throwGraphQLError(res)
            .status(400)
            .message(`Invalid allergenCatalogId: ${allergy.allergenCatalogId}`)
            .throw();
        }
        else { throw err; }
      }
    }

    return {
      id: recordId,
      allergies: inserted,
      archived_at: null
    };
  },

  _MedicationProfile: async (_, {args, recordId}, { user, res, client }) => {
    const execute = client ? db.queryControlledClient.bind(null, client) : db.queryControlled;

    await anchor.MaintenanceMedication(recordId, args.input.notes, client);
    await remove.MedicationRecord(recordId, client);

    if (args.input.medications.length === 0) {
      return {
        id: recordId,
        medications: [],
        archived_at: null
        };
      }
    const inserted = [];

    for (const medication of args.input.medications) {
      try {
        const result = await execute(
          `INSERT INTO "MedicationRecord"
            ("medicationId", "medicineId", "description")
           VALUES ($1, $2, $3)
           RETURNING *;`,
          [
            recordId,
            medication.medicineId,
            medication.description || null
            ]
          );

        inserted.push(result.rows[0]);
      } catch (err) {
        if (err.code === '23503') { // foreign key violation
          throwGraphQLError(res)
            .status(400)
            .message(`Invalid medicineId: ${medication.medicineId}`)
            .throw();
        }
        else { throw err; }
      }
    }
    return {
      id: recordId,
      medications: inserted,
      archived_at: null
    };
  },

  _DomainCatalog: async (_, { domain, names }, { user, res, patientAudit }) => {
    if (!user) {
      throwGraphQLError(res).status(403).message("Forbidden").throw();
    }

    // Keep the submitted spelling for new patient terms.
    const normalizedNamesByKey = new Map();
    (names || []).map(n => patientAudit ? n?.trim() : normalizeName(n)).filter(Boolean).forEach(name => {
      const key = String(name).trim().replace(/\s+/g, ' ').toLowerCase();
      if (!normalizedNamesByKey.has(key)) normalizedNamesByKey.set(key, name);
    });
    const normalizedNames = [...normalizedNamesByKey.values()];
    if (!normalizedNames.length) {
      throwGraphQLError(res).status(400).message("No catalog names provided").throw();
    }

    // Existing unique indexes cover case but not repeated internal whitespace.
    // A transaction-scoped lock on each normalized domain/name lets us reuse an
    // existing row or insert once without changing the database schema.
    const codes = generateDomainCodes(normalizedNames, domain) || [];
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const keys = normalizedNames.map(name => `${domain}:${String(name).trim().replace(/\s+/g, ' ').toLowerCase()}`);
      for (const key of [...new Set(keys)].sort()) {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`domain-catalog:${key}`]);
      }

      const rows = [];
      let changed = 0;
      for (let i = 0; i < normalizedNames.length; i += 1) {
        const name = normalizedNames[i];
        const key = String(name).trim().replace(/\s+/g, ' ').toLowerCase();
        const existing = await client.query(`
          SELECT * FROM "DomainTypeCatalog"
          WHERE domain = $1
            AND LOWER(REGEXP_REPLACE(BTRIM(name), '\\s+', ' ', 'g')) = $2
          ORDER BY id ASC LIMIT 1;
        `, [domain, key]);
        if (existing.rows[0]) {
          if (existing.rows[0].archived) throwGraphQLError(res).status(409).message("This entry is archived.").throw();
          if (patientAudit || existing.rows[0].isValid === true) { rows.push(existing.rows[0]); continue; }
          const reactivated = await client.query(`
            UPDATE "DomainTypeCatalog" SET "isValid" = true
            WHERE id = $1 RETURNING *;
          `, [existing.rows[0].id]);
          if (existing.rows[0].isValid === false) changed += 1;
          rows.push(reactivated.rows[0] || existing.rows[0]);
          continue;
        }
        const inserted = await client.query(`
          INSERT INTO "DomainTypeCatalog" (domain, name, "isValid", created_by, code)
          VALUES ($1, $2, $5, $3, $4) RETURNING *;
        `, [domain, name, user.id, codes[i] ?? null, !patientAudit]);
        changed += 1;
        rows.push(inserted.rows[0]);
      }
      if (patientAudit && changed) {
        await recordPatientAction(user.id, 'RECORD_REQUEST', 'UPDATE_CLINICAL_CATALOG', { count: changed }, client);
      }
      await client.query('COMMIT');

      return rows;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },

  _AllergenCatalogs: async (_, { allergens }, { user, res, patientAudit }) => {
    if (!user) {
      throwGraphQLError(res).status(403).message("Forbidden").throw();
    }

    if (!allergens || allergens.length === 0) {
      throwGraphQLError(res).status(400).message("No allergens provided").throw();
    }

    // Serialize writes by normalized allergen name. The existing schema only
    // has a case-sensitive (allergen, type) unique index, so this transaction
    // lock also prevents case/spacing and cross-type duplicates without a DDL
    // change. Reuse an existing row where possible, preserving its type.
    const uniqueAllergens = [...new Map(allergens.map(entry => {
      const allergen = patientAudit ? entry?.allergen?.trim() : normalizeName(entry?.allergen);
      const key = String(allergen || '').trim().replace(/\s+/g, ' ').toLowerCase();
      return [key, { allergen, type: entry?.type, key }];
    }).filter(([key, entry]) => key && entry.allergen)).values()];
    if (!uniqueAllergens.length) {
      throwGraphQLError(res).status(400).message("No valid allergens provided").throw();
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      for (const key of [...new Set(uniqueAllergens.map(entry => entry.key))].sort()) {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`allergen:${key}`]);
      }

      const rows = [];
      let changed = 0;
      for (const entry of uniqueAllergens) {
        const existing = await client.query(`
          SELECT * FROM "AllergenCatalog"
          WHERE LOWER(REGEXP_REPLACE(BTRIM(allergen), '\\s+', ' ', 'g')) = $1
          ORDER BY (type::text = $2) DESC, id ASC
          LIMIT 1;
        `, [entry.key, entry.type]);
        if (existing.rows[0]) {
          if (existing.rows[0].archived) throwGraphQLError(res).status(409).message("This entry is archived.").throw();
          if (patientAudit || existing.rows[0].isValid === true) { rows.push(existing.rows[0]); continue; }
          const reactivated = await client.query(`
            UPDATE "AllergenCatalog" SET "isValid" = true
            WHERE id = $1 RETURNING *;
          `, [existing.rows[0].id]);
          if (existing.rows[0].isValid === false) changed += 1;
          rows.push(reactivated.rows[0] || existing.rows[0]);
          continue;
        }

        const inserted = await client.query(`
          INSERT INTO "AllergenCatalog" (allergen, type, created_by)
          VALUES ($1, $2, $3) RETURNING *;
        `, [entry.allergen, entry.type, user.id]);
        changed += 1;
        rows.push(inserted.rows[0]);
      }
      if (patientAudit && changed) {
        await recordPatientAction(user.id, 'RECORD_REQUEST', 'UPDATE_ALLERGEN_CATALOG', { count: changed }, client);
      }
      await client.query('COMMIT');

      return rows;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },

  _OralApplianceCatalogs: async (_, { appliances }, { user, res, patientAudit }) => {
    if (!user) {
      throwGraphQLError(res).status(403).message("Forbidden").throw();
    }

    if (!appliances || appliances.length === 0) {
      throwGraphQLError(res).status(400).message("No oral appliances provided").throw();
    }

    // Build VALUES placeholders dynamically
    const values = appliances
      .map((_, i) => `($${i * 3 + 1}, $${i * 3 + 2}, $${i * 3 + 3})`)
      .join(", ");

    // Flatten params [name, archable, description, ...]
    const params = appliances.flatMap(a => [a.name, a.archable, a.description]);

    const query = `
      INSERT INTO "oralApplianceCatalog" (name, archable, description)
      VALUES ${values}
      ON CONFLICT (name) DO NOTHING
      RETURNING *;
    `;

    if (patientAudit) {
      return withPatientAudit(user.id, 'RECORD_REQUEST', 'UPDATE_ORAL_APPLIANCE_CATALOG', async (client) => {
        const result = await db.queryControlledClient(client, query, params);
        return { result: result.rows, details: result.rows.length ? { count: result.rows.length } : null };
      });
    }
    const result = await db.queryControlled(query, params);

    return result.rows;
  },

  _UpdateDomainCatalogs: async (_, { catalogs }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).status(403).message("Forbidden").throw();
    }

    if (!catalogs || catalogs.length === 0) {
      throwGraphQLError(res).status(400).message("No catalogs provided").throw();
    }

    // Build VALUES placeholders dynamically
    const values = catalogs
      .map((_, i) =>
        `($${i * 6 + 1}, $${i * 6 + 2}, $${i * 6 + 3}, $${i * 6 + 4}, $${i * 6 + 5}, $${i * 6 + 6})`
      )
      .join(", ");

    // Flatten params: [id, domain, name, code, description, isValid, ...]
    const params = catalogs.flatMap(c => [
      c.id,
      c.domain ?? null,
      c.name ?? null,
      c.code ?? null,
      c.description ?? null,
      c.isValid ?? null
    ]);

    const query = `
      UPDATE "DomainTypeCatalog" AS d
      SET domain      = COALESCE(v.domain, d.domain),
          name        = COALESCE(v.name, d.name),
          code        = COALESCE(v.code, d.code),
          description = COALESCE(v.description, d.description),
          isValid     = COALESCE(v.isValid, d.isValid)
      FROM (VALUES ${values}) AS v(id, domain, name, code, description, isValid)
      WHERE d.id = v.id
      RETURNING d.*;
    `;

    const result = await db.query(query, params);

    if (result.rows.length === 0) {
      throwGraphQLError(res)
        .status(404)
        .message(`No matching domain catalogs found.`)
        .throw();
    }

    return result.rows;
  }, // update catalog

  _UpdateAllergenCatalog: async (_, { allergens }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).status(403).message("Forbidden").throw();
    }

    if (!allergens || allergens.length === 0) {
      throwGraphQLError(res).status(400).message("No allergens provided").throw();
    }

    // Build VALUES placeholders dynamically
    const values = allergens
      .map((_, i) =>
        `($${i * 4 + 1}, $${i * 4 + 2}, $${i * 4 + 3}, $${i * 4 + 4})`
      )
      .join(", ");

    // Flatten params: [id, allergen, type, isValid, ...]
    const params = allergens.flatMap(a => [
      a.id,
      a.allergen ?? null,
      a.type ?? null,
      a.isValid ?? null
    ]);

    const query = `
      UPDATE "AllergenCatalog" AS ac
      SET allergen = COALESCE(v.allergen, ac.allergen),
          type     = COALESCE(v.type, ac.type),
          isValid  = COALESCE(v.isValid, ac.isValid)
      FROM (VALUES ${values}) AS v(id, allergen, type, isValid)
      WHERE ac.id = v.id
      RETURNING ac.*;
    `;

    const result = await db.query(query, params);

    if (result.rows.length === 0) {
      throwGraphQLError(res)
        .status(404)
        .message(`No matching allergen catalogs found.`)
        .throw();
    }

    return result.rows;
  },

  _UpdateOralApplianceCatalog: async (_, { appliances }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).status(403).message("Forbidden").throw();
    }

    if (!appliances || appliances.length === 0) {
      throwGraphQLError(res).status(400).message("No oral appliances provided").throw();
    }

    // Build VALUES placeholders dynamically
    const values = appliances
      .map((_, i) =>
        `($${i * 5 + 1}, $${i * 5 + 2}, $${i * 5 + 3}, $${i * 5 + 4}, $${i * 5 + 5})`
      )
      .join(", ");

    // Flatten params: [id, name, description, archable, isActive, ...]
    const params = appliances.flatMap(a => [
      a.id,
      a.name === undefined ? null : a.name,
      a.description === undefined ? null : a.description,
      a.archable === undefined ? null : a.archable,
      a.isActive === undefined ? null : a.isActive
    ]);

    const query = `
      UPDATE "oralApplianceCatalog" AS oac
      SET name        = COALESCE(v.name, oac.name),
          description = COALESCE(v.description, oac.description),
          archable    = COALESCE(v.archable, oac.archable),
          "isActive"  = COALESCE(v.isActive, oac."isActive")
      FROM (VALUES ${values}) AS v(id, name, description, archable, isActive)
      WHERE oac.id = v.id
      RETURNING oac.*;
    `;

    const result = await db.query(query, params);

    if (result.rows.length === 0) {
      throwGraphQLError(res)
        .status(404)
        .message(`No matching oral appliance catalogs found.`)
        .throw();
    }

    return result.rows;
  },

};

module.exports =  Mutation;
