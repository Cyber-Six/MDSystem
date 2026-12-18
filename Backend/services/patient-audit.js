const db = require('../config/query');
const logger = require('../utils/logger');

function recordPatientAction(userId, eventType, action, details = {}, client) {
  return db.setSystemAuditLog({
    client, eventType, action, actorId: userId, targetId: userId,
    actorType: 'Patient', changedBy: 'Patient', details: JSON.stringify(details),
  });
}

// For Redis or remote operations whose effects cannot share our transaction.
async function recordExternalPatientAction(userId, eventType, action, details) {
  try {
    await recordPatientAction(userId, eventType, action, details);
  } catch {
    logger.error('Failed to record patient audit event', { eventType, action });
  }
}

async function withPatientAudit(userId, eventType, action, write) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { result, details } = await write(client);
    if (details) await recordPatientAction(userId, eventType, action, details, client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { recordPatientAction, recordExternalPatientAction, withPatientAudit };
