jest.mock('../../config/db', () => ({}));
const { catalog } = require('./catalog');
const { rules } = require('./automations');
const jobs = require('./jobs');

test('each schedule has exactly one predefined handler', () => {
  for (const key of Object.keys(catalog)) {
    expect(Number(Object.hasOwn(jobs, key)) + Number(Object.hasOwn(rules, key))).toBe(1);
  }
});
