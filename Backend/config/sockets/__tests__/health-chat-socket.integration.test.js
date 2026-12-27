const { createServer } = require('node:http');
const jwt = require('jsonwebtoken');
const { io: connectSocket } = require('socket.io-client');
const { withEnvironment } = require('../../../test-support/fixtures.cjs');

jest.mock('../../../utils/logger', () => require('../../../test-support/fixtures.cjs').loggerMock());
jest.mock('../../../utils/authentication-state', () => ({ assertAccountAllowed: jest.fn() }));
jest.mock('../../redis', () => ({
  getClient: () => { throw new Error('Redis adapter disabled for this test'); },
  getStaffAnchor: jest.fn(),
  getSessionBlacklist: jest.fn(),
  setSessionRevocationHandler: jest.fn(),
}));
jest.mock('../socket-store', () => ({ trackConnection: jest.fn(), untrackConnection: jest.fn() }));
jest.mock('../notification-store', () => ({ readPending: jest.fn(async () => []), removePending: jest.fn() }));
jest.mock('../notification-preferences', () => ({ resolveChannelsForEvent: jest.fn() }));
jest.mock('../../../services/email/emailservice', () => ({ enqueueNotificationEmail: jest.fn() }));
jest.mock('../push-notification', () => ({}));
jest.mock('../../db', () => ({ query: jest.fn(async () => ({ rows: [{ until: null }] })) }));
jest.mock('../../query', () => ({ query: jest.fn(async () => ({ rows: [{ branch: 'Manila' }] })) }));
jest.mock('../../../services/authorization/permit', () => ({
  isMedicalAdmin: jest.fn(async () => false),
  isMedicalPermittedPatientBased: jest.fn(async () => true),
  permissions: { health_chat_allow_read: 'READ' },
  getStaffBranch: jest.fn(async id => Number(id) === 204 ? 'QuezonCity' : 'Manila'),
  getAuthorizedInventoryLocations: jest.fn(async () => []),
  isMedicalPermitted: jest.fn(async (_, key) => ({ permitted: key === 'READ', branch: 'Both' })),
}));
jest.mock('../../../routes/health-chat/resolvers/wrapper/helper', () => ({
  verifyPatientOwnsChat: jest.fn(),
  verifyMedicalAssignedToChat: jest.fn(),
  getPatientIdFromChatId: jest.fn(async () => 101),
}));

const { getStaffAnchor, getSessionBlacklist } = require('../../redis');
const { initSocket } = require('../socket-server');
const { emitToAuthorizedHealthChatRoom } = require('../socket-emitter');
const { verifyPatientOwnsChat, verifyMedicalAssignedToChat } = require('../../../routes/health-chat/resolvers/wrapper/helper');
require('../health-chat-events');
require('../notification-events');

function nextEvent(socket, event) {
  return new Promise((resolve, reject) => {
    const onEvent = value => {
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`Timed out waiting for ${event}`));
    }, 3_000);
    socket.once(event, onEvent);
  });
}

function expectNoEvent(socket, event, duration = 150) {
  return new Promise(resolve => {
    const handler = () => { clearTimeout(timer); resolve(false); };
    const timer = setTimeout(() => { socket.off(event, handler); resolve(true); }, duration);
    socket.once(event, handler);
  });
}

test('delivers chat messages to authorized room members and checks session and assignment on reconnect', async () => {
  const restoreEnv = withEnvironment({ JWT_SECRET: 'health-chat-integration-key', SOCKET_PATH: '/socket.io' });
  const server = createServer();
  const sockets = [];
  let io;
  try {
    io = await initSocket(server);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });

    const chatId = 42;
    const room = `healthchat:${chatId}`;
    const join = socket => socket.timeout(3_000).emitWithAck('healthchat:join-room', { chatId });
    getStaffAnchor.mockResolvedValue('staff-session');
    getSessionBlacklist.mockResolvedValue(false);
    verifyPatientOwnsChat.mockImplementation(async (id, userId) => id === chatId && userId === 101);
    verifyMedicalAssignedToChat.mockImplementation(async (id, userId) => id === chatId && userId === 202);

    function openClient(id, role, claims = {}) {
      const token = jwt.sign({ id, role, ...claims }, process.env.JWT_SECRET, {
        audience: 'mdsystem-app', issuer: 'mdsystem-auth', expiresIn: '5m',
      });
      const socket = connectSocket(`http://127.0.0.1:${server.address().port}`, {
        auth: { token }, autoConnect: false, reconnection: false, transports: ['websocket'],
      });
      sockets.push(socket);
      return socket;
    }

    function connectAndWait(socket, event = 'socket:connected') {
      const result = nextEvent(socket, event);
      socket.connect();
      return result;
    }

    const patient = openClient(101, 'patient', { jti: 'patient-token' });
    const staff = openClient(202, 'medical', { sid: 'staff-session' });
    const staffSecondSocket = openClient(202, 'medical', { sid: 'staff-session' });
    const otherPatient = openClient(303, 'patient');
    await Promise.all(sockets.map(socket => connectAndWait(socket)));
    const otherCampus = openClient(204, 'medical', { sid: 'staff-session' });
    await connectAndWait(otherCampus);
    for (const client of [staff, otherCampus]) {
      await expect(client.timeout(3000).emitWithAck('notification:join-branch', {}))
        .resolves.toMatchObject({ success: true });
    }
    const { emitToAuthorizedHealthChatStaffByPatient } = require('../socket-emitter');
    const event = 'healthchat:ticket-created';
    const urgent = { chat: { id: chatId, patientId: 101, urgent: true }, urgentActionNeeded: true };
    const delivery = Promise.all([nextEvent(staff, event), expectNoEvent(otherCampus, event), expectNoEvent(patient, event)]);
    await emitToAuthorizedHealthChatStaffByPatient(101, event, urgent);
    await expect(delivery).resolves.toEqual([urgent, true, true]);

    await expect(join(otherPatient)).resolves.toMatchObject({ error: 'ACCESS_DENIED' });
    await expect(join(patient)).resolves.toEqual({ success: true, room });
    await expect(join(staff)).resolves.toEqual({ success: true, room });
    await expect(join(staffSecondSocket)).resolves.toEqual({ success: true, room });

    const reply = { chatId, senderType: 'Medical', message: { id: 7, text: 'Clinic hours are 8 to 5.' } };
    const received = nextEvent(patient, 'healthchat:new-message');
    const receivedOnFirstStaffSocket = nextEvent(staff, 'healthchat:new-message');
    const receivedOnSecondStaffSocket = nextEvent(staffSecondSocket, 'healthchat:new-message');
    expect(io.sockets.adapter.rooms.get(room)).toEqual(new Set([patient.id, staff.id, staffSecondSocket.id]));
    await expect(emitToAuthorizedHealthChatRoom(chatId, 'healthchat:new-message', reply)).resolves.toBe(true);
    await expect(received).resolves.toEqual(reply);
    await expect(receivedOnFirstStaffSocket).resolves.toEqual(reply);
    await expect(receivedOnSecondStaffSocket).resolves.toEqual(reply);

    // Permission/assignment revocation is enforced even while the staff socket
    // remains joined and room eviction has not run.
    verifyMedicalAssignedToChat.mockResolvedValue(false);
    const revokedStaffDidNotReceive = expectNoEvent(staff, 'healthchat:new-message');
    const revokedSecondStaffSocketDidNotReceive = expectNoEvent(staffSecondSocket, 'healthchat:new-message');
    const stillAuthorizedPatientReceives = nextEvent(patient, 'healthchat:new-message');
    await emitToAuthorizedHealthChatRoom(chatId, 'healthchat:new-message', reply);
    await expect(stillAuthorizedPatientReceives).resolves.toEqual(reply);
    await expect(revokedStaffDidNotReceive).resolves.toBe(true);
    await expect(revokedSecondStaffSocketDidNotReceive).resolves.toBe(true);

    // Simulate a handoff in the authorization store while the clients are offline.
    staff.disconnect();
    staffSecondSocket.disconnect();
    patient.disconnect();
    await Promise.all([connectAndWait(staff), connectAndWait(staffSecondSocket), connectAndWait(patient)]);
    await expect(join(staff)).resolves.toMatchObject({ error: 'ACCESS_DENIED' });
    await expect(join(staffSecondSocket)).resolves.toMatchObject({ error: 'ACCESS_DENIED' });
    await expect(join(patient)).resolves.toEqual({ success: true, room });
    expect(io.sockets.adapter.rooms.get(room)).toEqual(new Set([patient.id]));

    patient.disconnect();
    getSessionBlacklist.mockImplementation(async tokenId => tokenId === 'patient-token');
    await expect(connectAndWait(patient, 'connect_error')).resolves.toMatchObject({
      message: 'SOCKET_AUTH_FAILED: Token revoked',
    });
  } finally {
    for (const socket of sockets) socket.disconnect();
    if (io) await io.close();
    restoreEnv();
  }
});
