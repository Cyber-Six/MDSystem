const Wrapper = require("../../wrapper/query.js");
const { recordPatientAction } = require('../../../../services/patient-audit');


const { throwGraphQLError } = require("../../../../utils/graphql-helper.js");
const logger = require("../../../../utils/logger.js");
const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "../../../../../.env") });

const getPatientRecord = async (resolver, _, { pending = false, approved = false, ticketId }, { user, res }) => {
  if (!user?.id) {
    throwGraphQLError(res).message("Unauthorized").status(401).throw();
  }
  const statuses = approved ? ["Approved"] : pending ? ["Pending"] : null;
  const result = await Wrapper[resolver](_, {
    userId: user.id, offset: 0, limit: 1, statuses, ...(ticketId == null ? {} : { ticketId }),
  }, { user, res });
  if (result.length === 0) return null;

  const row = result[0];
  const allowedStatuses = approved ? ["Approved"] : pending ? ["Pending"] : ["InProgress", "Revision"];
  if (allowedStatuses.includes(row.status)) {
    await recordPatientAction(user.id, 'PATIENT_RECORD_ACCESS', 'VIEW_OWN_HEALTH_RECORD');
    return row;
  }

  throwGraphQLError(res).message("No active profile found.").status(404).throw();
};


//const BorrowQuery = require("../medical/query.js");

const Query = {
  getActiveUpdateTickets: async (_, __, { user, res }) => {
    if (!user?.id) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    return Wrapper.listActiveUpdateTickets(user.id);
  },

  getUpdateTicket: async (_, { ticketId, requireUnambiguous } = {}, { user, res }) => {
    if (!user?.id) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    if (requireUnambiguous) {
      const tickets = await Wrapper.listActiveUpdateTickets(user.id);
      if (ticketId != null) return tickets.find(ticket => String(ticket.id) === String(ticketId)) ?? null;
      if (tickets.length > 1) {
        throwGraphQLError(res).message("Select the update ticket you want to change.").status(409).throw();
      }
      if (tickets.length === 1) return tickets[0];
    }
    const result = await Wrapper._getUserUpdateTicket(_, {
      userId: user.id, ...(ticketId == null ? {} : { ticketId }),
    }, { user, res });
    return result?.id ? result : null;
  },

  getProfile: (_, args, context) => getPatientRecord("_getUserProfile", _, args, context),

  // Returns the most recent profile record of any status — used by profile display components
  // to show the patient's year level / program / department without requiring an active form.
  getMyProfile: async (_, __, { user, res }) => {
    const result = await Wrapper._getUserProfile(_, { userId: user.id, offset: 0, limit: 1, statuses: null }, { user, res });
    if (result.length === 0) return null;
    return result[0];
  },


  getDentalPhotoRecord: (_, args, context) => getPatientRecord("_getUserDentalPhotoRecord", _, args, context),

  getObgynHistory: (_, args, context) => getPatientRecord("_getUserObgynHistory", _, args, context),

  getLifestyle: (_, args, context) => getPatientRecord("_getUserLifestyle", _, args, context),

  getDentalHistory: (_, args, context) => getPatientRecord("_getUserDentalHistory", _, args, context),
  
  getOralApplianceProfile: (_, args, context) => getPatientRecord("_getUserOralApplianceProfile", _, args, context),

  getEmergencyContact: async (_,  { approved, ticketId }, { user, res }) => {
    const statuses = approved ? ["Approved"] : null;
    const result = await Wrapper._getUserEmergencyContact(_, {userId: user.id, offset: 0, limit: 1, statuses, ...(ticketId == null ? {} : { ticketId })}, { user, res });
    if (result.length === 0) return null;  
    else if ((approved ? ["Approved"] : ["InProgress", "Revision", "Approved"]).includes(result[0].status)) {
      await recordPatientAction(user.id, 'PATIENT_RECORD_ACCESS', 'VIEW_OWN_HEALTH_RECORD');
      return result[0];
    }

    throwGraphQLError(res).message("No active profile found.").status(404).throw();
  },

  getAllergyProfile: (_, args, context) => getPatientRecord("_getUserAllergyProfile", _, args, context),

  getMedicationProfile: (_, args, context) => getPatientRecord("_getUserMedicationProfile", _, args, context),

  getDentalProcedureProfile: (_, args, context) => getPatientRecord("_getUserDentalProcedureProfile", _, args, context),

  getImmunizationProfile: (_, args, context) => getPatientRecord("_getUserImmunizationProfile", _, args, context),

  getOperationProfile: (_, args, context) => getPatientRecord("_getUserOperationProfile", _, args, context),

  getHospitalizationProfile: (_, args, context) => getPatientRecord("_getUserHospitalizationProfile", _, args, context),

  getMedicalHistory: (_, args, context) => getPatientRecord("_getUserMedicalHistory", _, args, context),

  getVisualAcuityProfile: (_, args, context) => getPatientRecord("_getUserVisualAcuityProfile", _, args, context),

  getProcedureDomain: async (_, __, { user, res }) => {
    const result = await Wrapper._getProcedureDomain(_, {}, { user, res });
    return result;
  },

  getDomainCatalogs: async (_, args, { user, res }) => {
    const result = await Wrapper._getDomainCatalogs(_, args, { user, res });
    return result;
  },

  getAllergenCatalogs: async (_, args, { user, res }) => {
    const result = await Wrapper._getAllergenCatalogs(_, args, { user, res });
    return result;
  },

  getOralApplianceCatalogs: async (_, args, { user, res }) => {
    const result = await Wrapper._getOralApplianceCatalogs(_, args, { user, res });
    return result;
  },

  // search
  searchDomainCatalogs: async (_, args, { user, res }) => {
    const result = await Wrapper._searchDomainCatalogs(_, args, { user, res });
    return result;
  },

  searchAllergenCatalogs: async (_, args, { user, res }) => {
    const result = await Wrapper._searchAllergenCatalogs(_, args, { user, res });
    return result;
  },

  searchOralApplianceCatalogs: async (_, args, { user, res }) => {
    const result = await Wrapper._searchOralApplianceCatalogs(_, args, { user, res });
    return result;
  },

  searchEmployeeDepartment: (_, args) => Wrapper._searchEmployeeCatalog("department", args),
  searchEmployeePosition: (_, args) => Wrapper._searchEmployeeCatalog("position", args),

  searchStudentProgram: async (_, args, { user, res }) => {
    const result = await Wrapper._searchStudentProgram(_, args, { user, res });
    return result;
  },

  getPatientBasicInfo: async (_, __, { user, res }) => {
    const row = await Wrapper._getPatientBasicInfo(_, { userId: user.id }, { user, res });
    return row || null;
  },


};


module.exports = Query;
