const db = require('../../config/query');
const { throwGraphQLError } = require('../../utils/graphql-helper');
const logger = require('../../utils/logger');
const { autoExpireTickets } = require('./resolvers/wrapper/helper');

function fail(res, message, status) {
  throwGraphQLError(res).message(message).status(status).throw();
}

async function withPatientLock(patientId, write) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(41027, $1::int)', [patientId]);
    const result = await write(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

async function currentRestrictions(patientId, client = db, actor) {
  const { rows } = await client.query(
    `SELECT scope, MAX("expiresAt") AS "expiresAt",
            ($3::boolean OR BOOL_AND("createdBy" = $2)) AS "canLift"
     FROM "HealthChatRestriction"
     WHERE "patientId" = $1 AND "revokedAt" IS NULL AND "expiresAt" > clock_timestamp()
     GROUP BY scope`, [patientId, actor?.id ?? null, actor?.admin === true]
  );
  return rows.map(row => ({ ...row, expiresAt: new Date(row.expiresAt).toISOString() }));
}

async function assertRequestAllowed(patientId, urgent, res, client) {
  const restrictions = await currentRestrictions(patientId, client);
  const blocked = restrictions.find(row => row.scope === 'ALL')
    || (urgent && restrictions.find(row => row.scope === 'URGENT'));
  if (!blocked) return;
  const feature = blocked.scope === 'ALL' ? 'New Health Chat requests' : 'Urgent Health Chat requests';
  fail(res, `${feature} are suspended until ${blocked.expiresAt}. Contact the clinic for help.`, 403);
}

async function writeRestriction(patientId, { scope, expiresAt, reason }, { user, res }, admin = false) {
  const expiry = expiresAt == null ? null : new Date(expiresAt);
  const explanation = reason?.trim();
  if (!explanation || explanation.length > 500 || (expiry && !(expiry.getTime() > Date.now()))) {
    fail(res, 'Enter a reason of up to 500 characters and a future end time for suspensions.', 400);
  }
  const changed = await withPatientLock(patientId, async client => {
    // Recheck ownership under the same patient lock for restores and replacements.
    const active = await currentRestrictions(patientId, client, { id: user.id, admin });
    if (active.some(row => row.scope === scope && !row.canLift)) {
      fail(res, 'Only the staff member who applied this suspension or an admin can change it.', 403);
    }
    const revoked = await client.query(
      `UPDATE "HealthChatRestriction" SET "revokedAt" = clock_timestamp(), "revokedBy" = $3
       WHERE "patientId" = $1 AND scope = $2 AND "revokedAt" IS NULL AND "expiresAt" > clock_timestamp()`,
      [patientId, scope, user.id]
    );
    if (expiry) {
      await client.query(
        `INSERT INTO "HealthChatRestriction" ("patientId", scope, reason, "createdBy", "expiresAt")
         VALUES ($1, $2, $3, $4, $5)`, [patientId, scope, explanation, user.id, expiry]
      );
    }
    if (!expiry && !revoked.rowCount) return false;
    await db.setSystemAuditLog({
      client, eventType: 'HEALTHCHAT_MANAGEMENT', action: expiry ? 'SUSPEND_CHAT_REQUESTS' : 'RESTORE_CHAT_REQUESTS',
      actorId: user.id, actorType: 'Staff', targetId: patientId, changedBy: 'Medical',
      details: JSON.stringify({ scope, expiresAt: expiry, reason: explanation }),
    });
    return true;
  });
  if (changed) {
    const feature = scope === 'ALL' ? 'New Health Chat requests' : 'Urgent Health Chat requests';
    const message = expiry
      ? `${feature} are suspended until ${expiry.toISOString()}. Contact the clinic for help.`
      : `Your access to ${feature.toLowerCase()} has been restored.`;
    const { notifyUser } = require('../../config/sockets');
    await notifyUser(patientId, 'healthchat:restriction-changed', { message }, {
      title: 'Health Chat access updated', message,
    }, { moduleKey: 'healthChat' }).catch(() => logger.warn('[HEALTHCHAT] Restriction notice delivery failed'));
  }
  return currentRestrictions(patientId, db, { id: user.id, admin });
}

async function updatePriority(patientId, chatId, action, reason, { user, res }, patient = false) {
  const explanation = reason?.trim();
  if (explanation?.length > 500) {
    fail(res, 'Enter a reason of up to 500 characters.', 400);
  }
  await autoExpireTickets(patientId);
  const changed = await withPatientLock(patientId, async client => {
    const { rows: [chat] } = await client.query(
      `SELECT * FROM "HealthChat" WHERE id = $1 AND "patientId" = $2 FOR UPDATE`, [chatId, patientId]
    );
    if (!chat || !['Open', 'Ongoing'].includes(chat.status)) fail(res, 'Active Health Chat request not found.', 404);
    if (patient) {
      if (chat.urgencyRequested || chat.urgent) return false;
      await assertRequestAllowed(patientId, true, res, client);
    }
    if (action === 'RAISE' ? chat.urgent : !chat.urgent) return false;
    if (action === 'ACKNOWLEDGE' && (!chat.urgencyRequested || chat.urgencyAcknowledgedAt)) return false;
    if (action === 'ACKNOWLEDGE') {
      await client.query(
        `UPDATE "HealthChat" SET "urgencyAcknowledgedAt" = clock_timestamp(), "urgencyAcknowledgedBy" = $2 WHERE id = $1`,
        [chatId, user.id]
      );
    } else {
      await client.query(
        `UPDATE "HealthChat" SET urgent = $2, "urgencyRequested" = "urgencyRequested" OR $3,
         "urgencyRaisedAt" = CASE WHEN $2 THEN clock_timestamp() ELSE NULL END, "urgencyRemindedAt" = NULL,
         "urgencyAcknowledgedAt" = CASE WHEN $4::integer IS NOT NULL THEN clock_timestamp() ELSE NULL END,
         "urgencyAcknowledgedBy" = $4 WHERE id = $1`,
        [chatId, action === 'RAISE', patient, action === 'RAISE' && !patient ? user.id : null]
      );
    }
    await db.setSystemAuditLog({
      client, eventType: patient ? 'HEALTHCHAT_ACTIVITY' : 'HEALTHCHAT_MANAGEMENT',
      actorId: user.id, actorType: patient ? 'Patient' : 'Staff', targetId: patientId,
      action: `HEALTHCHAT_PRIORITY_${action}`, changedBy: patient ? 'Patient' : 'Medical',
      details: JSON.stringify({ chatId, reason: explanation }),
    });
    return true;
  });
  if (changed) {
    const { emitToAuthorizedHealthChatStaffByPatient } = require('../../config/sockets');
    await emitToAuthorizedHealthChatStaffByPatient(patientId, 'healthchat:priority-changed', {
      chatId, patientId, urgentActionNeeded: patient && action === 'RAISE',
    });
  }
  return true;
}

module.exports = { currentRestrictions, assertRequestAllowed, updatePriority, writeRestriction };
