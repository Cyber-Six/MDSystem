const fs = require('node:fs/promises');
const path = require('node:path');
const { MEDIA_PATH, isMediaId } = require('../config/multer.js');
const logger = require('../utils/logger.js');

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const INTERVAL_MS = 60 * 60 * 1000;

async function cleanupStagedFiles(now = Date.now()) {
  let removed = 0, failures = 0;
  const owners = await fs.readdir(MEDIA_PATH.staging, { withFileTypes: true });
  for (const owner of owners) {
    if (!owner.isDirectory() || !/^\d+$/.test(owner.name)) continue;
    const directory = path.join(MEDIA_PATH.staging, owner.name);
    try {
      const files = await fs.readdir(directory, { withFileTypes: true });
      for (const file of files) {
        if (!file.isFile() || !isMediaId(path.parse(file.name).name)) continue;
        const filePath = path.join(directory, file.name);
        try {
          const stat = await fs.stat(filePath);
          if (now - Math.max(stat.mtimeMs, stat.ctimeMs) >= MAX_AGE_MS) { await fs.unlink(filePath); removed++; }
        } catch (error) {
          if (error.code !== 'ENOENT') { failures++; logger.warn('Staged file cleanup failed', { code: error.code }); }
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') { failures++; logger.warn('Staging directory cleanup failed', { code: error.code }); }
    }
  }
  if (failures) throw Object.assign(new Error('Staging cleanup incomplete'), { code: 'STAGING_PARTIAL' });
  return removed + ' files removed';
}

function startStagingCleanup() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await cleanupStagedFiles(); }
    catch (error) { if (error.code !== 'ENOENT') logger.error('Staging cleanup failed', { code: error.code }); }
    finally { running = false; }
  };
  void run();
  const timer = setInterval(run, INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}

module.exports = { cleanupStagedFiles, startStagingCleanup };
