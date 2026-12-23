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
  const value = process.env.DOMAIN_BASE_URL;
  const base = URL.canParse(value) ? new URL(value) : null;
  if (!base || base.protocol !== 'https:' || base.username || base.password || base.search || base.hash)
    throw Object.assign(new Error('Ask an administrator to set DOMAIN_BASE_URL to the public HTTPS patient API base URL.'),
      { statusCode: 503, errorCode: 'DOCUMENT_VERIFY_URL_INVALID' });
  const token = crypto.randomBytes(32).toString('hex');
  const url = base.href.replace(/\/$/, '') + '/documents/verify/' + token;
  return { tokenHash: digest(token), qr: await QRCode.toBuffer(url, { scale: 12, margin: 4 }) };
}

async function archive(client, id, tokenHash, pdf) {
  const days = Number(process.env.DOCUMENT_QR_VALID_DAYS || 90);
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw new Error('Invalid DOCUMENT_QR_VALID_DAYS');
  await client.query(`INSERT INTO document_original(document_id,token_hash,digest,sealed,qr_expires_at)
    VALUES ($1,$2,$3,$4,now() + $5::int * interval '24 hours')`,
    [id, tokenHash, digest(pdf), seal(pdf, 'pdf:' + id), days]);
}

async function original(db, id) {
  const { rows } = await db.query('SELECT sealed,digest,revoked_at,removed_at FROM document_original WHERE document_id=$1', [id]);
  if (!rows.length) return null;
  if (rows[0].removed_at || rows[0].revoked_at) {
    const removed = Boolean(rows[0].removed_at);
    throw Object.assign(new Error(removed ? 'This archived PDF has been removed.' : 'This document has been revoked.'),
      { statusCode: 410, errorCode: removed ? 'DOCUMENT_REMOVED' : 'DOCUMENT_REVOKED' });
  }
  const buffer = open(rows[0].sealed, 'pdf:' + id);
  if (digest(buffer) !== rows[0].digest) throw new Error('Document integrity check failed');
  return { buffer, filename: 'document-' + id + '.pdf', mode: 'original' };
}

async function verify(db, req, res) {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' });
  const token = req.params.token;
  if (!/^[a-f0-9]{64}$/.test(token)) return res.sendStatus(404);
  const { rows } = await db.query(`SELECT digest,issued_at,v.expires_at,v.status
    FROM document_original JOIN document_verification v USING(document_id) WHERE token_hash=$1`, [digest(token)]);
  const row = rows[0];
  if (!row || !/^[a-f0-9]{64}$/.test(row.digest)) return res.status(404).send('No matching issuance record.');
  const active = row.status === 'Active';
  if (req.query?.status === '1') return res.json({ active });
  const heading = { Active: 'Issuance record found', Revoked: 'Document revoked',
    Expired: 'QR verification expired', Removed: 'Archived PDF removed' }[row.status] || 'Verification unavailable';
  const date = value => new Date(value).toLocaleString('en-PH', { timeZone:'Asia/Manila', dateStyle:'medium', timeStyle:'short' });
  const nonce = crypto.randomBytes(18).toString('base64');
  res.set('Content-Security-Policy', "default-src 'none'; connect-src 'self'; style-src 'nonce-" + nonce + "'; script-src 'nonce-" + nonce + "'; frame-ancestors 'none'; base-uri 'none'");
  res.type('html').send(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>MDSystem document verification</title><style nonce="${nonce}">
    *{box-sizing:border-box}
    body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:16px;color:#faf9f7;background:#191716;font:16px/1.55 "Segoe UI",sans-serif}
    main{width:min(100%,580px);min-width:0;background:#292524;border:1px solid #484340;border-radius:16px;overflow:hidden;box-shadow:0 24px 70px #0005}
    header,section,footer{padding:clamp(18px,5vw,30px)}
    header{display:flex;align-items:center;gap:12px;background:#211e1d;border-top:4px solid #facc15;padding-block:18px}
    svg{background:#facc15;color:#231f1e;border-radius:10px;padding:8px;width:42px;height:42px}
    strong,small{display:block}small,p,footer{color:#c7bfba;font-size:14px}
    h1{font-size:24px;margin:0 0 4px}p{margin:0 0 20px}
    label{display:block;font-weight:600;border-top:1px solid #494340;padding-top:22px}
    input{display:block;width:100%;margin:12px 0;padding:12px;background:#1c1918;border:1px dashed #82766b;border-radius:8px;color:#eee}
    input::file-selector-button{cursor:pointer;background:#facc15;border:0;padding:11px 16px;border-radius:6px;font-weight:bold;margin-right:12px;color:#211e1d}
    [role=status]{padding:12px 16px;background:#383331;border-radius:8px;margin:20px 0 0;font-weight:600}
    [data-result=match]{background:#153c31;color:#72efbf}
    [data-result=different],b{background:#482524;color:#ffaaa0}
    footer{border-top:1px solid #494340;padding-block:18px}
    </style><main><header>
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2 3 6v6q1 7 9 10 8-3 9-10V6Z M8 12l3 3 5-6"/></svg>
    <div><strong>MDSystem</strong><small>Document verification</small></div></header>
    <section><h1>${heading}</h1>
    <p>Issued ${date(row.issued_at)}<br>QR expiry ${date(row.expires_at)} · Manila time</p>
    ${active ? `
    <label>Compare the original PDF<input type="file" accept="application/pdf"></label>
    <small>Your file stays on this device. The check runs in your browser.</small>
    <p role="status">Choose a PDF to check for changes.</p></section>
    <footer>A QR code can be copied. For a paper copy, compare it with the verified PDF or contact the clinic.</footer>
    <script nonce="${nonce}">
    const statusText = document.querySelector('[role=status]');
    let revision = 0;
    document.querySelector('input').onchange = async event => {
      const run = ++revision;
      delete statusText.dataset.result;
      statusText.textContent = 'Checking file...';
      try {
        const file = event.target.files[0];
        const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
        const check = await fetch(location.pathname + '?status=1', { cache: 'no-store', credentials: 'omit' });
        if (!check.ok) throw new Error('Status unavailable');
        const current = await check.json();
        if (revision !== run) return;
        if (!current.active) {
          location.reload();
          return;
        }
        statusText.dataset.result = hash === '${row.digest}' ? 'match' : 'different';
        statusText.textContent = hash === '${row.digest}'
          ? 'Exact match with the issued PDF.' : 'File differs from the issued PDF.';
      } catch { if (revision === run) statusText.textContent = 'Unable to check this file.'; }
    };
    </script>` : '<p role="status">Do not rely on this QR code. Contact the issuing clinic for a current document.</p></section>'}</main>`);
}
module.exports = { isDocumentKeyValid, profile, save, signatureImage, verification, archive, original, verify };
