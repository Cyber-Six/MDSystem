jest.mock('../../config/db', () => ({ query: jest.fn() }));
const pool = require('../../config/db');
const jobs = require('./jobs');

test('notification maintenance calls the bounded database cleanup function', async () => {
  pool.query.mockResolvedValue({ rows: [{ removed: 7 }] });
  expect(await jobs.notifications()).toBe('7 expired notifications removed');
  expect(pool.query).toHaveBeenCalledWith('SELECT purge_expired_notifications() AS removed');
});
