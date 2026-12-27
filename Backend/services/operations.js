const pool = require('../config/db');
const { recordStaffAction } = require('./staff-audit');

const clinics = { Manila: ['Arlegui', 'Casal'], QuezonCity: ['QuezonCity'] };
const today = "(now() AT TIME ZONE 'Asia/Manila')::date";

// Each scan reconciles its campus in one transaction. A failed check leaves prior findings intact.
async function scan(campus, actor) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(81275,hashtext($1))', [campus]);
    await client.query("SET LOCAL statement_timeout='30s'");
    await client.query(
      `CREATE TEMP TABLE current_findings ON COMMIT DROP AS
      SELECT 'Visit' AS rule,id::bigint AS source_id FROM clinic_queue
      WHERE clinic=ANY($1::text[]) AND day<${today} AND state NOT IN ('Completed','Cancelled')
      UNION ALL
      SELECT 'Document',d.id FROM "PatientDocuments" d
      JOIN "UsersPersonal" u ON u.id=d."patientId"
      JOIN document_original o ON o.document_id=d.id
      WHERE u.branch::text=$2 AND o.removed_at IS NULL AND o.revoked_at IS NULL
        AND coalesce(octet_length(o.sealed),0)=0
      UNION ALL
      SELECT 'Inventory',t.id FROM "MedicineTransactionLog" t
      JOIN "MedicineEntity" e ON e."transactionId"=t.id
      JOIN "MedicineBatch" b ON b.id=e."batchId"
      GROUP BY t.id,t.quantity HAVING bool_and(b.location::text=ANY($1::text[]))
        AND count(*) IS DISTINCT FROM t.quantity`,
      [clinics[campus], campus],
    );
    await client.query(
      `UPDATE operations_finding f SET resolved=now()
      WHERE campus=$1 AND resolved IS NULL AND NOT EXISTS
      (SELECT FROM current_findings c WHERE c.rule=f.rule AND c.source_id=f.source_id)`,
      [campus],
    );
    await client.query(
      `INSERT INTO operations_finding(campus,rule,source_id)
      SELECT $1,rule,source_id FROM current_findings
      ON CONFLICT(campus,rule,source_id) DO UPDATE SET resolved=NULL,owner=NULL,detected=now()
      WHERE operations_finding.resolved IS NOT NULL`,
      [campus],
    );
    await client.query('INSERT INTO operations_scan(campus,total) SELECT $1,count(*) FROM current_findings', [
      campus,
    ]);
    if (actor) await recordStaffAction(actor, 'ACCOUNT_SETTINGS', 'SCAN_DATA_QUALITY', { campus }, client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function performance(campus, days) {
  const { rows } = await pool.query(
    `WITH durations AS (
    SELECT 'Queue' AS service,entered AS started,called AS finished FROM clinic_queue
      WHERE clinic=ANY($1::text[]) AND state<>'Cancelled'
    UNION ALL
    SELECT 'Urgent chat',o.raised,o.acknowledged
      FROM operations_urgency o JOIN "HealthChat" h ON h.id=o.chat
      JOIN "UsersPersonal" u ON u.id=h."patientId" WHERE u.branch::text=$2
  ), samples AS (
    SELECT service,extract(epoch FROM finished-started)/60 AS minutes,
      CASE WHEN service='Queue' THEN wait_minutes ELSE chat_minutes END AS target
    FROM durations LEFT JOIN operations_target ON campus=$2
    WHERE started>=now()-make_interval(days=>$3) AND started<=now()
  ) SELECT service,target,count(*)::int AS total,
    count(*) FILTER(WHERE minutes>=0)::int AS measured,
    count(*) FILTER(WHERE minutes BETWEEN 0 AND target)::int AS within,
    round((percentile_cont(0.5) WITHIN GROUP(ORDER BY minutes) FILTER(WHERE minutes>=0))::numeric,1) AS median,
    round((percentile_cont(0.95) WITHIN GROUP(ORDER BY minutes) FILTER(WHERE minutes>=0))::numeric,1) AS p95
    FROM samples GROUP BY service,target ORDER BY service`,
    [clinics[campus], campus, days],
  );
  return rows;
}

module.exports = { clinics, scan, performance };
