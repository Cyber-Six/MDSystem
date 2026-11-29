const mockGetIO = jest.fn();
const mockIsMedicalAdmin = jest.fn();
const mockIsMedicalPermittedPatientBased = jest.fn();
const mockVerifyPatientOwnsChat = jest.fn();
const mockVerifyMedicalAssignedToChat = jest.fn();
const mockGetPatientIdFromChatId = jest.fn();

jest.mock('../socket-server', () => ({ getIO: (...args) => mockGetIO(...args) }));
jest.mock('../socket-store', () => ({ isConnectedAnywhere: jest.fn() }));
jest.mock('../notification-store', () => ({ pushPending: jest.fn(), getPushToken: jest.fn() }));
jest.mock('../../../services/email/emailservice', () => ({ enqueueNotificationEmail: jest.fn() }));
jest.mock('../push-notification', () => ({ sendExpoPushNotification: jest.fn(), eventToPushContent: jest.fn() }));
jest.mock('../notification-preferences', () => ({ resolveChannelsForEvent: jest.fn() }));
jest.mock('../../query', () => ({}));
jest.mock('../../../services/authorization/permit', () => ({
  isMedicalAdmin: (...args) => mockIsMedicalAdmin(...args),
  isMedicalPermittedPatientBased: (...args) => mockIsMedicalPermittedPatientBased(...args),
  permissions: { health_chat_allow_access: 'health_chat_allow_access' },
}));
jest.mock('../../../routes/health-chat/resolvers/wrapper/helper', () => ({
  verifyPatientOwnsChat: (...args) => mockVerifyPatientOwnsChat(...args),
  verifyMedicalAssignedToChat: (...args) => mockVerifyMedicalAssignedToChat(...args),
  getPatientIdFromChatId: (...args) => mockGetPatientIdFromChatId(...args),
}));
jest.mock('../../../utils/logger', () => ({ debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() }));

const { emitToAuthorizedHealthChatRoom, emitToAuthorizedHealthChatStaffByPatient } = require('../socket-emitter');

const socket = (id, userId, userRole = 'medical') => ({
  id,
  userId: String(userId),
  userRole,
  emit: jest.fn(),
  leave: jest.fn(),
});

describe('authorized Health Chat socket delivery', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetIO.mockReturnValue({
      in: jest.fn(() => ({ fetchSockets: jest.fn() })),
    });
  });

  test('permission revocation denies all sockets for the revoked staff account', async () => {
    const first = socket('s1', 20);
    const second = socket('s2', 20);
    const fetchSockets = jest.fn().mockResolvedValue([first, second]);
    mockGetIO.mockReturnValue({ in: jest.fn(() => ({ fetchSockets })) });
    mockGetPatientIdFromChatId.mockResolvedValue(9);
    mockIsMedicalAdmin.mockResolvedValue(false);
    mockIsMedicalPermittedPatientBased.mockResolvedValue(false);

    await emitToAuthorizedHealthChatRoom(7, 'healthchat:new-message', { patientText: 'private' });

    expect(first.emit).not.toHaveBeenCalled();
    expect(second.emit).not.toHaveBeenCalled();
    expect(mockIsMedicalPermittedPatientBased).toHaveBeenCalledTimes(1);
    expect(first.leave).toHaveBeenCalledWith('healthchat:7');
    expect(second.leave).toHaveBeenCalledWith('healthchat:7');
  });

  test('failed authorization lookup fails closed without room delivery', async () => {
    const recipient = socket('s1', 20);
    mockGetIO.mockReturnValue({ in: jest.fn(() => ({ fetchSockets: jest.fn().mockResolvedValue([recipient]) })) });
    mockGetPatientIdFromChatId.mockRejectedValue(new Error('database unavailable'));

    await emitToAuthorizedHealthChatRoom(7, 'healthchat:new-message', { patientText: 'private' });

    expect(recipient.emit).not.toHaveBeenCalled();
  });

  test('currently assigned and permitted staff still receive chat events', async () => {
    const recipient = socket('s1', 20);
    mockGetIO.mockReturnValue({ in: jest.fn(() => ({ fetchSockets: jest.fn().mockResolvedValue([recipient]) })) });
    mockGetPatientIdFromChatId.mockResolvedValue(9);
    mockIsMedicalAdmin.mockResolvedValue(false);
    mockIsMedicalPermittedPatientBased.mockResolvedValue(true);
    mockVerifyMedicalAssignedToChat.mockResolvedValue(true);

    const payload = { message: { id: 1 } };
    await emitToAuthorizedHealthChatRoom(7, 'healthchat:new-message', payload);

    expect(recipient.emit).toHaveBeenCalledWith('healthchat:new-message', payload);
  });

  test('adapter recipient lookup failure drops the event', async () => {
    const emit = jest.fn();
    mockGetIO.mockReturnValue({ in: jest.fn(() => ({ fetchSockets: jest.fn().mockRejectedValue(new Error('adapter unavailable')) })) });

    await expect(emitToAuthorizedHealthChatRoom(7, 'healthchat:new-message', {})).resolves.toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });

  test('branch ticket events are filtered by current staff permission', async () => {
    const permitted = socket('s1', 30);
    const revoked = socket('s2', 31);
    mockGetIO.mockReturnValue({ in: jest.fn(() => ({ fetchSockets: jest.fn().mockResolvedValue([permitted, revoked]) })) });
    mockIsMedicalAdmin.mockResolvedValue(false);
    mockIsMedicalPermittedPatientBased.mockImplementation(async userId => userId === 30);

    await emitToAuthorizedHealthChatStaffByPatient(9, 'healthchat:ticket-created', { chat: { patientId: 9 } });

    expect(permitted.emit).toHaveBeenCalledWith('healthchat:ticket-created', { chat: { patientId: 9 } });
    expect(revoked.emit).not.toHaveBeenCalled();
  });
});
