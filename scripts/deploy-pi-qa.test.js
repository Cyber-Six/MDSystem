'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { load } = require('js-yaml');
const { healthUrls, validateOperation, verifiedResetVolumes } = require('./deploy-pi-qa');

function workflow(name) {
  return load(readFileSync(path.join(__dirname, '../.github/workflows', name + '.yml'), 'utf8'));
}

test('each dispatch uses its own Pi and shares the deployment queue with automatic CI', () => {
  const ci = workflow('ci-auto');
  const shared = workflow('pi-qa');
  const e2e = workflow('playwright-e2e');
  for (const owner of ['jrheypena', 'k1taru']) {
    const workflowName = owner === 'jrheypena' ? 'ci-jrhey124' : 'ci-k1taru';
    const manual = workflow(workflowName);
    assert.equal(manual.name, workflowName);
    assert.equal(manual.jobs.qa.uses, './.github/workflows/pi-qa.yml');
    assert.equal(manual.jobs.qa.with.target, owner);
    assert.equal(manual.jobs.qa.with.branch, '${{ inputs.branch || github.ref_name }}');
    assert.equal(manual.on.workflow_dispatch.inputs.branch.default, undefined);
    assert.deepEqual(manual.on.workflow_dispatch.inputs.operation.options, ['deploy', 'reset-database']);
  }
  assert.equal(ci.jobs['test-and-build']['runs-on'].at(-1), 'mdsystem-jrheypena');
  assert.equal(ci.jobs['deploy-pi'].uses, './.github/workflows/pi-qa.yml');
  assert.deepEqual(ci.on.push.branches, ['development', 'deployment']);
  assert.equal(ci.jobs['deploy-pi'].if,
    "github.event_name == 'push' && (github.ref == 'refs/heads/deployment' || github.ref == 'refs/heads/development')");
  assert.equal(ci.jobs['deploy-pi'].with.target, 'jrheypena');
  assert.equal(ci.jobs['deploy-pi'].with.branch, '${{ github.ref_name }}');
  assert.equal(ci.jobs['deploy-pi'].with.operation, 'deploy');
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
  assert.deepEqual(inputs.operation.options, ['deploy', 'reset-database']);
  assert.equal(inputs.operation.default, 'deploy');
  const manual = manualWorkflow.jobs.qa;
  assert.equal(manual.uses, './.github/workflows/pi-qa.yml');
  assert.deepEqual(manual.with, {
    target: 'jrheypena',
    branch: '${{ inputs.branch || github.ref_name }}',
    operation: '${{ inputs.operation }}',
    confirm_database_reset: '${{ inputs.confirm_database_reset }}',
  });
});

test('pushes to deployment and development deploy their exact commit only to jrheypena', () => {
  const revision = 'a'.repeat(40);
  for (const branch of ['deployment', 'development']) {
    const push = {
      QA_TARGET: 'jrheypena', QA_OPERATION: 'deploy', QA_REVISION: revision, QA_BRANCH: branch,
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
    QA_OPERATION: 'deploy', QA_REVISION: 'a'.repeat(40), QA_BRANCH: 'feature/qa',
    GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/feature/qa',
  };
  for (const target of ['jrheypena', 'k1taru']) {
    assert.doesNotThrow(() => validateOperation({ ...deploy, QA_TARGET: target }));
    assert.throws(() => validateOperation({ ...deploy, QA_TARGET: target, GITHUB_EVENT_NAME: 'push' }));
    assert.throws(() => validateOperation({ ...deploy, QA_TARGET: target, GITHUB_REF: 'refs/tags/qa' }));
  }
});

test('database reset requires the manual event and exact confirmation on both targets', () => {
  for (const target of ['jrheypena', 'k1taru']) {
    const reset = {
      QA_TARGET: target, QA_OPERATION: 'reset-database',
      GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/feature/qa', RESET_CONFIRMATION: 'DELETE_DATABASE',
    };
    assert.doesNotThrow(() => validateOperation(reset));
    assert.throws(() => validateOperation({ ...reset, RESET_CONFIRMATION: '' }));
    assert.throws(() => validateOperation({ ...reset, GITHUB_EVENT_NAME: 'push' }));
    assert.throws(() => validateOperation({ ...reset, GITHUB_REF: 'refs/tags/qa' }));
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
