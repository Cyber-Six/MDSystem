const mockQuery = jest.fn();
const mockAutoExpireTickets = jest.fn();
const mockFormatChatRecordsBatch = jest.fn();
const mockFormatChatRecord = jest.fn();
const mockError = jest.fn((message, status) => Object.assign(new Error(message), { status }));

jest.mock('../../../../config/query', () => ({ query: (...args) => mockQuery(...args), connect: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../../../utils/graphql-helper', () => ({ throwGraphQLError: jest.fn(() => ({ message(value) { this.errorMessage = value; return this; }, status(value) { this.statusCode = value; return this; }, throw() { throw mockError(this.errorMessage, this.statusCode); } })) }));
jest.mock('../../../../config/multer', () => ({ promoteFile: jest.fn(), copyStagedFile: jest.fn(), unstageFile: jest.fn(), deleteFile: jest.fn() }));
jest.mock('../../../../config/sockets', () => ({ emitToRoom: jest.fn(), emitToUser: jest.fn(), emitToAuthorizedHealthChatRoom: jest.fn(), emitToAuthorizedHealthChatStaffByPatient: jest.fn(), emitToAuthorizedHealthChatUser: jest.fn(), removeUserFromRoom: jest.fn(), notifyUser: jest.fn() }));
jest.mock('../../../../services/authorization/permit', () => ({ isMedicalAdmin: jest.fn(), isMedicalPermittedPatientBased: jest.fn(), permissions: {} }));
jest.mock('../../../../utils/logger', () => ({ error: jest.fn(), info: jest.fn() }));
jest.mock('./helper', () => ({
  calculateExpiryDate: jest.fn(), isChatExpired: jest.fn(), verifyPatientOwnsChat: jest.fn(), verifyMedicalAssignedToChat: jest.fn(), checkChatStatus: jest.fn(),
  formatChatRecord: (...args) => mockFormatChatRecord(...args), formatChatRecordsBatch: (...args) => mockFormatChatRecordsBatch(...args),
  formatMessage: jest.fn(), hasActiveTicket: jest.fn(), getParticipantInfo: jest.fn(), getParticipantInfoBatch: jest.fn(),
  autoExpireTickets: (...args) => mockAutoExpireTickets(...args), getLastMessageInfo: jest.fn(), CHAT_EXPIRY_DAYS: 30,
}));

const { Query, Mutation } = require('./wrapper');
const db = require('../../../../config/query');

beforeEach(() => {
  jest.clearAllMocks();
  mockQuery.mockResolvedValue({ rows: [] });
  mockAutoExpireTickets.mockResolvedValue(0);
  mockFormatChatRecordsBatch.mockResolvedValue([]);
  mockFormatChatRecord.mockResolvedValue({ id: 7, status: 'ongoing' });
  require('./helper').verifyPatientOwnsChat.mockResolvedValue(true);
  require('./helper').getParticipantInfoBatch.mockResolvedValue(new Map());
});

test.each([
  ['branch colleague', 4, false, false],
  ['assignee', 3, false, true],
  ['admin', 4, true, true],
])('branch inbox returns the right level of detail for a %s', async (_role, id, admin, canOpenChat) => {
  require('../../../../services/authorization/permit').isMedicalAdmin.mockResolvedValueOnce(admin);
  const row = { id: 7, patientId: 8, medicalId: 3, status: 'Ongoing' };
  const ticket = {
    ...row,
    patient: { id: 8, firstName: 'Test', email: 'patient@example.test' },
    medical: { id: 3, firstName: 'Clinic', lastName: 'Staff' },
    purpose: 'private purpose',
    notes: 'private notes',
    lastMessage: { text: 'private message' },
  };
  mockQuery.mockResolvedValueOnce({ rows: [row] })
    .mockResolvedValueOnce({ rows: [{ total: 1 }] })
    .mockResolvedValueOnce({ rows: canOpenChat ? [row] : [] });
  mockFormatChatRecordsBatch.mockResolvedValueOnce([ticket])
    .mockResolvedValueOnce(canOpenChat ? [ticket] : []);

  const result = await Query._getPatientConversations(null, { location: 'Manila' }, { user: { id }, res: {} });
  const [conversation] = result.conversations;
  expect(mockQuery.mock.calls[0][1]).toEqual(['Manila', 50, 0]);
  expect(conversation).toMatchObject({ canOpenChat, latestTicket: { medical: ticket.medical } });
  if (canOpenChat) {
    expect(conversation.lastMessage).toEqual(ticket.lastMessage);
  } else {
    expect(conversation.tickets).toEqual([]);
    expect(JSON.stringify(conversation)).not.toMatch(/private|patient@example\.test/);
    mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [row] });
    await expect(Query._getMessages(null, { chatId: 7 }, { user: { id }, res: {} })).rejects.toMatchObject({ status: 403 });
  }
});

test('patient message pages use a validated timestamp/id cursor and preserve database precision', async () => {
  const helper = require('./helper');
  const cursor = '2026-04-05T08:09:10.123456+00:00|41';
  mockQuery.mockResolvedValueOnce({ rows: [] });

  await expect(Query._getTicketMessages(null, { chatId: 7, before: cursor, limit: 25 }, { user: { id: 8 }, res: {} })).resolves.toEqual([]);

  expect(mockQuery.mock.calls[0][0]).toContain('(stamp, id) < ($2::timestamptz, $3::int)');
  expect(mockQuery.mock.calls[0][0]).toContain('ORDER BY stamp DESC, id DESC');
  expect(mockQuery.mock.calls[0][0]).toContain('HH24:MI:SS.US');
  expect(mockQuery.mock.calls[0][1]).toEqual([7, '2026-04-05T08:09:10.123456+00:00', 41, 25]);

  await expect(Query._getTicketMessages(null, { chatId: 7, before: 'not-a-cursor' }, { user: { id: 8 }, res: {} })).rejects.toMatchObject({ status: 400 });
  expect(helper.verifyPatientOwnsChat).toHaveBeenCalled();
});

test('staff initial message history uses the same deterministic timestamp/id order', async () => {
  const { isMedicalAdmin } = require('../../../../services/authorization/permit');
  isMedicalAdmin.mockResolvedValueOnce(false);
  mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ status: 'Ongoing', medicalId: 3, patientId: 8 }] })
    .mockResolvedValueOnce({ rows: [] });

  await expect(Query._getMessages(null, { chatId: 7, limit: 50 }, { user: { id: 3 }, res: {} })).resolves.toEqual([]);
  expect(mockQuery.mock.calls[1][0]).toContain('ORDER BY stamp DESC, id DESC');
  expect(mockQuery.mock.calls[1][0]).toContain('ORDER BY stamp ASC, id ASC');
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'HEALTH_CHAT_ACCESS', actorId: 3, targetId: 8, action: 'VIEW_HEALTH_CHAT_MESSAGES' }));
});

test('staff patient-history first page orders by the full cursor tuple', async () => {
  const { isMedicalAdmin } = require('../../../../services/authorization/permit');
  isMedicalAdmin.mockResolvedValueOnce(false);
  mockQuery.mockResolvedValueOnce({ rows: [] });

  await expect(Query._getPatientMessages(null, { patientId: 8, limit: 40 }, { user: { id: 3 }, res: {} })).resolves.toEqual([]);
  expect(mockQuery.mock.calls[0][0]).toContain('ORDER BY p.stamp DESC, p.id DESC');
  expect(mockQuery.mock.calls[0][0]).toContain('ORDER BY stamp ASC, id ASC');
  expect(mockQuery.mock.calls[0][0]).toContain(`AT TIME ZONE 'UTC'`);
  expect(mockQuery.mock.calls[0][0]).toContain('HH24:MI:SS.US"Z"');
  expect(mockQuery.mock.calls[0][1]).toEqual([8, 40, 3]);
});

test.each([
  ['patient', () => Mutation._sendPatientMessage(null, { input: { chatId: 7, text: 'forged', promptType: 'system' } }, { user: { id: 8 }, res: {} })],
  ['medical', () => Mutation._sendMedicalMessage(null, { input: { chatId: 7, text: 'forged', promptType: 'system' } }, { user: { id: 3 }, res: {} })],
])('%s cannot create privileged system messages', async (_role, send) => {
  require('../../../../services/authorization/permit').isMedicalAdmin.mockResolvedValue(false);
  await expect(send()).rejects.toMatchObject({ status: 400 });
  expect(mockQuery).not.toHaveBeenCalled();
});

test('message inserts lock and recheck the active ticket state at write time', async () => {
  const helper = require('./helper');
  helper.verifyPatientOwnsChat.mockResolvedValueOnce(true);
  helper.checkChatStatus.mockResolvedValueOnce({ isActive: true, status: 'Ongoing' });
  helper.formatMessage.mockResolvedValueOnce({ id: 88, stamp: '2026-04-05T08:09:10.123456Z' });
  const client = { query: jest.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 88, userId: 8 }] }), release: jest.fn() };
  db.connect.mockResolvedValueOnce(client);
  mockQuery.mockResolvedValueOnce({ rows: [{ medicalId: null }] });

  await expect(Mutation._sendPatientMessage(null, { input: { chatId: 7, text: 'hello', promptType: 'text' } }, { user: { id: 8 }, res: {} }))
    .resolves.toMatchObject({ success: true, message: { id: 88 } });
  expect(client.query.mock.calls[1][0]).toContain('FOR UPDATE');
  expect(client.query.mock.calls[1][0]).toContain("status IN ('Open', 'Ongoing')");
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ client, action: 'SEND_PATIENT_CHAT_MESSAGE' }));
});

test('patient retries with the same request ID return the original message without a second insert or event', async () => {
  const requestId = '986fda4b-994a-4e5d-95de-d227833f482b';
  const messageRow = { id: 88, consultationVirtualId: 7, userId: 8, userType: 'Patient', clientRequestId: requestId };
  const formattedMessage = { id: 88, text: 'hello' };
  require('./helper').checkChatStatus.mockResolvedValue({ isActive: true, status: 'Ongoing' });
  require('./helper').formatMessage.mockResolvedValue(formattedMessage);
  const client = {
    query: jest.fn(async (sql) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK' || String(sql).includes('pg_advisory_xact_lock')) return { rows: [] };
      if (String(sql).includes('FROM "HealthChatPrompt"')) return { rows: [] };
      if (String(sql).includes('FROM "HealthChat"')) return { rows: [{ id: 7 }] };
      if (String(sql).includes('INSERT INTO "HealthChatPrompt"')) return { rowCount: 1, rows: [messageRow] };
      throw new Error(`Unexpected query: ${sql}`);
    }),
    release: jest.fn(),
  };
  require('../../../../config/query').connect.mockResolvedValueOnce(client);
  mockQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ medicalId: null }] });

  const args = { input: { chatId: 7, text: 'hello', promptType: 'text', clientRequestId: requestId } };
  const context = { user: { id: 8 }, res: {} };
  await expect(Mutation._sendPatientMessage(null, args, context)).resolves.toEqual({ success: true, message: formattedMessage });
  expect(client.query).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['7:Patient:8:986fda4b-994a-4e5d-95de-d227833f482b']);

  mockQuery.mockResolvedValueOnce({ rows: [messageRow] });
  await expect(Mutation._sendPatientMessage(null, args, context)).resolves.toEqual({ success: true, message: formattedMessage });
  expect(client.query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO "HealthChatPrompt"'))).toHaveLength(1);
  expect(require('../../../../config/sockets').emitToAuthorizedHealthChatRoom).toHaveBeenCalledTimes(1);
});

test('assigned staff retries return the original message without rechecking send state or emitting again', async () => {
  const requestId = 'a998fdb2-9a58-4f85-b377-06ce6f13cc76';
  const messageRow = { id: 91, consultationVirtualId: 7, userId: 3, userType: 'Medical', clientRequestId: requestId };
  const formattedMessage = { id: 91, text: 'follow-up' };
  require('../../../../services/authorization/permit').isMedicalAdmin.mockResolvedValueOnce(false);
  require('./helper').formatMessage.mockResolvedValueOnce(formattedMessage);
  mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ medicalId: 3, patientId: 8, status: 'Closed' }] })
    .mockResolvedValueOnce({ rows: [messageRow] });

  await expect(Mutation._sendMedicalMessage(null, {
    input: { chatId: 7, text: 'follow-up', promptType: 'text', clientRequestId: requestId },
  }, { user: { id: 3 }, res: {} })).resolves.toEqual({ success: true, message: formattedMessage });

  expect(mockQuery).toHaveBeenCalledTimes(2);
  expect(require('../../../../config/sockets').emitToAuthorizedHealthChatRoom).not.toHaveBeenCalled();
});

test('a committed attachment retry only cleans the staged file recorded for that request', async () => {
  const media = require('../../../../config/multer');
  media.unstageFile.mockResolvedValue();
  const requestId = '986fda4b-994a-4e5d-95de-d227833f482b';
  const stagedFilename = '01234567-89ab-4cde-8f01-23456789abcd';
  require('./helper').formatMessage.mockResolvedValue({ id: 90 });
  mockQuery.mockResolvedValueOnce({ rows: [{ id: 90, stagedFilename }] })
    .mockResolvedValueOnce({ rows: [{ id: 90, stagedFilename }] });
  const send = filename => Mutation._sendPatientMessage(null, { input: {
    chatId: 7, filename, promptType: 'file', clientRequestId: requestId,
  } }, { user: { id: 8 }, res: {} });
  await send('23456789-abcd-4012-8e34-56789abcdef0');
  expect(media.unstageFile).not.toHaveBeenCalled();
  await send(stagedFilename);
  expect(media.unstageFile).toHaveBeenCalledWith(8, stagedFilename);
});

test.each(['success', 'insert failure', 'uncertain commit'])('keyed attachment handles %s without consuming an uncommitted staged source', async outcome => {
  const media = require('../../../../config/multer');
  media.copyStagedFile.mockResolvedValueOnce('promoted-id');
  media.unstageFile.mockResolvedValue();
  media.deleteFile.mockResolvedValue();
  require('./helper').checkChatStatus.mockResolvedValueOnce({ isActive: true });
  require('./helper').formatMessage.mockResolvedValueOnce({ id: 90 });
  const client = { release: jest.fn(), query: jest.fn(async sql => {
    if (String(sql).includes('FROM "HealthChatPrompt"')) return { rows: [] };
    if (String(sql).includes('FROM "HealthChat"')) return { rows: [{ id: 7 }] };
    if (String(sql).includes('INSERT INTO "HealthChatPrompt"')) {
      if (outcome === 'insert failure') throw Error('insert failed');
      return { rows: [{ id: 90 }] };
    }
    if (sql === 'COMMIT' && outcome === 'uncertain commit') throw Error('connection lost');
    return { rows: [] };
  }) };
  require('../../../../config/query').connect.mockResolvedValueOnce(client);
  mockQuery.mockResolvedValueOnce({ rows: [] });
  if (outcome === 'success') mockQuery.mockResolvedValueOnce({ rows: [{ medicalId: null }] });
  const send = Mutation._sendPatientMessage(null, { input: {
    chatId: 7, filename: 'staged-id', promptType: 'file', clientRequestId: '986fda4b-994a-4e5d-95de-d227833f482b',
  } }, { user: { id: 8 }, res: {} });
  if (outcome === 'success') await expect(send).resolves.toMatchObject({ success: true });
  else await expect(send).rejects.toThrow();
  expect(media.unstageFile).toHaveBeenCalledTimes(outcome === 'success' ? 1 : 0);
  expect(media.deleteFile).toHaveBeenCalledTimes(outcome === 'insert failure' ? 1 : 0);
});

test.each([true, false])('new ticket preserves patient urgency %s and alerts authorized staff after commit', async urgent => {
  const staff = require('../../../../config/sockets').emitToAuthorizedHealthChatStaffByPatient;
  const client = { release: jest.fn(), query: jest.fn(async (sql, values) => {
    if (sql.includes('INSERT INTO "HealthChat"')) {
      expect(values).toEqual([8, 'Synthetic purpose', null, urgent]);
      return { rows: [{ id: 7, patientId: 8, status: 'Open', purpose: values[1], urgent: values[3] }] };
    }
    if (sql === 'COMMIT') expect(staff).not.toHaveBeenCalled();
    return { rowCount: 0, rows: [] };
  }) };
  db.connect.mockResolvedValueOnce(client);
  mockFormatChatRecord.mockImplementationOnce(async chat => {
    expect(staff).toHaveBeenCalledTimes(urgent ? 1 : 0);
    return chat;
  });
  const input = { purpose: 'Synthetic purpose', ...(urgent && { urgent }) };
  const result = await Mutation._createTicket(null, { input }, { user: { id: 8 }, res: {} });
  expect(result.chat).toMatchObject({ urgent, status: 'Open' });
  expect(client.query).toHaveBeenCalledWith('COMMIT');
  expect(staff).toHaveBeenCalledTimes(1);
  expect(staff).toHaveBeenCalledWith(8, 'healthchat:ticket-created', urgent
    ? { chat: { id: 7, patientId: 8, urgent: true }, urgentActionNeeded: true }
    : { chat: result.chat });
});

test('ticket creation serializes by patient and rejects an existing active ticket', async () => {
  const client = { query: jest.fn(async sql => sql.includes('SELECT 1 FROM "HealthChat"')
    ? { rowCount: 1, rows: [{ id: 6 }] } : { rowCount: 0, rows: [] }), release: jest.fn() };
  require('../../../../config/query').connect.mockResolvedValueOnce(client);

  await expect(Mutation._createTicket(null, { input: { purpose: 'Consultation' } }, { user: { id: 8 }, res: {} }))
    .rejects.toMatchObject({ status: 400 });

  expect(client.query).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(41027, $1::int)', [8]);
  expect(client.query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO "HealthChat"'))).toBe(false);
  expect(client.release).toHaveBeenCalled();
});

test('staff approval leaves the legacy consent marker untouched', async () => {
  const client = { query: jest.fn(async sql => /^\s*UPDATE/.test(sql)
    ? { rowCount: 1, rows: [{ id: 7, patientId: 8, medicalId: 3, status: 'Ongoing' }] } : { rows: [] }), release: jest.fn() };
  const db = require('../../../../config/query');
  db.connect.mockResolvedValueOnce(client);
  db.setSystemAuditLog.mockResolvedValueOnce();
  mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 7, status: 'Open' }] });
  require('../../../../config/sockets').notifyUser.mockResolvedValueOnce('delivered');

  await expect(Mutation._approveTicket(null, { input: { chatId: 7 } }, { user: { id: 3 }, res: {} }))
    .resolves.toMatchObject({ success: true });
  const approvalUpdate = client.query.mock.calls.find(([sql]) => /^\s*UPDATE/.test(sql))[0];
  expect(approvalUpdate).not.toContain('consent_logged');
});

test('patient ticket list requires identity, expires stale tickets, filters and counts results', async () => {
  await expect(Query._getMyTickets(null, {}, { user: null, res: {} })).rejects.toMatchObject({ status: 401 });
  mockQuery.mockResolvedValueOnce({ rows: [{ id: 7 }] }).mockResolvedValueOnce({ rows: [{ total: 1 }] });
  mockFormatChatRecordsBatch.mockResolvedValueOnce([{ id: 7 }]);
  await expect(Query._getMyTickets(null, { status: 'ongoing', offset: 5, limit: 2 }, { user: { id: 8 } })).resolves.toEqual({ chats: [{ id: 7 }], total: 1 });
  expect(mockAutoExpireTickets).toHaveBeenCalledWith(8);
  expect(mockQuery.mock.calls[0][1]).toEqual([8, 'ongoing', 2, 5]);
});

test('ticket lookup and expiration mutation enforce authentication and format results', async () => {
  await expect(Query._getMyTicket(null, { chatId: 7 }, { user: null, res: {} })).rejects.toMatchObject({ status: 401 });
  mockQuery.mockResolvedValueOnce({ rows: [{ id: 7 }] });
  await expect(Query._getMyTicket(null, { chatId: 7 }, { user: { id: 8 } })).resolves.toEqual({ id: 7, status: 'ongoing' });
  expect(mockFormatChatRecord).toHaveBeenCalledWith({ id: 7 });
  await expect(Mutation._expireOldTickets(null, null, { user: null, res: {} })).rejects.toMatchObject({ status: 401 });
  mockAutoExpireTickets.mockResolvedValueOnce(3);
  await expect(Mutation._expireOldTickets(null, null, { user: { id: 8 } })).resolves.toBe(3);
  expect(mockAutoExpireTickets).toHaveBeenLastCalledWith();
});

test('ticket approval rolls back the status and system prompt when audit insertion fails', async () => {
  const db = require('../../../../config/query');
  const client = { query: jest.fn(async sql => /^\s*UPDATE/.test(sql) ? { rowCount: 1, rows: [{ id: 7, patientId: 8 }] } : { rows: [] }), release: jest.fn() };
  db.connect.mockResolvedValueOnce(client);
  mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ status: 'Open', id: 7 }] });
  db.setSystemAuditLog.mockRejectedValueOnce(Error('audit unavailable'));
  await expect(Mutation._approveTicket(null, { input: { chatId: 7 } }, { user: { id: 3 }, res: {} })).rejects.toThrow('audit unavailable');
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ client, actorId: 3, targetId: 8 }));
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.query).not.toHaveBeenCalledWith('COMMIT');
  expect(client.release).toHaveBeenCalledTimes(1);
});

const extensionClient = (chat, remainingMs) => ({
  query: jest.fn(async sql => {
    if (sql.includes('FOR UPDATE')) return { rows: [chat] };
    if (sql.includes('remaining_ms')) return { rows: [{ remaining_ms: remainingMs }] };
    return { rows: [] };
  }),
  release: jest.fn(),
});

test.each([['Patient', 8, 'Patient'], ['Medical', 3, 'Staff']])(
  '%s extension writes the system message and audit together, then publishes the new deadline',
  async (extenderUserType, userId, auditActor) => {
    const sockets = require('../../../../config/sockets');
    sockets.emitToAuthorizedHealthChatUser.mockResolvedValue();
    sockets.notifyUser.mockResolvedValue();
    const chat = { id: 7, patientId: 8, medicalId: 3, status: 'Ongoing' };
    const client = extensionClient(chat, '86400000');
    db.connect.mockResolvedValueOnce(client);
    const updatedChat = { ...chat, expiresAt: new Date('2026-12-06T12:00:00Z') };
    mockFormatChatRecord.mockResolvedValueOnce(updatedChat);

    const result = await Mutation._extendSession(null, { chatId: 7 }, { user: { id: userId }, res: {}, extenderUserType });
    expect(result).toMatchObject({ success: true, chat: updatedChat });
    expect(client.query.mock.calls[1][0]).toContain('FOR UPDATE');
    expect(client.query.mock.calls[3][1]).toEqual([7, userId, extenderUserType]);
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
    expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ client, actorType: auditActor }));
    expect(sockets.emitToAuthorizedHealthChatRoom).toHaveBeenCalledWith(7, 'healthchat:session-extended',
      expect.objectContaining({ expiresAt: updatedChat.expiresAt, extendedBy: extenderUserType }));
    expect(sockets.emitToAuthorizedHealthChatRoom.mock.invocationCallOrder[0])
      .toBeGreaterThan(client.query.mock.invocationCallOrder.at(-1));
  }
);

test.each([
  ['Open', null, 'Only ongoing sessions'],
  ['Closed', null, 'Only ongoing sessions'],
  ['Expired', null, 'This session has expired'],
  ['Ongoing', '0', 'This session has expired'],
  ['Ongoing', '172800001', 'within 48 hours'],
])('extension rejects %s with %s ms remaining without changing history', async (status, remainingMs, message) => {
  const client = extensionClient({ id: 7, patientId: 8, medicalId: 3, status }, remainingMs);
  db.connect.mockResolvedValueOnce(client);
  await expect(Mutation._extendSession(null, { chatId: 7 }, { user: { id: 8 }, res: {}, extenderUserType: 'Patient' }))
    .resolves.toMatchObject({ success: false, chat: null, message: expect.stringContaining(message) });
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(db.setSystemAuditLog).not.toHaveBeenCalled();
});

test('extension preserves history when authorization or the audit write fails', async () => {
  const chat = { id: 7, patientId: 8, medicalId: 3, status: 'Ongoing' };
  const denied = extensionClient(chat, '86400000');
  const auditFailure = extensionClient(chat, '86400000');
  db.connect.mockResolvedValueOnce(denied).mockResolvedValueOnce(auditFailure);
  await expect(Mutation._extendSession(null, { chatId: 7 }, { user: { id: 8 }, res: {}, extenderUserType: 'Medical' }))
    .rejects.toMatchObject({ status: 403 });
  expect(denied.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(db.setSystemAuditLog).not.toHaveBeenCalled();

  db.setSystemAuditLog.mockRejectedValueOnce(new Error('audit failed'));
  await expect(Mutation._extendSession(null, { chatId: 7 }, { user: { id: 8 }, res: {}, extenderUserType: 'Patient' }))
    .rejects.toThrow('audit failed');
  expect(auditFailure.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(require('../../../../config/sockets').emitToAuthorizedHealthChatRoom).not.toHaveBeenCalled();
});

test('patient closure updates the ticket and creates its history without requesting a message cursor on the ticket', async () => {
  const closed = { id: 7, patientId: 8, status: 'Closed', closedBy: 'Patient' };
  const client = { query: jest.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({ rowCount: 1, rows: [closed] }), release: jest.fn() };
  db.connect.mockResolvedValueOnce(client);
  mockFormatChatRecord.mockResolvedValueOnce(closed);
  require('../../../../config/sockets').emitToAuthorizedHealthChatStaffByPatient.mockResolvedValueOnce();

  await expect(Mutation._closeMyTicket(null, { chatId: 7 }, { user: { id: 8 }, res: {} }))
    .resolves.toMatchObject({ success: true, chat: closed });
  expect(mockAutoExpireTickets).toHaveBeenCalledWith(8);
  expect(client.query.mock.calls[1][0]).toContain('INSERT INTO "HealthChatPrompt"');
  expect(client.query.mock.calls[1][0]).not.toContain('AS cursor');
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ client, action: 'CLOSE_HEALTHCHAT_TICKET' }));
});

test('rolls back patient closure when the audit write fails', async () => {
  const client = { query: jest.fn().mockResolvedValue({ rows: [{ id: 7 }] }), release: jest.fn() };
  db.connect.mockResolvedValueOnce(client);
  db.setSystemAuditLog.mockRejectedValueOnce(new Error('audit unavailable'));
  await expect(Mutation._closeMyTicket(null, { chatId: 7 }, { user: { id: 8 }, res: {} })).rejects.toThrow('audit unavailable');
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.query).not.toHaveBeenCalledWith('COMMIT');
});
