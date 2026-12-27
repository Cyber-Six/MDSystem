jest.mock('../../config/query', () => ({ query: jest.fn() }));
jest.mock('../../config/sockets/socket-emitter', () => ({ emitToAuthorizedHealthChatStaffByPatient: jest.fn() }));

const db = require('../../config/query');
const { emitToAuthorizedHealthChatStaffByPatient } = require('../../config/sockets/socket-emitter');
const { CHANNEL, subscribeToPriorityReminders } = require('./priority-reminders');

test('a reminder received from the scheduler only reaches authorized local staff for a current escalation', async () => {
  const redis = { subscribe: jest.fn() };
  await subscribeToPriorityReminders(redis);
  expect(redis.subscribe).toHaveBeenCalledWith(CHANNEL, expect.any(Function));
  const deliver = redis.subscribe.mock.calls[0][1];
  db.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ patientId: 8 }] });

  await deliver('invalid');
  await deliver('7');
  expect(emitToAuthorizedHealthChatStaffByPatient).not.toHaveBeenCalled();
  await deliver('7');
  expect(emitToAuthorizedHealthChatStaffByPatient).toHaveBeenCalledWith(8, 'healthchat:priority-changed', {
    chatId: 7, patientId: 8, urgentActionNeeded: true, reminded: true,
  }, { localOnly: true });
});
