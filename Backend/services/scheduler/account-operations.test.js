jest.mock('../../config/query', () => ({ setSystemAuditLog: jest.fn() }));
jest.mock('./patient-deletion', () => ({ deletePatientRecords: jest.fn() }));

const { normalizeConfig, parseManilaDate, searchCandidates } = require('./account-operations');

test('validates and normalizes account operation targets', () => {
  expect(normalizeConfig('semester-inactivation', { branch: 'Both', identities: ['Student', 'Student'] }))
    .toEqual({ branch: 'Both', department: null, identities: ['Student'] });
  expect(normalizeConfig('account-deletion', { ids: ['12', 12] })).toEqual({ ids: [12] });
  expect(() => normalizeConfig('semester-inactivation', { branch: 'Both', department: 'Clinic', identities: ['Student'] })).toThrow();
  expect(() => normalizeConfig('account-deletion', { ids: [0] })).toThrow();
});

test('interprets valid dates in Manila and rejects impossible dates', () => {
  expect(parseManilaDate('2090-02-01T08:01', Date.parse('2090-02-01T00:00:00Z')).toISOString())
    .toBe('2090-02-01T00:01:00.000Z');
  expect(() => parseManilaDate('2090-02-30T08:01')).toThrow();
});

test('search candidates returns rows and total without leaking the window count', async () => {
  const client = { query: jest.fn().mockResolvedValue({ rows: [{ id: 12, total: 3 }] }) };
  await expect(searchCandidates(client, { search: ' sample ', offset: 20 })).resolves.toEqual({
    patients: [{ id: 12 }], total: 3,
  });
  expect(client.query).toHaveBeenCalledWith(expect.any(String), ['%sample%', 20, 20]);
});

test('requires two positive whole retention periods and excludes mixed selections', () => {
  const periods = { inactiveMonths: 24, noLoginMonths: 6 };
  expect(normalizeConfig('account-deletion', periods)).toEqual(periods);
  for (const invalid of [{ inactiveMonths: 0 }, { noLoginMonths: 0.5 }, { ids: [1] }, { noLoginMonths: undefined }])
    expect(() => normalizeConfig('account-deletion', { ...periods, ...invalid })).toThrow();
});

test('preview and locked execution match both periods and only successful patient logins', async () => {
  const { retentionMatches } = require('./account-operations');
  const client = { query: jest.fn().mockResolvedValueOnce({ rows: [{ eligible: 2 }] }).mockResolvedValueOnce({ rows: [] }) };
  const config = { inactiveMonths: 24, noLoginMonths: 6 };
  await expect(retentionMatches(client, config)).resolves.toEqual({ eligible: 2 });
  await expect(retentionMatches(client, config, true)).resolves.toEqual([]);
  for (const [sql, args] of client.query.mock.calls) {
    expect(args).toEqual([24, 6]);
    expect(sql).toContain('uc.inactive_since');
    expect(sql).toContain("a.was_successful AND a.type='Patient'");
  }
  expect(client.query.mock.calls[1][0]).toContain('FOR UPDATE OF uc');
});
