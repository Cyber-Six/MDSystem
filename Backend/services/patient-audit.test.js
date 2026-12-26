jest.mock('../config/query', () => ({ connect: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../utils/logger', () => ({ error: jest.fn() }));

const db = require('../config/query');
const logger = require('../utils/logger');
const { withPatientAudit, recordExternalPatientAction } = require('./patient-audit');

let client;
beforeEach(() => {
  jest.resetAllMocks();
  client = { query: jest.fn().mockResolvedValue({}), release: jest.fn() };
  db.connect.mockResolvedValue(client);
});

test('records the verified patient and action in the same transaction as the write', async () => {
  const result = await withPatientAudit(7, 'RECORD_REQUEST', 'SUBMIT_HEALTH_RECORD_UPDATE', async (transaction) => {
    expect(transaction).toBe(client);
    await transaction.query('UPDATE fixture');
    return { result: 'Pending', details: { ticketId: 9 } };
  });
  expect(result).toBe('Pending');
  expect(db.setSystemAuditLog).toHaveBeenCalledWith({
    client, eventType: 'RECORD_REQUEST', action: 'SUBMIT_HEALTH_RECORD_UPDATE',
    actorId: 7, actorType: 'Patient', targetId: 7, changedBy: 'Patient', details: '{"ticketId":9}',
  });
  expect(db.setSystemAuditLog.mock.invocationCallOrder[0]).toBeLessThan(client.query.mock.invocationCallOrder[2]);
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  expect(client.release).toHaveBeenCalled();
});

test('rolls back the change when the audit insert fails', async () => {
  db.setSystemAuditLog.mockRejectedValueOnce(new Error('audit unavailable'));
  await expect(withPatientAudit(7, 'ACCOUNT_SECURITY', 'ENABLE_AUTHENTICATOR', async () => ({
    result: {}, details: {},
  }))).rejects.toThrow('audit unavailable');
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.query).not.toHaveBeenCalledWith('COMMIT');
  expect(client.release).toHaveBeenCalled();
});

test('omits an event when a conditional write changes nothing', async () => {
  await withPatientAudit(7, 'ACCOUNT_SECURITY', 'ENABLE_AUTHENTICATOR', async () => ({
    result: { rowCount: 0 }, details: null,
  }));
  expect(db.setSystemAuditLog).not.toHaveBeenCalled();
});

test('reports an external audit failure using only fixed event metadata', async () => {
  db.setSystemAuditLog.mockRejectedValueOnce(new Error('internal error'));
  await expect(recordExternalPatientAction(7, 'ACCOUNT_SECURITY', 'REQUEST_SIGN_OUT')).resolves.toBeUndefined();
  expect(logger.error).toHaveBeenCalledWith('Failed to record patient audit event', {
    eventType: 'ACCOUNT_SECURITY', action: 'REQUEST_SIGN_OUT',
  });
});
