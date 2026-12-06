jest.mock('../../../../../config/query.js', () => ({ query: jest.fn(), getUserBranch: jest.fn(), connect: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../../../../utils/logger.js', () => ({ error: jest.fn() }));
jest.mock('../../../../../utils/validator.js', () => ({ ValidateBranchbyUserBranch: jest.fn() }));

const db = require('../../../../../config/query.js');
const validator = require('../../../../../utils/validator.js');
const logger = require('../../../../../utils/logger.js');
const { Query, Mutation } = require('./wrapper.js');
const ctx = (user = { id: 6 }) => ({ user, res: { status: jest.fn().mockReturnThis() } });
const makeClient = responses => ({ query: jest.fn(async sql => {
  const key = /^\s*(SELECT|INSERT|UPDATE|WITH)/.exec(sql)?.[1];
  return key ? responses.shift() : { rows: [], rowCount: 1 };
}), release: jest.fn() });
beforeEach(() => { jest.clearAllMocks(); db.getUserBranch.mockResolvedValue('Manila'); validator.ValidateBranchbyUserBranch.mockReturnValue(true); });

test('available medicine scopes staff and patient projections and respects pagination', async () => {
  db.query.mockResolvedValueOnce({ rows: [{ batchId: 1 }] }).mockResolvedValueOnce({ rows: [{ id: 2 }] });
  expect(await Query._getAvailableMedicine(null, { allowedLocations: ['Casal'] }, ctx({ role: 'medical' }))).toEqual([{ batchId: 1 }]);
  expect(db.query.mock.calls[0][0]).toContain('mb.id AS "batchId"');
  expect(db.query.mock.calls[0][1]).toEqual([['Casal'], 0, 20]);
  expect(await Query._getAvailableMedicine(null, { location: null, offset: 3, limit: 4 }, ctx({ role: 'patient' }))).toEqual([{ id: 2 }]);
  expect(db.query.mock.calls[1][0]).toContain('SELECT DISTINCT ON (mi.id)');
  expect(db.query.mock.calls[1][1]).toEqual([null, 3, 4]);
  db.query.mockResolvedValueOnce({ rows: [] });
  expect(await Query._getAvailableMedicine(null, {}, ctx(null))).toEqual([]);
});

test('request status and patient lists load named items, including empty lists and database failure', async () => {
  db.query.mockResolvedValueOnce({ rows: [{ id: 1 }, { id: 2 }] }).mockResolvedValueOnce({ rows: [{ itemName: 'A' }] }).mockResolvedValueOnce({ rows: [] });
  expect(await Query._getMedicineStatus(null, { patientId: 6 }, ctx())).toEqual([{ id: 1, items: [{ itemName: 'A' }] }, { id: 2, items: [] }]);
  expect(db.query.mock.calls[0][1]).toEqual([6, 0, 20]);
  db.query.mockResolvedValueOnce({ rows: [] });
  expect(await Query._getMedicineRequests(null, { patientId: 6, offset: 1, limit: 2 }, ctx())).toEqual([]);
  expect(db.query.mock.calls[3][1]).toEqual([6, 1, 2, null]);
  db.query.mockResolvedValueOnce({ rows: [{ id: 3 }] }).mockResolvedValueOnce({ rows: [{ itemName: 'C' }] });
  expect(await Query._getMedicineRequests(null, { patientId: 6 }, ctx())).toEqual([{ id: 3, items: [{ itemName: 'C' }] }]);
  db.query.mockRejectedValueOnce(Error('offline'));
  await expect(Query._getMedicineStatus(null, { patientId: 6 }, ctx())).rejects.toThrow('offline');
  expect(logger.error).toHaveBeenCalledWith('Error in _getMedicineStatus:', expect.any(Error));
  db.query.mockRejectedValueOnce(Error('offline'));
  await expect(Query._getMedicineRequests(null, { patientId: 6 }, ctx())).rejects.toThrow('offline');
});

test('ID and staff lists return named items, null or empty results, and propagate query failures', async () => {
  db.query.mockResolvedValueOnce({ rows: [] });
  expect(await Query._getMedicineRequestById(null, { requestId: 8, patientId: 6 }, ctx())).toBeNull();
  expect(db.query.mock.calls[0][0]).toContain('AND mrl."patientId" = $2');
  expect(db.query.mock.calls[0][1]).toEqual([8, 6, null]);
  expect(db.query).toHaveBeenCalledTimes(1);
  db.query.mockResolvedValueOnce({ rows: [{ id: 8 }] }).mockResolvedValueOnce({ rows: [{ itemName: 'B' }] });
  expect(await Query._getMedicineRequestById(null, { requestId: 8, patientId: 6 }, ctx())).toEqual({ id: 8, items: [{ itemName: 'B' }] });
  db.query.mockResolvedValueOnce({ rows: [{ id: 9 }] }).mockResolvedValueOnce({ rows: [] });
  expect(await Query._getAllMedicineRequests(null, { allowedLocations: ['Arlegui', 'Casal'], status: 'Pending', offset: 2, limit: 3 }, ctx())).toEqual([{ id: 9, items: [] }]);
  expect(db.query.mock.calls[3][1]).toEqual([['Arlegui', 'Casal'], 'Pending', 2, 3]);
  expect(db.query.mock.calls[3][0]).toContain('mrl.location::text = ANY($1::text[])');
  db.query.mockResolvedValueOnce({ rows: [] });
  expect(await Query._getAllMedicineRequests(null, {}, ctx())).toEqual([]);
  expect(db.query.mock.calls[5][1]).toEqual([undefined, undefined, 0, 50]);
  db.query.mockRejectedValueOnce(Error('offline'));
  await expect(Query._getMedicineRequestById(null, { requestId: 8, patientId: 6 }, ctx())).rejects.toThrow('offline');
  db.query.mockRejectedValueOnce(Error('offline'));
  await expect(Query._getAllMedicineRequests(null, {}, ctx())).rejects.toThrow('offline');
});

test('creation validates caller, items, and patient branch before connecting', async () => {
  await expect(Mutation._createMedicineRequest(null, { patientId: 6, input: { items: [] } }, ctx(null))).rejects.toThrow('Unauthorized');
  await expect(Mutation._createMedicineRequest(null, { patientId: 6, input: { items: null } }, ctx())).rejects.toThrow('At least one medicine item');
  await expect(Mutation._createMedicineRequest(null, { patientId: 6, input: { items: [] } }, ctx())).rejects.toThrow('At least one medicine item');
  validator.ValidateBranchbyUserBranch.mockReturnValueOnce(false);
  await expect(Mutation._createMedicineRequest(null, { patientId: 6, input: { items: [{ batchId: 1 }] , location: 'QuezonCity' } }, ctx())).rejects.toThrow('Invalid location outside your scope');
  expect(db.connect).not.toHaveBeenCalled();
});

test('creation returns named medicine items inside the transaction', async () => {
  const client = makeClient([{ rows: [{ id: 6 }] }, { rows: [] }, { rows: [{ id: 10 }] }, { rows: [] }, { rows: [{ itemName: 'Medicine A' }] }]); db.connect.mockResolvedValueOnce(client);
  const input = { location: 'Manila', purpose: 'Care', items: [{ batchId: 2, quantity: 1 }, { medicineId: 3, quantity: 2 }] };
  expect(await Mutation._createMedicineRequest(null, { patientId: 6, input }, ctx())).toEqual({ id: 10, items: [{ itemName: 'Medicine A' }], replacedRequests: [] });
  expect(client.query.mock.calls[3][1]).toEqual([6, 'Manila', 'Care', null]);
  expect(client.query.mock.calls[4][1]).toEqual([10, 2, 1, 3, 2]);
  expect(client.query).toHaveBeenLastCalledWith('COMMIT'); expect(client.release).toHaveBeenCalled();
  const failed = makeClient([]); failed.query.mockRejectedValueOnce(Error('db failed')); db.connect.mockResolvedValueOnce(failed);
  await expect(Mutation._createMedicineRequest(null, { patientId: 6, input }, ctx())).rejects.toThrow('Database error');
  expect(failed.query).toHaveBeenCalledWith('ROLLBACK'); expect(failed.release).toHaveBeenCalled();
});

test.each([
  [[], 'already have a pending'],
  [['19'], 'pending requests have changed'],
])('a stale or unconfirmed replacement %j leaves pending requests intact', async (ids, expected) => {
  const client = makeClient([{ rows: [{ id: 6 }] }, { rows: [{ id: 12, location: 'Casal' }] }]);
  db.connect.mockResolvedValueOnce(client);
  const input = { location: 'Casal', items: [{ medicineId: 4, quantity: 1 }], replacePendingRequestIds: ids };
  await expect(Mutation._createMedicineRequest(null, { patientId: 6, input }, ctx())).rejects.toThrow(expected);
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(db.setSystemAuditLog).not.toHaveBeenCalled();
});

test('a failed replacement rolls back the cancellation and audit with the new request', async () => {
  const previous = { id: 5, location: 'Casal' };
  const client = makeClient([{ rows: [] }, { rows: [previous] }, { rows: [] }]);
  db.connect.mockResolvedValueOnce(client);
  const input = { location: 'Casal', items: [{ medicineId: 4, quantity: 1 }], replacePendingRequestIds: ['5'] };
  await expect(Mutation._createMedicineRequest(null, { patientId: 6, input }, ctx())).rejects.toThrow('Database error');
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ client, targetId: 6 }));
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining("SET status = 'Cancelled'"), [5]);
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
});

test('status transitions validate caller and allowed target statuses', async () => {
  await expect(Mutation._setStatusMedicineRequest(null, { status: 'Approved' }, ctx(null))).rejects.toThrow('Unauthorized');
  await expect(Mutation._setStatusMedicineRequest(null, { status: 'Pending' }, ctx())).rejects.toThrow('Invalid status');
  const missing = makeClient([{ rows: [] }]); db.connect.mockResolvedValueOnce(missing);
  await expect(Mutation._setStatusMedicineRequest(null, { requestId: 4, patientId: 6, status: 'Approved' }, ctx())).rejects.toThrow('Medicine request not found');
  expect(missing.release).toHaveBeenCalled();
  const denied = makeClient([{ rows: [{ status: 'Completed' }] }]); db.connect.mockResolvedValueOnce(denied);
  await expect(Mutation._setStatusMedicineRequest(null, { requestId: 4, patientId: 6, status: 'Approved' }, ctx())).rejects.toThrow('Cannot transition');
  expect(denied.release).toHaveBeenCalled();
});

test('status changes handle approval and patient cancellation with transaction cleanup', async () => {
  const approved = makeClient([{ rows: [{ status: 'Pending' }] }, { rows: [{ id: 4, status: 'Approved' }] }, { rows: [{ itemName: 'A' }] }]); db.connect.mockResolvedValueOnce(approved);
  expect(await Mutation._setStatusMedicineRequest(null, { requestId: 4, patientId: 6, allowedLocations: ['Casal'], status: 'Approved', approvedBy: 5, notes: 'ready' }, ctx())).toEqual({ id: 4, status: 'Approved', items: [{ itemName: 'A' }] });
  expect(approved.query.mock.calls[1][0]).toContain('location::text = ANY($3::text[])');
  expect(approved.query.mock.calls[1][1]).toEqual([4, 6, ['Casal']]);
  expect(approved.query.mock.calls[2][1]).toEqual(['Approved', 5, 'ready', 4]);
  expect(approved.query).toHaveBeenCalledWith('COMMIT'); expect(approved.release).toHaveBeenCalled();
  const cancelled = makeClient([{ rows: [{ status: 'Approved' }] }, { rows: [{ id: 4, status: 'Cancelled' }] }, { rows: [] }]); db.connect.mockResolvedValueOnce(cancelled);
  expect(await Mutation._setStatusMedicineRequest(null, { requestId: 4, patientId: 6, status: 'Cancelled', approvedBy: null, notes: null }, ctx())).toMatchObject({ status: 'Cancelled' });
  expect(cancelled.query.mock.calls[2][1]).toEqual(['Cancelled', null, 4]);
  const failed = makeClient([{ rows: [{ status: 'Pending' }] }]); failed.query.mockRejectedValueOnce(Error('database down')); db.connect.mockResolvedValueOnce(failed);
  await expect(Mutation._setStatusMedicineRequest(null, { requestId: 4, patientId: 6, status: 'Rejected' }, ctx())).rejects.toThrow('Database error');
  expect(failed.query).toHaveBeenCalledWith('ROLLBACK'); expect(failed.release).toHaveBeenCalled();
});

test('adding medicine requires a pending request, inserts each item and rolls back failures', async () => {
  await expect(Mutation._addMedicineToRequest(null, { requestId: 4, items: [] }, ctx(null))).rejects.toThrow('Unauthorized');
  await expect(Mutation._addMedicineToRequest(null, { requestId: 4, items: null }, ctx())).rejects.toThrow('At least one medicine item');
  await expect(Mutation._addMedicineToRequest(null, { requestId: 4, items: [] }, ctx())).rejects.toThrow('At least one medicine item');
  db.connect.mockResolvedValueOnce(makeClient([{ rows: [] }]));
  await expect(Mutation._addMedicineToRequest(null, { requestId: 4, items: [{ medicineId: 2 }] }, ctx())).rejects.toThrow('Medicine request not found');
  db.connect.mockResolvedValueOnce(makeClient([{ rows: [{ status: 'Approved' }] }]));
  await expect(Mutation._addMedicineToRequest(null, { requestId: 4, items: [{ medicineId: 2 }] }, ctx())).rejects.toThrow('Only Pending requests can be modified');
  const client = makeClient([{ rows: [{ status: 'Pending', patientId: 6 }] }, { rows: [{ id: 1 }] }, { rows: [{ id: 2 }] }, { rows: [{ id: 4 }] }]); db.connect.mockResolvedValueOnce(client);
  db.query.mockResolvedValueOnce({ rows: [{ itemName: 'A' }] });
  expect(await Mutation._addMedicineToRequest(null, { requestId: 4, items: [{ medicineId: 2, quantity: 3 }, { batchId: 3 }] }, ctx())).toEqual({ id: 4, items: [{ itemName: 'A' }] });
  expect(client.query.mock.calls[2][1]).toEqual([4, 2, 3]);
  expect(client.query.mock.calls[3][1]).toEqual([4, 3, 1]);
  expect(client.query).toHaveBeenCalledWith('COMMIT'); expect(client.release).toHaveBeenCalled();
  const empty = makeClient([{ rows: [{ status: 'Pending', patientId: 6 }] }, { rows: [{ id: 1 }] }, { rows: [] }]); db.connect.mockResolvedValueOnce(empty);
  expect(await Mutation._addMedicineToRequest(null, { requestId: 4, items: [{ medicineId: 2 }] }, ctx())).toBeUndefined();
  const failed = makeClient([]); failed.query.mockRejectedValueOnce(Error('write failed')); db.connect.mockResolvedValueOnce(failed);
  await expect(Mutation._addMedicineToRequest(null, { requestId: 4, items: [{ medicineId: 2 }] }, ctx())).rejects.toThrow('Failed to add medicine to request');
  expect(failed.query).toHaveBeenCalledWith('ROLLBACK'); expect(failed.release).toHaveBeenCalled();
});
test('request detail uses the signed-in owner and returns the same absence for foreign and missing records', async () => {
  const records = [{ id: 1, patientId: 6 }, { id: 2, patientId: 7 }];
  db.query.mockImplementation(async (sql, [requestId, patientId]) => {
    if (sql.includes('FROM "MedicineRequestEntity"')) return { rows: [] };
    expect(sql).toMatch(/WHERE mrl\.id = \$1\s+AND mrl\."patientId" = \$2/);
    return { rows: records.filter(row => row.id === requestId && row.patientId === patientId) };
  });
  for (const record of records) {
    await expect(Query._getMedicineRequestById(null, { requestId: record.id, patientId: record.patientId }, ctx())).resolves.toMatchObject(record);
  }
  for (const requestId of [2, 3]) {
    await expect(Query._getMedicineRequestById(null, { requestId, patientId: 6 }, ctx())).resolves.toBeNull();
  }
  db.query.mockReset();
});
