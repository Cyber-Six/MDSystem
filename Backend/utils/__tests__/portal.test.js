const { detectPortalFromSubdomain } = require('../portal');

describe('detectPortalFromSubdomain', () => {
  it.each([
    ['Medical', { host: 'staff.k1taru.space', 'x-forwarded-host': 'mstaff.k1taru.space' }],
    ['Patient', { host: 'patient.example.test', 'x-forwarded-host': 'staff.example.test' }],
  ])('uses the configured %s portal when the hostname differs', (authPortal, headers) => {
    const req = { app: { locals: { authPortal } }, get: (name) => headers[name] };
    expect(detectPortalFromSubdomain(req)).toBe(authPortal);
  });

  it.each([
    [{ 'x-forwarded-host': 'staff.localhost', host: 'patient.localhost' }, 'Medical'],
    [{ host: 'staff.example.test' }, 'Medical'],
    [{ host: 'patient.example.test' }, 'Patient'],
    [{}, 'Patient'],
  ])('maps request hosts to the expected portal', (headers, expected) => {
    const req = { get: jest.fn((name) => headers[name]) };
    expect(detectPortalFromSubdomain(req)).toBe(expected);
  });
});
