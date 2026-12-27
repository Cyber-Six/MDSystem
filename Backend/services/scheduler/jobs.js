const pool = require('../../config/db');
const { statfs } = require('node:fs/promises');
const today = "(now() AT TIME ZONE 'Asia/Manila')::date";

async function appointments() {
  const { rows } = await pool.query(`WITH closed AS (
    UPDATE "patientSlot" p SET status=CASE WHEN p.status='Pending' THEN 'Expired'::"schedulingStatus"
      ELSE 'NoShow'::"schedulingStatus" END, updated_at=now()
    FROM "ScheduleDateEntity" d WHERE d.id=p."slotEntityId" AND d."scheduledDate" < ${today}
    AND p.status IN ('Pending','Scheduled') AND p.arrived_at IS NULL
    RETURNING p.id,p."patientId",p.status
  ), audited AS (
    INSERT INTO "SystemAuditLog"(event_type,"actorType","targetId",action,details)
    SELECT 'APPOINTMENT_MANAGEMENT','System',"patientId",
      CASE WHEN status='Expired' THEN 'EXPIRE_APPOINTMENT' ELSE 'APPOINTMENT_NO_SHOW' END,
      jsonb_build_object('slotId',id,'previousStatus',CASE WHEN status='Expired' THEN 'Pending' ELSE 'Scheduled' END,
        'newStatus',status,'reason','Past appointment date')
    FROM closed RETURNING id
  ) SELECT count(*) FILTER (WHERE status='Expired') AS expired,
    count(*) FILTER (WHERE status='NoShow') AS missed FROM closed`);
  return rows[0].expired + ' expired, ' + rows[0].missed + ' no-shows';
}

async function inventory() {
  const { rows } = await pool.query(`SELECT count(*) FILTER (WHERE b."expiryDate" <= ${today}) AS expired,
    count(*) FILTER (WHERE b."expiryDate" > ${today}) AS soon
    FROM "MedicineBatch" b WHERE b."expiryDate" <= ${today} + 30
    AND EXISTS (SELECT 1 FROM "MedicineEntity" e WHERE e."batchId"=b.id AND e."transactionId" IS NULL)`);
  return rows[0].expired + ' expired batches, ' + rows[0].soon + ' expiring within 30 days';
}

async function email() {
  const { Queue } = require('bullmq');
  const queue = new Queue('emailQueue', { connection: { ...require('../../config/config').redis,
    enableOfflineQueue: false, maxRetriesPerRequest: 1, retryStrategy: () => null } });
  queue.on('error', () => {});
  try {
    await queue.waitUntilReady();
    const counts = await queue.getJobCounts('failed', 'waiting');
    return counts.failed + ' failed, ' + counts.waiting + ' waiting';
  } finally { await queue.close(); }
}

module.exports = {
  appointments, inventory, email,
  async 'module-activity'() {
    const count = await require('../status-report').captureModuleActivity(pool);
    return `Captured the last 15 minutes of activity for ${count} modules`;
  },
  async storage() {
    const disk = await statfs(process.env.MEDIA_PATH);
    return Math.floor(disk.bavail * disk.bsize / 1048576) + ' MiB available';
  },
  async notifications() {
    const result = await pool.query('SELECT purge_expired_notifications() AS removed');
    return result.rows[0].removed + ' expired notifications removed';
  },
  async staging() { return require('../staging-cleanup').cleanupStagedFiles(); },
  async 'expired-documents'(years) {
    if (!Number.isInteger(years) || years < 1 || years > 100) throw new Error('Invalid retention period');
    const result = await pool.query(`WITH eligible AS (
      SELECT o.document_id FROM document_original o JOIN document_verification v USING(document_id)
      WHERE o.removed_at IS NULL AND v.expires_at <= now() - make_interval(years => $1)
      ORDER BY v.expires_at, o.document_id LIMIT 1000 FOR UPDATE OF o SKIP LOCKED
    ), removed AS (
      UPDATE document_original o SET sealed=NULL, removed_at=now()
      FROM eligible e WHERE o.document_id=e.document_id AND o.removed_at IS NULL
      RETURNING o.document_id
    ) INSERT INTO document_status_event(document_id,action)
      SELECT document_id,'remove_pdf' FROM removed`, [years]);
    return result.rowCount + ' expired PDFs removed after ' + years + ' years';
  },
  async documents() { return require('../document-storage').reconcileDocumentFiles(); },
  async 'data-quality'() {
    const { scan } = require('../operations');
    for (const campus of ['Manila','QuezonCity']) await scan(campus);
    return 'Data quality checks completed';
  },
  async 'urgent-chat'(minutes = 30) {
    const { autoExpireTickets } = require('../../routes/health-chat/resolvers/wrapper/helper');
    const { CHANNEL } = require('../../routes/health-chat/priority-reminders');
    const { createClient } = require('redis');
    const { redis } = require('../../config/config');
    await autoExpireTickets();
    const { rows } = await pool.query(`WITH due AS (
      SELECT id FROM "HealthChat"
      WHERE urgent AND status IN ('Open', 'Ongoing') AND "patientId" IS NOT NULL
        AND "urgencyRequested" AND "urgencyAcknowledgedAt" IS NULL AND "urgencyRemindedAt" IS NULL
        AND "urgencyRaisedAt" <= now() - make_interval(mins => $1)
      ORDER BY "urgencyRaisedAt", id LIMIT 100 FOR UPDATE SKIP LOCKED
    ) UPDATE "HealthChat" hc SET "urgencyRemindedAt" = now()
      FROM due WHERE hc.id = due.id RETURNING hc.id`, [minutes]);
    if (rows.length) {
      const publisher = createClient({
        socket: { host: redis.host, port: redis.port, connectTimeout: 3000, reconnectStrategy: false },
        username: redis.username, password: redis.password, database: redis.database,
      });
      publisher.on('error', () => {});
      try {
        await publisher.connect();
        for (const { id } of rows) await publisher.publish(CHANNEL, String(id));
      } finally {
        if (publisher.isOpen) await publisher.quit();
      }
    }
    return rows.length + ' urgent chats escalated';
  },
  async chat() {
    const { autoExpireTickets } = require('../../routes/health-chat/resolvers/wrapper/helper');
    return (await autoExpireTickets()) + ' chats expired';
  },
};
