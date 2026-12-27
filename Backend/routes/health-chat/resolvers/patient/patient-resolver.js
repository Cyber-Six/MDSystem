const Wrapper = require("../wrapper/wrapper.js");
const { currentRestrictions, updatePriority } = require('../../priority');

const Query = {
  myChatRestrictions: (_, args, { user }) => currentRestrictions(user.id),
  getMyTickets: async (_, args, context) => {
    return await Wrapper.Query._getMyTickets(_, args, context);
  },

  getMyTicket: async (_, args, context) => {
    return await Wrapper.Query._getMyTicket(_, args, context);
  },

  getTicketMessages: async (_, args, context) => {
    return await Wrapper.Query._getTicketMessages(_, args, context);
  }
};

const Mutation = {
  requestChatPriority: (_, { chatId }, context) =>
    updatePriority(context.user.id, chatId, 'RAISE', null, context, true),
  createTicket: async (_, args, context) => {
    return await Wrapper.Mutation._createTicket(_, args, context);
  },

  sendPatientMessage: async (_, args, context) => {
    return await Wrapper.Mutation._sendPatientMessage(_, args, context);
  },

  closeMyTicket: async (_, args, context) => {
    return await Wrapper.Mutation._closeMyTicket(_, args, context);
  },

  extendSession: async (_, args, context) => {
    return await Wrapper.Mutation._extendSession(_, args, { ...context, extenderUserType: 'Patient' });
  }
};

module.exports = { Query, Mutation };
