const Wrapper = require("../wrapper/wrapper.js");
const { throwGraphQLError } = require("../../../../../utils/graphql-helper.js");
const permit = require("../../../../../services/authorization/permit.js");
const logger = require("../../../../../utils/logger.js");

const { isConnectedAnywhere, emitToUserWithAck, notifyUser } = require("../../../../../config/sockets");
const { enqueueNotificationEmail } = require("../../../../../services/email/emailservice.js");
const { findEmailByUserId, setSystemAuditLog } = require("../../../../../config/query.js");
const { getPatientIdByRequestId } = require("../wrapper/helper.js");

async function getRequestLocations(user, res, location) {
  const allowed = await permit.getAuthorizedInventoryLocations(user.id, permit.permissions.medicine_request_allow_view);
  if (!allowed.length || (location && !allowed.includes(location))) {
    throwGraphQLError(res).message("Unauthorized").status(401).throw();
  }
  return location ? [location] : allowed;
}

const Query = {
  getAvailableMedicine: async (_, args, { user, res }) => {
    if (!user) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    const allowedLocations = await getRequestLocations(user, res, args.location);
    return await Wrapper.Query._getAvailableMedicine(_, { ...args, allowedLocations }, { user, res });
  },

  getMedicineRequestById: async (_, args, { user, res }) => {
    if (!user) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    const allowedLocations = await getRequestLocations(user, res);
    const patientId = await getPatientIdByRequestId(args.requestId, allowedLocations);
    if (patientId == null) return null;
    const isPermitted = await permit.isMedicalPermittedPatientBased(user.id, permit.permissions.medicine_request_allow_view, patientId);
    if (!isPermitted) {
      logger.warn("Unauthorized medicine request view attempt by staff " + user.id);
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }
    return await Wrapper.Query._getMedicineRequestById(_, { ...args, patientId, allowedLocations }, { res });
  },

  getMedicineRequests: async (_, args, { user, res }) => {
    if (!user) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    const isPermitted = await permit.isMedicalPermittedPatientBased(user.id, permit.permissions.medicine_request_allow_view, args.patientId);
    if (!isPermitted) {
      logger.warn("Unauthorized medicine request view attempt by staff " + user.id);
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }
    const allowedLocations = await getRequestLocations(user, res);
    const requests = await Wrapper.Query._getMedicineRequests(_, { ...args, allowedLocations }, { res }) || [];
    await setSystemAuditLog({ eventType: 'PATIENT_RECORD_ACCESS', actorId: user.id, actorType: 'Staff', targetId: Number(args.patientId), action: 'VIEW_MEDICINE_REQUESTS', details: JSON.stringify({ section: 'medicine_requests', resultCount: requests.length, offset: args.offset || 0 }), changedBy: 'Medical' });
    return requests;
  },

  getAllMedicineRequests: async (_, args, { user, res }) => {
    if (!user) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    const allowedLocations = await getRequestLocations(user, res, args.location);
    return await Wrapper.Query._getAllMedicineRequests(_, { ...args, allowedLocations }, { res });
  },
};

const Mutation = {
  setStatusMedicineRequest: async (_, { requestId, status, notes }, { user, res }) => {
    if (!user) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    const permission = {
      Approved: permit.permissions.medicine_request_allow_approve,
      Rejected: permit.permissions.medicine_request_allow_approve,
      Cancelled: permit.permissions.medicine_request_allow_cancel,
    }[status];
    if (!permission) throwGraphQLError(res).message("Invalid status").status(403).throw();
    const allowedLocations = await permit.getAuthorizedInventoryLocations(user.id, permission);
    if (!allowedLocations.length) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    const patientId = await getPatientIdByRequestId(requestId, allowedLocations);
    if (patientId == null) throwGraphQLError(res).message("Medicine request not found").status(404).throw();
    const isPermitted = await permit.isMedicalPermittedPatientBased(user.id, permission, patientId);
    if (!isPermitted) {
      logger.warn("Unauthorized medicine request status change attempt by staff " + user.id);
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const result = await Wrapper.Mutation._setStatusMedicineRequest(_, { requestId, patientId, allowedLocations, status, approvedBy: user.id, notes }, { user, res });
    
    // Notify patient: uses notifyUser which respects channel preferences
    // and handles email fallback automatically based on user settings
    try {
      const patientId = result.patientId;

      console.log(`[MEDICINE_REQUEST] 📤 Attempting to notify patient ${patientId} about ${status}`);

      const emailSubject =
        status === 'Approved'  ? 'Medicine Request Approved' :
        status === 'Cancelled' ? 'Medicine Request Cancelled' :
                                 'Medicine Request Rejected';
      const emailBody =
        status === 'Approved'
          ? `Your medicine request <strong>#${requestId}</strong> has been <span style="color:green;font-weight:bold;">approved</span> by the medical staff. You may now proceed to the clinic to collect your medicine.`
          : status === 'Cancelled'
          ? `Your medicine request <strong>#${requestId}</strong> has been <span style="color:orange;font-weight:bold;">cancelled</span> by the medical staff. The reserved stock has been released. Please contact the clinic if you have questions or submit a new request.`
          : `Your medicine request <strong>#${requestId}</strong> has been <span style="color:red;font-weight:bold;">rejected</span> by the medical staff. Please contact the clinic if you believe this is an error or to submit a new request.`;

      const delivery = await notifyUser(
        patientId,
        `medicine:request:${status.toLowerCase()}`,
        { requestId, status, notes },
        { email: null, title: emailSubject, message: emailBody, notes: notes ?? null },
      );

      console.log(`[MEDICINE_REQUEST] ✅ Notification ${delivery} for patient ${patientId}`);
    } catch (notifErr) {
      logger.error("Failed to send medicine request notification:", notifErr);
      console.error('[MEDICINE_REQUEST] ❌ Notification error:', notifErr);
    }
    
    return result;
  },
};

module.exports = { Query, Mutation };
