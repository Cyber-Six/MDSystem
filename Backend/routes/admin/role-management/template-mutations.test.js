jest.mock('../../../config/db.js', () => ({ connect: jest.fn(), query: jest.fn() }));
jest.mock('../../../config/middleware/ratelimiter.js', () => ({
  ipRateLimiter: () => (_req, _res, next) => next(),
}));
jest.mock('../../../config/middleware/jwtProtect.js', () => ({
  jwtProtect: () => (req, _res, next) => {
    req.user = { id: 7 };
    next();
  },
}));
jest.mock('../../../config/redis.js', () => ({ rateLimitIP: jest.fn(async () => false) }));
jest.mock('../../../services/email/emailservice.js', () => ({}));
jest.mock('../../../config/sockets', () => ({ emitToUser: jest.fn() }));
jest.mock('../../../utils/logger.js', () => ({
  info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const pool = require('../../../config/db.js');
const { emitToUser } = require('../../../config/sockets');
const { initRoleManagementGraphQL } = require('./graphql');

const app = express();
app.use(express.json());
initRoleManagementGraphQL(app);

const template = { id: 81, label: 'Clinician', created_by: 7, created_at: new Date() };
const fields = 'id label permissionCount permissions { key enabled branch }';
const createMutation = `mutation Create($input: CreateTemplateInput!) {
  createPermissionTemplate(input: $input) { ok template { ${fields} } }
}`;
const updateMutation = `mutation Edit($templateId: ID!, $input: UpdateTemplateInput!) {
  updatePermissionTemplate(templateId: $templateId, input: $input) { ok template { ${fields} } }
}`;

function post(query, variables) {
  return request(app).post('/rolemanagement/admin').send({ query, variables });
}

function mockTransaction({ failOn, previous = template } = {}) {
  let permissionsWritten = false;
  const client = {
    release: jest.fn(),
    query: jest.fn(async (sql, params) => {
      if (failOn && sql.includes(failOn)) throw new Error('simulated write failure');
      if (sql.includes('SELECT id, label, created_by')) {
        return { rows: [sql.includes('FOR UPDATE') ? previous : template] };
      }
      if (sql.includes('SELECT rt.label, rtm.branch')) {
        return {
          rows: permissionsWritten ? [{ label: 'ALLOW_TO_VIEW_DOCUMENTS', branch: 'Manila' }] : [],
        };
      }
      if (sql.includes('INSERT INTO "rolesTemplateMap"')) permissionsWritten = true;
      if (sql.includes('SELECT label')) return { rows: params[0].map(label => ({ label })) };
      if (sql.includes('SELECT mp.id')) return { rows: [{ id: 27, designation: 'QuezonCity', is_active: true }] };
      return { rows: [{ id: template.id }] };
    }),
  };
  pool.connect.mockResolvedValue(client);
  return client;
}

function auditWrites(client) {
  return client.query.mock.calls
    .filter(([sql]) => sql.includes('INSERT INTO "SystemAuditLog"'))
    .map(([, [eventType, actor, actorType, target, action, details]]) => ({
      eventType, actor, actorType, target, action, details: JSON.parse(details),
    }));
}

beforeEach(() => {
  jest.resetAllMocks();
  pool.query.mockImplementation(async (_sql, params) => {
    expect(params).toEqual([7, 'IS_ADMIN']);
    return { rows: [{ '?column?': 1 }] };
  });
});

const permissions = [{ key: 'document_allow_view', enabled: true, branch: 'Manila' }];

test('creates a role with document access and audits the template ID in details', async () => {
  const client = mockTransaction();
  const response = await post(createMutation, { input: { label: template.label, permissions } }).expect(200);
  expect(response.body.data.createPermissionTemplate).toMatchObject({
    ok: true,
    template: { id: '81', permissionCount: 1, permissions: expect.arrayContaining(permissions) },
  });
  expect(auditWrites(client)).toEqual([
    expect.objectContaining({ eventType: 'ROLE_TEMPLATE_CHANGE', actor: 7, target: null, details: expect.objectContaining({ templateId: '81' }) }),
    expect.objectContaining({ eventType: 'DOCUMENT_PERMISSION_TEMPLATE_CREATED', actor: 7, target: null, details: expect.objectContaining({ templateId: '81' }) }),
  ]);
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  expect(client.release).toHaveBeenCalledTimes(1);
});

test('an explicitly empty permission list removes template grants and refreshes affected staff', async () => {
  const client = mockTransaction();
  const response = await post(updateMutation, { templateId: '81', input: { permissions: [] } }).expect(200);
  expect(response.body.data.updatePermissionTemplate).toMatchObject({ ok: true });
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM "rolesTemplateMap"'), ['81']);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM "rolesMap"'), ['27']);
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  expect(emitToUser).toHaveBeenCalledWith('27', 'accountUpdated', expect.any(Object));
});

test('rolls back role creation if its audit write fails', async () => {
  const client = mockTransaction({ failOn: 'INSERT INTO "SystemAuditLog"' });
  await post(createMutation, { input: { label: template.label, permissions } }).expect(500);
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.release).toHaveBeenCalledTimes(1);
});

test('renames the role and excludes grants outside staff designation before committing', async () => {
  const client = mockTransaction({ previous: { ...template, label: 'Nurse' } });
  emitToUser.mockImplementation(() => expect(client.query).toHaveBeenLastCalledWith('COMMIT'));
  const response = await post(updateMutation, {
    templateId: '81',
    input: { label: template.label, permissions },
  }).expect(200);

  expect(response.body.data.updatePermissionTemplate).toMatchObject({ ok: true, template: { label: 'Clinician' } });
  const calls = client.query.mock.calls;
  const firstRead = calls.findIndex(([sql]) => sql.includes('FOR UPDATE'));
  const rename = calls.findIndex(([sql]) => sql.includes('UPDATE "MedicalPersonnel"'));
  const staffLookup = calls.findIndex(([sql]) => sql.includes('SELECT mp.id'));
  expect(firstRead).toBeGreaterThan(0);
  expect(rename).toBeGreaterThan(firstRead);
  expect(staffLookup).toBeGreaterThan(rename);
  expect(calls[staffLookup][1]).toEqual(['Clinician']);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "rolesMap"'), [
    '27', '7', 'IS_STAFF', 'QuezonCity',
  ]);
  expect(auditWrites(client)).toEqual(expect.arrayContaining([
    expect.objectContaining({ eventType: 'DOCUMENT_PERMISSION_TEMPLATE_UPDATED', target: null }),
  ]));
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  expect(emitToUser).toHaveBeenCalledWith('27', 'accountUpdated', expect.objectContaining({ newRole: 'Clinician' }));
});

test('rolls back the role edit if staff permissions fail to save', async () => {
  const client = mockTransaction({ failOn: 'INSERT INTO "rolesMap"' });
  await post(updateMutation, { templateId: '81', input: { permissions } }).expect(500);
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.query).not.toHaveBeenCalledWith('COMMIT');
  expect(emitToUser).not.toHaveBeenCalled();
});

test('protects the Admin role before rewriting its template or staff permissions', async () => {
  const client = mockTransaction({ previous: { ...template, label: 'Admin' } });
  await post(updateMutation, { templateId: '81', input: { permissions } }).expect(403);
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(auditWrites(client)).toEqual([]);
  expect(emitToUser).not.toHaveBeenCalled();
});
