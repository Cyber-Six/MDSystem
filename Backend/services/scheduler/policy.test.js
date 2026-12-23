const { timingIssue } = require('./policy');

test('enforces supported timing for schedule actions', () => {
  expect(timingIssue('unknown', true)).toBe('Unknown action.');
  expect(timingIssue('maintenance', true)).toMatch(/one-time/);
  expect(timingIssue('maintenance', false)).toBeNull();
  expect(timingIssue('chat', false)).toMatch(/recurring/);
  expect(timingIssue('chat', true)).toBeNull();
  expect(timingIssue('inventory', true)).toBeNull();
  expect(timingIssue('inventory', false)).toBeNull();
});

test('requires inactivity rules for recurring deletion and selected patients for one-time deletion', () => {
  expect(timingIssue('account-deletion', true, true)).toMatch(/inactivity rules/);
  expect(timingIssue('account-deletion', true, false)).toBeNull();
  expect(timingIssue('account-deletion', false, false)).toMatch(/Select patients/);
  expect(timingIssue('account-deletion', false, true)).toBeNull();
});
