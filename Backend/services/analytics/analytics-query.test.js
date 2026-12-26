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

test('Max date bounds use branch restrictions and return null when there are no dated records', async () => {
  db.query.mockResolvedValueOnce({ rows: [{ supply_log: null }] })
    .mockResolvedValueOnce({ rows: [{ startDate: null, endDate: null }] });

  await expect(analytics.getDateBounds('Manila')).resolves.toBeNull();
  expect(db.query).toHaveBeenLastCalledWith(expect.stringContaining('up.branch::text = $1'), ['Manila', ['Arlegui', 'Casal']]);
  expect(db.query.mock.lastCall[0]).not.toContain('SupplyTransactionLog');
});

test('hourly queries preserve clock bounds and keep calendar-only metrics on the selected day', async () => {
  db.query.mockResolvedValue({ rows: [] });
  const args = ['Both', '2026-12-21T08:00:00', '2026-12-21T09:59:59.999', { groupBy: 'hourly' }];
  await analytics.executeQuery('bmi-trends', ...args);
  expect(db.query).toHaveBeenLastCalledWith(expect.stringContaining('HH24:00'), args.slice(1, 3));
  await analytics.executeQuery('appointments-accommodated-trends', ...args);
  expect(db.query).toHaveBeenLastCalledWith(expect.not.stringContaining('HH24:00'), ['2026-12-21', '2026-12-21 23:59:59.999']);
});

test.each([
  'patient-credential-status', 'patient-population-by-branch', 'patients-by-population',
  'patients-by-sex', 'patients-by-age-group', 'students-by-type', 'sex-age-group-matrix',
  'patients-by-program', 'patients-by-department', 'patients-by-position', 'patients-by-employment-category',
])('%s filters account creation before grouping and binds other filters after the dates', async key => {
  db.query.mockResolvedValue({ rows: [] });
  const data = await analytics.executeQuery(key, 'Manila', '2025-07-16', '2025-07-16', { sex: 'Female' });
  const [sql, params] = db.query.mock.calls.at(-1);
  expect(sql).toContain('JOIN "UserCredentials" uc ON uc.id = p.id');
  expect(sql).toContain('uc.created_at BETWEEN $1 AND $2');
  expect(sql).toContain('up."branch" = $3');
  expect(sql).toContain('LOWER($4)');
  expect(params).toEqual(['2025-07-16', '2025-07-16 23:59:59.999', 'Manila', 'female']);
  expect(data.chartContext.title).toContain('Registrations');
});

test('registration counts follow the selected hours across all branches', async () => {
  db.query.mockResolvedValue({ rows: [] });
  const bounds = ['2025-07-16T11:00:00', '2025-07-16T12:59:59.999'];
  const result = await analytics.executeQuery('patient-credential-status', 'Both', ...bounds, { groupBy: 'hourly' });
  expect(db.query).toHaveBeenLastCalledWith(expect.stringContaining('uc.created_at BETWEEN $1 AND $2'), bounds);
  expect(result.total).toBe(0);
});

test('concurrent identical metrics share work and PDF detail stays isolated from dashboard and branch caches', async () => {
  const redis = require('../../config/redis');
  redis.getKey.mockClear();
  db.query.mockReset().mockResolvedValue({ rows: [{ program: 'Example', count: '6', manila: '4', quezon: '2' }] });
  const load = (branch, options) => analytics.executeQuery('consultations-by-program', branch, '2026-01-01', '2026-01-31', options);
  const [detail, duplicate, dashboard, scoped] = await Promise.all([
    load('Both', { pdfDetail: true }), load('Both', { pdfDetail: true }), load('Both'), load('Manila', { pdfDetail: true }),
  ]);
  expect(db.query).toHaveBeenCalledTimes(3);
  expect(new Set(redis.getKey.mock.calls.map(([key]) => key)).size).toBe(3);
  expect(detail).toEqual(duplicate);
  expect(detail.series.map(s => s.values)).toEqual([[4], [2]]);
  expect(dashboard.series).toBeUndefined();
  expect(scoped.series).toBeUndefined();
  expect(db.query.mock.calls.filter(([sql]) => sql.includes('LIMIT 15'))).toHaveLength(1);
});

test('lifestyle statistics retain the lower tied mode, exclude non-smokers and handle empty samples', async () => {
  db.query.mockResolvedValueOnce({ rows: [
    ...[9, 3, 9, 3].map(n => ({ smoker: true, numberOfCigarettesPerDay: String(n), yearsSmoked: null })),
    { smoker: false, numberOfCigarettesPerDay: 50, vapeUser: true, yearsVaping: '1.5' },
  ] });
  const data = await analytics.executeQuery('lifestyle-statistics', 'Both', '2026-07-01', '2026-07-31');
  expect(data.series).toEqual([
    { name: 'Mean', values: [6, 0, 1.5] },
    { name: 'Median', values: [6, 0, 1.5] },
    { name: 'Mode', values: [3, 0, 1.5] },
  ]);
});
