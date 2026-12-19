const crypto = require('node:crypto');
const QRCode = require('qrcode');
const { PNG } = require('pngjs');

const isDocumentKeyValid = value => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);

function key() {
  const value = process.env.DOCUMENT_ENCRYPTION_KEY || '';
  if (!isDocumentKeyValid(value)) {
    throw Object.assign(new Error('Document encryption unavailable'), { code: 'DOCUMENT_KEY_NOT_CONFIGURED' });
  }
  return Buffer.from(value, 'hex');
}

function seal(data, context) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), nonce);
  cipher.setAAD(Buffer.from(context));
  return Buffer.concat([nonce, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
}

function open(data, context) {
  const cipher = crypto.createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12));
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()]);
}

const digest = data => crypto.createHash('sha256').update(data).digest('hex');

async function profile(db, id) {
  const { rows } = await db.query('SELECT sealed FROM document_issuer_profile WHERE staff_id=$1', [id]);
  return rows.length ? JSON.parse(open(rows[0].sealed, 'issuer:' + id).toString()) : null;
}

async function save(db, id, data) {
  await db.query(`INSERT INTO document_issuer_profile (staff_id,sealed) VALUES ($1,$2)
    ON CONFLICT (staff_id) DO UPDATE SET sealed=excluded.sealed,updated_at=now()`,
    [id, seal(JSON.stringify(data), 'issuer:' + id)]);
}

async function signatureImage(input) {
  if (typeof input !== 'string' || input.length > 350000 || !input.startsWith('data:image/png;base64,')) return null;
  const bytes = Buffer.from(input.slice(22), 'base64');
  if (bytes.length < 33 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return null;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!width || !height || width > 4096 || height > 4096 || width * height > 8000000) return null;
  let image;
  try {
    image = PNG.sync.read(bytes);
  } catch {
    return null;
  }
  if (!image || image.width !== width || image.height !== height) return null;
  const scale = Math.min(1, 1600 / width, 800 / height);
  const normalized = new PNG({
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  });
  if (scale === 1) {
    image.data.copy(normalized.data);
  } else {
    for (let y = 0; y < normalized.height; y++) {
      for (let x = 0; x < normalized.width; x++) {
        const source = (Math.floor(y / scale) * width + Math.floor(x / scale)) * 4;
        image.data.copy(normalized.data, (y * normalized.width + x) * 4, source, source + 4);
      }
    }
  }
  return 'data:image/png;base64,' + PNG.sync.write(normalized).toString('base64');
}

async function verification() {
  const value = process.env.DOCUMENT_VERIFY_BASE_URL;
  const base = URL.canParse(value) ? new URL(value) : null;
  if (!base || base.protocol !== 'https:' || base.username || base.password || base.search || base.hash)
    throw Object.assign(new Error('Ask an administrator to set DOCUMENT_VERIFY_BASE_URL to the public HTTPS patient API base URL.'),
      { statusCode: 503, errorCode: 'DOCUMENT_VERIFY_URL_INVALID' });
  const token = crypto.randomBytes(32).toString('hex');
  const url = base.href.replace(/\/$/, '') + '/documents/verify/' + token;
  return { tokenHash: digest(token), qr: await QRCode.toBuffer(url, { width: 360, margin: 4 }) };
}

async function archive(client, id, tokenHash, pdf) {
  await client.query('INSERT INTO document_original(document_id,token_hash,digest,sealed) VALUES ($1,$2,$3,$4)',
    [id, tokenHash, digest(pdf), seal(pdf, 'pdf:' + id)]);
}

async function original(db, id) {
  const { rows } = await db.query('SELECT sealed,digest FROM document_original WHERE document_id=$1', [id]);
  if (!rows.length) return null;
  const buffer = open(rows[0].sealed, 'pdf:' + id);
  if (digest(buffer) !== rows[0].digest) throw new Error('Document integrity check failed');
  return { buffer, filename: 'document-' + id + '.pdf', mode: 'original' };
}

async function verify(db, req, res) {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' });
  const token = req.params.token;
  if (!/^[a-f0-9]{64}$/.test(token)) return res.sendStatus(404);
  const { rows } = await db.query(`SELECT digest,issued_at,expired_at < now() AS expired
    FROM document_original JOIN "PatientDocuments" ON id=document_id WHERE token_hash=$1`, [digest(token)]);
  const row = rows[0];
  if (!row || !/^[a-f0-9]{64}$/.test(row.digest)) return res.status(404).send('No matching issuance record.');
  const nonce = crypto.randomBytes(18).toString('base64');
  res.set('Content-Security-Policy', "default-src 'none'; script-src 'nonce-" + nonce + "'; frame-ancestors 'none'; base-uri 'none'");
  res.type('html').send(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>MDSystem document verification</title><main><h1>Issuance record found</h1>
    <p>Issued ${new Date(row.issued_at).toISOString()} ${row.expired ? ' · Expired' : ''}</p>
    <p>A QR code can be copied. Select the original digital PDF to check its contents locally.
    For a paper copy, compare it with the verified PDF or contact the clinic.</p>
    <label>Check PDF <input type="file" accept="application/pdf"></label>
    <p role="status">File has not been checked.</p>
    <script nonce="${nonce}">
    const statusText = document.querySelector('[role=status]');
    let revision = 0;
    document.querySelector('input').onchange = async event => {
      const run = ++revision;
      statusText.textContent = 'Checking file…';
      try {
        const file = event.target.files[0];
        const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
        if (revision === run) statusText.textContent = hash === '${row.digest}'
          ? 'Exact match with the issued PDF.' : 'File differs from the issued PDF.';
      } catch { if (revision === run) statusText.textContent = 'Unable to check this file.'; }
    };
    </script></main>`);
}
module.exports = { isDocumentKeyValid, profile, save, signatureImage, verification, archive, original, verify };
