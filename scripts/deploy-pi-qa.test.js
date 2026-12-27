'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { load } = require('js-yaml');
const { healthUrls, qaSqlMigrations, recreateQaServices, validateOperation, verifiedResetVolumes } = require('./deploy-pi-qa');

test('fresh, disposable E2E, and QA setups include both branches’ migrations', () => {
  for (const [file, expectedSql] of [
    ['20261205_emr_hospitalization_admission_optional.psql', /ALTER TABLE "HospitalizationRecord"\s+ALTER COLUMN "admissionDate" DROP NOT NULL/],
    ['20261207_emr_operation_date_optional.psql', /ALTER TABLE "OperationRecord"\s+ALTER COLUMN "operationDate" DROP NOT NULL/],
    ['20261215_scheduler.psql', /CREATE TABLE IF NOT EXISTS service_schedule/],
    ['20261207_appointment_scheduler_deletion.psql', /ALTER TABLE "slotScheduler"\s+ADD COLUMN IF NOT EXISTS "deletedAt"/],
    ['20261129_healthchat_active_ticket_unique.psql', /CREATE UNIQUE INDEX IF NOT EXISTS "HealthChat_one_active_ticket_per_patient"/],
    ['20261129_healthchat_message_cursor_index.psql', /CREATE INDEX CONCURRENTLY IF NOT EXISTS "HealthChatPrompt_chat_stamp_id_idx"/],
    ['20261216_staff_actions.psql', /INSERT INTO "rolesTable"/],
    ['20261217_employee_profile_catalogs.psql', /CREATE TABLE IF NOT EXISTS employee_departments/],
    ['20261219_module_activity_schedule.psql', /VALUES \('module-activity'/],
    ['20261220_document_issuance.psql', /CREATE TABLE IF NOT EXISTS document_original/],
    ['20261222_catalog_review.psql', /CREATE TABLE IF NOT EXISTS catalog_review/],
    ['20261222_clinic_queue.psql', /CREATE TABLE IF NOT EXISTS clinic_queue/],
    ['20261222_patient_engagement.psql', /CREATE TABLE IF NOT EXISTS engagement_task/],
    ['20261223_document_lifecycle.psql', /CREATE TABLE IF NOT EXISTS document_status_event/],
    ['20261227_healthchat_priority.psql', /CREATE TABLE IF NOT EXISTS "HealthChatRestriction"/],
    ['20261227_operations.psql', /CREATE TABLE IF NOT EXISTS operations_target/],
    ['20261222_security_feed.psql', /CREATE TABLE IF NOT EXISTS security_feed_control/],
    ['20261219_system_status.psql', /CREATE TABLE IF NOT EXISTS status_metric/],
    ['20261219_patient_account_access.psql', /ADD COLUMN IF NOT EXISTS "staffDeactivated"[\s\S]*USERS_ALLOW_ACCOUNT_STATUS/],
  ]) {
    assert.equal(qaSqlMigrations.filter(migration => migration === file).length, 1);
    assert.match(readFileSync(path.join(__dirname, '../schemas/migrations', file), 'utf8'), expectedSql);
    for (const composeFile of ['../compose.yaml', '../e2e/compose.yaml']) {
      const compose = load(readFileSync(path.join(__dirname, composeFile), 'utf8'));
      assert.ok(compose.services['schema-init'].command.join('\n').includes(`/schema/migrations/${file}`), composeFile);
    }
  }
});

function workflow(name) {
  return load(readFileSync(path.join(__dirname, '../.github/workflows', name + '.yml'), 'utf8'));
}

test('each dispatch uses its own Pi and shares the deployment queue with automatic CI', () => {
  const ci = workflow('ci-auto');
  const shared = workflow('pi-qa');
  const e2e = workflow('playwright-e2e');
  for (const [name, owner] of [['ci-jrhey124', 'jrheypena'], ['ci-k1taru', 'k1taru']]) {
    const manual = workflow(name);
    assert.equal(manual.name, name);
    assert.equal(manual.jobs.qa.uses, './.github/workflows/pi-qa.yml');
    assert.equal(manual.jobs.qa.with.target, owner);
    assert.equal(manual.jobs.qa.with.branch, '${{ inputs.branch || github.ref_name }}');
    assert.equal(manual.on.workflow_dispatch.inputs.branch.default, undefined);
    assert.deepEqual(manual.on.workflow_dispatch.inputs.operation.options, ['Deploy Server', 'Restart Server', 'Delete Database']);
    assert.equal(manual.on.workflow_dispatch.inputs.operation.default, 'Deploy Server');
    assert.equal(manual.jobs.qa.with.operation, '${{ inputs.operation }}');
    assert.equal(manual.jobs.qa.with.confirm_database_reset, '${{ inputs.confirm_database_reset }}');
  }
  assert.equal(ci.jobs['test-and-build']['runs-on'].at(-1), 'mdsystem-jrheypena');
  assert.equal(ci.jobs['deploy-pi'].uses, './.github/workflows/pi-qa.yml');
  assert.deepEqual(ci.on.push.branches, ['development', 'deployment']);
  assert.equal(ci.jobs['deploy-pi'].if,
    "github.event_name == 'push' && (github.ref == 'refs/heads/deployment' || github.ref == 'refs/heads/development')");
  assert.equal(ci.jobs['deploy-pi'].with.target, 'jrheypena');
  assert.equal(ci.jobs['deploy-pi'].with.branch, '${{ github.ref_name }}');
  assert.equal(ci.jobs['deploy-pi'].with.revision, '${{ github.sha }}');
  assert.equal(ci.jobs['deploy-pi'].with.operation, 'Deploy Server');
  assert.equal(shared.jobs.apply['runs-on'].at(-1), 'mdsystem-${{ inputs.target }}');
  assert.deepEqual(shared.jobs.apply.concurrency, {
    group: 'mdsystem-pi-qa-${{ inputs.target }}',
    'cancel-in-progress': false,
  });
  assert.deepEqual(e2e.on.workflow_dispatch.inputs.target.options, ['jrheypena', 'k1taru']);
  assert.equal(e2e.jobs['disposable-e2e']['runs-on'].at(-1), 'mdsystem-${{ inputs.target }}');
});

test('the jrheypena manual form runs the selected branch independently of automatic CI', () => {
  const ci = workflow('ci-auto');
  const manualWorkflow = workflow('ci-jrhey124');
  const inputs = manualWorkflow.on.workflow_dispatch.inputs;
  assert.equal(ci.on.workflow_dispatch, undefined);
  assert.equal(ci.jobs['manual-pi'], undefined);
  assert.deepEqual(Object.keys(inputs), ['branch', 'operation', 'confirm_database_reset']);
  assert.equal(inputs.branch.default, undefined);
  assert.deepEqual(inputs.operation.options, ['Deploy Server', 'Restart Server', 'Delete Database']);
  assert.equal(inputs.operation.default, 'Deploy Server');
  const manual = manualWorkflow.jobs.qa;
  assert.equal(manual.uses, './.github/workflows/pi-qa.yml');
  assert.deepEqual(manual.with, {
    target: 'jrheypena',
    branch: '${{ inputs.branch || github.ref_name }}',
    operation: '${{ inputs.operation }}',
    confirm_database_reset: '${{ inputs.confirm_database_reset }}',
  });
});

test('automatic CI handles pull requests and pushes without manual dispatch', () => {
  const ci = workflow('ci-auto');
  assert.deepEqual(ci.on.pull_request.branches, ['development', 'deployment']);
  assert.equal(ci.on.workflow_dispatch, undefined);
  assert.equal(ci.jobs['deploy-pi'].needs, 'test-and-build');
});

test('pushes to deployment and development deploy their exact commit only to jrheypena', () => {
  const revision = 'a'.repeat(40);
  for (const branch of ['deployment', 'development']) {
    const push = {
      QA_TARGET: 'jrheypena', QA_OPERATION: 'Deploy Server', QA_REVISION: revision, QA_BRANCH: branch,
      GITHUB_EVENT_NAME: 'push', GITHUB_REF: `refs/heads/${branch}`, GITHUB_SHA: revision,
    };
    assert.doesNotThrow(() => validateOperation(push));
    assert.throws(() => validateOperation({ ...push, QA_TARGET: 'k1taru' }));
    assert.throws(() => validateOperation({ ...push, QA_BRANCH: 'other' }));
    assert.throws(() => validateOperation({ ...push, QA_REVISION: 'b'.repeat(40) }));
  }
});

test('either Pi can deploy a feature branch by manual dispatch', () => {
  const deploy = {
    QA_OPERATION: 'Deploy Server', QA_REVISION: 'a'.repeat(40), QA_BRANCH: 'feature/qa',
    GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/feature/qa',
  };
  for (const target of ['jrheypena', 'k1taru']) {
    assert.doesNotThrow(() => validateOperation({ ...deploy, QA_TARGET: target }));
    assert.throws(() => validateOperation({ ...deploy, QA_TARGET: target, GITHUB_EVENT_NAME: 'push' }));
    assert.throws(() => validateOperation({ ...deploy, QA_TARGET: target, GITHUB_REF: 'refs/tags/qa' }));
  }
});

test('restart recreates dependencies before application containers so they read the current env', () => {
  const commands = [];
  recreateQaServices((...args) => commands.push(args));
  assert.deepEqual(commands, [
    ['up', '-d', '--wait', '--no-build', '--no-deps', '--force-recreate', 'postgres'],
    ['up', '-d', '--wait', '--no-build', '--no-deps', '--force-recreate', 'redis'],
    ['up', '-d', '--no-build', '--no-deps', '--force-recreate', 'patient'],
    ['up', '-d', '--no-build', '--no-deps', '--force-recreate', 'staff'],
    ['up', '-d', '--no-build', '--no-deps', '--force-recreate', 'email-worker'],
    ['up', '-d', '--no-build', '--no-deps', '--force-recreate', 'scheduler'],
  ]);
});

test('database reset requires the manual event and exact confirmation on both targets', () => {
  for (const target of ['jrheypena', 'k1taru']) {
    const reset = {
      QA_TARGET: target, QA_OPERATION: 'Delete Database',
      GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/feature/qa', RESET_CONFIRMATION: 'DELETE_DATABASE',
    };
    assert.doesNotThrow(() => validateOperation(reset));
    assert.throws(() => validateOperation({ ...reset, RESET_CONFIRMATION: '' }));
    assert.throws(() => validateOperation({ ...reset, GITHUB_EVENT_NAME: 'push' }));
    assert.throws(() => validateOperation({ ...reset, GITHUB_REF: 'refs/tags/qa' }));
  }
});

test('server restart requires a manual branch dispatch on either target', () => {
  for (const target of ['jrheypena', 'k1taru']) {
    const restart = {
      QA_TARGET: target, QA_OPERATION: 'Restart Server',
      GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/development',
    };
    assert.doesNotThrow(() => validateOperation(restart));
    assert.throws(() => validateOperation({ ...restart, GITHUB_EVENT_NAME: 'push' }));
    assert.throws(() => validateOperation({ ...restart, GITHUB_REF: 'refs/tags/qa' }));
  }
});

test('reset volume selection protects production, Redis, and media', () => {
  const project = 'mdsystem-k1taru-qa';
  const postgres = project + '_postgres-data';
  const schema = project + '_schema-state';
  const disposableVolumes = [
    'mdsystem_postgres-data', 'mdsystem_schema-state',
    postgres, schema, project + '_redis-data', project + '_media-data',
  ];
  const readDocker = args => {
    assert.equal(args[0], 'volume');
    if (args[1] === 'ls') return disposableVolumes.join('\n');
    assert.ok([postgres, schema].includes(args.at(-1)));
    return project + '/' + args.at(-1).slice(project.length + 1);
  };
  assert.deepEqual(verifiedResetVolumes(project, readDocker), [postgres, schema]);
  assert.throws(() => verifiedResetVolumes(project, args => (
    args[1] === 'ls' ? disposableVolumes.join('\n') : 'mdsystem/postgres-data'
  )), /ownership/);
});

test('health checks follow QA ports and Compose rejects volumes shared with production', () => {
  const project = 'mdsystem-k1taru-qa';
  const volume = (source, target) => ({ type: 'volume', source, target });
  const config = {
    name: project,
    volumes: Object.fromEntries(['postgres-data', 'schema-state', 'redis-data', 'media-data']
      .map(key => [key, { name: project + '_' + key }])),
    services: {
      postgres: { volumes: [volume('postgres-data', '/var/lib/postgresql/data')] },
      redis: { volumes: [volume('redis-data', '/data')] },
      'schema-init': { volumes: [volume('schema-state', '/state')] },
      patient: { volumes: [volume('media-data', '/app/media')], ports: [{ target: 3000, published: '3100' }] },
      staff: { volumes: [volume('media-data', '/app/media')], ports: [{ target: 3001, published: '3101' }] },
    },
  };
  assert.deepEqual(healthUrls(config, project), ['http://127.0.0.1:3100/', 'http://127.0.0.1:3101/']);
  config.volumes['postgres-data'].name = 'mdsystem_postgres-data';
  assert.throws(() => healthUrls(config, project), /exclusively/);
  config.volumes['postgres-data'].name = project + '_postgres-data';
  config.services.postgres.volumes[0].type = 'bind';
  assert.throws(() => healthUrls(config, project), /Unexpected postgres storage/);
});

test('each initializer checks every SQL input before writing, including notification history', () => {
  const { sqlInputs } = require('./schema-preflight');
  for (const file of ['../compose.yaml', '../e2e/compose.yaml']) {
    const setup = load(readFileSync(path.join(__dirname, file), 'utf8')).services['schema-init'];
    const command = setup.command[0];
    const checks = command.slice(0, command.indexOf('psql -h')).match(/\/schema\/[\w./-]+\.p?sql/g);
    const inputs = sqlInputs(command);
    assert.deepEqual(checks, inputs);
    assert.equal(inputs.at(-1), '/schema/MDSystem_additionals.sql');
    assert.ok(setup.volumes.some(m => m.endsWith(':/schema/MDSystem_additionals.sql:ro')));
  }
});

test('reset validates direct mounts and nested migration files before taking down QA', () => {
  const { sqlInputs, validateSchemaInputs } = require('./schema-preflight');
  const command = load(readFileSync(path.join(__dirname, '../compose.yaml'), 'utf8')).services['schema-init'].command;
  const source = path.resolve(__dirname, '../schemas/MDSystem_additionals.sql');
  const volumes = sqlInputs(command[0]).filter(name => !name.includes('/migrations/'))
    .map(target => ({ type: 'bind', source, target }));
  const dir = { type: 'bind', target: '/schema/migrations', source: path.resolve(__dirname, '../schemas/migrations') };
  volumes.push(dir);
  const validate = () => validateSchemaInputs({ services: { 'schema-init': { command, volumes } } });
  validate();
  dir.source = __dirname;
  assert.throws(validate, /required SQL file/);
  dir.source = path.resolve(__dirname, '../schemas/migrations');
  const extra = volumes.find(m => m.target.endsWith('additionals.sql'));
  extra.source = __dirname;
  assert.throws(validate, /required SQL file/);
  extra.source = source;
  command[0] = command[0].replace('-f /schema/MDSystem_additionals.sql', '');
  assert.throws(validate, /Update the installed/);
  const script = readFileSync(path.join(__dirname, 'deploy-pi-qa.js'), 'utf8');
  assert.ok(script.indexOf('validateSchemaInputs(config)') > 0);
  assert.ok(script.indexOf('validateSchemaInputs(config)') < script.indexOf("compose('--profile', 'setup', 'down'"));
});

test('urgent chat runs after scheduler setup in each initializer', () => {
  const scheduler = '20261215_scheduler.psql';
  const urgency = '20261227_healthchat_priority.psql';
  assert.ok(qaSqlMigrations.indexOf(scheduler) < qaSqlMigrations.indexOf(urgency));
  for (const file of ['compose.yaml', 'e2e/compose.yaml']) {
    const yaml = readFileSync(path.join(__dirname, '..', file), 'utf8');
    const migrate = yaml.split(/\r?\n/).filter(line => line.includes('psql -h postgres'));
    const schedulerIndex = migrate.findIndex(line => line.includes(scheduler));
    assert.ok(schedulerIndex >= 0 && schedulerIndex < migrate.findIndex(line => line.includes(urgency)), file);
  }
  const { execFileSync } = require('node:child_process');
  const runner = path.join(__dirname, 'apply-health-chat-migrations.js');
  const legacy = execFileSync(process.execPath, [runner, '--sql', '--legacy-only'], { encoding: 'utf8' });
  assert.match(legacy, /HealthChat/);
  assert.doesNotMatch(legacy, /HealthChatRestriction/);
});

test('operations follows chat priority and document lifecycle in all deployment paths', () => {
  const check = (source, priority, file) => {
    const operations = source.indexOf('20261227_operations.psql');
    for (const prerequisite of [priority, '20261223_document_lifecycle.psql']) {
      const index = source.indexOf(prerequisite);
      assert.ok(index >= 0 && index < operations, file + ' requires ' + prerequisite);
    }
  };
  const priority = '20261227_healthchat_priority.psql';
  check(qaSqlMigrations, priority, 'Pi QA');
  for (const file of ['compose.yaml', 'e2e/compose.yaml', '.github/scripts/deploy-compose.sh']) {
    const lines = readFileSync(path.join(__dirname, '..', file), 'utf8').split(/\r?\n/);
    const ssh = file.endsWith('.sh');
    const sql = lines.filter(line => line.includes(ssh ? '{ cat ' : 'psql -h postgres')).join(' ');
    check(sql, ssh ? 'apply-health-chat-migrations.js --sql' : priority, file);
  }
});
