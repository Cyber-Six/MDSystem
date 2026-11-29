jest.mock('../../../utils/logger.js', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock('../../../config/middleware/jwtProtect.js', () => ({ jwtProtect: jest.fn(() => jest.fn()) }));
jest.mock('../../../config/db.js', () => ({ query: jest.fn() }));
jest.mock('../../../config/query.js', () => ({ connect: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../../config/multer.js', () => ({ promoteFile: jest.fn(), deleteFile: jest.fn() }));
jest.mock('../../../services/doc-generate-module/index.js', () => ({}));
jest.mock('../../../services/doc-generate-module/prescription-normalized.js', () => ({}));
jest.mock('../../../services/doc-generate-module/medical-certificate-normalized.js', () => ({}));
jest.mock('../../health-chat/resolvers/wrapper/helper.js', () => ({ formatMessage: jest.fn() }));
jest.mock('../../../config/sockets', () => ({ emitToRoom: jest.fn(), notifyUser: jest.fn() }));
jest.mock('../../../services/authorization/permit.js', () => ({ permissions: { document_allow_view: 'document_allow_view', document_allow_manage: 'document_allow_manage' }, isMedicalPermittedPatientBased: jest.fn(), isMedicalPermitted: jest.fn() }));

const db = require('../../../config/db.js');
const permit = require('../../../services/authorization/permit.js');
const router = require('./document-staff.js');
const route = router.stack.find(layer => layer.route?.path === '/required').route;
const handler = route.stack.at(-1).handle;
const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

beforeEach(() => jest.clearAllMocks());

test('requires a patient ID and document view permission', async () => {
  const res = response();
  await handler({ query: {}, user: { id: 3 } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
  permit.isMedicalPermittedPatientBased.mockResolvedValue(false);
  await handler({ query: { patientId: '7' }, user: { id: 3 } }, res);
  expect(res.status).toHaveBeenLastCalledWith(403);
  expect(db.query).not.toHaveBeenCalled();
});

test('returns current and archived submissions grouped under required document tags', async () => {
  permit.isMedicalPermittedPatientBased.mockResolvedValue(true);
  db.query.mockResolvedValueOnce({ rows: [{ id: 1, label: 'ID', isActive: true }, { id: 2, label: 'Photo', isActive: true }] })
    .mockResolvedValueOnce({ rows: [
      { id: 5, documentTagId: 1, status: 'Archived', file: 'old.pdf' },
      { id: 6, documentTagId: 1, status: 'Pending', file: 'new.pdf', recordedBy: 4, recordedByFirstName: 'Ada', recordedByLastName: 'Lovelace' },
    ] });
  const res = response();
  await handler({ query: { patientId: '7' }, user: { id: 3 } }, res);
  expect(db.query).toHaveBeenCalledTimes(2);
  expect(res.json).toHaveBeenCalledWith({ success: true, documents: [
    { id: 1, label: 'ID', isActive: true, submission: expect.objectContaining({ id: 6, status: 'Pending', recordedBy: { id: 4, name: 'Ada Lovelace' } }), archivedSubmissions: [expect.objectContaining({ id: 5, status: 'Archived' })], rejectedSubmissions: [] },
    { id: 2, label: 'Photo', isActive: true, submission: null, archivedSubmissions: [], rejectedSubmissions: [] },
  ] });
});

test.each(['Requested', 'Pending'])('approval rejects %s without a submitted file', async status => {
  permit.isMedicalPermittedPatientBased.mockResolvedValue(true);
  const client = { query: jest.fn(async sql => sql.includes('FROM "patientRawDocument" prd')
    ? { rows: [{ id: 4, status, file: null, label: 'ID' }] } : { rows: [] }), release: jest.fn() };
  require('../../../config/query.js').connect.mockResolvedValue(client);
  const approve = router.stack.find(layer => layer.route?.path === '/required/:documentId/approve').route.stack.at(-1).handle;
  const res = response();
  await approve({ user: { id: 3 }, params: { documentId: '1' }, body: { patientId: 7 } }, res);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('pg_advisory_xact_lock'), [7, '1']);
  expect(res.status).toHaveBeenCalledWith(409);
  expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('SET status = \'Recorded\''), expect.anything());
});

test('rejection preserves the submission and its feedback', async () => {
  permit.isMedicalPermittedPatientBased.mockResolvedValue(true);
  const client = { query: jest.fn(async sql => sql.includes('FROM "patientRawDocument" prd')
    ? { rows: [{ id: 4, status: 'Pending', label: 'ID' }] } : { rows: [] }), release: jest.fn() };
  require('../../../config/query.js').connect.mockResolvedValue(client);
  const reject = router.stack.find(layer => layer.route?.path === '/required/:documentId/reject').route.stack.at(-1).handle;
  const res = response();
  await reject({ user: { id: 3 }, params: { documentId: '1' }, body: { patientId: 7, notes: 'Unreadable' } }, res);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining("SET status = 'Rejected'"), [3, 'Unreadable', 4]);
  expect(client.query).toHaveBeenCalledWith('COMMIT');
  expect(res.json).toHaveBeenCalledWith({ success: true });
});

test('a new request after rejection creates a separate submission', async () => {
  permit.isMedicalPermittedPatientBased.mockResolvedValue(true);
  const client = { query: jest.fn(async sql => {
    if (sql.includes('FROM "rawDocumentTag"')) return { rows: [{ id: 1, label: 'ID' }] };
    if (sql.includes('SELECT id, status FROM "patientRawDocument"')) return { rows: [{ id: 4, status: 'Rejected' }] };
    if (sql.includes('INSERT INTO "patientRawDocument"')) return { rows: [{ id: 5 }] };
    return { rows: [] };
  }), release: jest.fn() };
  require('../../../config/query.js').connect.mockResolvedValue(client);
  const request = router.stack.find(layer => layer.route?.path === '/required/:documentId/request').route.stack.at(-1).handle;
  const res = response();
  await request({ user: { id: 3 }, params: { documentId: '1' }, body: { patientId: 7, notes: 'New copy' } }, res);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "patientRawDocument"'), ['1', 7, 3, 'New copy']);
  expect(res.json).toHaveBeenCalledWith({ success: true, submissionId: 5 });
});

test('creates a shared label and request atomically, then notifies the selected patient', async () => {
  permit.isMedicalPermittedPatientBased.mockResolvedValue(true);
  const client = { query: jest.fn(async sql => {
    if (sql.includes('SELECT id, "isActive"')) return { rows: [] };
    if (sql.includes('INSERT INTO "rawDocumentTag"')) return { rows: [{ id: 12, label: 'Lab report' }] };
    if (sql.includes('INSERT INTO "patientRawDocument"')) return { rows: [{ id: 21 }] };
    return { rows: [] };
  }), release: jest.fn() };
  require('../../../config/query.js').connect.mockResolvedValue(client);
  const notify = require('../../../config/sockets').notifyUser;
  notify.mockImplementation(async () => expect(client.query).toHaveBeenCalledWith('COMMIT'));
  const create = router.stack.find(layer => layer.route?.path === '/required/custom').route.stack.at(-1).handle;
  const res = response();
  await create({ user: { id: 3 }, body: { patientId: 7, label: '  Lab   report  ', notes: ' Recent results ' } }, res);
  expect(permit.isMedicalPermittedPatientBased).toHaveBeenCalledWith(3, 'document_allow_manage', 7);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "patientRawDocument"'), [12, 7, 3, 'Recent results']);
  expect(res.status).toHaveBeenCalledWith(201);
  expect(res.json).toHaveBeenCalledWith({ success: true, documentId: 12, submissionId: 21, label: 'Lab report' });
  expect(notify).toHaveBeenCalledWith('7', 'document:requested', expect.objectContaining({ documentId: 12, label: 'Lab report' }));
});

test('rejects invalid, unauthorized, and duplicate custom labels without creating a request', async () => {
  const create = router.stack.find(layer => layer.route?.path === '/required/custom').route.stack.at(-1).handle;
  const res = response();
  await create({ user: { id: 3 }, body: { patientId: 7, label: '   ' } }, res);
  expect(res.status).toHaveBeenLastCalledWith(400);
  permit.isMedicalPermittedPatientBased.mockResolvedValueOnce(false);
  await create({ user: { id: 3 }, body: { patientId: 7, label: 'Lab report' } }, res);
  expect(res.status).toHaveBeenLastCalledWith(403);
  permit.isMedicalPermittedPatientBased.mockResolvedValueOnce(true);
  const client = { query: jest.fn(async sql => sql.includes('SELECT id, "isActive"') ? { rows: [{ id: 12, isActive: true }] } : { rows: [] }), release: jest.fn() };
  require('../../../config/query.js').connect.mockResolvedValue(client);
  await create({ user: { id: 3 }, body: { patientId: 7, label: 'LAB REPORT' } }, res);
  expect(res.status).toHaveBeenLastCalledWith(409);
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO'), expect.anything());
});

test('rolls back the new label when creating its patient request fails', async () => {
  permit.isMedicalPermittedPatientBased.mockResolvedValue(true);
  const client = { query: jest.fn(async sql => {
    if (sql.includes('SELECT id, "isActive"')) return { rows: [] };
    if (sql.includes('INSERT INTO "rawDocumentTag"')) return { rows: [{ id: 12 }] };
    if (sql.includes('INSERT INTO "patientRawDocument"')) throw new Error('insert failed');
    return { rows: [] };
  }), release: jest.fn() };
  require('../../../config/query.js').connect.mockResolvedValue(client);
  const create = router.stack.find(layer => layer.route?.path === '/required/custom').route.stack.at(-1).handle;
  const res = response();
  await create({ user: { id: 3 }, body: { patientId: 7, label: 'Lab report' } }, res);
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.query).not.toHaveBeenCalledWith('COMMIT');
  expect(res.status).toHaveBeenCalledWith(500);
});
