const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const db = require('../config/db.js');
const { MEDIA_PATH, isMediaId, deleteFile } = require('../config/multer.js');
const logger = require('../utils/logger.js');

const HOUR = 60 * 60 * 1000;
const LOCK_NAMESPACE = 1668244333;
const FILE_REFERENCE = 'SELECT 1 FROM "patientRawDocument" WHERE file = $1 LIMIT 1';

function lockDocumentFile(client, fileId) {
  return client.query('SELECT pg_advisory_xact_lock($1::int, hashtext($2))', [LOCK_NAMESPACE, fileId]);
}

async function deleteUnreferencedDocumentFile(client, fileId) {
  if ((await client.query(FILE_REFERENCE, [fileId])).rows.length === 0) {
    await deleteFile('documents', fileId);
  }
}

async function reconcileDocumentFiles() {
  const directory = MEDIA_PATH.documents;
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const { rows } = await db.query('SELECT DISTINCT file FROM "patientRawDocument" WHERE file IS NOT NULL');
  const referenced = new Set(rows.map(({ file }) => String(file).toLowerCase()));
  const filesOnDisk = new Set();
  let quarantined = 0, failures = 0;

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fileId = path.parse(entry.name).name;
    if (!isMediaId(fileId)) continue;
    filesOnDisk.add(fileId.toLowerCase());
    if (referenced.has(fileId.toLowerCase())) continue;

    const source = path.join(directory, entry.name);
    try {
      const stats = await fs.stat(source);
      if (Date.now() - Math.max(stats.mtimeMs, stats.ctimeMs) < HOUR) continue;
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        // Use the same lock as both upload routes and read references again
        // after acquisition. The directory listing may include an upload in progress.
        await lockDocumentFile(client, fileId.toLowerCase());
        if ((await client.query(FILE_REFERENCE, [fileId.toLowerCase()])).rows.length === 0) {
          const quarantine = path.join(path.dirname(directory), 'document-quarantine');
          await fs.mkdir(quarantine, { recursive: true, mode: 0o700 });
          await fs.rename(source, path.join(quarantine, `${randomUUID()}-${entry.name}`));
          quarantined++;
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      // An application cleanup or a reconciliation on another replica may win.
      if (err.code !== 'ENOENT') {
        failures++;
        logger.warn('Could not reconcile a document attachment', { code: err.code });
      }
    }
  }

  // Count only references still present when checking a fresh directory listing.
  // A submission or cancellation can happen between the initial listings.
  let missing = 0;
  if ([...referenced].some(fileId => !filesOnDisk.has(fileId))) {
    const current = await db.query('SELECT DISTINCT file FROM "patientRawDocument" WHERE file IS NOT NULL');
    const currentFiles = new Set((await fs.readdir(directory, { withFileTypes: true }))
      .filter(entry => entry.isFile())
      .map(entry => path.parse(entry.name).name.toLowerCase()));
    missing = current.rows.filter(({ file }) => !currentFiles.has(String(file).toLowerCase())).length;
  }
  if (quarantined || missing) logger.warn('Document storage reconciliation found discrepancies', { quarantined, missing });
  if (failures) throw Object.assign(new Error('Reconciliation incomplete'), { code: 'DOCUMENT_PARTIAL' });
  return quarantined + ' quarantined, ' + missing + ' missing';
}

function startDocumentReconciliation() {
  let running = false;
  async function run() {
    if (running) return;
    running = true;
    try {
      await reconcileDocumentFiles();
    } catch (err) {
      logger.error('Document storage reconciliation failed', { code: err.code });
    } finally {
      running = false;
    }
  }
  void run();
  const timer = setInterval(run, HOUR);
  timer.unref();
  return () => clearInterval(timer);
}

module.exports = {
  lockDocumentFile,
  deleteUnreferencedDocumentFile,
  reconcileDocumentFiles,
  startDocumentReconciliation,
};
