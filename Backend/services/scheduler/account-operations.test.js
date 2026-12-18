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
