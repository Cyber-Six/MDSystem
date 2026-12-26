jest.mock('../../../../../config/query.js', () => ({ query: jest.fn(), connect: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../../../../utils/graphql-helper.js', () => ({ GraphQLError: Error, throwGraphQLError: jest.fn(() => { const c = { message: jest.fn(), status: jest.fn(), throw: jest.fn() }; c.message.mockReturnValue(c); c.status.mockReturnValue(c); c.throw.mockImplementation(() => { throw new Error(`${c.status.mock.lastCall[0]}:${c.message.mock.lastCall[0]}`); }); return c; }) }));
jest.mock('./helper.js', () => ({ validateItemActive: jest.fn() }));
jest.mock('../../../../../utils/logger.js', () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn() }));
jest.mock('../../../../../config/sockets', () => ({ emitInventoryStockChanged: jest.fn() }));

const db = require('../../../../../config/query.js');
const { Query, Mutation } = require('./wrapper.js');

beforeEach(() => jest.clearAllMocks());

test.each([
  ['_addMedicalSupply', { quantity: 0 }],
  ['_addMedicalSupply', { quantity: -1 }],
  ['_addSupplyBatch', { initialQuantity: 0 }],
  ['_addSupplyBatch', { initialQuantity: -1 }],
])('%s rejects invalid stock before creating a batch (%j)', async (operation, input) => {
  await expect(Mutation[operation](null, { input, receivedBy: 3 }, { user: { id: 3 }, res: {} }))
    .rejects.toThrow('positive integer');
  expect(db.connect).not.toHaveBeenCalled();
  expect(db.setSystemAuditLog).not.toHaveBeenCalled();
});

test('lists and fetches medical items using filters and returns null when an item is absent', async () => {
  db.query.mockResolvedValueOnce({ rows: [{ id: 1, item_name: 'Gauze' }] });
  await expect(Query._getMedicalItems(null, { category: 'Supply', active: true, offset: 4, limit: 6 }, { res: {} })).resolves.toEqual([{ id: 1, item_name: 'Gauze' }]);
  expect(db.query.mock.calls[0][1]).toEqual(['Supply', true, 4, 6]);
  db.query.mockResolvedValueOnce({ rows: [] });
  await expect(Query._getMedicalItem(null, { id: 9 }, { res: {} })).resolves.toBeNull();
});

test('requires boolean stock filters and queries inventory supplies and batches', async () => {
  await expect(Query._getMedicalSupply(null, { medicalItemId: 1 }, { res: {} })).rejects.toThrow('400:Invalid value for availableOnly');
  db.query.mockResolvedValueOnce({ rows: [{ id: 2 }] }).mockResolvedValueOnce({ rows: [{ id: 3 }] });
  await expect(Query._getMedicalSupply(null, { medicalItemId: 1, location: 'Manila', availableOnly: true }, { res: {} })).resolves.toEqual([{ id: 2 }]);
  await expect(Query._getSupplyBatches(null, { supplyItemId: 5, availableOnly: false }, { res: {} })).resolves.toEqual([{ id: 3 }]);
  expect(db.query.mock.calls[0][1]).toEqual([1, 'Manila', true, 0, 20]);
  expect(db.query.mock.calls[1][1]).toEqual([5, undefined, false, 0, 20]);
});

test.each([false, true])('inventory creation audits before commit and rolls back audit failure=%s', async failure => {
  const client = { query: jest.fn(async sql => /^\s*INSERT/.test(sql) ? { rows: [{ id: 42 }] } : { rows: [] }), release: jest.fn() };
  db.connect.mockResolvedValueOnce(client);
  if (failure) db.setSystemAuditLog.mockRejectedValueOnce(Error('audit unavailable'));
  const operation = Mutation._createMedicalItems(null, { input: { item_code: 'GAUZE', item_name: 'Gauze', category: 'Supply' } }, { user: { id: 3 }, res: {} });
  if (failure) await expect(operation).rejects.toThrow('500:Database error');
  else await expect(operation).resolves.toEqual({ id: 42 });
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ client, actorId: 3, targetId: null, action: 'CREATE_MEDICAL_ITEM' }));
  expect(client.query).toHaveBeenLastCalledWith(failure ? 'ROLLBACK' : 'COMMIT');
  expect(client.release).toHaveBeenCalledTimes(1);
});

test.each(['_splitMedicalSupply', '_splitMedicineSupply'])('%s fails closed when the source batch is outside the authorized clinics', async name => {
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }), release: jest.fn() };
  db.connect.mockResolvedValueOnce(client);
  await expect(Mutation[name](null, {
    batchId: 10, input: { targetLocation: 'Arlegui', quantity: 1 }, locations: ['Arlegui', 'Casal'],
  }, { user: { id: 3 }, res: {} })).rejects.toThrow('batch not found');
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('location = ANY($2::"LocationDesignation"[])'), [10, ['Arlegui', 'Casal']]);
  expect(client.query.mock.calls.some(([sql]) => /INSERT|UPDATE "/.test(sql))).toBe(false);
  expect(db.setSystemAuditLog).not.toHaveBeenCalled();
});
