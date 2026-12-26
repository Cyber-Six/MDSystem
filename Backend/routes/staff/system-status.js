const router = require('express').Router();
const pool = require('../../config/db');
const { jwtProtect } = require('../../config/middleware/jwtProtect');
const { isMedicalAdmin, getStaffPermissions } = require('../../services/authorization/permit');
const report = require('../../services/status-report');

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
}, jwtProtect('medical'));
for (const section of ['overview', 'services', 'modules', 'history', 'errors', 'security', 'environment']) {
  router.get('/' + section, async (req, res) => {
    try {
      const admin = await isMedicalAdmin(req.user.id);
      const grants = admin ? [] : (await getStaffPermissions(req.user.id)).permissions;
      const allowed = (suffix) =>
        admin ||
        grants.some(
          (grant) =>
            grant.enabled && grant.branch === 'Both' && grant.key === 'system_status_allow_' + suffix,
        );
      if (!allowed('view')) return res.sendStatus(403);
      if (['errors', 'security', 'environment'].includes(section) && !allowed(section))
        return res.sendStatus(403);
      let options;
      if (section === 'overview') options = { errors: allowed('errors'), security: allowed('security') };
      if (section === 'errors') {
        const { days = '1', offset = '0', module, source, code, severity } = req.query;
        if (
          (severity !== undefined && !['High', 'Medium'].includes(severity)) ||
          !['1', '7', '30'].includes(days) ||
          typeof offset !== 'string' ||
          !/^\d{1,5}$/.test(offset) ||
          [module, source, code].some((v) => v !== undefined && (typeof v !== 'string' || v.length > 60))
        )
          return res.sendStatus(400);
        options = { days: Number(days), offset: Number(offset), module, source, code, severity };
      }
      res.json(await report[section](pool, options));
    } catch {
      res.status(503).json({ error: 'STATUS_UNAVAILABLE' });
    }
  });
}
module.exports = router;
