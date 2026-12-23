const issuance = require('./issuance');
const crypto = require('node:crypto');

test.each(['Active', 'Expired', 'Revoked', 'Removed'])('verification page handles %s records', async status => {
  const digest = 'b'.repeat(64);
  const db = { query: async () => ({ rows: [{ status, digest, issued_at: new Date(), expires_at: new Date() }] }) };
  const req = { params: { token: 'a'.repeat(64) } };
  const res = { set: jest.fn(), type: jest.fn().mockReturnThis(), send: jest.fn(), json: jest.fn() };
  await issuance.verify(db, req, res);
  const html = res.send.mock.calls[0][0];
  expect(html.includes(digest)).toBe(status === 'Active');
  expect(html.includes('type="file"')).toBe(status === 'Active');
  expect(html).toContain('QR expiry');
  await issuance.verify(db, { ...req, query: { status: '1' } }, res);
  expect(res.json).toHaveBeenCalledWith({ active: status === 'Active' });
});

test.each(['removed_at', 'revoked_at'])('blocks PDF fallback for %s', async field => {
  const db = { query: async () => ({ rows: [{ [field]: new Date() }] }) };
  await expect(issuance.original(db, 5)).rejects.toMatchObject({ statusCode: 410 });
});

test('only the exact issued PDF matches the QR record and ciphertext is bound to its document', async () => {
  const previous = { ...process.env };
  try {
    process.env.DOCUMENT_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    process.env.DOMAIN_BASE_URL = 'https://example.invalid';
    const { qr, tokenHash } = await issuance.verification();
    expect(qr.toString('ascii', 1, 4)).toBe('PNG');
    const pdf = Buffer.from('synthetic issued document');
    const client = { query: jest.fn() };
    await issuance.archive(client, 5, tokenHash, pdf);
    const [, , digest, sealed] = client.query.mock.calls[0][1];
    expect(sealed.includes(pdf)).toBe(false);
    const db = { query: async () => ({ rows: [{ digest, sealed }] }) };
    expect((await issuance.original(db, 5)).buffer).toEqual(pdf);
    await expect(issuance.original(db, 6)).rejects.toThrow();
    sealed[14] ^= 1;
    await expect(issuance.original(db, 5)).rejects.toThrow();
  } finally {
    for (const name of ['DOCUMENT_ENCRYPTION_KEY', 'DOMAIN_BASE_URL']) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});
