jest.mock('../../config/db', () => ({ query: jest.fn() }));
jest.mock('../../config/middleware/jwtProtect', () => ({
  jwtProtect: () => (req, res, next) => {
    req.user = { id: 8 };
    next();
  },
}));
jest.mock('../../services/authorization/permit', () => ({
  isMedicalAdmin: jest.fn(),
  getStaffPermissions: jest.fn(),
}));
const pool = require('../../config/db');
const { isMedicalAdmin, getStaffPermissions } = require('../../services/authorization/permit');
function grant(...keys) {
  getStaffPermissions.mockResolvedValue({
    permissions: keys.map((key) => ({ key: 'system_status_allow_' + key, enabled: true, branch: 'Both' })),
  });
}
const request = require('supertest');
const app = require('express')().use('/system-status', require('./system-status'));

beforeEach(() => {
  jest.clearAllMocks();
  isMedicalAdmin.mockResolvedValue(false);
  pool.query.mockResolvedValue({ rows: [] });
});
test.each(['overview', 'services', 'modules', 'history', 'errors', 'security', 'environment'])(
  'requires both branches and overview for %s',
  async (section) => {
    getStaffPermissions.mockResolvedValue({
      permissions: [
        { key: 'system_status_allow_view', enabled: true, branch: 'Manila' },
        { key: 'system_status_allow_' + section, enabled: section !== 'view', branch: 'Both' },
      ],
    });
    await request(app)
      .get('/system-status/' + section)
      .expect(403);
    expect(pool.query).not.toHaveBeenCalled();
  },
);
test.each(['errors', 'security', 'environment'])('requires the independent %s grant', async (section) => {
  grant('view');
  await request(app)
    .get('/system-status/' + section)
    .expect(403);
  expect(pool.query).not.toHaveBeenCalled();
  grant('view', section);
  await request(app)
    .get('/system-status/' + section)
    .expect(200);
});
test('overview omits private counts without their grants', async () => {
  grant('view');
  const result = await request(app)
    .get('/system-status/overview')
    .expect(200)
    .expect('Cache-Control', /no-store/);
  expect(result.body.state).toBe('Unknown');
  expect(result.body).not.toHaveProperty('trend');
  expect(result.body).not.toHaveProperty('risks');
});
test('administrator access, bounded filters and safe partial failure', async () => {
  isMedicalAdmin.mockResolvedValue(true);
  await request(app).get('/system-status/errors?days=60').expect(400);
  await request(app).get('/system-status/errors?offset=-1').expect(400);
  await request(app).get('/system-status/errors?days=30&severity=High').expect(200);
  pool.query.mockRejectedValueOnce(Error('private'));
  await request(app).get('/system-status/overview').expect(503, { error: 'STATUS_UNAVAILABLE' });
});
