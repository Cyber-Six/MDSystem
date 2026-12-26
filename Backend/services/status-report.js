const { modules } = require('./status-monitor');
const sources = ['Staff API', 'Patient API', 'Scheduler', 'Email worker'];
const operation = "code NOT IN ('DENIED','THROTTLED','MISSING_NOSNIFF','STACK_EXPOSED')";
const failed = operation + " AND code <> 'OK'";
const recent = "last_seen >= now()-interval '24 hours'";
const fresh = (row) => row && Date.now() - new Date(row.seen).getTime() <= 90000;
const health = (value) => (value ? 'Operational' : 'Unavailable');

function stabilize(previous, current) {
  const count = previous?.candidate === current ? previous.count + 1 : 1;
  const threshold =
    current === 'Unavailable' ? 3 : current === 'Operational' && previous?.state === 'Unavailable' ? 2 : 1;
  const state =
    count >= threshold
      ? current
      : current === 'Unavailable'
        ? previous?.state === 'Unavailable'
          ? 'Unavailable'
          : 'Degraded'
        : previous.state;
  return { candidate: current, count, state, reported: previous?.reported };
}

async function activity(pool) {
  const { rows } = await pool.query(`SELECT module,
    sum(count)::int AS requests, coalesce(sum(count) FILTER(WHERE ${failed}),0)::int AS failures,
    round(sum(duration_ms)::numeric/sum(count))::int AS latency,
    max(last_seen) FILTER(WHERE code='OK') AS success, max(last_seen) FILTER(WHERE ${failed}) AS error
    FROM status_metric WHERE bucket >= now()-interval '15 minutes'
    AND ${operation} GROUP BY module`);
  return modules.map((name) => {
    const data = rows.find((r) => r.module === name);
    const rate = data ? Math.round((data.failures * 1000) / data.requests) / 10 : 0;
    return {
      name,
      ...data,
      rate,
      state: !data
        ? 'Idle'
        : data.requests >= 20 && rate >= 5
          ? 'Degraded'
          : data.error && (!data.success || data.error > data.success)
            ? 'Warning'
            : data.success
              ? 'Operational'
              : 'Unknown',
    };
  });
}

async function snapshots(pool) {
  const { rows } = await pool.query('SELECT * FROM status_snapshot WHERE source=ANY($1)', [sources]);
  return Object.fromEntries(rows.map((r) => [r.source, r]));
}

async function track(pool, previous) {
  const records = await snapshots(pool);
  const jobs = (
    await pool.query(`SELECT (SELECT max(seen) FROM scheduler_health) AS heartbeat,
    (SELECT count(*)::int FROM schedule_run WHERE status='Running') AS running,
    (SELECT count(*)::int FROM schedule_run WHERE status='Failed' AND started>now()-interval '24 hours') AS failed,
    count(*) FILTER(WHERE enabled AND NOT deleted AND next_run<now()-interval '2 minutes')::int AS overdue
    FROM service_schedule`)
  ).rows[0];
  const services = [];
  const add = (name, state, detail, seen, optional = false) => {
    const next = stabilize(previous.get(name), state);
    services.push({ name, state: next.state, detail, seen, optional });
    previous.set(name, next);
  };
  for (const name of sources) {
    const row = records[name];
    const payload = row?.payload;
    const seen = name === 'Scheduler' ? jobs.heartbeat : row?.seen;
    const detail =
      name === 'Scheduler'
        ? `${jobs.running} running · ${jobs.overdue} overdue · ${jobs.failed} failed in 24h`
        : name === 'Email worker'
          ? `${payload?.backlog ?? '—'} waiting`
          : payload
            ? `v${payload.version} · ${Math.floor(payload.uptime / 60)} min uptime`
            : '';
    add(
      name,
      !seen
        ? 'Unknown'
        : !fresh({ seen }) || payload?.running === false
          ? 'Unavailable'
          : name !== 'Scheduler' && payload?.redis === null
            ? 'Degraded'
            : name === 'Scheduler' && jobs.overdue
              ? 'Warning'
              : 'Operational',
      detail,
      seen,
    );
  }
  const staff = records['Staff API']?.payload || {};
  const { database, redis, storage } = staff;
  add(
    'PostgreSQL',
    health(database),
    database && `${database.latency} ms · ${database.active} active · ${database.waiting} waiting`,
    new Date(),
  );
  add(
    'Redis',
    health(redis),
    redis && `${redis.latency} ms` + (redis.memory ? ` · ${Math.round(redis.memory / 1048576)} MiB` : ''),
    new Date(),
  );
  add(
    'Media storage',
    !storage
      ? 'Unavailable'
      : storage.percent >= 95
        ? 'Degraded'
        : storage.percent >= 80
          ? 'Warning'
          : 'Operational',
    storage && `${storage.percent}% used · ${(storage.bytes / 1073741824).toFixed(1)} GiB`,
    new Date(),
  );
  add(
    'Socket.IO',
    health(Number.isInteger(staff.connections)),
    `${staff.connections ?? '—'} staff connections`,
    new Date(),
  );
  const metrics = await activity(pool);
  for (const name of ['SMTP', 'Email', 'Chatbot', 'Notifications', 'Documents', 'Authentication']) {
    const item = metrics.find((m) => m.name === name);
    const missing =
      name === 'Chatbot' && staff.settings?.some((s) => s.name === 'Chatbot' && s.state === 'Missing');
    add(
      name,
      missing ? 'Not configured' : item.state,
      item.requests
        ? `${item.requests} operations · ${item.failures} failures in 15 min`
        : 'No recent activity',
      item.error && (!item.success || item.error > item.success) ? item.error : item.success,
      true,
    );
  }
  const changes = services.filter((s) => previous.get(s.name).reported !== s.state);
  if (changes.length) {
    await pool.query(
      `INSERT INTO status_transition(service,state)
      SELECT name,state FROM jsonb_to_recordset($1::jsonb) x(name text,state text)
      WHERE state IS DISTINCT FROM (SELECT t.state FROM status_transition t WHERE t.service=x.name ORDER BY seen DESC LIMIT 1)`,
      [JSON.stringify(changes)],
    );
  }
  for (const s of services) previous.get(s.name).reported = s.state;
  await pool.query(
    `INSERT INTO status_snapshot VALUES ('Health',now(),$1)
    ON CONFLICT(source) DO UPDATE SET seen=now(),payload=excluded.payload`,
    [JSON.stringify(services)],
  );
}

async function services(pool) {
  const row = (await pool.query("SELECT * FROM status_snapshot WHERE source='Health'")).rows[0];
  return {
    seen: row?.seen,
    items: (row?.payload || []).map((s) =>
      fresh(row) ? s : { ...s, state: 'Unknown', detail: 'Report is stale' },
    ),
  };
}

async function environment(pool) {
  const records = await snapshots(pool);
  const items = sources.map((name) => ({
    name,
    seen: records[name]?.seen,
    state: fresh(records[name]) ? 'Current' : 'Unknown',
    settings: fresh(records[name]) ? records[name].payload.settings : [],
  }));
  for (const item of items)
    for (const setting of item.settings) {
      if (
        setting.name !== 'Authentication request limit' &&
        items.some((other) =>
          other.settings.some((s) => s.name === setting.name && s.value !== setting.value),
        )
      )
        setting.inconsistent = true;
    }
  return { items };
}

// Review thresholds are local policy. OWASP categories describe the risk, not the threshold.
const signals = {
  DENIED: [10, 'Medium', 'A01', 'Access rejections', 'Check role changes and expired sessions before escalating.'],
  THROTTLED: [5, 'Medium', 'A06', 'Rate limits reached', 'Check retry loops and shared network traffic before changing limits.'],
  MISSING_NOSNIFF: [1, 'Medium', 'A02', 'Missing nosniff header', 'Verify Helmet and the final response headers at the reverse proxy.'],
  STACK_EXPOSED: [1, 'High', 'A02', 'Stack trace in API response', 'Disable public stack traces and review error formatting.'],
  UNEXPECTED: [3, 'High', 'A10', 'Repeated unexpected exceptions', 'Check error handling and recent deployments for this module.'],
  HTTP_FAILURE: [5, 'Medium', 'A10', 'Repeated server errors', 'Check dependency failures and service logs.'],
  GRAPHQL_FAILURE: [5, 'Medium', 'A10', 'Repeated GraphQL errors', 'Review resolver failures and upstream availability.'],
};

async function security(pool) {
  const records = await snapshots(pool);
  const items = sources.flatMap((source) =>
    fresh(records[source])
      ? records[source].payload.findings.map((f) => ({
          owasp: 'A02', ...f, category: 'configuration', source, seen: records[source].seen,
        }))
      : [
          {
            source,
            severity: 'Medium',
            owasp: 'A09',
            seen: records[source]?.seen,
            title: 'Checks unavailable',
            action: 'Verify the process heartbeat.',
          },
        ],
  );
  const runtime = await pool.query(`SELECT source,module,code,sum(count)::int AS count,
    min(first_seen) AS first,max(last_seen) AS seen FROM status_metric
    WHERE bucket BETWEEN date_trunc('minute',now()) - interval '4 minutes' AND date_trunc('minute',now())
    AND code=ANY($1::text[]) GROUP BY source,module,code`, [Object.keys(signals)]);
  for (const row of runtime.rows) {
    const [threshold, severity, category, title, action] = signals[row.code];
    if (row.count < threshold) continue;
    const auth = row.module === 'Authentication' && ['DENIED', 'THROTTLED'].includes(row.code);
    items.push({
      source: row.source, module: row.module, first: row.first, seen: row.seen,
      severity, title, action, owasp: auth ? 'A07' : category,
      evidence: `${row.count} events across the current minute and previous four. Alert threshold ≥ ${threshold}.`,
    });
  }
  const { rows } =
    await pool.query(`SELECT source,code,sum(count)::int AS count,min(first_seen) AS first,max(last_seen) AS seen
    FROM status_metric WHERE bucket>=date_trunc('minute',now()-interval '24 hours')
    AND ${recent} AND code IN ('DENIED','THROTTLED') GROUP BY source,code`);
  for (const row of rows)
    items.push({
      source: row.source,
      seen: row.seen,
      first: row.first,
      severity: row.count >= 50 ? 'Medium' : 'Informational',
      title: `${row.count} ${row.code === 'DENIED' ? 'access rejections' : 'rate limits'} in 24 hours`,
      action: 'Review authentication and access patterns. Counts alone do not establish abuse.',
    });
  const health = await services(pool);
  const storage = health.items.find((s) => s.name === 'Media storage');
  if (storage && ['Degraded', 'Warning', 'Unavailable'].includes(storage.state)) {
    items.push({
      source: 'Media storage',
      seen: storage.seen,
      severity: storage.state === 'Warning' ? 'Medium' : 'High',
      title: 'Storage capacity or access warning',
      action: 'Verify free space and the application volume permissions.',
    });
  }
  const cleanup = (
    await pool.query(`SELECT count(*)::int AS overdue,min(next_run) AS first
    FROM service_schedule WHERE enabled AND NOT deleted AND next_run<now()-interval '2 minutes'
      AND COALESCE(source_job,job) IN ('staging','notifications')`)
  ).rows[0];
  if (cleanup?.overdue)
    items.push({
      source: 'Scheduler',
      seen: new Date(),
      first: cleanup.first,
      severity: 'Medium',
      title: 'Overdue cleanup jobs',
      action: 'Check the scheduler heartbeat and execution history.',
    });
  const rank = { Critical: 0, High: 1, Medium: 2, Informational: 3 };
  items.sort((a, b) => rank[a.severity] - rank[b.severity] || Number(!!b.evidence) - Number(!!a.evidence));
  return { items };
}

async function errors(pool, { days, offset, module, source, code, severity }) {
  const result = await pool.query(
    `WITH grouped AS (
    SELECT source,module,code,sum(count)::int AS count,min(first_seen) AS first,max(last_seen) AS last,
      (array_agg(reference ORDER BY last_seen DESC))[1] AS reference
    FROM status_metric WHERE bucket>=now()-$1*interval '1 day' AND ${failed}
    AND ($2::text IS NULL OR module=$2) AND ($3::text IS NULL OR source=$3) AND ($4::text IS NULL OR code=$4)
    AND ($6::text IS NULL OR (CASE WHEN code IN ('DELIVERY_FAILURE','DISCONNECTED') THEN 'Medium' ELSE 'High' END)=$6)
    GROUP BY source,module,code)
    SELECT g.*,EXISTS(SELECT 1 FROM status_metric m WHERE m.source=g.source AND m.module=g.module
      AND m.code='OK' AND m.bucket>=date_trunc('minute',g.last) AND m.last_seen>g.last) AS recovered
    FROM grouped g ORDER BY last DESC,source,module,code LIMIT 51 OFFSET $5`,
    [days, module, source, code, offset, severity],
  );
  return { items: result.rows.slice(0, 50), more: result.rows.length > 50, modules, sources };
}

async function history(pool) {
  return {
    items: (await pool.query('SELECT service,state,seen FROM status_transition ORDER BY seen DESC LIMIT 50'))
      .rows,
  };
}

async function captureModuleActivity(pool) {
  const items = await activity(pool);
  await pool.query(`
    INSERT INTO status_snapshot (source, seen, payload)
    VALUES ('Module Activity', now(), $1::jsonb)
    ON CONFLICT (source) DO UPDATE SET seen = EXCLUDED.seen, payload = EXCLUDED.payload
  `, [JSON.stringify({ items })]);
  return items.length;
}

async function moduleActivity(pool) {
  const { rows: [snapshot] } = await pool.query(
    "SELECT seen,payload FROM status_snapshot WHERE source='Module Activity'",
  );
  const items = snapshot ? snapshot.payload.items : await activity(pool);
  const records = await snapshots(pool);
  const chatbotSettings = sources.slice(0, 2).map((source) =>
    fresh(records[source])
      ? records[source].payload.settings?.find((setting) => setting.name === 'Chatbot')?.state
      : undefined,
  );
  const chatbotState = chatbotSettings.every((state) => state === 'Missing')
    ? 'Not configured'
    : chatbotSettings.includes('Configured') ? null : 'Unknown';
  return {
    items: items.map((item) => item.name === 'Chatbot'
      ? { ...item, state: chatbotState ?? item.state, configurationChecked: true }
      : item),
    seen: snapshot ? snapshot.seen : new Date(),
    scheduled: Boolean(snapshot),
  };
}

async function overview(pool, grants) {
  const { items, seen } = await services(pool);
  const windows = (
    await pool.query(`SELECT run_at AS start,ends_at AS finish,run_at<=now() AS active
    FROM service_schedule WHERE enabled AND NOT deleted AND ends_at>now()
    AND COALESCE(source_job,job)='maintenance' ORDER BY run_at LIMIT 5`)
  ).rows;
  const required = items.filter((s) => !s.optional);
  const state = required.some((s) => s.state === 'Unavailable')
    ? 'Unavailable'
    : items.some((s) => ['Degraded', 'Warning'].includes(s.state))
      ? 'Degraded'
      : !required.length || required.some((s) => s.state === 'Unknown')
        ? 'Unknown'
        : windows.some((w) => w.active)
          ? 'Maintenance'
          : 'Operational';
  const data = {
    seen,
    state,
    windows,
    healthy: required.filter((s) => s.state === 'Operational').length,
    total: required.length,
    affected: items.filter(
      (s) =>
        ['Degraded', 'Warning', 'Unavailable'].includes(s.state) || (!s.optional && s.state === 'Unknown'),
    ),
  };
  if (grants.errors)
    data.trend = (
      await pool.query(`SELECT floor(extract(epoch from now()-last_seen)/86400)::int AS day,
    sum(count)::int AS count FROM status_metric WHERE bucket>=now()-interval '7 days' AND ${failed} GROUP BY 1`)
    ).rows;
  if (grants.security)
    data.risks = (await security(pool)).items.filter((i) => i.severity !== 'Informational').length;
  return data;
}
module.exports = {
  track,
  stabilize,
  overview,
  services,
  modules: moduleActivity,
  captureModuleActivity,
  security,
  environment,
  history,
  errors,
};
