const { withStaffAudit } = require('../services/staff-audit');
const { withPatientAudit } = require('../services/patient-audit');
const pool = require('../config/db');
const { jwtProtect } = require('../config/middleware/jwtProtect');
const { checkCredentialsStatus } = require('../config/middleware/activeCredential');
const { admins } = require('../services/scheduler/automations');

module.exports = function automationInbox(portal) {
  const router = require('express').Router();
  const staff = portal === 'staff';
  router.use(jwtProtect(staff ? 'medical' : 'patient'), checkCredentialsStatus);
  const scope = `"userId"=$1 AND portal=$2 AND "eventType" LIKE 'automation:%'
    AND deleted_at IS NULL AND expires_at>now()
    AND ${staff ? `branch=(SELECT designation FROM (${admins}) a WHERE a.id=$1)` : 'branch IS NULL'}`;

  router.get('/', async (req, res, next) => {
    try {
      const result = await pool.query(`SELECT 'auto:' || id AS id, title, message, created_at AS time,
        read_at IS NULL AS unread, "eventType" AS event
        FROM "NotificationHistory" WHERE ${scope} ORDER BY created_at DESC,id DESC LIMIT 50`,
        [req.user.id, portal]);
      res.set('Cache-Control', 'no-store').json(result.rows);
    } catch (err) { next(err); }
  });

  router.patch('/', async (req, res, next) => {
    const { ids, action } = req.body || {};
    const updates = { read: 'read_at=now()', unread: 'read_at=NULL', delete: 'deleted_at=now()' };
    if (!Array.isArray(ids) || !ids.length || ids.length > 50 ||
        !ids.every(id => typeof id === 'string' && /^auto:[0-9]{1,18}$/.test(id)) ||
        typeof action !== 'string' || !Object.hasOwn(updates, action)) return res.sendStatus(400);
    try {
      const update = (client) => client.query(`UPDATE "NotificationHistory" SET ${updates[action]}
        WHERE ${scope} AND id=ANY($3::bigint[])`, [req.user.id, portal, ids.map(id => id.slice(5))]);
      {
        const auditAction = { read: 'READ_INBOX_ITEMS', unread: 'MARK_INBOX_ITEMS_UNREAD', delete: 'DELETE_INBOX_ITEMS' }[action];
        await (staff ? withStaffAudit : withPatientAudit)(req.user.id, 'NOTICE_CENTER', auditAction, async (client) => {
          const result = await update(client);
          return { result, details: result.rowCount ? { count: result.rowCount } : null };
        });
      }
      res.sendStatus(204);
    } catch (err) { next(err); }
  });
  return router;
};
