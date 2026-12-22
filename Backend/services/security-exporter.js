const { setTimeout: delay } = require('node:timers/promises');
const { project, allowed, categories, levels } = require('./security-events');

function config(env) {
  function number(key, fallback, min, max) {
    const n = Number(env[key] ?? fallback);
    if (!Number.isSafeInteger(n) || n < min || n > max) throw Error(key);
    return n;
  }
  const url = new URL(env.SOC_ENDPOINT);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    throw Error('SOC_ENDPOINT');
  const site = env.SOC_SITE;
  if (!site || !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(site)) throw Error('SOC_SITE');
  const selected = env.SOC_CATEGORIES === undefined ? categories : env.SOC_CATEGORIES.split(',').map(s => s.trim());
  const minimum = env.SOC_MIN_SEVERITY ?? 'info';
  if (selected.some(c => !categories.includes(c)) || !levels.includes(minimum)) throw Error('SOC_FILTER');
  const token = env.SOC_TOKEN;
  const actorKey = env.SOC_ACTOR_KEY;
  if (!token || !/^[\x21-\x7e]{24,1024}$/.test(token) ||
      (actorKey && (actorKey.length < 32 || actorKey === token))) throw Error('SOC_CREDENTIALS');
  const interval = number('SOC_INTERVAL_SECONDS',15,1,3600);
  return {
    url, site, token, actorKey, categories:selected, minimum, interval,
    batch:number('SOC_BATCH_SIZE',100,1,500),
    timeout:number('SOC_TIMEOUT_SECONDS',8,1,60),
    maxDelay:number('SOC_MAX_RETRY_SECONDS',Math.max(600,interval),interval,86400),
    retention:number('SOC_RETENTION_HOURS',24,1,720),
  };
}

async function deliver(events, settings, send = fetch) {
  const response = await send(settings.url, {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(settings.timeout*1000),
    headers:{ 'content-type':'application/json', authorization:'Bearer ' + settings.token },
    body:JSON.stringify({ events }),
  });
  await response.body?.cancel();
  if (!response.ok) throw Error('Delivery rejected');
}

// The worker owns a session advisory lock, never a transaction across the network.
async function cycle(client, settings, transport = deliver) {
  const { rows:[control] } = await client.query(`UPDATE security_feed_control SET heartbeat=now()
    RETURNING enabled,failures,coalesce(retry_at>now(),false) AS waiting`);
  await client.query(`WITH expired AS (
    DELETE FROM security_feed WHERE event_id IN (SELECT event_id FROM security_feed
      WHERE queued < now()-make_interval(hours=>$1) ORDER BY queued LIMIT 1000) RETURNING 1
    ) UPDATE security_feed_control SET expired=expired+(SELECT count(*) FROM expired)`, [settings.retention]);
  if (!control.enabled || control.waiting) return control.enabled ? 'backoff' : 'disabled';
  const { rows } = await client.query(`SELECT * FROM security_feed_projection
    WHERE queued >= now()-make_interval(hours=>$2) ORDER BY queued,event_id LIMIT $1`,
    [settings.batch,settings.retention]);
  if (!rows.length) return 'idle';
  const events = [];
  let missing = 0;
  for (const row of rows) {
    const event = project(row,settings);
    if (!event) missing++;
    else if (allowed(event,settings)) events.push(event);
  }
  if (events.length) {
    try { await transport(events,settings); }
    catch {
      const wait = Math.min(settings.maxDelay,settings.interval * (2 ** Math.min(control.failures,17)));
      await client.query(`UPDATE security_feed_control SET failures=failures+1,
        retry_at=now()+make_interval(secs=>$1)`,[wait]);
      return 'failed';
    }
  }
  // A full queue may have replaced a slot during delivery. Only acknowledge exact IDs.
  await client.query(`WITH ack AS (DELETE FROM security_feed WHERE event_id=ANY($1::uuid[]) RETURNING 1)
    UPDATE security_feed_control SET delivered=delivered+$2::int,filtered=filtered+$3::int,
      missing=missing+$4::int, failures=0, retry_at=NULL,
      delivered_at=CASE WHEN $2::int>0 THEN now() ELSE delivered_at END`,
    [rows.map(row=>row.event_id),events.length,rows.length-events.length-missing,missing]);
  return 'processed';
}

async function status(client) {
  const { rows:[health] } = await client.query(`SELECT enabled,capacity,heartbeat,delivered_at,
    retry_at,failures,delivered,filtered,expired,overwritten,missing,
    (SELECT count(*) FROM security_feed) AS pending,
    (SELECT min(queued) FROM security_feed) AS oldest FROM security_feed_control`);
  return health;
}

async function main() {
  const env = process.env;
  const settings = config(env);
  const mode = process.argv[2] || 'run';
  if (!['run','--status','--check'].includes(mode)) throw Error('Unknown mode');
  if (mode === '--check') {
    console.log('Security exporter configuration accepted. No connection attempted.');
    return;
  }
  const { Client } = require('pg');
  const client = new Client({
    host:env.POSTGRES_HOST || 'postgres',database:env.POSTGRES_DB,user:env.SOC_DB_USER,
    password:env.SOC_DB_PASSWORD, application_name:'mdsystem-security-feed',
    statement_timeout:10000, connectionTimeoutMillis:5000,
  });
  if (!env.SOC_DB_USER || !env.SOC_DB_PASSWORD || !env.POSTGRES_DB) throw Error('Database settings missing');
  client.on('error', () => { console.error('Security exporter database disconnected'); process.exit(1); });
  await client.connect();
  try {
    if (mode === '--status') {
      console.log(JSON.stringify(await status(client)));
      return;
    }
    const { rows:[lock] } = await client.query('SELECT pg_try_advisory_lock(91302752) AS acquired');
    if (!lock.acquired) throw Error('Exporter already running');
    const stop = new AbortController();
    for (const signal of ['SIGTERM','SIGINT']) process.once(signal,() => stop.abort());
    while (!stop.signal.aborted) {
      const state = await cycle(client,settings);
      if (state === 'failed') console.error('Security exporter delivery failed. Batch retained.');
      await delay(settings.interval*1000,undefined,{signal:stop.signal}).catch(err => {
        if (err.name !== 'AbortError') throw err;
      });
    }
  } finally { await client.end(); }
}

if (require.main === module) main().catch(() => {
  console.error('Security exporter stopped. Check configuration, migration, permissions and connectivity.');
  process.exitCode = 1;
});
module.exports = { config, deliver, cycle, status };
