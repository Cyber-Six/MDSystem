const issuance = require('./issuance');
const crypto = require('node:crypto');

test('only the exact issued PDF matches the QR record and ciphertext is bound to its document', async () => {
  const previous = { ...process.env };
  try {
    process.env.DOCUMENT_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    process.env.DOCUMENT_VERIFY_BASE_URL = 'https://example.invalid';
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
    for (const name of ['DOCUMENT_ENCRYPTION_KEY', 'DOCUMENT_VERIFY_BASE_URL']) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});
