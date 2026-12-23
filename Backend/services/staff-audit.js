const db = require('../config/query');
const logger = require('../utils/logger');

function recordStaffAction(userId, eventType, action, details = {}, client, targetId = userId) {
  return db.setSystemAuditLog({
    client, eventType, action, actorId: userId, targetId,
    actorType: 'Staff', changedBy: 'Medical', details: JSON.stringify(details),
  });
}

async function withStaffAudit(userId, eventType, action, write, targetId = userId) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { result, details } = await write(client);
    if (details) await recordStaffAction(userId, eventType, action, details, client, targetId);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function recordExternalStaffAction(userId, eventType, action, details) {
  try {
    await recordStaffAction(userId, eventType, action, details);
  } catch {
    logger.error('Failed to record staff audit event', { eventType, action });
  }
}

module.exports = { recordStaffAction, withStaffAudit, recordExternalStaffAction };
