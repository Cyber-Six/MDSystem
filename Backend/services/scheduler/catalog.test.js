jest.mock('../../config/db', () => ({}));
const { catalog } = require('./catalog');
const { rules } = require('./automations');
const jobs = require('./jobs');

test('each schedule has exactly one predefined handler', () => {
  for (const key of Object.keys(catalog)) {
    expect(Number(Object.hasOwn(jobs, key)) + Number(Object.hasOwn(rules, key))).toBe(1);
  }
});

test('every action has a category and supported timing', () => {
  const { policy } = require('./policy');
  const keys = [...Object.keys(catalog), 'maintenance', 'semester-inactivation', 'account-deletion'];
  expect(Object.keys(policy).sort()).toEqual(keys.sort());
  for (const { mode, category } of Object.values(policy)) {
    expect(['recurring', 'once', 'both']).toContain(mode);
    expect(['Technical', 'Administrative', 'Patient care', 'Inventory']).toContain(category);
  }
});
