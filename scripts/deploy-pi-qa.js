'use strict';

const fs = require('node:fs');
const { requireSqlFile, validateSchemaInputs } = require('./schema-preflight');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const targets = {
  jrheypena: { directory: '/srv/projects/MDSystem', project: 'mdsystem', tag: 'local' },
  k1taru: { directory: '/srv/projects/MDSystem-qa', project: 'mdsystem-k1taru-qa', tag: 'k1taru-qa' },
};
const resetVolumes = ['postgres-data', 'schema-state'];
const revisionLabel = '{{ index .Config.Labels "org.opencontainers.image.revision" }}';
const qaSqlMigrations = [
  '20261201_manual_consultation_diagnosis.psql',
  '20261205_emr_history_na.psql',
  '20261205_emr_dental_procedure_month.psql',
  '20261205_emr_hospitalization_admission_optional.psql',
  '20261205_medicine_request_transaction.psql',
  '20261207_emr_operation_date_optional.psql',
  '20261207_appointment_scheduler_deletion.psql',
  '20261215_scheduler.psql',
  '20261129_healthchat_active_ticket_unique.psql',
  '20261129_healthchat_message_cursor_index.psql',
  '20261216_staff_actions.psql',
  '20261217_employee_profile_catalogs.psql',
  '20261219_patient_account_access.psql',
  '20261219_system_status.psql',
  '20261219_module_activity_schedule.psql',
  '20261220_document_issuance.psql',
  '20261222_catalog_review.psql',
  '20261222_clinic_queue.psql',
  '20261222_patient_engagement.psql',
  '20261223_document_lifecycle.psql',
  '20261222_security_feed.psql',
  '20261227_healthchat_priority.psql',
  '20261227_operations.psql',
];

function validateOperation(env) {
  const { QA_TARGET: target, QA_OPERATION: operation, GITHUB_EVENT_NAME: event } = env;
  if (!Object.hasOwn(targets, target)) throw new Error('Unknown QA target.');
  const branch = env.QA_BRANCH;
  const manual = event === 'workflow_dispatch' && env.GITHUB_REF?.startsWith('refs/heads/');
  if (operation === 'Delete Database') {
    if (!manual || env.RESET_CONFIRMATION !== 'DELETE_DATABASE') {
      throw new Error('Reset requires a manual run with DELETE_DATABASE.');
    }
  } else if (operation === 'Restart Server') {
    if (!manual) throw new Error('Restarting QA services requires a manual workflow run.');
  } else if (operation !== 'Deploy Server' || !/^[a-f0-9]{40}$/.test(env.QA_REVISION || '') ||
      (!manual && !(event === 'push' && target === 'jrheypena' &&
        ['deployment', 'development'].includes(branch) && env.GITHUB_REF === `refs/heads/${branch}` &&
        env.QA_REVISION === env.GITHUB_SHA))) {
    throw new Error('Expected a verified manual deployment or a push to deployment or development.');
  }
}

function healthUrls(config, project) {
  if (config.name !== project) throw new Error('Compose resolved to the wrong QA project.');
  for (const volume of [...resetVolumes, 'redis-data', 'media-data']) {
    const spec = config.volumes?.[volume];
    if (spec?.name !== `${project}_${volume}` || spec.external ||
        (spec.driver && spec.driver !== 'local') || Object.keys(spec.driver_opts || {}).length) {
      throw new Error(`Volume ${volume} must belong exclusively to QA project ${project}.`);
    }
  }
  for (const [service, source, destination] of [
    ['postgres', 'postgres-data', '/var/lib/postgresql/data'],
    ['schema-init', 'schema-state', '/state'],
    ['redis', 'redis-data', '/data'],
    ['patient', 'media-data', '/app/media'],
    ['staff', 'media-data', '/app/media'],
  ]) {
    const mounts = config.services?.[service]?.volumes || [];
    if (!mounts.some(mount => mount.target === destination && mount.type === 'volume' && mount.source === source)) {
      throw new Error(`Unexpected ${service} storage for QA project ${project}.`);
    }
  }
  return ['patient', 'staff'].map((service, index) => {
    const port = config.services[service].ports?.find(entry =>
      Number(entry.target) === 3000 + index && (!entry.protocol || entry.protocol === 'tcp'));
    if (!port || !['127.0.0.1', '0.0.0.0', undefined].includes(port.host_ip) ||
        !/^\d+$/.test(port.published) || Number(port.published) < 1) {
      throw new Error(`Configure a fixed IPv4 port reachable from localhost for ${service}.`);
    }
    return `http://127.0.0.1:${port.published}/`;
  });
}

function verifiedResetVolumes(project, readDocker) {
  const existing = readDocker(['volume', 'ls', '--format', '{{.Name}}']).split(/\r?\n/);
  const volumes = resetVolumes.map(key => ({ key, name: `${project}_${key}` }))
    .filter(volume => existing.includes(volume.name));
  for (const { key, name } of volumes) {
    const label = '{{ index .Labels "com.docker.compose.project" }}/{{ index .Labels "com.docker.compose.volume" }}';
    if (readDocker(['volume', 'inspect', '--format', label, name]) !== `${project}/${key}`) {
      throw new Error(`Refusing to remove volume ${name} without matching QA Compose ownership.`);
    }
  }
  return volumes.map(volume => volume.name);
}

function requireFrontendUrl(value, name) {
  let url;
  try { url = new URL(value); } catch { throw new Error(`Set the ${name} QA URL in GitHub Actions variables.`); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error(`Invalid ${name} QA URL.`);
  }
}

function recreateQaServices(compose) {
  for (const service of ['postgres', 'redis']) {
    compose('up', '-d', '--wait', '--no-build', '--no-deps', '--force-recreate', service);
  }
  for (const service of ['patient', 'staff', 'email-worker', 'scheduler']) {
    compose('up', '-d', '--no-build', '--no-deps', '--force-recreate', service);
  }
}

function buildQaImage(args, execution) {
  const attempts = 3;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const result = spawnSync('docker', args, {
      ...execution,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 50 * 1024 * 1024,
    });
    const stdout = result.stdout?.toString() || '';
    const stderr = result.stderr?.toString() || '';
    if (stdout) process.stdout.write(stdout);
    if (stderr) process.stderr.write(stderr);
    if (!result.error && result.status === 0) return;

    const output = `${stdout}\n${stderr}`;
    const transientDockerHubTimeout = /TLS handshake timeout/i.test(output);
    if (!transientDockerHubTimeout || attempt === attempts) {
      if (result.error) throw result.error;
      const error = new Error(`Docker image build failed with exit code ${result.status}.`);
      error.status = result.status;
      throw error;
    }
    const delaySeconds = attempt * 5;
    console.warn(`Docker build hit a registry TLS handshake timeout (attempt ${attempt}/${attempts}); retrying in ${delaySeconds}s.`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delaySeconds * 1000);
  }
}

function main(env = process.env) {
  validateOperation(env);
  const { directory, project, tag } = targets[env.QA_TARGET];
  const resetting = env.QA_OPERATION === 'Delete Database';
  const restarting = env.QA_OPERATION === 'Restart Server';
  const image = `mdsystem:${tag}`;
  const execution = {
    cwd: directory,
    env: {
      ...env,
      COMPOSE_PROJECT_NAME: project,
      COMPOSE_FILE: path.join(directory, 'compose.yaml'),
      COMPOSE_ENV_FILES: path.join(directory, '.env'),
      COMPOSE_PROFILES: '',
      MD_SYSTEM_IMAGE: 'mdsystem',
      IMAGE_TAG: tag,
    },
  };
  // Keep the GitHub confirmation out of child processes.
  delete execution.env.RESET_CONFIRMATION;
  fs.accessSync(execution.env.COMPOSE_ENV_FILES, fs.constants.R_OK);
  const run = (file, args, options = {}) => execFileSync(file, args, { ...execution, stdio: 'inherit', ...options });
  const docker = (...args) => run('docker', args);
  const readDocker = args => run('docker', args, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' }).trim();
  const compose = (...args) => docker('compose', ...args);
  const readCompose = (...args) => readDocker(['compose', ...args]);
  const script = (name, ...args) => run(process.execPath, [path.join(__dirname, name), ...args]);
  const config = JSON.parse(readCompose('--profile', 'setup', 'config', '--format', 'json'));
  const urls = healthUrls(config, project);
  if (urls[0] === urls[1]) throw new Error('Patient and staff must use different QA ports.');
  for (const service of ['patient', 'staff', 'email-worker', 'scheduler']) {
    if (config.services[service]?.image !== image) {
      throw new Error(`Configure ${service} to use QA image ${image}.`);
    }
  }

  const schemaDir = path.join(__dirname, '../schemas');
  const additions = path.join(schemaDir, 'MDSystem_additionals.sql');
  if (!restarting) {
    requireSqlFile(additions);
    for (const file of [
      '20261015_employee_category_other.psql',
      '20261129_document_label_description.psql',
      '20261130_prescription_template.psql',
      '20261129_healthchat_document_reference.psql',
      '20261129_healthchat_document_unique_index.psql',
      '20261129_healthchat_message_request_id.psql',
      '20261129_healthchat_message_request_id_index.psql',
      ...qaSqlMigrations,
    ]) requireSqlFile(path.join(schemaDir, 'migrations', file));
  }

  const revision = resetting || restarting ? readDocker(['image', 'inspect', '--format', revisionLabel, image]) : env.QA_REVISION;
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('Deploy a source-labelled QA image before restarting or resetting.');
  const source = resetting || restarting ? 'installed image' : env.QA_BRANCH;
  fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `Target: \`${env.QA_TARGET}\` · Source: \`${source}\` · Revision: \`${revision}\`\n\n`);
  const candidate = `mdsystem:qa-${env.QA_TARGET}-${revision}`;
  if (resetting) {
    validateSchemaInputs(config);
    const volumes = verifiedResetVolumes(project, readDocker);
    compose('--profile', 'setup', 'down', '--remove-orphans');
    for (const volume of volumes) docker('volume', 'rm', volume);
    compose('up', '-d', '--wait', 'postgres', 'redis');
    compose('--profile', 'setup', 'run', '--rm', 'schema-init');
  } else if (!restarting) {
    requireFrontendUrl(env.QA_PATIENT_URL, 'patient');
    requireFrontendUrl(env.QA_STAFF_URL, 'staff');
    buildQaImage([
      'build', '--target', 'runtime', '--tag', candidate,
      '--build-arg', `SOURCE_REVISION=${revision}`,
      '--build-arg', `VITE_PATIENT_BACKEND_URL=${env.QA_PATIENT_URL}`,
      '--build-arg', `VITE_STAFF_BACKEND_URL=${env.QA_STAFF_URL}`,
      ...['VITE_GOOGLE_CLIENT_ID', 'VITE_RECAPTCHA_SITE_KEY'].flatMap(key => [
        '--build-arg', `${key}=${config.services.patient.build?.args?.[key] || ''}`,
      ]),
      path.join(env.GITHUB_WORKSPACE, 'application'),
    ], execution);
  }

  try {
    if (!restarting) {
      script('apply-employee-category-migration.js', path.join(__dirname, '../schemas/migrations/20261015_employee_category_other.psql'));
      script('apply-document-label-migration.js');
      script('apply-prescription-template.js');
      script('apply-health-chat-migrations.js', '--legacy-only');
      for (const file of [...qaSqlMigrations.map(name => path.join(schemaDir, 'migrations', name)), additions]) {
        run('docker', [
          'compose', 'exec', '-T', 'postgres', 'sh', '-ec',
          'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1',
        ], {
          input: fs.readFileSync(file),
          stdio: ['pipe', 'inherit', 'inherit'],
        });
      }
    }
    if (restarting) {
      recreateQaServices(compose);
      fs.appendFileSync(env.GITHUB_STEP_SUMMARY, '- Recreated PostgreSQL, Redis, patient, staff, email-worker, and scheduler containers from the current QA .env.\n');
    } else {
      if (!resetting) docker('image', 'tag', candidate, image);
      compose('up', '-d', '--no-build', '--no-deps', '--force-recreate', 'patient', 'staff', 'email-worker', 'scheduler');
    }
    for (const [index, url] of urls.entries()) {
      const service = ['patient', 'staff'][index];
      run('curl', ['--fail', '--silent', '--show-error', '--retry-all-errors', '--retry', '8',
        '--retry-delay', '5', '--max-time', '10', '--output', '/dev/null', url]);
      fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `- ${service} portal responded at ${url}\n`);
    }
    script('verify-image-revision.js', revision, `patient=${readCompose('ps', '-q', 'patient')}`, `staff=${readCompose('ps', '-q', 'staff')}`);
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY, '- Both portal containers passed image revision verification.\n');
  } catch (error) {
    try { compose('logs', '--tail=100', 'patient', 'staff', 'email-worker', 'scheduler'); } catch { /* Preserve the deploy error. */ }
    throw error;
  }
}

if (require.main === module) main();

module.exports = { healthUrls, qaSqlMigrations, recreateQaServices, validateOperation, verifiedResetVolumes };
