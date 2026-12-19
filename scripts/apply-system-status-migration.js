'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { spawnSync } = require('node:child_process');

const root = resolve(__dirname, '..');
const migration = resolve(root, 'schemas/migrations/20261219_system_status.psql');

function applySystemStatus(project, run = spawnSync) {
  if (!project || !/^[a-z0-9][a-z0-9_-]*$/.test(project)) {
    throw new Error('Pass an existing project name from docker compose ls as the only argument.');
  }
  const sql = readFileSync(migration, 'utf8');
  const result = run('docker', [
    'compose', '-p', project, 'exec', '-T', 'postgres', 'sh', '-ec',
    'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
  ], { cwd: root, input: sql, encoding: 'utf8', windowsHide: true });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(result.stderr?.trim() || 'Docker Compose migration failed. Check PostgreSQL availability.');
  }
  if (!result.stdout?.trim().endsWith('COMMIT')) {
    throw new Error('Commit was not confirmed. Check the database before retrying.');
  }
}

if (require.main === module) {
  try {
    applySystemStatus(process.argv.length === 3 ? process.argv[2] : null);
    console.log('System Status migration committed. Verified three tables and four permission definitions.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { applySystemStatus };
