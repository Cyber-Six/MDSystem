jest.mock('../config/query', () => ({ connect: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../utils/logger', () => ({ error: jest.fn() }));
const db = require('../config/query');
const { withStaffAudit } = require('./staff-audit');

test('commits a staff change and its audit entry together', async () => {
  const client = { query: jest.fn().mockResolvedValue({}), release: jest.fn() };
  db.connect.mockResolvedValueOnce(client);
  await withStaffAudit(4, 'ACCOUNT_SECURITY', 'ENABLE_AUTHENTICATOR', async () => ({ result: true, details: {} }));
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({
    client, actorId: 4, actorType: 'Staff', changedBy: 'Medical', action: 'ENABLE_AUTHENTICATOR',
  }));
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  expect(client.release).toHaveBeenCalled();
});

test('rolls back a staff change when audit insertion fails', async () => {
  const client = { query: jest.fn().mockResolvedValue({}), release: jest.fn() };
  db.connect.mockResolvedValueOnce(client);
  db.setSystemAuditLog.mockRejectedValueOnce(new Error('audit failed'));
  await expect(withStaffAudit(4, 'ACCOUNT_SECURITY', 'ENABLE_AUTHENTICATOR', async () => ({ result: true, details: {} }))).rejects.toThrow('audit failed');
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.release).toHaveBeenCalled();
});
