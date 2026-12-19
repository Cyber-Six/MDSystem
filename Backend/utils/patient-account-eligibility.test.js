const eligibility = require('./patient-account-eligibility');

test('requires an approved complete initial medical and personal record', () => {
  expect(eligibility).toContain('FROM "patientUpdateLog" pul');
  expect(eligibility).toContain('pul.scope = \'Both\'');
  expect(eligibility).toContain('pul.status = \'Approved\'');
  expect(eligibility).toContain('FROM "UsersPersonalLog" upl');
  expect(eligibility).toContain('upl.status = \'Approved\'');
});
