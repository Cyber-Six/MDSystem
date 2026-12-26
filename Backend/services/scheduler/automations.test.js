jest.mock('../../config/db', () => ({ query: jest.fn() }));
const { thresholdFor, rules } = require('./automations');

test.each(Object.keys(rules))('%s thresholds are bounded integers', job => {
  expect(thresholdFor(job)).toBe(rules[job].initial);
  for (const input of ['1', 0, -1, 2.5, rules[job].max + 1]) {
    expect(() => thresholdFor(job, input)).toThrow(RangeError);
  }
});
