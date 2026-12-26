jest.mock('../../config/db', () => ({ query: jest.fn() }));
const pool = require('../../config/db');
const jobs = require('./jobs');

test('PDF retention requires whole years and records the purged IDs atomically', async () => {
  for (const years of [null, 0, -1, 1.5, 101]) {
    await expect(jobs['expired-documents'](years)).rejects.toThrow('Invalid retention');
  }
  expect(pool.query).not.toHaveBeenCalled();
  pool.query.mockResolvedValueOnce({ rowCount: 2 });
  await expect(jobs['expired-documents'](3)).resolves.toMatch(/2 expired PDFs/);
  expect(pool.query).toHaveBeenCalledWith(expect.stringMatching(/expires_at <= now\(\)[\s\S]*sealed=NULL[\s\S]*document_status_event/), [3]);
});

test('notification maintenance calls the bounded database cleanup function', async () => {
  pool.query.mockResolvedValue({ rows: [{ removed: 7 }] });
  expect(await jobs.notifications()).toBe('7 expired notifications removed');
  expect(pool.query).toHaveBeenCalledWith('SELECT purge_expired_notifications() AS removed');
});
