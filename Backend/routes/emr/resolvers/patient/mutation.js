const db  = require("../../../../config/query.js");

const { assertActiveUpdateTicket } = require("./helper.js");
const Wrapper = require("../../wrapper/mutation.js");
const { throwGraphQLError } = require("../../../../utils/graphql-helper.js");
const { emitToRole } = require("../../../../config/sockets");

const { validateUpdateTicket } = require("../record-validator.js");
const Query = require("./query.js");
const { listActiveUpdateTickets } = require("../../wrapper/query.js");

const Mutation = {
  createUpdateTicket: async (_, { scope }, { user, res }) => {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`patient-update:${user.id}`]);
      const validated = await db.isUserValidated(user.id, client);
      const activeTickets = await listActiveUpdateTickets(user.id, client, validated);
      const conflict = activeTickets.some(ticket => ticket.scope === scope || ticket.scope === "Both" || scope === "Both");
      if (conflict) {
        throwGraphQLError(res).message("An update ticket is already in progress for this scope.").status(400).throw();
      }
      if (scope !== "Both" && !validated) {
        throwGraphQLError(res).message(
          "Creating update tickets for partial scopes is not allowed without an existing ticket."
        ).status(400).throw();
      }
      const result = await client.query(
        `INSERT INTO "patientUpdateLog" ("patientId", status, scope)
         VALUES ($1, 'InProgress', $2) RETURNING id`,
        [user.id, scope],
      );
      await client.query('COMMIT');
      return result.rows[0].id;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  submitUpdateTicket: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res);
    
    const missingRecords = await validateUpdateTicket(record.id, record.scope);
    if (missingRecords.length > 0) {
      throwGraphQLError(res)
        .status(400)
        .message(`Cannot submit update ticket. Required records are missing or incomplete: ${missingRecords.join(", ")}`)
        .throw();
      }

    let newStatus = "Pending";
    if (record.status !== "InProgress") newStatus = "RevisionSubmitted";
    const result = await db.query(
      `UPDATE "patientUpdateLog" SET status = $1 WHERE id = $2 AND status = $3`,
      [newStatus, record.id, record.status],
    );
    if (!result.rowCount) {
      throwGraphQLError(res).message("The ticket status changed. Refresh and try again.").status(409).throw();
    }

    const location = await db.getUserBranch(user.id);
    await emitToRole(`${location}::staff`, "updateTicket", {
      ticketId: record.id,
      patientId: user.id,
      status: newStatus,
      scope: record.scope,
    });

    return newStatus;
  },

  cancelUpdateTicket: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    const canCancelRevision = ["Revision", "RevisionSubmitted"].includes(record?.status) && args.ticketId != null &&
      ["Medical", "Dental", "Both"].includes(record.scope) && await db.isUserValidated(user.id);
    if (!canCancelRevision && !["InProgress", "Pending"].includes(record?.status)) {
      throwGraphQLError(res)
        .status(400)
        .message("Cannot cancel update ticket in its current status.")
        .throw();
      }
    const newStatus = "Cancelled";
    const result = await db.query(
      `UPDATE "patientUpdateLog" SET status = $1 WHERE id = $2 AND status = $3 AND "patientId" = $4`,
      [newStatus, record.id, record.status, user.id],
    );
    if (!result.rowCount) {
      throwGraphQLError(res).message("The ticket status changed. Refresh and try again.").status(409).throw();
    }
    if (record.status === "InProgress") return newStatus;
    const location = await db.getUserBranch(user.id);
    await emitToRole(`${location}::staff`, "updateTicket", {
      ticketId: record.id,
      patientId: user.id,
      scope: record.scope,
      status: newStatus,
    });
    return newStatus;
  },

  createStudentProfile: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Both");
    //console.log(args.input);
    const result = await Wrapper._StudentProfile(_, {args, recordId: record.id}, { user, res });
    result.status = record.status;
    return result;
  },

  createEmployeeProfile: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Both");
    //console.log(args.input);
    const result = await Wrapper._EmployeeProfile(_, {args, recordId: record.id}, { user, res });
    return result;
  },

  createDentalHistory: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Dental");
    console.log(args.input);
    const result = await Wrapper._DentalHistory(_, {args, recordId: record.id}, { user, res });
    return result;
  },

  createObgynHistory: async (_, args, { user, res }) => { // test start here
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Medical");
    console.log(args.input);

    const result = await Wrapper._ObgynHistory(_, {args, recordId: record.id}, { user, res });
    return result;
  },

  createLifestyle: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Medical");
    console.log(args.input);

    const result = await Wrapper._Lifestyle(_, {args, recordId: record.id}, { user, res });
    return result;
  },

  createDentalPhotoRecord: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Dental");

    const result = await Wrapper._DentalPhotoRecord(_, {args, recordId: record.id}, { user, res });
    console.log("result", result);  
    return result;
  },

  createOralApplianceProfile: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Dental");
    console.log(args.input);
    
    const result = await Wrapper._OralApplianceProfile(_, {args, recordId: record.id}, { user, res });
    return result;
  },

  createEmergencyContact: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Both");
    console.log(args.input);

    const result = await Wrapper._EmergencyContact(_, {args, recordId: record.id}, { user, res });
    return result;
  },


  createVisualAcuityProfile: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Medical");

    const result = await Wrapper._VisualAcuityProfile(_, {args, recordId: record.id}, { user, res });
    return result;
  },

  createMedicalHistory: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Medical");
    console.log(args.input);

    const result = await Wrapper._MedicalHistory(_, {args, recordId: record.id}, { user, res });
    return result;
  },

  createHospitalizationProfile: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Medical");
    console.log(args.input);
    
    const result = await Wrapper._HospitalizationProfile(_, {args, recordId: record.id}, { user, res });
    return result;
  },

  createOperationProfile: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Medical");
    console.log(args.input);
    
    const result = await Wrapper._OperationProfile(_, {args, recordId: record.id}, { user, res });
    return result;
  },

  createImmunizationProfile: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Medical");
    console.log(args.input);

    const result = await Wrapper._ImmunizationProfile(_, {args, recordId: record.id}, { user, res });
    return result;
  },

  createDentalProcedureProfile: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Dental");
    console.log(args.input);

    const result = await Wrapper._DentalProcedureProfile(_, {args, recordId: record.id}, { user, res });
    return result;
  },

  createAllergyProfile: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Medical");
    console.log(args.input);
    
    const result = await Wrapper._AllergyProfile(_, {args, recordId: record.id}, { user, res });
    return result;
  },


  createMedicationProfile: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, { ticketId: args.ticketId, requireUnambiguous: true }, { user, res });
    assertActiveUpdateTicket(record, res, "Medical");
    console.log(args.input);

    const result = await Wrapper._MedicationProfile(_, {args, recordId: record.id}, { user, res });
    return result;
  },

  createDomainCatalogs: async (_, args, { user, res }) => {

    if (args.domain === 'MedicalCondition' && (args.names || []).some(name => /^(?:n\s*[\/.]?\s*a\.?|not\s+applicable|none(?:\s+(?:applicable|of\s+the\s+above))?|no\s+(?:(?:applicable|medical)\s+)?conditions?)$/i.test(String(name).trim()))) {
      throwGraphQLError(res).message('Use the N/A option instead of adding it as a condition.').status(400).throw();
    }

    const result = await Wrapper._DomainCatalog(_, args, { user, res });
    return result;
  },

  createAllergenCatalogs: async (_, args, { user, res }) => {

    const result = await Wrapper._AllergenCatalogs(_, args, { user, res });
    return result;
  },

  createOralApplianceCatalogs: async (_, args, { user, res }) => {
    const record = await Query.getUpdateTicket(_, {}, { user, res });
    const isVerified = await db.isUserValidated(user.id);
    // An unverified patient can be starting over after an earlier closed ticket.
    // Such a ticket is history, not the editable ticket for this initial form.
    const closedInitialTicket = !isVerified && (!record || ['Cancelled', 'Expired', 'Rejected', 'Approved', 'Completed'].includes(record.status));
    if (!closedInitialTicket) assertActiveUpdateTicket(record, res, "Dental");

    const result = await Wrapper._OralApplianceCatalogs(_, args, { user, res });
    return result;
  },

};

module.exports =  Mutation;
