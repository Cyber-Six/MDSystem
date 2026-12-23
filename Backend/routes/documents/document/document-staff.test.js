jest.mock('../../../utils/logger.js', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock('../../../config/middleware/jwtProtect.js', () => ({ jwtProtect: jest.fn(() => jest.fn()) }));
jest.mock('../../../config/db.js', () => ({ query: jest.fn(), connect: jest.fn() }));
jest.mock('../../../config/query.js', () => ({ connect: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../../config/multer.js', () => ({ promoteFile: jest.fn(), deleteFile: jest.fn() }));
jest.mock('../../../services/doc-generate-module/index.js', () => ({}));
jest.mock('../../../services/doc-generate-module/prescription-normalized.js', () => ({ normalizeTag: value => String(value).toLowerCase() }));
jest.mock('../../../services/doc-generate-module/medical-certificate-normalized.js', () => ({ MEDICAL_CERTIFICATE_DOC_TYPE: 'medical-certificate' }));
jest.mock('../../health-chat/resolvers/wrapper/helper.js', () => ({ formatMessage: jest.fn(async row => row) }));
jest.mock('../../../config/sockets', () => ({ emitToRoom: jest.fn(), emitToAuthorizedHealthChatRoom: jest.fn(), notifyUser: jest.fn() }));
jest.mock('../../../services/authorization/permit.js', () => ({ permissions: Object.fromEntries(Object.keys(jest.requireActual('../../../services/authorization/permit.js').permissions).map(key => [key, key])), isMedicalPermittedPatientBased: jest.fn(), isMedicalPermitted: jest.fn(), isMedicalAdmin: jest.fn() }));

const db = require('../../../config/db.js');
const permit = require('../../../services/authorization/permit.js');
const router = require('./document-staff.js');
const route = router.stack.find(layer => layer.route?.path === '/required').route;
const handler = route.stack.at(-1).handle;
const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

const catalogRoute = path => router.stack.find(layer => layer.route?.path === path).route.stack.at(-1).handle;
const catalogHandler = (path, method) => router.stack.find(layer => layer.route?.path === path && layer.route.methods[method]).route.stack.at(-1).handle;

beforeEach(() => jest.clearAllMocks());

test.each([
  [false, 7, 403], [true, 8, 403], [true, 7, 200],
])('revocation requires patient permission %s and original issuer %i', async (allowed, issuedBy, status) => {
  permit.isMedicalPermittedPatientBased.mockResolvedValueOnce(allowed);
  db.query.mockResolvedValueOnce({ rows: [{ id: 4, patientId: 22, issuedBy }] });
  if (status === 200) db.query.mockResolvedValueOnce({ rows: [{ document_id: 4 }] });
  const res = response();
  await catalogHandler('/generated/:documentId/revocation', 'put')({
    user: { id: 7 }, params: { documentId: '4' }, body: { revoked: true },
  }, res);
  if (status === 200) {
    expect(res.json).toHaveBeenCalledWith({ success: true, revoked: true });
    expect(require('../../../config/query.js').setSystemAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 7, targetId: 22, action: 'REVOKE_PATIENT_DOCUMENT' }));
    expect(db.query).toHaveBeenLastCalledWith(expect.stringContaining('document_status_event'), ['4', 7, true, 22]);
  } else {
    expect(res.status).toHaveBeenCalledWith(status);
    expect(db.query).toHaveBeenCalledTimes(1);
  }
});

test.each([
  [[], 422, 'ISSUER_NAME_REQUIRED'],
  [[{ last_name: '   ' }], 422, 'ISSUER_NAME_REQUIRED'],
  [null, 503, 'ISSUER_LOOKUP_FAILED'],
  [[{ last_name: 'Clinician' }], 409, 'PROFILE_REQUIRED'],
  [[{ last_name: 'Clinician', title: 'MD' }], 503, 'DOCUMENT_VERIFY_URL_INVALID'],
])('checks issuer identity before issuing a certificate (%j)', async (rows, status, error) => {
  const generator = require('../../../services/doc-generate-module/index.js');
  const issuance = require('../../../services/doc-generate-module/issuance');
  const previous = process.env.DOMAIN_BASE_URL;
  try {
    delete process.env.DOMAIN_BASE_URL;
    generator.getTemplate = () => ({});
    generator.shouldPersist = () => true;
    jest.spyOn(issuance, 'profile').mockResolvedValueOnce({ licenseNo: 'TEST', ptrNo: 'TEST', signature: { base64: 'fixture' } });
    permit.isMedicalPermittedPatientBased.mockResolvedValueOnce(true);
    db.query.mockResolvedValueOnce({ rows: [{ last_name: 'Patient' }] });
    if (rows) db.query.mockResolvedValueOnce({ rows });
    else db.query.mockRejectedValueOnce(new Error('offline'));
    const res = response();
    await catalogHandler('/:docType/generate', 'post')({
      user: { id: 7 }, params: { docType: 'medical-certificate' },
      body: { patientId: 9, data: { physician: { lastName: 'Untrusted' } } },
    }, res);
    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error, message: expect.any(String) }));
  } finally {
    if (previous !== undefined) process.env.DOMAIN_BASE_URL = previous;
    delete generator.getTemplate;
    delete generator.shouldPersist;
    jest.restoreAllMocks();
  }
});

test.each([
  ['post', '/service-catalogs/:kind', 'CREATE_SERVICE_CATALOG_ENTRY', [{}, { rows: [{ id: 10, label: 'Program' }] }, {}]],
  ['put', '/service-catalogs/:kind/:id', 'UPDATE_SERVICE_CATALOG_ENTRY', [{}, { rows: [{ id: 10, label: 'Old' }] }, { rows: [{ id: 10, label: 'Program' }] }, {}]],
  ['delete', '/service-catalogs/:kind/:id', 'DELETE_SERVICE_CATALOG_ENTRY', [{}, { rows: [{ id: 10, label: 'Old' }] }, {}]],
  ['patch', '/service-catalogs/:kind/:id/status', 'UPDATE_SERVICE_CATALOG_STATUS', [{}, { rows: [{ id: 10, isValid: false }] }, { rows: [{ id: 10, isValid: true }] }, {}]],
])('audits catalog %s in the same transaction', async (method, path, action, results) => {
  const client = { query: jest.fn(), release: jest.fn() };
  for (const result of results) client.query.mockResolvedValueOnce(result);
  require('../../../config/query.js').connect.mockResolvedValueOnce(client);
  permit.isMedicalPermitted.mockResolvedValueOnce({ permitted: true, branch: 'Both' });
  const req = { user: { id: 7 }, params: { kind: method === 'patch' ? 'allergens' : 'programs', id: '10' }, body: { name: 'Program', active: true } };
  const res = response();
  await catalogHandler(path, method)(req, res);
  const audit = require('../../../config/query.js').setSystemAuditLog;
  expect(audit).toHaveBeenCalledWith(expect.objectContaining({ client, actorId: 7, action, eventType: 'DOCUMENT_MANAGEMENT', details: expect.stringContaining(req.params.kind) }));
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  expect(client.release).toHaveBeenCalled();
});

test('rolls back catalog creation when audit logging fails', async () => {
  const client = { query: jest.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: [{ id: 10, label: 'Program' }] }).mockResolvedValueOnce({}), release: jest.fn() };
  require('../../../config/query.js').connect.mockResolvedValueOnce(client);
  require('../../../config/query.js').setSystemAuditLog.mockRejectedValueOnce(new Error('audit unavailable'));
  permit.isMedicalPermitted.mockResolvedValueOnce({ permitted: true, branch: 'Both' });
  const res = response();
  await catalogHandler('/service-catalogs/:kind', 'post')({ user: { id: 7 }, params: { kind: 'programs' }, body: { name: 'Program' } }, res);
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(res.status).toHaveBeenCalledWith(500);
});

test('does not audit or change a catalog when access is denied', async () => {
  permit.isMedicalPermitted.mockResolvedValueOnce({ permitted: false, branch: 'Both' });
  const res = response();
  await catalogHandler('/service-catalogs/:kind/:id/status', 'patch')({ user: { id: 7 }, params: { kind: 'allergens', id: '10' }, body: { active: true } }, res);
  expect(res.status).toHaveBeenCalledWith(403);
  expect(require('../../../config/query.js').connect).not.toHaveBeenCalled();
  expect(require('../../../config/query.js').setSystemAuditLog).not.toHaveBeenCalled();
});

test('rolls back catalog deletion blocked by a linked record', async () => {
  const client = { query: jest.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(Object.assign(new Error('linked'), { code: '23503' })).mockResolvedValueOnce({}), release: jest.fn() };
  require('../../../config/query.js').connect.mockResolvedValueOnce(client);
  permit.isMedicalPermitted.mockResolvedValueOnce({ permitted: true, branch: 'Both' });
  const res = response();
  await catalogHandler('/service-catalogs/:kind/:id', 'delete')({ user: { id: 7 }, params: { kind: 'allergens', id: '10' } }, res);
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(require('../../../config/query.js').setSystemAuditLog).not.toHaveBeenCalled();
  expect(res.status).toHaveBeenCalledWith(409);
});

test('retired transfer route never moves historical references', async () => {
  const res = response();
  await catalogRoute('/service-catalogs/:kind/:id/transfer')({ user: { id: 7 }, params: { kind: 'allergens', id: '1' }, body: { targetId: '2' } }, res);
  expect(res.status).toHaveBeenCalledWith(410);
  expect(require('../../../config/query.js').connect).not.toHaveBeenCalled();
});

test('proposal requires a validated formatting variant with matching category', () => {
  const { compatible } = require('./catalog-review');
  const source = { id: 1, name: 'Xray', category: 'A' };
  const target = { id: 2, name: 'X-ray', category: 'A', active: true };
  expect(compatible(source,target)).toBe(true);
  for (const difference of [{ category: 'B' }, { active: false }, { name: 'Chest X-ray' }, { name: 'Other' }]) {
    expect(compatible(source, { ...target, ...difference })).toBeFalsy();
  }
});

test('generated chat document linkage checks document ownership and attaches idempotently in one transaction', async () => {
  const client = { query: jest.fn(), release: jest.fn() };
  db.connect.mockResolvedValue(client);
  client.query
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({ rows: [{ id: 7, patientId: 5, medicalId: 3, status: 'Ongoing', documentId: 99, documentPatientId: 5 }] })
    .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 12, consultationVirtualId: 7, documentId: 99 }] })
    .mockResolvedValueOnce({});

  await expect(router.attachGeneratedDocumentToHealthChat({
    chatId: 7, documentId: 99, patientId: 5, medicalId: 3, physicianName: 'Clinician', documentLabel: 'Prescription',
  })).resolves.toEqual({ attached: true, alreadyAttached: false });

  expect(client.query.mock.calls[2][0]).toContain('"documentId"');
  expect(client.query.mock.calls[2][0]).toContain('ON CONFLICT ("documentId")');
  expect(client.query).toHaveBeenNthCalledWith(4, 'COMMIT');
  expect(client.release).toHaveBeenCalled();
  expect(require('../../../config/sockets').emitToAuthorizedHealthChatRoom).toHaveBeenCalledWith(7, 'healthchat:new-message', expect.objectContaining({ message: expect.objectContaining({ documentId: 99 }) }));
});

test('retries do not emit duplicate document messages and cross-patient documents are rejected', async () => {
  const client = { query: jest.fn(), release: jest.fn() };
  db.connect.mockResolvedValue(client);
  client.query
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({ rows: [{ id: 7, patientId: 5, medicalId: 3, status: 'Ongoing', documentId: 99, documentPatientId: 5 }] })
    .mockResolvedValueOnce({ rowCount: 0, rows: [] })
    .mockResolvedValueOnce({ rows: [{ consultationVirtualId: 7 }] })
    .mockResolvedValueOnce({});
  await expect(router.attachGeneratedDocumentToHealthChat({ chatId: 7, documentId: 99, patientId: 5, medicalId: 3, physicianName: 'Clinician' }))
    .resolves.toEqual({ attached: false, alreadyAttached: true });
  expect(require('../../../config/sockets').emitToAuthorizedHealthChatRoom).not.toHaveBeenCalled();

  const wrongOwner = { query: jest.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: [{ id: 7, patientId: 5, medicalId: 3, status: 'Ongoing', documentId: 100, documentPatientId: 6 }] }), release: jest.fn() };
  db.connect.mockResolvedValueOnce(wrongOwner);
  await expect(router.attachGeneratedDocumentToHealthChat({ chatId: 7, documentId: 100, patientId: 5, medicalId: 3, physicianName: 'Clinician' }))
    .rejects.toThrow('The chat or patient document was not found.');
  expect(wrongOwner.query).toHaveBeenLastCalledWith('ROLLBACK');
});

test.each(['42703', '42P10'])('reports missing chat document database setup (%s)', async code => {
  const client = { query: jest.fn(), release: jest.fn() };
  db.connect.mockResolvedValue(client);
  client.query.mockResolvedValueOnce({})
    .mockResolvedValueOnce({ rows: [{ patientId: 5, medicalId: 3, documentPatientId: 5 }] })
    .mockRejectedValueOnce(Object.assign(new Error('column "documentId" does not exist'), { code }))
    .mockResolvedValueOnce({});
  await expect(router.attachGeneratedDocumentToHealthChat({ chatId: 7, documentId: 99, patientId: 5, medicalId: 3 }))
    .rejects.toMatchObject({ errorCode: 'HEALTH_CHAT_DOCUMENT_SETUP_REQUIRED', statusCode: 503 });
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
});

test('keeps a committed attachment successful if live notification fails', async () => {
  const client = { query: jest.fn(), release: jest.fn() };
  db.connect.mockResolvedValue(client);
  client.query.mockResolvedValueOnce({})
    .mockResolvedValueOnce({ rows: [{ patientId: 5, medicalId: 3, documentPatientId: 5 }] })
    .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 12, documentId: 99 }] })
    .mockResolvedValueOnce({});
  require('../../../config/sockets').notifyUser.mockRejectedValueOnce(new Error('notification unavailable'));
  await expect(router.attachGeneratedDocumentToHealthChat({ chatId: 7, documentId: 99, patientId: 5, medicalId: 3 }))
    .resolves.toEqual({ attached: true, alreadyAttached: false });
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
});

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
    { id: 1, label: 'ID', description: undefined, isActive: true, submission: expect.objectContaining({ id: 6, status: 'Pending', recordedBy: { id: 4, name: 'Ada Lovelace' } }), archivedSubmissions: [expect.objectContaining({ id: 5, status: 'Archived' })], rejectedSubmissions: [] },
    { id: 2, label: 'Photo', description: undefined, isActive: true, submission: null, archivedSubmissions: [], rejectedSubmissions: [] },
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
  permit.isMedicalPermitted.mockResolvedValue({ permitted: true, branch: 'Both' });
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
  await create({ user: { id: 3 }, body: { patientId: 7, label: '  Lab   report  ', description: 'Lab results', notes: ' Recent results ' } }, res);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "rawDocumentTag"'), ['Lab report', 'Lab results']);
  expect(permit.isMedicalPermittedPatientBased).toHaveBeenCalledWith(3, 'document_allow_custom', 7);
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
  await create({ user: { id: 3 }, body: { patientId: 7, label: 'Lab report', description: '  ' } }, res);
  expect(res.status).toHaveBeenLastCalledWith(400);
  permit.isMedicalPermitted.mockResolvedValueOnce({ permitted: false, branch: 'Both' });
  await create({ user: { id: 3 }, body: { patientId: 7, label: 'Lab report', description: 'Lab results' } }, res);
  expect(res.status).toHaveBeenLastCalledWith(403);
  permit.isMedicalPermitted.mockResolvedValue({ permitted: true, branch: 'Both' });
  permit.isMedicalPermittedPatientBased.mockResolvedValueOnce(false);
  await create({ user: { id: 3 }, body: { patientId: 7, label: 'Lab report', description: 'Lab results' } }, res);
  expect(res.status).toHaveBeenLastCalledWith(403);
  permit.isMedicalPermittedPatientBased.mockResolvedValueOnce(true);
  const client = { query: jest.fn(async sql => sql.includes('SELECT id, "isActive"') ? { rows: [{ id: 12, isActive: true }] } : { rows: [] }), release: jest.fn() };
  require('../../../config/query.js').connect.mockResolvedValue(client);
  await create({ user: { id: 3 }, body: { patientId: 7, label: 'LAB REPORT', description: 'Lab results' } }, res);
  expect(res.status).toHaveBeenLastCalledWith(409);
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO'), expect.anything());
});

test('rolls back the new label when creating its patient request fails', async () => {
  permit.isMedicalPermitted.mockResolvedValue({ permitted: true, branch: 'Both' });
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
  await create({ user: { id: 3 }, body: { patientId: 7, label: 'Lab report', description: 'Lab results' } }, res);
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.query).not.toHaveBeenCalledWith('COMMIT');
  expect(res.status).toHaveBeenCalledWith(500);
});

test('upload-only staff submit a file for review and cannot approve it', async () => {
  const query = jest.fn(async sql => {
    if (sql.includes('SELECT id, label FROM "rawDocumentTag"')) return { rows: [{ id: 1, label: 'ID' }] };
    if (sql.includes('INSERT INTO "patientRawDocument"')) return { rows: [{ id: 8 }] };
    return { rows: [] };
  });
  require('../../../config/query.js').connect.mockResolvedValue({ query, release: jest.fn() });
  require('../../../config/multer.js').promoteFile.mockResolvedValue('synthetic.pdf');
  permit.isMedicalPermittedPatientBased.mockImplementation(async (_, key) => key === 'document_allow_upload');

  const req = { user: { id: 3 }, params: { documentId: '1' }, body: { patientId: 7, file: 'staged-file' } };
  const upload = catalogHandler('/required/:documentId', 'post');
  const uploadRes = response();
  await upload(req, uploadRes);
  expect(uploadRes.json).toHaveBeenCalledWith({ success: true, submissionId: 8 });
  expect(query).toHaveBeenCalledWith(expect.stringContaining("VALUES ($1, $2, 'Pending'"), ['1', 7, 3, 'synthetic.pdf']);
  const reviewRes = response();
  await catalogHandler('/required/:documentId/approve', 'post')(req, reviewRes);
  expect(reviewRes.status).toHaveBeenCalledWith(403);
});

test.each([[7,403],[8,200]])('alias review by staff %i respects independent approval', async (actor, status) => {
  const client = {
    query: jest.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: [{
      source_id: 1, target_id: 2, target_name: 'X-ray', requested_by: 7, state: 'pending',
    }] }).mockResolvedValue({}),
    release: jest.fn(),
  };
  const { connect, setSystemAuditLog } = require('../../../config/query.js');
  connect.mockResolvedValueOnce(client);
  permit.isMedicalPermitted.mockResolvedValueOnce({ permitted: true, branch: 'Both' });
  const res = response();
  await catalogRoute('/service-catalogs/:kind/reviews')({
    user: { id: actor }, params: { kind: 'operations' }, body: { action: 'approve', reviewId: 4 },
  }, res);
  expect(client.query.mock.calls.some(([sql]) => sql.includes('OperationRecord'))).toBe(false);
  if (status === 403) {
    expect(res.status).toHaveBeenCalledWith(403);
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(setSystemAuditLog).not.toHaveBeenCalled();
  } else {
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE catalog_review'), [4,'approved',8,2,'X-ray']);
    expect(setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ actorId: actor, client, action: 'CATALOG_REVIEW' }));
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  }
});
