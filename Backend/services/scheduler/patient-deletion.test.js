const { deletePatientRecords } = require('./patient-deletion');

test('deletes patient roots after checking dependent tables', async () => {
  const client = { query: jest.fn(async sql => {
    if (sql.includes('information_schema')) return { rows: [] };
    if (sql.startsWith('DELETE FROM "UserCredentials"')) return { rowCount: 1 };
    return { rows: [], rowCount: 0 };
  }) };
  await deletePatientRecords(client, ['12']);
  const deletes = client.query.mock.calls.filter(([sql]) => sql.startsWith('DELETE FROM'));
  expect(deletes.map(([sql]) => sql.match(/"([^"]+)"/)[1])).toEqual(['Patients', 'UsersPersonal', 'UserCredentials']);
});

test('rejects an incomplete credential deletion', async () => {
  const client = { query: jest.fn(async sql => {
    if (sql.includes('information_schema')) return { rows: [] };
    return { rows: [], rowCount: 0 };
  }) };
  await expect(deletePatientRecords(client, ['12'])).rejects.toThrow('Patient deletion count mismatch');
});
