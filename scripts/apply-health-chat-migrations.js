'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const migrations = [
  'document_reference',
  'document_unique_index',
  'message_request_id',
  'message_request_id_index',
];
const sql = migrations.map(name => fs.readFileSync(
  path.join(__dirname, '../schemas/migrations', `20261129_healthchat_${name}.psql`), 'utf8'
)).concat(process.argv.includes('--legacy-only') ? [] : [
  fs.readFileSync(path.join(__dirname, '../schemas/migrations/20261227_healthchat_priority.psql'), 'utf8'),
]).join('\n');

if (process.argv.includes('--sql')) {
  process.stdout.write(sql);
} else {
  const result = spawnSync('docker', ['compose', 'exec', '-T', 'postgres', 'sh', '-ec',
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1'],
  { input: sql, encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== 0) {
    console.error(result.error?.message || result.stderr || 'Health Chat schema update failed.');
    process.exitCode = 1;
  } else {
    console.log('Health Chat schema updated.');
  }
}
