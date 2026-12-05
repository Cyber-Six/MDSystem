'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const sql = fs.readFileSync(path.join(__dirname, '../schemas/migrations/20261130_prescription_template.psql'), 'utf8');
const result = spawnSync('docker', ['compose', 'exec', '-T', 'postgres', 'sh', '-ec',
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1'],
{ input: sql, encoding: 'utf8', windowsHide: true });
if (result.error || result.status !== 0) {
  console.error(result.error?.message || result.stderr || 'Prescription template setup failed.');
  process.exitCode = 1;
} else {
  console.log('Prescription template initialized.');
}
