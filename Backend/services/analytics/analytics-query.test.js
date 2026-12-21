jest.mock('../../config/db', () => ({ query: jest.fn() }));
jest.mock('../../config/redis', () => ({ getKey: jest.fn().mockResolvedValue(null), setKey: jest.fn().mockResolvedValue('OK') }));

const analytics = require('./analytics-query');
const db = require('../../config/db');

test('exposes query metadata and distinguishes registered queries from unknown ones', async () => {
  expect(analytics.getAvailableQueries().length).toBeGreaterThan(0);
  expect(analytics.hasQuery('consultations-by-type')).toBe(true);
  expect(analytics.hasQuery('not-registered')).toBe(false);
  await expect(analytics.executeQuery('not-registered', 'Both', 'a', 'b')).rejects.toThrow('Unknown query type');
});

test('batch execution isolates unknown metric failures and filter options are deduplicated', async () => {
  await expect(analytics.executeBatchQueries(['missing'], 'Both', 'a', 'b')).resolves.toEqual({ missing: { success: false, error: 'QUERY_FAILED' } });
  db.query.mockResolvedValue({ rows: [] });
  const options = await analytics.getFilterOptions();
  expect(options).toHaveProperty('departments');
  expect(options).toHaveProperty('sexes', ['Male', 'Female', 'Unknown']);
  expect(options.ageGroups.length).toBeGreaterThan(0);
});

test('date-only end bounds include the whole last day (timestamp BETWEEN regression)', async () => {
  expect(analytics.toInclusiveEndBound('2026-11-27')).toBe('2026-11-27 23:59:59.999');
  expect(analytics.toInclusiveEndBound('2026-11-27 10:00:00')).toBe('2026-11-27 10:00:00');

  db.query.mockReset();
  db.query.mockResolvedValue({ rows: [{ type: 'Medical', count: '2' }] });
  const result = await analytics.executeQuery('consultations-by-type', 'Both', '2026-11-27', '2026-11-27');

  const [, params] = db.query.mock.calls[0];
  expect(params.slice(0, 2)).toEqual(['2026-11-27', '2026-11-27 23:59:59.999']);
  expect(result).toMatchObject({ labels: ['Medical'], values: [2], total: 2 });
});

test('recorded department options come only from patient profiles for the branch', async () => {
  db.query.mockReset();
  db.query
    .mockResolvedValueOnce({ rows: [{ department: ' Nursing ' }] })
    .mockResolvedValueOnce({ rows: [{ program: 'BS Computer Science' }, { program: 'Nursing' }] });
  await expect(analytics.getRecordedDepartmentOptions('Manila')).resolves.toEqual(['BS Computer Science', 'Nursing']);
  expect(db.query.mock.calls.every(([, params]) => params[0] === 'Manila')).toBe(true);
});

test('weekday workload follows branch and patient filters and only fills dates in scope', async () => {
  db.query.mockReset();
  db.query.mockResolvedValue({ rows: [{ period: 1, count: '3' }, { period: 6, count: '2' }] });
  const result = await analytics.executeQuery('consultations-by-weekday', 'Manila', '2026-12-19', '2026-12-21', { sex: 'Female' });
  expect(result).toMatchObject({ labels: ['Monday', 'Saturday', 'Sunday'], values: [3, 2, 0], total: 5 });
  const [sql, params] = db.query.mock.calls[0];
  expect(sql).toContain('EXTRACT(ISODOW');
  expect(params.slice(0, 3)).toEqual(['2026-12-19', '2026-12-21 23:59:59.999', 'Manila']);
  expect(params).toContain('female');
});

test('hourly queries preserve clock bounds and keep calendar-only metrics on the selected day', async () => {
  db.query.mockResolvedValue({ rows: [] });
  const args = ['Both', '2026-12-21T08:00:00', '2026-12-21T09:59:59.999', { groupBy: 'hourly' }];
  await analytics.executeQuery('bmi-trends', ...args);
  expect(db.query).toHaveBeenLastCalledWith(expect.stringContaining('HH24:00'), args.slice(1, 3));
  await analytics.executeQuery('appointments-accommodated-trends', ...args);
  expect(db.query).toHaveBeenLastCalledWith(expect.not.stringContaining('HH24:00'), ['2026-12-21', '2026-12-21 23:59:59.999']);
});
