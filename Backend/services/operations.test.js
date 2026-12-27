jest.mock('../config/db', () => ({ connect: jest.fn(), query: jest.fn() }));
jest.mock('./staff-audit', () => ({ recordStaffAction: jest.fn() }));
const db = require('../config/db');
const { scan, performance } = require('./operations');

test('failed scan rolls back and releases its connection', async () => {
  const client = {
    query: jest.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(Error('failed')),
    release: jest.fn(),
  };
  db.connect.mockResolvedValue(client);
  await expect(scan('Manila')).rejects.toThrow('failed');
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.release).toHaveBeenCalledTimes(1);
});

test('scopes the service measurements to the two Manila locations', async () => {
  db.query.mockResolvedValue({ rows: [] });
  await expect(performance('Manila', 30)).resolves.toEqual([]);
  expect(db.query).toHaveBeenCalledWith(expect.stringContaining('operations_urgency'), [
    ['Arlegui', 'Casal'],
    'Manila',
    30,
  ]);
});
