const pool = require('../../config/db');

async function activeUntil() {
  const { rows } = await pool.query(`SELECT max(ends_at) AS until FROM service_schedule
    WHERE enabled AND NOT deleted AND run_at<=now() AND ends_at>now()
    AND COALESCE(source_job,job)='maintenance'`);
  return rows[0].until;
}

async function patientGate(req, res, next) {
  try {
    const until = await activeUntil();
    if (req.path === '/info/maintenance') return res.set('Cache-Control', 'no-store').json({ until });
    if (!until) return next();
    if (res.locals) res.locals.plannedMaintenance = true;
    res.status(503).set('Cache-Control', 'no-store');
    if (req.method === 'GET' && req.headers.accept?.includes('text/html')) {
      return res.send(`<!doctype html><html lang="en"><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="10">
        <title>Downtime Maintenance</title><main style="font:18px system-ui;text-align:center;margin:20vh auto">
        <h1>Downtime Maintenance</h1><p>Patient access is paused until
        ${until.toLocaleString('en-PH', { timeZone: 'Asia/Manila' })} (Manila time).</p>
        <p>This page will refresh automatically.</p></main></html>`);
    }
    return res.json({ error: 'PATIENT_MAINTENANCE', until });
  } catch (err) { next(err); }
}

function protectSockets(io) {
  io.use(async (socket, next) => {
    if (socket.userRole !== 'patient') return next();
    try { return next(await activeUntil() ? new Error('Downtime Maintenance') : undefined); }
    catch { return next(new Error('Patient access unavailable')); }
  });
  const timer = setInterval(async () => {
    try {
      if (await activeUntil()) io.local.in('role:patient').disconnectSockets(true);
    } catch { /* A failed status check must not disconnect staff. */ }
  }, 3000);
  timer.unref();
  io.httpServer.once('close', () => clearInterval(timer));
}

module.exports = { activeUntil, patientGate, protectSockets };
