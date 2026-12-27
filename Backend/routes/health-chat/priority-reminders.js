const db = require('../../config/query');
const logger = require('../../utils/logger');

const CHANNEL = 'mdsystem:healthchat:urgent-reminder';

async function subscribeToPriorityReminders(redis) {
  await redis.subscribe(CHANNEL, async message => {
    try {
      const chatId = Number(message);
      if (!Number.isSafeInteger(chatId) || chatId <= 0) return;
      const { rows: [chat] } = await db.query(
        `SELECT "patientId" FROM "HealthChat" WHERE id = $1 AND urgent
         AND status IN ('Open', 'Ongoing') AND "urgencyRemindedAt" IS NOT NULL
         AND "urgencyRequested" AND "urgencyAcknowledgedAt" IS NULL AND "patientId" IS NOT NULL`, [chatId]
      );
      if (!chat) return;
      const { emitToAuthorizedHealthChatStaffByPatient } = require('../../config/sockets/socket-emitter');
      await emitToAuthorizedHealthChatStaffByPatient(chat.patientId, 'healthchat:priority-changed', {
        chatId, patientId: chat.patientId, urgentActionNeeded: true, reminded: true,
      }, { localOnly: true });
    } catch {
      logger.warn('[HEALTHCHAT] Live priority reminder delivery failed');
    }
  });
}

module.exports = { CHANNEL, subscribeToPriorityReminders };
