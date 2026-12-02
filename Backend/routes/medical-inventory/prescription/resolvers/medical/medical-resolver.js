const Wrapper = require("../wrapper/wrapper.js");
const { throwGraphQLError } = require("../../../../../utils/graphql-helper.js");
const permit = require("../../../../../services/authorization/permit.js");
const logger = require("../../../../../utils/logger.js");

const Query = {
  getAvailableMedicine: async (_, { location, offset, limit }, { user, res }) => {
    if (!user) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    const { permitted } = await permit.isMedicalPermitted(user.id, permit.permissions.inventory_allow_prescribe);
    if (!permitted) {
      logger.warn("Unauthorized prescription view attempt by staff " + user.id);
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }
    return await Wrapper.Query._getAvailableMedicine(_, { location, offset, limit }, { user, res });
  },

  getPatientPrescriptions: async (_, { patientId, offset, limit }, { user, res }) => {
    if (!user) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    const isPermitted = await permit.isMedicalPermittedPatientBased(user.id, permit.permissions.inventory_allow_prescribe, patientId, false);
    if (!isPermitted) {
      logger.warn("Unauthorized prescription view attempt by staff " + user.id);
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }
    return await Wrapper.Query._getPatientPrescriptions(_, { patientId, offset, limit }, { user, res });
  },
};

const Mutation = {
  issuePrescription: async (_, { input }, { user, res }) => {
    if (!user) throwGraphQLError(res).message("Unauthorized").status(401).throw();
    const permission = input.requestId != null
      ? permit.permissions.inventory_allow_dispense
      : permit.permissions.inventory_allow_prescribe;
    const isPermitted = await permit.isMedicalPermittedPatientBased(user.id, permission, input.patientId, false);
    if (!isPermitted) {
      logger.warn("Unauthorized prescription issue attempt by staff " + user.id);
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    for (const item of input.items) {
      if (!item || !Number.isInteger(item.batchId) || !Number.isInteger(item.quantity) || item.quantity <= 0) {
        throwGraphQLError(res).message("Each item must include a valid batchId and positive quantity").status(400).throw();
      }
    }
    const locations = await permit.getAuthorizedInventoryLocations(user.id, permission);
    if (!locations.length) throwGraphQLError(res).message("Unauthorized").status(401).throw();

    return Wrapper.Mutation._issuePrescription(_, { input, issuedBy: user.id, locations }, { user, res });
  },
};

module.exports = { Query, Mutation };
