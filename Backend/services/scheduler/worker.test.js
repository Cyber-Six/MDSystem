jest.mock('../../config/db', () => ({ query: jest.fn() }));
jest.mock('./jobs', () => ({ email: jest.fn() }));
const { tick } = require('./worker');
const { email } = require('./jobs');

test('failed worker execution queues only failure dependents', async () => {
  const client = { query: jest.fn(async sql => ({ rows: [sql.startsWith('SELECT') ? { job: 'email', pattern: null } : { id: 1 }] })) };
  email.mockRejectedValueOnce(new Error('synthetic'));
  const log = jest.spyOn(console,'error').mockImplementation(() => {});
  try {
    await tick(client);
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('after_failure=$2'), ['email',true]);
  } finally { log.mockRestore(); }
});
