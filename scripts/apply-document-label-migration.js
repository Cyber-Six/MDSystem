'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const migration = path.join(__dirname, '../schemas/migrations/20261129_document_label_description.psql');
const sql = fs.readFileSync(migration, 'utf8');
const result = spawnSync('docker', [
  'compose', 'exec', '-T', 'postgres', 'sh', '-ec',
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1',
], { input: sql, encoding: 'utf8', windowsHide: true });
if (result.error || result.status !== 0) {
  console.error(result.error?.message || result.stderr || 'Migration failed.');
  process.exitCode = 1;
} else {
  console.log('Document label description migration applied.');
}
