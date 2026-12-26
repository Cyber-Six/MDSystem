const { patientActivity } = require('./patient-activity');
const db  = require("../../../config/query.js");

const { throwGraphQLError } = require("../../../utils/graphql-helper.js");
const { decodeOralApplianceNotes, employeeCategoryFromRole } = require("../custom-choice-storage.js");
const path = require("path");
const dotenv = require("dotenv");
const { log } = require("console");
dotenv.config({ path: path.resolve(__dirname, "../../../../.env") });

const UPDATE_TICKET_EXPIRY_SEC = parseInt(process.env.UPDATE_TICKET_EXPIRY_SEC, 10) || 604800; // default 7 days
const DEFAULT_DATE_STRING = '1970-01-01T00:00:00Z';

const ACTIVE_UPDATE_STATUSES = ['InProgress', 'Pending', 'Revision', 'RevisionSubmitted'];

async function listActiveUpdateTickets(userId, executor = db, isValidated) {
  const cutoff = new Date(Date.now() - UPDATE_TICKET_EXPIRY_SEC * 1000);
  const result = await executor.query(
    `SELECT id, "patientId", status, scope, notes, "dentalRecordId", "vitalSignsId", created_at
     FROM "patientUpdateLog"
     WHERE "patientId" = $1 AND status::text = ANY($2::text[])
       AND (status <> 'InProgress' OR created_at >= $3 OR NOT COALESCE(
         $4::boolean,
         EXISTS (
           SELECT 1 FROM "UserCredentials"
           WHERE id = $1 AND credentials_status IS DISTINCT FROM 'Unverified'
         )
       ))
     ORDER BY created_at DESC, id DESC`,
    [userId, ACTIVE_UPDATE_STATUSES, cutoff, isValidated ?? null],
  );
  return result.rows;
}

const Query = {
  listActiveUpdateTickets,

  _getUserUpdateTicket: async (_, { userId, ticketId }, { user, res }) => {
    if (!userId) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const result = await db.query(
       `SELECT pul.id, pul.status, pul.scope, pul.notes, 
        pul."dentalRecordId", pul."vitalSignsId", pul.created_at
        FROM "patientUpdateLog" AS pul
        ${ticketId == null ? 'JOIN "Patients" AS p ON p.id = pul."patientId"' : ""}
        WHERE pul."patientId" = $1
        ${ticketId == null ? "" : "AND pul.id = $2"}
        ORDER BY pul.created_at DESC
        LIMIT 1;
        `,
      ticketId == null ? [userId] : [userId, ticketId]
      );

    const ticket = result.rows[0];
    if (ticketId != null) return ticket ? { ...ticket, patientId: userId } : null;

    if (ticket && ticket.status === "InProgress") {
      const cutoff = Date.now() - UPDATE_TICKET_EXPIRY_SEC * 1000;
      const createdAt = new Date(ticket.created_at).getTime();

      if (createdAt >= cutoff || !(await db.isUserValidated(userId))) {
        return { ...ticket, patientId: userId, status: "InProgress"}; 
        } // still valid until nth days or the first ticket

      await db.setExpiredUpdateTickets(ticket.id); // mark expired
      return { ...ticket, patientId: userId, status: "Expired"};
    }

    return { ...ticket, patientId: userId}; // return scalar ID
  },

  _getUserProfile: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
    }

    const query = `
      SELECT pr.id, pr.profile_type,
             sp."programId", sp.year,
             spd.label as program_label,
             ep."departmentId", ep."positionId", COALESCE(ed.label, ep.department) AS department,
             ep.role, COALESCE(eps.label, ep.position) AS position, ep."employmentCategoryOther",
             pul.created_at, pul."patientId", pul.status
      FROM "profileRecord" pr
      JOIN "patientUpdateLog" pul ON pul.id = pr.id
      LEFT JOIN "student_profile" sp ON sp."profileId" = pr.id
      LEFT JOIN "student_programs" spd ON spd.id = sp."programId"
      LEFT JOIN "employee_profile" ep ON ep."profileId" = pr.id
      LEFT JOIN employee_departments ed ON ed.id = ep."departmentId"
      LEFT JOIN employee_positions eps ON eps.id = ep."positionId"
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      from || new Date(0),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];

    return result.rows.map(row => {
      if (row.profile_type === "Student") {
        return {
          __typename: "StudentProfile",
          id: row.id,
          profile_type: row.profile_type,
          programId: row.programId,
          program: row.program_label,
          year: row.year,
          created_at: row.created_at,
          status: row.status,
        };
      } else if (row.profile_type === "Employee") {
        return {
          __typename: "EmployeeProfile",
          id: row.id,
          profile_type: row.profile_type,
          departmentId: row.departmentId,
          positionId: row.positionId,
          department: row.department,
          role: row.role,
          position: row.position,
          employmentCategoryOther: employeeCategoryFromRole(row.role, row.employmentCategoryOther),
          created_at: row.created_at,
          status: row.status,
        };
      }
      return null;
    });
  },

  _getUserDentalPhotoRecord: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
    }

    const query = `
      SELECT dpr.*, pul.created_at, pul.status
      FROM "DentalPhotoRecord" dpr
      JOIN "patientUpdateLog" pul ON pul.id = dpr.id
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];

    return result.rows;
  },

  _getUserObgynHistory: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
    }

    const query = `
      SELECT ogh.*, pul.created_at, pul.status
      FROM "ObGynHistory" ogh
      JOIN "patientUpdateLog" pul ON pul.id = ogh.id
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];
    return result.rows;
  },

  _getUserLifestyle: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
    }

    const query = `
      SELECT ls.*, pul.created_at, pul.status
      FROM "Lifestyle" ls
      JOIN "patientUpdateLog" pul ON pul.id = ls.id
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];
    return result.rows;
  },

  _getUserDentalHistory: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
    }

    const query = `
      SELECT dh.*, pul.created_at, pul.status
      FROM "DentalHistory" dh
      JOIN "patientUpdateLog" pul ON pul.id = dh.id
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];

    return result.rows;
  },

  _getUserOralApplianceProfile: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
    }

    const query = `
      SELECT oa.*, pul.created_at, pul.status
      FROM "OralAppliance" oa
      JOIN "patientUpdateLog" pul ON pul.id = oa.id
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];

    for (const row of result.rows) {
      Object.assign(row, decodeOralApplianceNotes(row.notes));
      const appliancesQuery = `
        SELECT id, status, "dateIssued", "tagId", arch
        FROM "OralApplianceRecord"
        WHERE "applianceId" = $1;
      `;
      const ApplianceProfiles = await db.query(appliancesQuery, [row.id]);
      row.appliances = ApplianceProfiles.rows;
    } 

    return result.rows;
  },

  _getUserEmergencyContact: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
    }

    const query = `
      SELECT ec.*, pul.created_at, pul.status
      FROM "EmergencyContact" ec
      JOIN "patientUpdateLog" pul ON pul.id = ec.id
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];

    for (const row of result.rows) {
      const numbersQuery = `
        SELECT *  
        FROM "EmergencyNumber"
        WHERE "id" = $1 OR "id" = $2
        ORDER BY "id" ASC;
      `;
      const ContactNumbers = await db.query(numbersQuery, [row.firstNumber, row.secondNumber]);
      const numbers = ContactNumbers?.rows || [];
      row.firstContact = numbers.find(n => n.id === row.firstNumber) || null;
      row.secondContact = numbers.find(n => n.id === row.secondNumber) || null;
    }

    return result.rows; 
  },

  _getUserAllergyProfile: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
    }

    const query = `
      SELECT al.*, pul.created_at, pul.status
      FROM "Allergy" al
      JOIN "patientUpdateLog" pul ON pul.id = al.id
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];

    for (const row of result.rows) {
      const catalogQuery = `
        SELECT *
        FROM "AllergyRecord"
        WHERE "allergyId" = $1 ORDER BY id;
      `;
      const AllergenCatalog = await db.query(catalogQuery, [row.id]);
      row.allergies = AllergenCatalog.rows || [];
    }

    return result.rows;
  },

  _getUserMedicationProfile: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
      }
    const query = `
      SELECT mm.*, pul.created_at, pul.status
      FROM "MaintenanceMedication" mm
      JOIN "patientUpdateLog" pul ON pul.id = mm.id
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];

    for (const row of result.rows) {
      const catalogQuery = `
        SELECT *
        FROM "MedicationRecord"
        WHERE "medicationId" = $1;
      `;
      const DomainCatalog = await db.query(catalogQuery, [row.id]);
      row.medications = DomainCatalog.rows || [];
    }

    return result.rows;
  },

  _getUserDentalProcedureProfile: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
      }
    const query = `
      SELECT dp.*, pul.created_at, pul.status
      FROM "DentalProcedure" dp
      JOIN "patientUpdateLog" pul ON pul.id = dp.id
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];

    for (const row of result.rows) {
      const catalogQuery = `
        SELECT *
        FROM "DentalProcedureRecord"
        WHERE "dentalProcedureId" = $1;
      `;
      const DomainCatalog = await db.query(catalogQuery, [row.id]);
      row.procedures = DomainCatalog.rows || [];
    }

    return result.rows;
  },

  _getUserImmunizationProfile: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
      }
    const query = `
      SELECT im.id, pul.created_at, pul.status
      FROM "Immunization" im
      JOIN "patientUpdateLog" pul ON pul.id = im.id
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];

    for (const row of result.rows) {
      const catalogQuery = `
        SELECT *
        FROM "ImmunizationRecord"
        WHERE "immunizationId" = $1;
      `;
      const DomainCatalog = await db.query(catalogQuery, [row.id]);
      row.immunizations = DomainCatalog.rows || [];
    }

    return result.rows;
  },

  _getUserOperationProfile: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
      }
    const query = `
      SELECT op.*, pul.created_at, pul.status
      FROM "Operation" op
      JOIN "patientUpdateLog" pul ON pul.id = op.id
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];

    for (const row of result.rows) {
      const catalogQuery = `
        SELECT *
        FROM "OperationRecord"
        WHERE "operationId" = $1;
      `;
      const DomainCatalog = await db.query(catalogQuery, [row.id]);
      row.operations = DomainCatalog.rows || [];
    }

    return result.rows;
  },

  _getUserHospitalizationProfile: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
      }
    const query = `
      SELECT hp.*, pul.created_at, pul.status
      FROM "Hospitalization" hp
      JOIN "patientUpdateLog" pul ON pul.id = hp.id
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];

    for (const row of result.rows) {
      const catalogQuery = `
        SELECT *
        FROM "HospitalizationRecord"
        WHERE "hospitalizationId" = $1;
      `;
      const DomainCatalog = await db.query(catalogQuery, [row.id]);
      row.hospitalizations = DomainCatalog.rows || [];
    }

    return result.rows;
  },

  _getUserMedicalHistory: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
      }
    const query = `
      SELECT mh.id, mh."noSelfConditions", mh."noFamilyConditions", pul.created_at, pul.status
      FROM "MedicalHistory" mh
      JOIN "patientUpdateLog" pul ON pul.id = mh.id
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];

    for (const row of result.rows) {
      const catalogQuery = `
        SELECT * FROM "MedicalCondition"
        WHERE "medicalHistoryId" = $1;
      `;
      const DomainCatalog = await db.query(catalogQuery, [row.id]);
      row.conditions = DomainCatalog.rows || [];
    }

    return result.rows;
  },

  _getUserVisualAcuityProfile: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses, ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
      }
    const query = `
      SELECT vap.*, pul.created_at, pul.status
      FROM "VisualAcuity" vap
      JOIN "patientUpdateLog" pul ON pul.id = vap.id
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
        ${ticketId == null ? "" : "AND pul.id = $6"}
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null,
      ...(ticketId == null ? [] : [ticketId])
    ]);

    if (result.rows.length === 0) return [];

    for (const row of result.rows) {
      const acuityQuery = `
        SELECT *
        FROM "VisualAcuityRecord"
        WHERE "id" = $1;
      `;
      const AcuityRecords = await db.query(acuityQuery, [row.id]);
      row.acuity = AcuityRecords.rows[0] || null;
    }

    return result.rows;
  },

  _getProcedureDomain: async (_, __, { user, res }) => {
    const domains = ["VisualAcuity", "Medication", "Hospitalization", "Operation", "Immunization", "DentalProcedure"];
    return domains;
  },

  _getDomainCatalogs: async (_, { domain, filterIsValid, includeOwn, offset, limit }, { user, res }) => {

    const query = `
    SELECT e.*, (SELECT target_name FROM catalog_alias WHERE catalog='DomainTypeCatalog' AND source_id=e.id) AS "canonicalName"
      FROM "DomainTypeCatalog" e
      WHERE ${user?.role === "medical" ? "" : "NOT e.archived AND "}domain = COALESCE($1, domain)
      AND ($2::boolean IS NULL OR "isValid" = $2 OR created_by = $5)
    ORDER BY created_at ASC, id
    LIMIT $3 OFFSET $4;

    `;

    const result = await db.query(query, [
      domain || null,
      filterIsValid === undefined ? null : filterIsValid,
      limit || 10,
      offset || 0,
      includeOwn && filterIsValid && user?.role !== "medical" ? user?.id : null
    ]);

    return result.rows;
  },

  _getAllergenCatalogs: async (_, { type, filterIsValid, includeOwn, offset, limit }, { user, res }) => {
    const query = `
      SELECT e.*, (SELECT target_name FROM catalog_alias WHERE catalog='AllergenCatalog' AND source_id=e.id) AS "canonicalName"
      FROM "AllergenCatalog" e
      WHERE ${user?.role === "medical" ? "" : "NOT e.archived AND "}type = COALESCE($1, type)
        AND ($2::boolean IS NULL OR "isValid" = $2 OR created_by = $5)
      ORDER BY created_at ASC, id
      LIMIT $3 OFFSET $4;
    `;

    const result = await db.query(query, [
      type || null,
      filterIsValid === undefined ? null : filterIsValid,
      limit || 10,
      offset || 0,
      includeOwn && filterIsValid && user?.role !== "medical" ? user?.id : null
    ]);

    return result.rows;
  },

  _getOralApplianceCatalogs: async (_, { filterIsValid, offset, limit }, { user, res }) => {
    const query = `
      SELECT e.*, (SELECT target_name FROM catalog_alias WHERE catalog='oralApplianceCatalog' AND source_id=e.id) AS "canonicalName"
      FROM "oralApplianceCatalog" e
      WHERE ${user?.role === "medical" ? "" : "NOT e.archived AND "}"isActive" = COALESCE($1, "isActive")
      ORDER BY created_at ASC, id
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      filterIsValid === undefined ? null : filterIsValid,
      limit || 10,
      offset || 0
    ]);

    return result.rows;
  },

  _getStatusUpdateTickets: async (_, { statuses, branch, offset, limit }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).status(403).message("Forbidden").throw();
    }

  const query =`
        SELECT *
        FROM (
          SELECT DISTINCT ON (pul."patientId", pul.scope)
            pul.id            AS id,
            pul."patientId"   AS "patientId",
            pul.status        AS status,
            pul.scope         AS scope,
            pul.created_at    AS created_at,
            COALESCE(up.first_name, upl.first_name)   AS first_name,
            COALESCE(up.last_name,  upl.last_name)    AS last_name,
            uc.email          AS email,
            up.identifier::text AS identifier,
            up.branch         AS branch,
            p.profile::text   AS profile_type
          FROM "patientUpdateLog" pul
          JOIN "UsersPersonal" up ON up.id = pul."patientId"
          LEFT JOIN "UserCredentials" uc ON uc.id = pul."patientId"
          LEFT JOIN "Patients" p ON p.id = pul."patientId"
          LEFT JOIN LATERAL (
            SELECT first_name, last_name
            FROM "UsersPersonalLog"
            WHERE user_id = pul."patientId"
            ORDER BY created_at DESC
            LIMIT 1
          ) upl ON true
          ORDER BY pul."patientId", pul.scope, pul.created_at DESC, pul.id DESC
        ) latest
        WHERE ($1 = 'Both' OR latest.branch::text = $1)
          AND latest.status::text = ANY(COALESCE($2, ARRAY[latest.status::text]))
        ORDER BY latest.created_at DESC
        LIMIT $3 OFFSET $4;
      `;

    const result = await db.query(query, [
      branch,
      statuses && statuses.length > 0 ? statuses : null,
      limit || 10,
      offset || 0
    ]);

    return result.rows;
  },

  _searchDomainCatalogs: async (_, { domain, filterIsValid, names }, { user, res }) => {
    const query = `
    SELECT * FROM "DomainTypeCatalog" e
      WHERE NOT e.archived AND NOT EXISTS (SELECT FROM catalog_alias a WHERE a.catalog='DomainTypeCatalog' AND a.source_id=e.id)
        AND domain = COALESCE($1, domain)
      AND EXISTS (
        SELECT 1
        FROM unnest($2::text[]) AS search_term
        WHERE (name ILIKE '%' || search_term || '%' OR EXISTS (SELECT FROM catalog_alias a WHERE a.catalog='DomainTypeCatalog' AND a.target_id=e.id AND a.source_name ILIKE '%' || search_term || '%'))
      )
      AND "isValid" = COALESCE($3, "isValid")
    ORDER BY created_at ASC;
    `;

    const result = await db.query(query, [
      domain || null,
      names || [],
      filterIsValid === undefined ? null : filterIsValid
    ]);

    return result.rows;
  },

  _searchAllergenCatalogs: async (_, { allergens, filterIsValid }, { user, res }) => {
    const query = `
      SELECT * FROM "AllergenCatalog" e
      WHERE NOT e.archived AND NOT EXISTS (SELECT FROM catalog_alias a WHERE a.catalog='AllergenCatalog' AND a.source_id=e.id)
        AND EXISTS (
        SELECT 1
        FROM unnest($1::text[]) AS search_term
        WHERE (allergen ILIKE '%' || search_term || '%' OR EXISTS (SELECT FROM catalog_alias a WHERE a.catalog='AllergenCatalog' AND a.target_id=e.id AND a.source_name ILIKE '%' || search_term || '%'))
      )
        AND "isValid" = COALESCE($2, "isValid")
      ORDER BY created_at ASC;
    `;

    const result = await db.query(query, [
      allergens || [],
      filterIsValid === undefined ? null : filterIsValid
    ]);

    return result.rows;
  },

  _searchOralApplianceCatalogs: async (_, { filterIsValid, names }, { user, res }) => {
    const query = `
      SELECT * FROM "oralApplianceCatalog" e
      WHERE NOT e.archived AND NOT EXISTS (SELECT FROM catalog_alias a WHERE a.catalog='oralApplianceCatalog' AND a.source_id=e.id)
        AND (name = ANY($1) OR EXISTS (SELECT FROM catalog_alias a WHERE a.catalog='oralApplianceCatalog' AND a.target_id=e.id AND a.source_name = ANY($1)))
        AND "isActive" = COALESCE($2, "isActive")
      ORDER BY created_at ASC;
    `;

    const result = await db.query(query, [
      names || [],
      filterIsValid === undefined ? null : filterIsValid
    ]);

    return result.rows;
  },

  _searchEmployeeCatalog: async (kind, { label, limit, offset }) => {
    const table = kind === "department" ? "employee_departments" : "employee_positions";
    const term = (label || "").trim().replace(/[\\%_]/g, "\\$&");
    const result = await db.query(
      `SELECT id, label FROM ${table} WHERE label ILIKE $1 ORDER BY label_key, id LIMIT $2 OFFSET $3`,
      [`%${term}%`, Math.min(50, Math.max(1, limit ?? 20)), Math.max(0, offset ?? 0)]
    );
    return result.rows;
  },

  _searchStudentProgram: async (_, { label, offset, limit }, { user, res }) => {
    const query = `
      SELECT id, label
      FROM "student_programs"
      WHERE label ILIKE COALESCE($1, '%')
      ORDER BY created_at ASC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      label ? '%' + label + '%' : null,
      limit || 10,
      offset || 0
    ]);

    return result.rows;
  },

  _getTicketVitalSignsId: async (_, { ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
    }

    const query = `
      SELECT pul.id, pul."patientId", pul."vitalSignsId", pul.created_at
      FROM "patientUpdateLog" pul
      WHERE pul.id = $1
      LIMIT 1;
    `;

    const result = await db.query(query, [ticketId]);

    if (result.rows.length === 0) {
      return null;
    }

    return result.rows[0];
  },

  _getTicketDentalRecordId: async (_, { ticketId }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
    }

    const query = `
      SELECT pul.id, pul."patientId", pul."dentalRecordId", pul.created_at
      FROM "patientUpdateLog" pul
      WHERE pul.id = $1
      LIMIT 1;
    `;

    const result = await db.query(query, [ticketId]);

    if (result.rows.length === 0) {
      return null;
    }

    return result.rows[0];
  },

  _getUserTicketIds: async (_, { userId, from=DEFAULT_DATE_STRING, offset, limit, statuses }, { user, res }) => {
    if (!user?.id) {
      throwGraphQLError(res).status(401).message("Unauthorized").throw();
    }

    const query = `
      SELECT
        pul.id,
        pul."vitalSignsId",
        pul."dentalRecordId",
        pul.status,
        pul.scope,
        pul.created_at
      FROM "patientUpdateLog" pul
      WHERE pul."patientId" = $1 AND pul.created_at >= $4 AND
        (pul.status = ANY($5::"UpdateStatus"[]) OR $5 IS NULL)
      ORDER BY pul.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await db.query(query, [
      userId,
      limit || 10,
      offset || 0,
      new Date(from),
      statuses || null
    ]);

    return result.rows;
  },

  // ─── Patient Search ───────────────────────────────────────────────────────
  _getPatientBasicInfo: async (_, { userId }, { user, res }) => {
    const query = `
      SELECT
        up.id,
        up.identifier,
        up.branch,
        up.sex,
        COALESCE(upl.first_name, up.first_name) AS first_name,
        COALESCE(upl.last_name, up.last_name) AS last_name,
        COALESCE(upl.middle_name, up.middle_name) AS middle_name,
        COALESCE(upl.suffix, up.suffix) AS suffix,
        p.profile::"patientIdentity" AS profile_type,
        spd.label as program,
        sp.year,
        COALESCE(ed.label, ep.department) AS department,
        ep.role,
        ep."employmentCategoryOther",
        uc.credentials_status,
        latest.id           AS latest_ticket_id,
        latest.status       AS latest_status,
        latest.scope        AS latest_scope,
        latest.created_at   AS latest_updated_at,
        latest.updated_at AS review_time,
        CASE WHEN latest.status = 'InProgress' AND uc.credentials_status IS DISTINCT FROM 'Unverified'
          THEN latest.created_at + $2::int * INTERVAL '1 second' END AS draft_until,
        latest_consult.status AS consult_state, latest_consult."updatedAt" AS consult_time,
        latest_appt.status AS appt_state, latest_appt.updated_at AS appt_time, latest_appt.appt_until,
        latest_med.status AS med_state, latest_med.updated_at::timestamptz AS med_time,
        latest_chat.status AS chat_state, latest_chat.activity AS chat_activity, latest_chat.session_end AS chat_end,
        latest_doc.status AS doc_state, latest_doc.updated_at AS doc_time
      FROM "UsersPersonal" up
      JOIN "Patients" p ON p.id = up.id
      LEFT JOIN "UserCredentials" uc ON uc.id = up.id
      LEFT JOIN LATERAL (
        SELECT l.first_name, l.last_name, l.middle_name, l.suffix
        FROM "UsersPersonalLog" l
        WHERE l.user_id = up.id
        ORDER BY l.created_at DESC
        LIMIT 1
      ) upl ON true
      LEFT JOIN LATERAL (
        SELECT pul.id, pul.status, pul.scope, pul.created_at, pul.updated_at
        FROM "patientUpdateLog" pul
        WHERE pul."patientId" = up.id
        ORDER BY pul.created_at DESC, pul.id DESC
        LIMIT 1
      ) latest ON true
      LEFT JOIN LATERAL (
        SELECT c.status, c."updatedAt"
        FROM "Consultation" c
        WHERE c."patientId" = up.id
        ORDER BY c."updatedAt" DESC NULLS LAST, c.id DESC
        LIMIT 1
      ) latest_consult ON true
      LEFT JOIN LATERAL (
        SELECT ps.status, ps.updated_at,
          (sd."scheduledDate" + 1)::timestamp AT TIME ZONE 'Asia/Manila' AS appt_until
        FROM "patientSlot" ps
        JOIN "ScheduleDateEntity" sd ON sd.id = ps."slotEntityId"
        WHERE ps."patientId" = up.id
        ORDER BY (ps.status IN ('Scheduled','Pending','InProgress')
          AND sd."scheduledDate" >= (NOW() AT TIME ZONE 'Asia/Manila')::date) DESC,
          ps.updated_at DESC NULLS LAST, ps.id DESC
        LIMIT 1
      ) latest_appt ON true
      LEFT JOIN LATERAL (
        SELECT mrl.status, mrl.updated_at
        FROM "MedicineRequestLog" mrl
        WHERE mrl."patientId" = up.id
        ORDER BY (mrl.status IN ('Pending','Approved')) DESC, mrl.updated_at DESC NULLS LAST, mrl.id DESC
        LIMIT 1
      ) latest_med ON true
      LEFT JOIN LATERAL (
        SELECT hc.status, hc.session_end,
          COALESCE((SELECT MAX(hp.stamp) FROM "HealthChatPrompt" hp WHERE hp."consultationVirtualId" = hc.id),
            CASE WHEN hc.status = 'Ongoing' THEN hc.session_start END)::timestamptz AS activity
        FROM "HealthChat" hc
        WHERE hc."patientId" = up.id
        ORDER BY hc.id DESC
        LIMIT 1
      ) latest_chat ON true
      LEFT JOIN LATERAL (
        SELECT prd.status, prd.updated_at
        FROM "patientRawDocument" prd
        WHERE prd."patientId" = up.id
          AND prd.status <> 'Archived'
        ORDER BY (prd.status IN ('Requested','Pending')) DESC, prd.updated_at DESC NULLS LAST, prd.id DESC
        LIMIT 1
      ) latest_doc ON true
      LEFT JOIN LATERAL (
        SELECT pr2.id, pr2.profile_type
        FROM "profileRecord" pr2
        JOIN "patientUpdateLog" pul2 ON pul2.id = pr2.id
        WHERE pul2."patientId" = up.id
        ORDER BY pul2.created_at DESC
        LIMIT 1
      ) pr ON true
      LEFT JOIN "student_profile" sp ON sp."profileId" = pr.id
      LEFT JOIN "student_programs" spd ON spd.id = sp."programId"
      LEFT JOIN "employee_profile" ep ON ep."profileId" = pr.id
      LEFT JOIN employee_departments ed ON ed.id = ep."departmentId"
      WHERE up.id = $1
      LIMIT 1;
    `;
    const result = await db.query(query, [userId, UPDATE_TICKET_EXPIRY_SEC]);
    if (result.rows[0]) {
      result.rows[0].employmentCategoryOther = employeeCategoryFromRole(result.rows[0].role, result.rows[0].employmentCategoryOther);
    }

    const row = result.rows[0];
    return row ? { ...row, ...patientActivity(row) } : null;
  },

  _searchPatients: async (_, { searchTerm, branch, identities, offset, limit, includeLatestTicket = false }, { user, res }) => {
    if (!searchTerm || searchTerm.trim().length < 2) return [];

    const term = searchTerm.trim();
    // Treat wildcard characters literally, including underscores in email addresses.
    const escapeLike = value => value.replace(/[!%_]/g, '!$&');
    const tokens = term.split(/[\s,.]+/).filter(Boolean);
    if (!tokens.length) return [];
    const namePatterns = tokens.map(token => token.length === 1
      ? '% ' + escapeLike(token) + '%'
      : '%' + escapeLike(token) + '%');
    const identifier = term.replace(/[\s-]/g, '');
    const identifierPrefix = /^\d+$/.test(identifier) ? identifier + '%' : null;
    const identitiesFilter = Array.isArray(identities) && identities.length > 0 ? identities : null;
    const includeLatestTicketFields = includeLatestTicket === true;

    const selectedColumns = [
      'up.id',
      'up.identifier',
      'up.branch',
      'up.sex',
      'COALESCE(upl.first_name, up.first_name) AS first_name',
      'COALESCE(upl.last_name, up.last_name) AS last_name',
      'COALESCE(upl.middle_name, up.middle_name) AS middle_name',
      'COALESCE(upl.suffix, up.suffix) AS suffix',
      'p.profile::"patientIdentity" AS profile_type',
      'spd.label as program',
      'sp.year',
      'COALESCE(ed.label, ep.department) AS department',
      'ep.role',
      'ep."employmentCategoryOther"',
      'uc.credentials_status'
    ];

    if (includeLatestTicketFields) {
      selectedColumns.push(
        'latest.id           AS latest_ticket_id',
        'latest.status       AS latest_status',
        'latest.scope        AS latest_scope',
        'latest.created_at   AS latest_updated_at',
        'latest.updated_at AS review_time',
        `CASE WHEN latest.status = 'InProgress' AND uc.credentials_status IS DISTINCT FROM 'Unverified'
           THEN latest.created_at + $10::int * INTERVAL '1 second' END AS draft_until`
      );
    }

    const latestTicketJoin = includeLatestTicketFields
      ? `
      -- latest update ticket
      LEFT JOIN LATERAL (
        SELECT pul.id, pul.status, pul.scope, pul.created_at, pul.updated_at
        FROM "patientUpdateLog" pul
        WHERE pul."patientId" = up.id
        ORDER BY pul.created_at DESC, pul.id DESC
        LIMIT 1
      ) latest ON true`
      : '';

    const query = `
      SELECT
        ${selectedColumns.join(',\n        ')}
      FROM "UsersPersonal" up
      JOIN "Patients" p ON p.id = up.id
      JOIN "UserCredentials" uc ON uc.id = up.id
      -- latest personal name snapshot
      LEFT JOIN LATERAL (
        SELECT l.first_name, l.last_name, l.middle_name, l.suffix
        FROM "UsersPersonalLog" l
        WHERE l.user_id = up.id
        ORDER BY l.created_at DESC, l.id DESC
        LIMIT 1
      ) upl ON true
      ${latestTicketJoin}
      -- latest profile record
      LEFT JOIN LATERAL (
        SELECT pr2.id, pr2.profile_type
        FROM "profileRecord" pr2
        JOIN "patientUpdateLog" pul2 ON pul2.id = pr2.id
        WHERE pul2."patientId" = up.id
        ORDER BY pul2.created_at DESC
        LIMIT 1
      ) pr ON true
      LEFT JOIN "student_profile" sp ON sp."profileId" = pr.id
      LEFT JOIN "student_programs" spd ON spd.id = sp."programId"
      LEFT JOIN "employee_profile" ep ON ep."profileId" = pr.id
      LEFT JOIN employee_departments ed ON ed.id = ep."departmentId"
      WHERE
        (
          $1::"UserDesignation" IS NULL
          OR $1::"UserDesignation" = 'Both'::"UserDesignation"
          OR up.branch::"UserDesignation" = $1::"UserDesignation"
        )
        AND (
          $5::text[] IS NULL OR p.profile::text = ANY($5::text[])
        )
        AND (
          up.identifier::text LIKE $2
          OR uc.email ILIKE $3 ESCAPE '!'
          OR NOT EXISTS (
            SELECT 1 FROM unnest($4::text[]) AS token(pattern)
            WHERE concat_ws(' ', '', COALESCE(upl.first_name, up.first_name),
              COALESCE(upl.middle_name, up.middle_name), COALESCE(upl.last_name, up.last_name),
              COALESCE(upl.suffix, up.suffix)) NOT ILIKE token.pattern ESCAPE '!'
          )
        )
      ORDER BY CASE
        WHEN up.identifier::text = $6 OR LOWER(uc.email) = LOWER($7) THEN 0
        WHEN up.identifier::text LIKE $2 THEN 1
        WHEN LOWER(COALESCE(upl.last_name, up.last_name)) = LOWER($7)
          OR LOWER(COALESCE(upl.first_name, up.first_name)) = LOWER($7) THEN 2
        ELSE 3 END,
        last_name, first_name, middle_name, up.id
      LIMIT $8 OFFSET $9;
    `;

    const result = await db.query(query, [
      branch || null,
      identifierPrefix,
      '%' + escapeLike(term) + '%',
      namePatterns,
      identitiesFilter,
      identifier,
      term,
      limit || 15,
      offset || 0,
      ...(includeLatestTicketFields ? [UPDATE_TICKET_EXPIRY_SEC] : []),
    ]);

    for (const row of result.rows) {
      if (includeLatestTicketFields) row.activity = patientActivity(row).activity;
      row.employmentCategoryOther = employeeCategoryFromRole(row.role, row.employmentCategoryOther);
    }

    return result.rows;
  },
};

module.exports = Query;
