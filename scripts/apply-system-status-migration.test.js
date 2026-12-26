const test = require('node:test');
const assert = require('node:assert/strict');
const { applySystemStatus } = require('./apply-system-status-migration');

test('uses the existing postgres service and sends only the transactional migration', () => {
  applySystemStatus('fixture-qa', (command, args, options) => {
    assert.equal(command, 'docker');
    assert.deepEqual(args.slice(0, 6), ['compose', '-p', 'fixture-qa', 'exec', '-T', 'postgres']);
    assert.match(args.at(-1), /ON_ERROR_STOP=1/);
    assert.match(options.input, /^BEGIN;[\s\S]+scheduler_health[\s\S]+CREATE TABLE IF NOT EXISTS status_metric[\s\S]+COMMIT;\s*$/);
    assert.doesNotMatch(options.input, /\b(DROP|TRUNCATE|DELETE|rolesMap)\b/i);
    return { status: 0, stdout: 'DO\nCOMMIT\n' };
  });
});

test('rejects a failed or unconfirmed commit', () => {
  assert.throws(() => applySystemStatus('fixture-qa', () => ({ status: 1, stderr: 'offline' })), /offline/);
  assert.throws(() => applySystemStatus('fixture-qa', () => ({ status: 0, stdout: 'ROLLBACK' })), /not confirmed/);
});

test('never defaults to another Pi project when the project is absent', () => {
  assert.throws(() => applySystemStatus(), /project name/);
  assert.throws(() => applySystemStatus('--help'), /project name/);
});
