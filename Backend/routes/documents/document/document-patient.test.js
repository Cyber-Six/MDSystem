jest.mock('../../../utils/logger.js', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock('../../../config/middleware/jwtProtect.js', () => ({ jwtProtect: jest.fn(() => jest.fn()) }));
jest.mock('../../../config/db.js', () => ({ query: jest.fn() }));
jest.mock('../../../config/query.js', () => ({ connect: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../../config/multer.js', () => ({ promoteFile: jest.fn(), deleteFile: jest.fn() }));
jest.mock('../../../services/doc-generate-module/index.js', () => ({}));
jest.mock('../../../services/doc-generate-module/prescription-normalized.js', () => ({}));
jest.mock('../../../services/doc-generate-module/medical-certificate-normalized.js', () => ({}));
jest.mock('../../../config/sockets/socket-emitter.js', () => ({ notifyUser: jest.fn() }));
jest.mock('../../../config/middleware/activeCredential.js', () => ({ checkCredentialsStatus: jest.fn() }));

const db = require('../../../config/db.js');
const router = require('./document-patient.js');
const route = router.stack.find(layer => layer.route?.path === '/requests').route;
const handler = route.stack.at(-1).handle;
const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

beforeEach(() => jest.clearAllMocks());

test('lists patient document requests and groups the latest non-archived submission', async () => {
  db.query.mockResolvedValue({ rows: [
    { id: 1, label: 'ID', isActive: true, submissionId: 9, status: 'Pending', file: 'file.pdf', recordedBy: 2, recordedByFirstName: 'Ada', recordedByLastName: 'Lovelace' },
    { id: 1, label: 'ID', isActive: true, submissionId: 8, status: 'Archived', file: 'old.pdf' },
    { id: 2, label: 'Photo', isActive: true, submissionId: null },
  ] });
  const res = response();
  await handler({ user: { id: 7 } }, res);
  expect(db.query).toHaveBeenCalledWith(expect.stringContaining('FROM "rawDocumentTag"'), [7]);
  expect(res.json).toHaveBeenCalledWith({ success: true, documents: [
    { id: 1, label: 'ID', isActive: true, rejectedSubmissions: [], submission: { id: 9, status: 'Pending', file: 'file.pdf', notes: undefined, recordedBy: { id: 2, name: 'Ada Lovelace' }, submittedAt: undefined } },
    { id: 2, label: 'Photo', isActive: true, rejectedSubmissions: [], submission: null },
  ] });
});

test('submission locks the workflow and rejects a previously submitted file', async () => {
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }), release: jest.fn() };
  require('../../../config/query.js').connect.mockResolvedValue(client);
  client.query.mockImplementation(async sql => sql.includes('FROM "rawDocumentTag"')
    ? { rows: [{ id: 9, status: 'Pending' }] } : { rows: [] });
  const submit = router.stack.find(layer => layer.route?.path === '/requests/:documentId').route.stack.at(-1).handle;
  const res = response();
  await submit({ user: { id: 7 }, params: { documentId: '1' }, body: { file: 'staged' } }, res);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('pg_advisory_xact_lock'), [7, '1']);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(require('../../../config/multer.js').promoteFile).not.toHaveBeenCalled();
});

test('submits a staged file for a request and commits before notifying staff', async () => {
  const client = { query: jest.fn(async sql => {
    if (sql.includes('FROM "rawDocumentTag"')) return { rows: [{ id: 9, status: 'Requested', recordedBy: 3, label: 'ID' }] };
    if (sql.includes('UPDATE "patientRawDocument"')) return { rows: [{ id: 9 }] };
    return { rows: [] };
  }), release: jest.fn() };
  require('../../../config/query.js').connect.mockResolvedValue(client);
  require('../../../config/multer.js').promoteFile.mockResolvedValue('promoted');
  db.query.mockResolvedValue({ rows: [{ first_name: 'Test', last_name: 'Patient' }] });
  const notify = require('../../../config/sockets/socket-emitter.js').notifyUser;
  notify.mockImplementation(async () => expect(client.query).toHaveBeenCalledWith('COMMIT'));
  const submit = router.stack.find(layer => layer.route?.path === '/requests/:documentId').route.stack.at(-1).handle;
  const res = response();
  await submit({ user: { id: 7 }, params: { documentId: '1' }, body: { file: 'staged' } }, res);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining("SET file = $1, status = 'Pending'"), ['promoted', 9]);
  expect(res.json).toHaveBeenCalledWith({ success: true, submissionId: 9 });
});

test('reports database errors with a stable response', async () => {
  db.query.mockRejectedValueOnce(new Error('offline'));
  const res = response();
  await handler({ user: { id: 7 } }, res);
  expect(res.status).toHaveBeenCalledWith(500);
  expect(res.json).toHaveBeenCalledWith({ error: 'FETCH_FAILED', message: 'offline' });
});
