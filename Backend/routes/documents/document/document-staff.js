const express = require('express');
const logger = require('../../../utils/logger.js');
const { jwtProtect } = require('../../../config/middleware/jwtProtect.js');
const db = require('../../../config/db.js');
const { connect, setSystemAuditLog } = require('../../../config/query.js');
const { promoteFile } = require('../../../config/multer.js');
const { lockDocumentFile, deleteUnreferencedDocumentFile } = require('../../../services/document-storage.js');
const docGen = require('../../../services/doc-generate-module/index.js');
const {
  PRESCRIPTION_TEMPLATE_NAME,
  PRESCRIPTION_DOC_TYPE,
  PRESCRIPTION_REQUIRED_TAGS,
  GENERIC_BINARY_TAG,
  normalizeTag,
  assertPdfBuffer: assertPrescriptionPdfBuffer,
  createPdfAuditRecord: createPrescriptionPdfAuditRecord,
  buildPrescriptionRequirementValues,
  parsePrescriptionRequirementRows,
} = require('../../../services/doc-generate-module/prescription-normalized.js');
const {
  MEDICAL_CERTIFICATE_TEMPLATE_NAME,
  MEDICAL_CERTIFICATE_DOC_TYPE,
  MEDICAL_CERTIFICATE_REQUIRED_TAGS,
  assertPdfBuffer: assertMedicalCertificatePdfBuffer,
  createPdfAuditRecord: createMedicalCertificatePdfAuditRecord,
  buildMedicalCertificateRequirementValues,
  parseMedicalCertificateRequirementRows,
} = require('../../../services/doc-generate-module/medical-certificate-normalized.js');
const { formatMessage } = require('../../health-chat/resolvers/wrapper/helper.js');
const { emitToAuthorizedHealthChatRoom, notifyUser } = require('../../../config/sockets');
const { permissions, isMedicalPermittedPatientBased, isMedicalPermitted, isMedicalAdmin } = require('../../../services/authorization/permit.js');

const router = express.Router();
const issuance = require('../../../services/doc-generate-module/issuance');

function issuerProfileUnavailable(res, error, operation) {
  const code = error.code === 'DOCUMENT_KEY_NOT_CONFIGURED' ? error.code
    : error.code === '42P01' ? 'DOCUMENT_MIGRATION_REQUIRED'
    : 'ISSUER_PROFILE_UNAVAILABLE';
  logger.warn('Document credential operation unavailable', { operation, code });
  const message = {
    DOCUMENT_KEY_NOT_CONFIGURED: 'Ask your administrator to check that DOCUMENT_ENCRYPTION_KEY on the Staff API contains exactly 64 hexadecimal characters.',
    DOCUMENT_MIGRATION_REQUIRED: 'Ask your administrator to apply the document issuance database migration.',
    ISSUER_PROFILE_UNAVAILABLE: 'Document credentials are temporarily unavailable. Try again or contact your administrator.',
  }[code];
  return res.status(503).json({ error: code, message });
}

function issuerReady(saved, issuer) {
  return Boolean(issuer.lastName && issuer.title && saved?.ptrNo?.trim() &&
    saved?.licenseNo?.trim() && saved?.signature?.base64);
}

router.route('/issuer/profile').all(jwtProtect('medical'), async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    for (const grant of [permissions.document_allow_certificate, permissions.inventory_allow_prescribe]) {
      if ((await isMedicalPermitted(req.user.id, grant)).permitted) return next();
    }
    return res.sendStatus(403);
  } catch {
    return res.sendStatus(503);
  }
}).get(async (req, res) => {
  try {
    const saved = await issuance.profile(db, req.user.id);
    const issuer = await resolvePhysicianData(req.user.id, saved || {}, true);
    res.json({ title: issuer.title, ready: issuerReady(saved, issuer), ptrNo: saved?.ptrNo, licenseNo: saved?.licenseNo, signed: Boolean(saved?.signature?.base64),
      issuerName: issuer.lastName ? [issuer.firstName, issuer.lastName].filter(Boolean).join(' ') : null });
  } catch (error) {
    issuerProfileUnavailable(res, error, 'read');
  }
}).put(async (req, res) => {
  const id = req.user.id;
  const { ptrNo, licenseNo, image, password } = req.body || {};
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  if (!/^[\p{L}\p{M}\d .,'’()/-]{1,50}$/u.test(title) || !/\p{L}/u.test(title)) {
    return res.status(400).json({ message: 'Enter your professional title using up to 50 characters.' });
  }
  if (![ptrNo, licenseNo].every(v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9 ./-]{0,39}$/.test(v))
  ) return res.status(400).json({ message: 'Enter a valid PTR number and license number using up to 40 characters each.' });
  if (typeof password !== 'string' || !password || password.length > 256)
    return res.status(400).json({ message: 'Enter your current password to confirm the change.' });
  try {
    const { rateLimitIP } = require('../../../config/redis');
    if (await rateLimitIP(String(id), 'issuer-profile', 5, 300)) return res.sendStatus(429);
    const { rows } = await db.query('SELECT password_hash FROM "UserCredentials" WHERE id=$1', [id]);
    const { verifyPassword } = require('../../../utils/security');
    if (!rows[0]?.password_hash || !await verifyPassword(password, rows[0].password_hash))
      return res.status(403).json({ message: 'The password could not be verified for this account.' });
    const base64 = image ? await issuance.signatureImage(image)
      : (await issuance.profile(db, id))?.signature?.base64;
    if (!base64) return res.status(400).json({ message: image
      ? 'The signature must be a readable PNG up to 256 KB, with neither side over 4096 pixels and no more than 8 million pixels.'
      : 'Choose a PNG signature before saving your credentials.' });
    await issuance.save(db, id, { title, ptrNo, licenseNo, signature: { base64 } });
    res.sendStatus(204);
  } catch (error) {
    issuerProfileUnavailable(res, error, 'save');
  }
});

const reviews = require('./catalog-review');
const managedCatalogs = {
  ...reviews.institutions,
  conditions: { table: 'DomainTypeCatalog', name: 'name', max: 100, domain: 'MedicalCondition' },
  dental: { table: 'DomainTypeCatalog', name: 'name', max: 100, domain: 'DentalProcedure' },
  allergens: { table: 'AllergenCatalog', name: 'allergen', max: 100, extra: 'allergen' },
  vaccines: { table: 'DomainTypeCatalog', name: 'name', max: 100, domain: 'Immunization' },
  hospitalizations: { table: 'DomainTypeCatalog', name: 'name', max: 100, domain: 'Hospitalization' },
  operations: { table: 'DomainTypeCatalog', name: 'name', max: 100, domain: 'Operation' },
  medications: { table: 'DomainTypeCatalog', name: 'name', max: 100, domain: 'Medication' },
  appliances: { table: 'oralApplianceCatalog', name: 'name', max: 50, extra: 'appliance' },
};

async function canMaintain(userId, key) {
  if (!permissions[key]) return false;
  const grant = await isMedicalPermitted(userId, permissions[key]);
  return grant.permitted && grant.branch === 'Both';
}

async function canShare(userId, patientId) {
  for (const action of [permissions.document_allow_issued, permissions.document_allow_share, permissions.health_chat_allow_reply]) {
    if (!await isMedicalPermittedPatientBased(userId, action, patientId)) return false;
  }
  return true;
}

router.get('/service-catalogs/:kind', jwtProtect('medical'), async (req, res) => {
  try {
    if (!(await canMaintain(req.user.id, req.params.kind === 'programs' ? 'programs_allow_view' : 'catalogs_allow_view'))) return res.status(403).json({ message: 'Service permission required.' });
    const c = Object.hasOwn(managedCatalogs, req.params.kind) ? managedCatalogs[req.params.kind] : null;
    if (!c) return res.status(404).json({ message: 'Catalog not found.' });
    return res.json({ success: true, items: await reviews.catalogItems(c, req.params.kind, req.user.id) });
  } catch (err) { logger.error('Failed to list service catalog', { error: err.message }); return res.status(500).json({ message: 'Unable to load the catalog.' }); }
});

router.post('/service-catalogs/:kind', jwtProtect('medical'), async (req, res) => {
  let client;
  try {
    if (!(await canMaintain(req.user.id, req.params.kind === 'programs' ? 'programs_allow_edit' : 'emr_allow_edit_catalogs'))) return res.status(403).json({ message: 'Service permission required.' });
    const c = Object.hasOwn(managedCatalogs, req.params.kind) ? managedCatalogs[req.params.kind] : null;
    if (!c) return res.status(404).json({ message: 'Catalog not found.' });
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ') : '';
    if (!name || name.length > c.max || /[\u0000-\u001f\u007f]/.test(name)) return res.status(400).json({ message: `Enter a name of 1 to ${c.max} characters.` });
    const query = c.domain ? 'INSERT INTO "DomainTypeCatalog" (domain, name, "isValid", created_by) VALUES ($1, $2, true, $3) RETURNING id' : c.extra === 'allergen' ? 'INSERT INTO "AllergenCatalog" (allergen, type, "isValid", created_by) VALUES ($1, $2, true, $3) RETURNING id' : c.extra === 'appliance' ? 'INSERT INTO "oralApplianceCatalog" (name, archable, "isActive") VALUES ($1, $2, true) RETURNING id' : `INSERT INTO "${c.table}" (label) VALUES ($1) RETURNING id`;
    const values = c.domain ? [c.domain, name, req.user.id] : c.extra === 'allergen' ? [name, 'Other', req.user.id] : c.extra === 'appliance' ? [name, !!req.body.archable] : [name];
    client = await connect();
    await client.query('BEGIN');
    const result = await client.query(query.replace('RETURNING id', 'RETURNING *'), values);
    await setSystemAuditLog({ client, eventType: 'DOCUMENT_MANAGEMENT', actorId: req.user.id, actorType: 'Staff', action: 'CREATE_SERVICE_CATALOG_ENTRY', details: JSON.stringify({ kind: req.params.kind, after: result.rows[0] }), changedBy: 'Medical' });
    await client.query('COMMIT');
    return res.status(201).json({ success: true, id: result.rows[0].id });
  } catch (err) { if (client) await client.query('ROLLBACK'); if (err.code === '23505') return res.status(409).json({ message: 'This entry already exists.' }); logger.error('Failed to create service catalog entry', { error: err.message }); return res.status(500).json({ message: 'Unable to add the entry.' }); }
  finally { if (client) client.release(); }
});

router.put('/service-catalogs/:kind/:id', jwtProtect('medical'), async (req, res) => {
  let client;
  try {
    if (!(await canMaintain(req.user.id, req.params.kind === 'programs' ? 'programs_allow_edit' : 'emr_allow_edit_catalogs'))) return res.status(403).json({ message: 'Service permission required.' });
    const c = Object.hasOwn(managedCatalogs, req.params.kind) ? managedCatalogs[req.params.kind] : null;
    if (!c) return res.status(404).json({ message: 'Catalog not found.' });
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ') : '';
    if (!name || name.length > c.max || /[\u0000-\u001f\u007f]/.test(name)) return res.status(400).json({ message: `Enter a name of 1 to ${c.max} characters.` });
    client = await connect();
    await client.query('BEGIN');
    const before = await client.query(`SELECT * FROM "${c.table}" WHERE id = $1 ${c.domain ? 'AND domain = $2' : ''} FOR UPDATE`, c.domain ? [req.params.id, c.domain] : [req.params.id]);
    if (!before.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Entry not found.' }); }
    const result = await client.query(`UPDATE "${c.table}" SET "${c.name}" = $1 WHERE id = $2 ${c.domain ? 'AND domain = $3' : ''} RETURNING *`, c.domain ? [name, req.params.id, c.domain] : [name, req.params.id]);
    await setSystemAuditLog({ client, eventType: 'DOCUMENT_MANAGEMENT', actorId: req.user.id, actorType: 'Staff', action: 'UPDATE_SERVICE_CATALOG_ENTRY', details: JSON.stringify({ kind: req.params.kind, before: before.rows[0], after: result.rows[0] }), changedBy: 'Medical' });
    await client.query('COMMIT');
    return res.json({ success: true });
  } catch (err) { if (client) await client.query('ROLLBACK'); if (err.code === '23503') return res.status(409).json({ message: 'Linked entries cannot be renamed.' }); if (err.code === '23505') return res.status(409).json({ message: 'This entry already exists.' }); logger.error('Failed to update service catalog entry', { error: err.message }); return res.status(500).json({ message: 'Unable to update the entry.' }); }
  finally { if (client) client.release(); }
});

router.delete('/service-catalogs/:kind/:id', jwtProtect('medical'), async (req, res) => {
  let client;
  try {
    if (!(await canMaintain(req.user.id, req.params.kind === 'programs' ? 'programs_allow_delete' : 'catalogs_allow_delete'))) return res.status(403).json({ message: 'Service permission required.' });
    const c = Object.hasOwn(managedCatalogs, req.params.kind) ? managedCatalogs[req.params.kind] : null;
    if (!c) return res.status(404).json({ message: 'Catalog not found.' });
    client = await connect();
    await client.query('BEGIN');
    const result = await client.query(`DELETE FROM "${c.table}" WHERE id = $1 ${c.domain ? 'AND domain = $2' : ''} RETURNING *`, c.domain ? [req.params.id, c.domain] : [req.params.id]);
    if (!result.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Entry not found.' }); }
    await setSystemAuditLog({ client, eventType: 'DOCUMENT_MANAGEMENT', actorId: req.user.id, actorType: 'Staff', action: 'DELETE_SERVICE_CATALOG_ENTRY', details: JSON.stringify({ kind: req.params.kind, before: result.rows[0] }), changedBy: 'Medical' });
    await client.query('COMMIT');
    return res.json({ success: true });
  } catch (err) { if (client) await client.query('ROLLBACK'); if (err.code === '23503') return res.status(409).json({ message: 'This entry is linked to records and cannot be deleted.' }); logger.error('Failed to delete service catalog entry', { error: err.message }); return res.status(500).json({ message: 'Unable to delete the entry.' }); }
  finally { if (client) client.release(); }
});

router.patch('/service-catalogs/:kind/:id/status', jwtProtect('medical'), async (req, res) => {
  let client;
  try {
    if (!(await canMaintain(req.user.id, req.params.kind === 'programs' ? 'programs_allow_status' : 'catalogs_allow_status'))) return res.status(403).json({ message: 'Service permission required.' });
    const c = Object.hasOwn(managedCatalogs, req.params.kind) ? managedCatalogs[req.params.kind] : null;
    if (!c || (!c.domain && !c.extra)) return res.status(404).json({ message: 'Catalog not found.' });
    const archive = typeof req.body?.archived === 'boolean';
    if (!archive && typeof req.body?.active !== 'boolean') return res.status(400).json({ message: 'A status is required.' });
    const column = archive ? 'archived' : c.extra === 'appliance' ? 'isActive' : 'isValid';
    client = await connect();
    await client.query('BEGIN');
    const before = await client.query(`SELECT * FROM "${c.table}" WHERE id = $1 ${c.domain ? 'AND domain = $2' : ''} FOR UPDATE`, c.domain ? [req.params.id, c.domain] : [req.params.id]);
    if (!before.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Entry not found.' }); }
    const result = await client.query(`UPDATE "${c.table}" SET "${column}" = $1 WHERE id = $2 ${c.domain ? 'AND domain = $3' : ''} RETURNING *`, c.domain ? [archive ? req.body.archived : req.body.active, req.params.id, c.domain] : [req.body.active, req.params.id]);
    await setSystemAuditLog({ client, eventType: 'DOCUMENT_MANAGEMENT', actorId: req.user.id, actorType: 'Staff', action: 'UPDATE_SERVICE_CATALOG_STATUS', details: JSON.stringify({ kind: req.params.kind, before: before.rows[0], after: result.rows[0] }), changedBy: 'Medical' });
    await client.query('COMMIT');
    return res.json({ success: true });
  } catch (err) { if (client) await client.query('ROLLBACK'); if (err.code === '23503') return res.status(409).json({ message: 'Check linked records and pending reviews before making this change.' }); logger.error('Failed to change catalog status', { error: err.message }); return res.status(500).json({ message: 'Unable to change the status.' }); }
  finally { if (client) client.release(); }
});

reviews.staffRoutes(router, managedCatalogs, canMaintain);
router.post('/service-catalogs/:kind/:id/transfer', jwtProtect('medical'), (_req, res) =>
  res.status(410).json({ message: 'Transfers are disabled. Propose an alias instead.' }));

router.get('/service-labels', jwtProtect('medical'), async (req, res) => {
  try {
    if (!(await canMaintain(req.user.id, 'labels_allow_view'))) return res.status(403).json({ error: 'FORBIDDEN' });
    const result = await db.query(`SELECT t.id, t.label, to_jsonb(t)->>'description' AS description, COUNT(p.id)::int AS "recordCount"
      FROM "rawDocumentTag" t LEFT JOIN "patientRawDocument" p ON p."documentTagId" = t.id
      WHERE t."isActive" = true GROUP BY t.id, t.label ORDER BY lower(t.label), t.id`);
    return res.json({ success: true, labels: result.rows, labelDetailsVersion: 1 });
  } catch (err) { logger.error('Failed to list document titles', { error: err.message }); return res.status(500).json({ error: 'FETCH_FAILED' }); }
});

router.post('/service-labels', jwtProtect('medical'), async (req, res) => {
  const label = typeof req.body?.label === 'string' ? req.body.label.trim().replace(/\s+/g, ' ') : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  if (!label || Array.from(label).length > 250 || /[\u0000-\u001f\u007f]/.test(label)) return res.status(400).json({ message: 'Enter a title of 1 to 250 characters.' });
  if (!description || Array.from(description).length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(description)) return res.status(400).json({ message: 'Enter a description of 1 to 2,000 characters.' });
  let client;
  try {
    if (!(await canMaintain(req.user.id, 'labels_allow_edit'))) return res.status(403).json({ error: 'FORBIDDEN' });
    client = await connect();
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('rawDocumentTag'), hashtext(lower($1)))", [label]);
    const duplicate = await client.query("SELECT id FROM \"rawDocumentTag\" WHERE lower(regexp_replace(trim(label), '\\s+', ' ', 'g')) = lower($1) LIMIT 1", [label]);
    if (duplicate.rows.length) { await client.query('ROLLBACK'); return res.status(409).json({ message: 'This title already exists.' }); }
    const result = await client.query('INSERT INTO "rawDocumentTag" (label, description, "isActive") VALUES ($1, $2, true) RETURNING id, label, description', [label, description || null]);
    await setSystemAuditLog({ client, eventType: 'DOCUMENT_MANAGEMENT', actorId: req.user.id, actorType: 'Staff', action: 'CREATE_DOCUMENT_LABEL', details: JSON.stringify(result.rows[0]), changedBy: 'Medical' });
    await client.query('COMMIT');
    return res.status(201).json({ success: true, label: result.rows[0] });
  } catch (err) {
    if (client) await client.query('ROLLBACK');
    logger.error('Failed to create document title', { error: err.message });
    if (err.code === '42703' && err.message?.includes('description')) {
      return res.status(503).json({
        error: 'DOCUMENT_LABEL_SCHEMA_REQUIRED',
        message: 'Document title schema is missing on this database. Existing databases skip fresh-install setup; apply schemas/migrations/20261129_document_label_description.psql to this database once, then restart the staff server and retry.',
      });
    }
    return res.status(500).json({ error: 'CREATE_FAILED' });
  }
  finally { if (client) client.release(); }
});

router.put('/service-labels/:id', jwtProtect('medical'), async (req, res) => {
  const label = typeof req.body?.label === 'string' ? req.body.label.trim().replace(/\s+/g, ' ') : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  if (!label || Array.from(label).length > 250 || /[\u0000-\u001f\u007f]/.test(label)) return res.status(400).json({ message: 'Enter a title of 1 to 250 characters.' });
  if (Array.from(description).length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(description)) return res.status(400).json({ message: 'Description must be 2,000 characters or fewer.' });
  let client;
  try {
    if (!(await canMaintain(req.user.id, 'labels_allow_edit'))) return res.status(403).json({ error: 'FORBIDDEN' });
    client = await connect();
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('rawDocumentTag'), hashtext(lower($1)))", [label]);
    const tag = await client.query('SELECT id, label, description FROM "rawDocumentTag" WHERE id = $1 AND "isActive" = true FOR UPDATE', [req.params.id]);
    if (!tag.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Title not found.' }); }
    const duplicate = await client.query("SELECT id FROM \"rawDocumentTag\" WHERE id <> $2 AND lower(regexp_replace(trim(label), '\\s+', ' ', 'g')) = lower($1) LIMIT 1", [label, req.params.id]);
    if (duplicate.rows.length) { await client.query('ROLLBACK'); return res.status(409).json({ message: 'This title already exists.' }); }
    const result = await client.query('UPDATE "rawDocumentTag" SET label = $1, description = $2 WHERE id = $3 RETURNING id, label, description', [label, description || null, req.params.id]);
    await setSystemAuditLog({ client, eventType: 'DOCUMENT_MANAGEMENT', actorId: req.user.id, actorType: 'Staff', action: 'UPDATE_DOCUMENT_LABEL', details: JSON.stringify({ before: tag.rows[0], after: result.rows[0] }), changedBy: 'Medical' });
    await client.query('COMMIT');
    return res.json({ success: true, label: result.rows[0] });
  } catch (err) { if (client) await client.query('ROLLBACK'); logger.error('Failed to update document title', { error: err.message }); return res.status(500).json({ error: 'UPDATE_FAILED' }); }
  finally { if (client) client.release(); }
});

router.delete('/service-labels/:id', jwtProtect('medical'), async (req, res) => {
  let client;
  try {
    if (!(await canMaintain(req.user.id, 'labels_allow_delete'))) return res.status(403).json({ error: 'FORBIDDEN' });
    client = await connect();
    await client.query('BEGIN');
    const tag = await client.query('SELECT id, label, description FROM "rawDocumentTag" WHERE id = $1 AND "isActive" = true FOR UPDATE', [req.params.id]);
    if (!tag.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Title not found.' }); }
    const used = await client.query('SELECT 1 FROM "patientRawDocument" WHERE "documentTagId" = $1 LIMIT 1', [req.params.id]);
    if (used.rows.length) { await client.query('ROLLBACK'); return res.status(409).json({ message: 'This title is used by patient documents and cannot be deleted.' }); }
    await client.query('DELETE FROM "rawDocumentTag" WHERE id = $1', [req.params.id]);
    await setSystemAuditLog({ client, eventType: 'DOCUMENT_MANAGEMENT', actorId: req.user.id, actorType: 'Staff', action: 'DELETE_DOCUMENT_LABEL', details: JSON.stringify(tag.rows[0]), changedBy: 'Medical' });
    await client.query('COMMIT');
    return res.json({ success: true });
  } catch (err) { if (client) await client.query('ROLLBACK'); logger.error('Failed to delete document title', { error: err.message }); return res.status(500).json({ error: 'DELETE_FAILED' }); }
  finally { if (client) client.release(); }
});

function pickFirstNonEmpty(...values) {
  for (const value of values) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return '';
}

function calculateAgeFromDob(dateOfBirth) {
  if (!dateOfBirth) return '';

  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return '';

  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  if (today.getMonth() < dob.getMonth() || (today.getMonth() === dob.getMonth() && today.getDate() < dob.getDate())) {
    age -= 1;
  }

  return age >= 0 ? String(age) : '';
}

async function normalizePrescriptionPatientData(patientId, incomingPatient = {}) {
  const normalized = { ...(incomingPatient || {}) };
  const sourcePatientId = patientId || incomingPatient?.id || null;

  if (sourcePatientId) {
    try {
      const patientResult = await db.query(
        `SELECT id, first_name, middle_name, last_name, suffix, date_of_birth, sex
         FROM "UsersPersonal"
         WHERE id = $1`,
        [sourcePatientId]
      );

      if (patientResult.rows.length > 0) {
        const row = patientResult.rows[0];
        const dob = row.date_of_birth ? new Date(row.date_of_birth) : null;
        const dobFromDb = dob && !Number.isNaN(dob.getTime())
          ? dob.toISOString().slice(0, 10)
          : '';

        normalized.id = sourcePatientId;
        normalized.firstName = pickFirstNonEmpty(normalized.firstName, normalized.first_name, row.first_name);
        normalized.middleName = pickFirstNonEmpty(normalized.middleName, normalized.middle_name, row.middle_name);
        normalized.lastName = pickFirstNonEmpty(normalized.lastName, normalized.last_name, row.last_name);
        normalized.suffix = pickFirstNonEmpty(normalized.suffix, row.suffix);
        normalized.dateOfBirth = pickFirstNonEmpty(normalized.dateOfBirth, normalized.date_of_birth, dobFromDb);
        normalized.sex = pickFirstNonEmpty(normalized.sex, normalized.gender, row.sex);
      }
    } catch (err) {
      logger.warn('Prescription patient enrichment lookup failed', {
        patientId: sourcePatientId,
        error: err.message,
      });
    }
  }

  if (!normalized.firstName && normalized.name) {
    const parts = String(normalized.name).trim().split(/\s+/).filter(Boolean);
    if (parts.length > 0) {
      normalized.firstName = parts[0];
      if (!normalized.lastName && parts.length > 1) {
        normalized.lastName = parts.slice(1).join(' ');
      }
    }
  }

  const fullName = [normalized.firstName, normalized.middleName, normalized.lastName, normalized.suffix]
    .filter(Boolean)
    .join(' ')
    .trim();

  if (!fullName) {
    normalized.firstName = 'Unknown';
  }

  if (!normalized.age) {
    normalized.age = calculateAgeFromDob(normalized.dateOfBirth);
  }

  if (!normalized.age) {
    normalized.age = 'Unknown';
  }

  if (!normalized.sex) {
    normalized.sex = 'Unknown';
  }

  normalized.id = normalized.id || sourcePatientId;
  return normalized;
}

function createRouteError(statusCode, errorCode, message, details = null) {
  const err = new Error(message || errorCode);
  err.statusCode = statusCode;
  err.errorCode = errorCode;
  if (details) err.details = details;
  return err;
}

function toDateInput(value) {
  const fallback = new Date().toISOString().slice(0, 10);
  if (!value) return fallback;

  const date = new Date(value);
  if (!Number.isNaN(date.getTime())) {
    return date.toISOString().slice(0, 10);
  }

  const text = String(value).trim();
  return text ? text.slice(0, 10) : fallback;
}

function normalizeTemplateRouteType(value = '') {
  return String(value).trim().toLowerCase().replace(/\s+/g, '-');
}

function sendPdfBuffer(res, buffer, filename = 'document.pdf', disposition = 'inline') {
  const resolvedDisposition = disposition === 'attachment' ? 'attachment' : 'inline';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${resolvedDisposition}; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  res.setHeader('Content-Length', buffer.length);
  res.end(buffer);
}

function assertPdfBufferAnyTemplate(buffer, context = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw createRouteError(
      500,
      'INVALID_PDF_BUFFER',
      'Generated document buffer is empty or missing.',
      {
        templateType: context.templateType || 'unknown',
        stage: context.stage || 'unknown',
      }
    );
  }

  const header = buffer.slice(0, 4).toString('utf8');
  if (header !== '%PDF') {
    throw createRouteError(
      500,
      'INVALID_PDF_BUFFER',
      'Generated document payload is not a valid PDF buffer.',
      {
        templateType: context.templateType || 'unknown',
        stage: context.stage || 'unknown',
        header,
      }
    );
  }
}

async function resolveGeneratedDocumentMetaForStaff(documentId, medicalId, expectedTemplateType = '') {
  const docResult = await db.query(
    `SELECT pd.id, pd."patientId", pd."issuedBy", pd."created_at",
            REPLACE(LOWER(dt.template), ' ', '-') as "templateType"
     FROM "PatientDocuments" pd
     JOIN "documentTemplate" dt ON pd."templateId" = dt.id
     WHERE pd.id = $1
     LIMIT 1`,
    [documentId]
  );

  if (docResult.rows.length === 0) {
    throw createRouteError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }

  const docMeta = docResult.rows[0];
  const isPermitted = await isMedicalPermittedPatientBased(
    medicalId,
    permissions.document_allow_issued,
    docMeta.patientId
  );
  if (!isPermitted) {
    throw createRouteError(403, 'FORBIDDEN', 'Insufficient permissions to access this document.');
  }

  const normalizedExpectedTemplateType = normalizeTemplateRouteType(expectedTemplateType);
  if (normalizedExpectedTemplateType && docMeta.templateType !== normalizedExpectedTemplateType) {
    throw createRouteError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }

  return docMeta;
}

async function buildGeneratedDocumentPdfBufferForStaff(docMeta) {
  const documentId = docMeta.id;
  const archived = await issuance.original(db, documentId);
  if (archived) return archived;

  if (docMeta.templateType === PRESCRIPTION_DOC_TYPE) {
    const normalizedDataResult = await db.query(
      `SELECT drt.vartag, dd.data
       FROM "documentData" dd
       JOIN "documentRequirements" dr ON dr.id = dd."requirementId"
       JOIN "documentRequirementsTag" drt ON drt.id = dr."requirementtagId"
       WHERE dd."documentId" = $1`,
      [documentId]
    );

    if (normalizedDataResult.rows.length > 0) {
      try {
        const prescription = parsePrescriptionRequirementRows(normalizedDataResult.rows);
        const patient = await normalizePrescriptionPatientData(docMeta.patientId, { id: docMeta.patientId });
        const physician = await resolvePhysicianData(docMeta.issuedBy, {
          id: docMeta.issuedBy,
          licenseNo: prescription.licenseNumber,
          ptrNo: prescription.ptrNumber,
          signature: prescription.doctorSignature,
        });

        const regenerated = await docGen.generateDocumentBuffer(PRESCRIPTION_DOC_TYPE, {
          patient,
          physician,
          issuedDate: toDateInput(docMeta.created_at),
          prescription,
        });

        assertPrescriptionPdfBuffer(regenerated.buffer, {
          templateType: PRESCRIPTION_DOC_TYPE,
          stage: 'staff-download',
        });

        return {
          buffer: regenerated.buffer,
          filename: regenerated.filename || `${docMeta.templateType}_${documentId}.pdf`,
          mode: 'normalized-regenerated',
        };
      } catch (normalizedErr) {
        logger.warn('Prescription normalized download regeneration failed, using legacy payload fallback', {
          documentId,
          error: normalizedErr.message,
        });
      }
    }
  }

  if (docMeta.templateType === MEDICAL_CERTIFICATE_DOC_TYPE) {
    const normalizedDataResult = await db.query(
      `SELECT drt.vartag, dd.data
       FROM "documentData" dd
       JOIN "documentRequirements" dr ON dr.id = dd."requirementId"
       JOIN "documentRequirementsTag" drt ON drt.id = dr."requirementtagId"
       WHERE dd."documentId" = $1`,
      [documentId]
    );

    if (normalizedDataResult.rows.length > 0) {
      try {
        const certificate = parseMedicalCertificateRequirementRows(normalizedDataResult.rows);
        const patient = await normalizePrescriptionPatientData(docMeta.patientId, { id: docMeta.patientId });
        const physician = await resolvePhysicianData(docMeta.issuedBy, {
          id: docMeta.issuedBy,
          licenseNo: certificate.licenseNumber,
          ptrNo: certificate.ptrNumber,
          signature: certificate.doctorSignature,
        });

        const regenerated = await docGen.generateDocumentBuffer(MEDICAL_CERTIFICATE_DOC_TYPE, {
          patient,
          physician,
          issuedDate: toDateInput(docMeta.created_at),
          certificate,
        });

        assertMedicalCertificatePdfBuffer(regenerated.buffer, {
          templateType: MEDICAL_CERTIFICATE_DOC_TYPE,
          stage: 'staff-download',
        });

        return {
          buffer: regenerated.buffer,
          filename: regenerated.filename || `${docMeta.templateType}_${documentId}.pdf`,
          mode: 'normalized-regenerated-medical-certificate',
        };
      } catch (normalizedErr) {
        logger.warn('Medical certificate normalized download regeneration failed, using legacy payload fallback', {
          documentId,
          error: normalizedErr.message,
        });
      }
    }
  }

  const dataResult = await db.query(
    `SELECT dd.data
     FROM "documentData" dd
     LEFT JOIN "documentRequirements" dr ON dr.id = dd."requirementId"
     LEFT JOIN "documentRequirementsTag" drt ON drt.id = dr."requirementtagId"
     WHERE dd."documentId" = $1
       AND (
         dd."requirementId" IS NULL
         OR LOWER(COALESCE(drt.vartag, '')) = $2
       )
     ORDER BY CASE WHEN dd."requirementId" IS NULL THEN 0 ELSE 1 END, dd.id ASC
     LIMIT 1`,
    [documentId, GENERIC_BINARY_TAG]
  );

  if (dataResult.rows.length === 0) {
    throw createRouteError(404, 'DOCUMENT_DATA_NOT_FOUND', 'Document PDF payload was not found.');
  }

  const pdfBuffer = Buffer.from(dataResult.rows[0].data, 'base64');
  assertPdfBufferAnyTemplate(pdfBuffer, {
    templateType: docMeta.templateType,
    stage: 'legacy-payload-download',
  });

  return {
    buffer: pdfBuffer,
    filename: `${docMeta.templateType}_${documentId}.pdf`,
    mode: 'legacy-payload',
  };
}

async function streamTemplatePdfForStaff(req, res, expectedTemplateType, disposition = 'inline') {
  try {
    const { documentId } = req.params;
    const docMeta = await resolveGeneratedDocumentMetaForStaff(documentId, req.user.id, expectedTemplateType);
    const pdfResult = await buildGeneratedDocumentPdfBufferForStaff(docMeta);

    await setSystemAuditLog({ eventType: 'PATIENT_RECORD_ACCESS', actorId: req.user.id, actorType: 'Staff', targetId: docMeta.patientId || null, action: disposition === 'attachment' ? 'DOWNLOAD_PATIENT_DOCUMENT' : 'VIEW_PATIENT_DOCUMENT', details: JSON.stringify({ documentId }), changedBy: 'Medical' });
    sendPdfBuffer(res, pdfResult.buffer, pdfResult.filename || 'document.pdf', disposition);

    logger.info('Generated document streamed for staff', {
      documentId,
      templateType: docMeta.templateType,
      mode: pdfResult.mode,
      disposition,
    });
  } catch (err) {
    logger.error('Generated document stream failed', {
      error: err.message,
      code: err.errorCode,
      details: err.details,
    });

    const statusCode = err.statusCode || 500;
    res.status(statusCode).json({
      error: err.errorCode || 'DOWNLOAD_FAILED',
      message: err.message,
      details: err.details || null,
    });
  }
}

async function resolvePhysicianData(physicianId, existingPhysician = {}, strictLookup = false) {
  const base = {
    ...(existingPhysician || {}),
    id: physicianId || existingPhysician?.id,
  };

  if (!physicianId) return base;

  try {
    const physicianResult = await db.query(
      `SELECT up.first_name, up.last_name,
              mp.title, mp.designation
       FROM "UsersPersonal" up
       LEFT JOIN "MedicalPersonnel" mp ON mp.id = up.id
       WHERE up.id = $1`,
      [physicianId]
    );

    if (physicianResult.rows.length === 0) {
      return {
        ...base,
        title: pickFirstNonEmpty(base.title, 'MD'),
      };
    }

    const row = physicianResult.rows[0];
    return {
      ...base,
      id: physicianId,
      firstName: pickFirstNonEmpty(base.firstName, base.first_name, row.first_name),
      lastName: pickFirstNonEmpty(base.lastName, base.last_name, row.last_name),
      title: pickFirstNonEmpty(base.title, strictLookup && row.title === 'Staff' ? '' : row.title, strictLookup ? '' : 'MD'),
      licenseNo: pickFirstNonEmpty(base.licenseNo),
      ptrNo: pickFirstNonEmpty(base.ptrNo, base.ptr_number, base.ptrNumber),
      specialization: pickFirstNonEmpty(base.specialization, row.designation),
      signature: base.signature || base.doctorSignature || null,
    };
  } catch (err) {
    if (strictLookup) throw createRouteError(503, 'ISSUER_LOOKUP_FAILED',
      'Could not retrieve your staff name. Retry or ask an administrator to check the staff database.');
    logger.warn('Physician enrichment lookup failed', {
      physicianId,
      error: err.message,
    });

    return {
      ...base,
      title: pickFirstNonEmpty(base.title, 'MD'),
    };
  }
}

async function resolveOrCreateTemplate(client, templateName, templateDescription, createdBy) {
  const templateResult = await client.query(
    `SELECT id, template
     FROM "documentTemplate"
     WHERE LOWER(template) = LOWER($1)
     LIMIT 1`,
    [templateName]
  );

  if (templateResult.rows.length > 0) {
    return templateResult.rows[0];
  }

  const insertResult = await client.query(
    `INSERT INTO "documentTemplate" (template, description, "revisedDate", "createdBy")
     VALUES ($1, $2, $3, $4)
     RETURNING id, template`,
    [
      templateName,
      templateDescription,
      new Date().toISOString().slice(0, 7),
      createdBy,
    ]
  );

  return insertResult.rows[0];
}

async function resolveOrCreateTemplateRequirement(client, templateId, tagName) {
  let tagResult = await client.query(
    `SELECT id
     FROM "documentRequirementsTag"
     WHERE LOWER(vartag) = LOWER($1)
     LIMIT 1`,
    [tagName]
  );

  if (tagResult.rows.length === 0) {
    tagResult = await client.query(
      `INSERT INTO "documentRequirementsTag" (vartag)
       VALUES ($1)
       RETURNING id`,
      [tagName]
    );
  }

  const tagId = tagResult.rows[0].id;

  let requirementResult = await client.query(
    `SELECT id
     FROM "documentRequirements"
     WHERE "templateId" = $1
       AND "requirementtagId" = $2
     LIMIT 1`,
    [templateId, tagId]
  );

  if (requirementResult.rows.length === 0) {
    requirementResult = await client.query(
      `INSERT INTO "documentRequirements" ("templateId", "requirementtagId")
       VALUES ($1, $2)
       RETURNING id`,
      [templateId, tagId]
    );
  }

  return requirementResult.rows[0].id;
}

async function resolvePrescriptionTemplateRequirements(client) {
  const templateResult = await client.query(
    `SELECT id, template
     FROM "documentTemplate"
     WHERE LOWER(template) = LOWER($1)
     LIMIT 1`,
    [PRESCRIPTION_TEMPLATE_NAME]
  );

  if (templateResult.rows.length === 0) {
    throw createRouteError(
      500,
      'PRESCRIPTION_TEMPLATE_NOT_INITIALIZED',
      'Prescription template setup is missing. Run post_build_setup.sql first.'
    );
  }

  const templateId = templateResult.rows[0].id;
  const requirementsResult = await client.query(
    `SELECT dr.id as "requirementId", drt.vartag
     FROM "documentRequirements" dr
     JOIN "documentRequirementsTag" drt ON drt.id = dr."requirementtagId"
     WHERE dr."templateId" = $1`,
    [templateId]
  );

  const requirementByTag = new Map();
  requirementsResult.rows.forEach((row) => {
    requirementByTag.set(normalizeTag(row.vartag), row.requirementId);
  });

  const missingTags = PRESCRIPTION_REQUIRED_TAGS.filter((tag) => !requirementByTag.has(tag));
  if (missingTags.length > 0) {
    throw createRouteError(
      500,
      'PRESCRIPTION_REQUIREMENTS_NOT_INITIALIZED',
      'Prescription requirement mapping is incomplete. Run post_build_setup.sql first.',
      { missingTags }
    );
  }

  return { templateId, requirementByTag };
}

async function resolveMedicalCertificateTemplateRequirements(client) {
  const templateResult = await client.query(
    `SELECT id, template
     FROM "documentTemplate"
     WHERE REPLACE(LOWER(template), ' ', '-') = LOWER($1)
     LIMIT 1`,
    [MEDICAL_CERTIFICATE_TEMPLATE_NAME]
  );

  if (templateResult.rows.length === 0) {
    throw createRouteError(
      500,
      'MEDICAL_CERTIFICATE_TEMPLATE_NOT_INITIALIZED',
      'Medical certificate template setup is missing. Run post_build_setup.sql first.'
    );
  }

  const templateId = templateResult.rows[0].id;
  const requirementsResult = await client.query(
    `SELECT dr.id as "requirementId", drt.vartag
     FROM "documentRequirements" dr
     JOIN "documentRequirementsTag" drt ON drt.id = dr."requirementtagId"
     WHERE dr."templateId" = $1`,
    [templateId]
  );

  const requirementByTag = new Map();
  requirementsResult.rows.forEach((row) => {
    requirementByTag.set(normalizeTag(row.vartag), row.requirementId);
  });

  const missingTags = MEDICAL_CERTIFICATE_REQUIRED_TAGS.filter((tag) => !requirementByTag.has(tag));
  if (missingTags.length > 0) {
    throw createRouteError(
      500,
      'MEDICAL_CERTIFICATE_REQUIREMENTS_NOT_INITIALIZED',
      'Medical certificate requirement mapping is incomplete. Run post_build_setup.sql first.',
      { missingTags }
    );
  }

  return { templateId, requirementByTag };
}

function parseOptionalChatId(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === '') return null;
  const parsed = Number(rawValue);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw createRouteError(400, 'INVALID_CHAT_ID', 'chatId must be a positive integer.');
  }
  return parsed;
}

async function validateGeneratedDocumentChatAccess(chatId, patientId, medicalId, documentLabel = 'document') {
  if (!chatId) return null;

  const chatResult = await db.query(
    `SELECT id, "patientId", "medicalId", status
     FROM "HealthChat"
     WHERE id = $1
     LIMIT 1`,
    [chatId]
  );

  if (chatResult.rows.length === 0) {
    throw createRouteError(404, 'HEALTH_CHAT_NOT_FOUND', 'Health chat ticket was not found.');
  }

  const chat = chatResult.rows[0];
  if (Number(chat.patientId) !== Number(patientId)) {
    throw createRouteError(400, 'HEALTH_CHAT_PATIENT_MISMATCH', 'The health chat ticket does not belong to this patient.');
  }

  if (chat.status !== 'Ongoing') {
    throw createRouteError(
      400,
      'HEALTH_CHAT_NOT_ACTIVE',
      `Cannot attach ${documentLabel.toLowerCase()} to a ${chat.status || 'closed'} ticket.`
    );
  }

  if (!chat.medicalId || Number(chat.medicalId) !== Number(medicalId)) {
    throw createRouteError(
      403,
      'HEALTH_CHAT_FORBIDDEN',
      `Only the assigned staff can attach a ${documentLabel.toLowerCase()} to this ticket.`
    );
  }

  return chat;
}

async function emitHealthChatMessage(chatId, message, patientId) {
  emitToAuthorizedHealthChatRoom(chatId, 'healthchat:new-message', {
    chatId,
    message,
    senderType: 'Medical',
  });

  if (patientId) {
    await notifyUser(String(patientId), 'healthchat:new-message', {
      chatId,
      message,
      senderType: 'Medical',
    });
  }
}

async function attachGeneratedDocumentToHealthChat({
  chatId,
  documentId,
  patientId,
  medicalId,
  physicianName,
  documentLabel = 'Document',
}) {
  if (!chatId) return { attached: false, skipped: true };

  const normalizedLabel = normalizeTemplateRouteType(documentLabel);
  const isPrescription = normalizedLabel === PRESCRIPTION_DOC_TYPE;
  const isMedicalCertificate = normalizedLabel === MEDICAL_CERTIFICATE_DOC_TYPE;
  const documentViewPath = isPrescription || isMedicalCertificate
    ? `/documents/${normalizedLabel}/view/${documentId}`
    : `/documents/generated/download/${documentId}`;
  const logText = `${documentLabel} issued by ${physicianName}. View PDF Document: ${documentViewPath}`;
  const client = await db.connect();
  let insertResult;
  try {
    await client.query('BEGIN');
    const ownership = await client.query(
      `SELECT hc.id, hc."patientId", hc."medicalId", hc.status,
              pd.id AS "documentId", pd."patientId" AS "documentPatientId"
       FROM "HealthChat" hc
       JOIN "PatientDocuments" pd ON pd.id = $2
       WHERE hc.id = $1
         AND NOT EXISTS (SELECT 1 FROM document_verification v
           WHERE v.document_id=pd.id AND v.status <> 'Active')
       FOR UPDATE OF hc, pd`,
      [chatId, documentId]
    );
    const linkedContext = ownership.rows[0];
    if (!linkedContext || Number(linkedContext.patientId) !== Number(patientId) ||
        Number(linkedContext.documentPatientId) !== Number(patientId)) {
      throw createRouteError(404, 'HEALTH_CHAT_DOCUMENT_NOT_FOUND', 'The chat or patient document was not found.');
    }
    if (Number(linkedContext.medicalId) !== Number(medicalId)) {
      throw createRouteError(403, 'HEALTH_CHAT_FORBIDDEN', 'The chat is no longer assigned to this staff member.');
    }

    try {
      insertResult = await client.query(
        `INSERT INTO "HealthChatPrompt"
           ("consultationVirtualId", "text", "documentId", "promptType", "userId", "userType")
         VALUES ($1, $2, $4, 'file', $3, 'Medical')
         ON CONFLICT ("documentId") WHERE "documentId" IS NOT NULL DO NOTHING
         RETURNING *, to_char(stamp AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || id::text AS cursor`,
        [chatId, logText, medicalId, documentId]
      );
    } catch (error) {
      if ((error.code === '42703' && error.message?.includes('documentId')) || error.code === '42P10') {
        throw createRouteError(503, 'HEALTH_CHAT_DOCUMENT_SETUP_REQUIRED',
          'Health chat document setup is missing. Apply the document reference and unique index migrations.');
      }
      throw error;
    }
    if (insertResult.rowCount === 0) {
      const existing = await client.query(
        `SELECT * FROM "HealthChatPrompt" WHERE "documentId" = $1`,
        [documentId]
      );
      if (Number(existing.rows[0]?.consultationVirtualId) !== Number(chatId)) {
        throw createRouteError(409, 'HEALTH_CHAT_DOCUMENT_ALREADY_LINKED', 'The document is already linked to another conversation.');
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  for (const row of insertResult.rows) {
    try {
      const formatted = await formatMessage(row);
      await emitHealthChatMessage(chatId, formatted, patientId);
    } catch (error) {
      logger.warn('Document was attached but chat notification failed', { chatId, documentId, error: error.message });
    }
  }

  logger.info(`${documentLabel} attached to health chat ticket`, {
    chatId,
    documentId,
    patientId,
    issuedBy: medicalId,
    documentType: normalizeTag(documentLabel),
  });
  return { attached: insertResult.rowCount > 0, alreadyAttached: insertResult.rowCount === 0 };
}

router.post('/healthchat/:chatId/attach/:documentId', jwtProtect('medical'), async (req, res) => {
  const chatId = Number(req.params.chatId);
  const documentId = Number(req.params.documentId);
  if (!Number.isSafeInteger(chatId) || chatId <= 0 || !Number.isSafeInteger(documentId) || documentId <= 0) {
    return res.status(400).json({ error: 'INVALID_PARAMS' });
  }
  try {
    const document = await db.query(
      `SELECT pd."patientId", LOWER(dt.template) AS "templateType",
              up.first_name AS "physicianFirstName", up.last_name AS "physicianLastName"
       FROM "PatientDocuments" pd
       JOIN "documentTemplate" dt ON dt.id = pd."templateId"
       LEFT JOIN "UsersPersonal" up ON up.id = pd."issuedBy"
       WHERE pd.id = $1`,
      [documentId]
    );
    const row = document.rows[0];
    if (!row) return res.status(404).json({ error: 'DOCUMENT_NOT_FOUND' });
    const normalizedTemplate = normalizeTemplateRouteType(row.templateType);
    if (![PRESCRIPTION_DOC_TYPE, MEDICAL_CERTIFICATE_DOC_TYPE].includes(normalizedTemplate)) {
      return res.status(400).json({ error: 'UNSUPPORTED_DOCUMENT_TYPE' });
    }
    if (!await canShare(req.user.id, row.patientId)) {
      return res.status(403).json({ error: 'FORBIDDEN' });
    }
    const label = normalizedTemplate === MEDICAL_CERTIFICATE_DOC_TYPE ? 'Medical Certificate' : 'Prescription';
    const result = await attachGeneratedDocumentToHealthChat({
      chatId,
      documentId,
      patientId: row.patientId,
      medicalId: req.user.id,
      physicianName: [row.physicianFirstName, row.physicianLastName].filter(Boolean).join(' ') || 'your healthcare provider',
      documentLabel: label,
    });
    return res.json({ success: true, healthChatAttachment: result });
  } catch (error) {
    logger.warn('Health chat document attachment retry failed', { chatId, documentId, error: error.message });
    return res.status(error.statusCode || 500).json({ error: error.errorCode || 'CHAT_ATTACHMENT_FAILED', ...(error.statusCode ? { message: error.message } : {}) });
  }
});

async function getPrescriptionNormalizedRows(documentId) {
  const normalizedDataResult = await db.query(
    `SELECT drt.vartag, dd.data
     FROM "documentData" dd
     JOIN "documentRequirements" dr ON dr.id = dd."requirementId"
     JOIN "documentRequirementsTag" drt ON drt.id = dr."requirementtagId"
     WHERE dd."documentId" = $1`,
    [documentId]
  );

  if (normalizedDataResult.rows.length === 0) {
    throw createRouteError(404, 'DOCUMENT_DATA_NOT_FOUND', 'No normalized prescription data found for this document.');
  }

  return normalizedDataResult.rows;
}

function toPrescriptionViewPayload(documentMeta, normalizedPrescription, resolvedByName) {
  return {
    id: documentMeta.id,
    patientId: documentMeta.patientId,
    issuedBy: {
      id: documentMeta.issuedBy,
      name: resolvedByName,
      ptrNumber: normalizedPrescription.ptrNumber || null,
      licenseNumber: normalizedPrescription.licenseNumber || null,
      signature: normalizedPrescription.doctorSignature || null,
    },
    diagnosis: normalizedPrescription.diagnosis || 'Not specified',
    complaints: normalizedPrescription.chiefComplaints || '',
    peFindings: normalizedPrescription.peFindings || '',
    medications: normalizedPrescription.medications || [],
    instructions: {
      specialInstructions: normalizedPrescription.specialInstructions || '',
      advice: normalizedPrescription.advice || '',
    },
    followUpDate: normalizedPrescription.followUpDate || null,
    expiredAt: documentMeta.expired_at,
    createdAt: documentMeta.created_at,
    downloadPath: `/documents/prescription/download/${documentMeta.id}`,
  };
}

async function getMedicalCertificateNormalizedRows(documentId) {
  const normalizedDataResult = await db.query(
    `SELECT drt.vartag, dd.data
     FROM "documentData" dd
     JOIN "documentRequirements" dr ON dr.id = dd."requirementId"
     JOIN "documentRequirementsTag" drt ON drt.id = dr."requirementtagId"
     WHERE dd."documentId" = $1`,
    [documentId]
  );

  if (normalizedDataResult.rows.length === 0) {
    throw createRouteError(404, 'DOCUMENT_DATA_NOT_FOUND', 'No normalized medical certificate data found for this document.');
  }

  return normalizedDataResult.rows;
}

function toMedicalCertificateViewPayload(documentMeta, normalizedCertificate, resolvedByName) {
  return {
    id: documentMeta.id,
    patientId: documentMeta.patientId,
    issuedBy: {
      id: documentMeta.issuedBy,
      name: resolvedByName,
      ptrNumber: normalizedCertificate.ptrNumber || null,
      licenseNumber: normalizedCertificate.licenseNumber || null,
      signature: normalizedCertificate.doctorSignature || null,
    },
    purpose: normalizedCertificate.purpose || 'General Medical Evaluation',
    diagnosis: normalizedCertificate.diagnosis || 'Not specified',
    recommendations: normalizedCertificate.recommendations || '',
    validity: {
      validFrom: normalizedCertificate.validFrom || null,
      validUntil: normalizedCertificate.validUntil || null,
    },
    restrictions: normalizedCertificate.restrictions || '',
    remarks: normalizedCertificate.remarks || '',
    expiredAt: documentMeta.expired_at,
    createdAt: documentMeta.created_at,
    downloadPath: `/documents/medical-certificate/download/${documentMeta.id}`,
  };
}

// ============================================================
// NON-GENERATED DOCUMENTS (REQUIRED/RAW)
// ============================================================

// Backward-compatible API for older staff clients. New labels are created in Service Management.
router.post('/required/custom', jwtProtect('medical'), async (req, res) => {
  const { patientId, label, notes, description } = req.body || {};
  const cleanLabel = typeof label === 'string' ? label.trim().replace(/\s+/g, ' ') : '';
  if (!patientId || !cleanLabel || Array.from(cleanLabel).length > 250 || /[\u0000-\u001f\u007f]/.test(cleanLabel)) {
    return res.status(400).json({ error: 'INVALID_REQUEST', message: 'Enter a document title of 1 to 250 characters and select a patient.' });
  }
  if (notes != null && (typeof notes !== 'string' || notes.length > 2000)) {
    return res.status(400).json({ error: 'INVALID_NOTES', message: 'Instructions must be 2,000 characters or fewer.' });
  }
  if (typeof description !== 'string' || !description.trim() || Array.from(description.trim()).length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(description)) {
    return res.status(400).json({ error: 'INVALID_DESCRIPTION', message: 'Enter a description of 1 to 2,000 characters.' });
  }
  let client;
  try {
    if (!(await canMaintain(req.user.id, 'labels_allow_edit'))) return res.status(403).json({ error: 'FORBIDDEN', message: 'Title editing permission required to create document titles.' });
    const permitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_custom, patientId);
    if (!permitted) return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to manage this patient\'s documents.' });
    client = await connect();
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('rawDocumentTag'), hashtext(lower($1)))", [cleanLabel]);
    const duplicate = await client.query("SELECT id, \"isActive\" FROM \"rawDocumentTag\" WHERE lower(regexp_replace(trim(label), '\\s+', ' ', 'g')) = lower($1) LIMIT 1", [cleanLabel]);
    if (duplicate.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'LABEL_EXISTS', message: duplicate.rows[0].isActive ? 'This document title already exists. Request it from the existing list.' : 'This document title already exists but is inactive.' });
    }
    const tag = await client.query('INSERT INTO "rawDocumentTag" (label, description, "isActive") VALUES ($1, $2, true) RETURNING id, label', [cleanLabel, description.trim()]);
    const documentId = tag.rows[0].id;
    const submission = await client.query(
      `INSERT INTO "patientRawDocument" ("documentTagId", "patientId", status, "recordedBy", notes)
       VALUES ($1, $2, 'Requested', $3, $4) RETURNING id`,
      [documentId, patientId, req.user.id, notes?.trim() || null]
    );
    const submissionId = submission.rows[0].id;
    await setSystemAuditLog({ client, eventType: 'DOCUMENT_MANAGEMENT', actorId: req.user.id, actorType: 'Staff',
      targetId: Number.isInteger(Number(patientId)) ? Number(patientId) : null, action: 'REQUEST_REQUIRED_DOCUMENT',
      details: JSON.stringify({ documentTagId: documentId, patientId: Number(patientId), submissionId, newLabel: cleanLabel, newStatus: 'Requested' }), changedBy: 'Medical' });
    await client.query('COMMIT');
    try {
      await notifyUser(String(patientId), 'document:requested', { documentId, label: cleanLabel,
        message: `Your healthcare provider has requested you to submit: ${cleanLabel}`, notes: notes?.trim() || null });
    } catch (err) {
      logger.warn('Document request notification failed', { error: err.message, documentId });
    }
    return res.status(201).json({ success: true, documentId, submissionId, label: cleanLabel });
  } catch (err) {
    if (client) await client.query('ROLLBACK');
    logger.error('Error creating document request', { error: err.message });
    return res.status(500).json({ error: 'REQUEST_FAILED', message: 'Could not create the document request.' });
  } finally {
    if (client) client.release();
  }
});

/**
 * GET /documents/required/
 * List all required document tags with patient's submission status
 * Query: patientId (required)
 * 
 * Returns for each document tag:
 * - submission: The CURRENT active submission (Requested, Pending, or Recorded) or null (Missing)
 * - archivedSubmissions: Array of all Archived submissions (append-only history)
 * - rejectedSubmissions: Array of all Rejected submissions (audit trail)
 */
router.get('/required', jwtProtect('medical'), async (req, res) => {
  try {
    const { patientId } = req.query;

    if (!patientId) {
      return res.status(400).json({ error: 'PATIENT_ID_REQUIRED' });
    }

    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_view, patientId);
    if (!isPermitted) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to view this patient\'s documents.' });
    }

    // Get all document tags
    const tagsResult = await db.query(
      `SELECT id, label, description, "isActive" FROM "rawDocumentTag" WHERE "isActive" = true ORDER BY id`
    );

    // Get all submissions for this patient (including archived)
    const submissionsResult = await db.query(
      `SELECT prd.id, prd."documentTagId", prd.file, prd.status,
              prd."recordedBy", prd."notes",
              prd."archived_at", prd."created_at" as "submittedAt",
              up.first_name as "recordedByFirstName", up.last_name as "recordedByLastName"
       FROM "patientRawDocument" prd
       LEFT JOIN "UsersPersonal" up ON prd."recordedBy" = up.id
       WHERE prd."patientId" = $1
       ORDER BY prd.id DESC`,
      [patientId]
    );

    // Group submissions by document tag
    const submissionsByTag = {};
    submissionsResult.rows.forEach(sub => {
      if (!submissionsByTag[sub.documentTagId]) {
        submissionsByTag[sub.documentTagId] = [];
      }
      submissionsByTag[sub.documentTagId].push({
        id: sub.id,
        file: sub.file,
        status: sub.status,
        recordedBy: sub.recordedBy ? {
          id: sub.recordedBy,
          name: `${sub.recordedByFirstName || ''} ${sub.recordedByLastName || ''}`.trim() || 'Unknown',
        } : null,
        notes: sub.notes,
        archivedAt: sub.archived_at,
        submittedAt: sub.submittedAt,
      });
    });

    // Build response with all submissions categorized
    const canReadFiles = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_submitted, patientId);
    const documents = tagsResult.rows.map((tag) => {
      const allSubmissions = (submissionsByTag[tag.id] || []).map(sub =>
        canReadFiles ? sub : { id: sub.id, status: sub.status, submittedAt: sub.submittedAt, archivedAt: sub.archivedAt });
      
      // Current submission = first non-archived
      const currentSubmission = allSubmissions.find(s => s.status !== 'Archived') || null;
      
      // Archived submissions (historical approved versions - append-only)
      const archivedSubmissions = allSubmissions.filter(s => s.status === 'Archived');

      return {
        id: tag.id,
        label: tag.label,
        description: tag.description,
        isActive: tag.isActive,
        submission: currentSubmission,
        archivedSubmissions: archivedSubmissions,
        rejectedSubmissions: allSubmissions.filter(s => s.status === 'Rejected'),
      };
    });

    await setSystemAuditLog({ eventType: 'PATIENT_RECORD_ACCESS', actorId: req.user.id, actorType: 'Staff', targetId: Number(patientId), action: 'VIEW_REQUIRED_DOCUMENTS', details: JSON.stringify({ section: 'required_documents', resultCount: documents.length }), changedBy: 'Medical' });
    res.json({ success: true, documents });
  } catch (err) {
    logger.error('Error fetching required documents', { error: err.message });
    res.status(500).json({ error: 'FETCH_FAILED', message: err.message });
  }
});

/**
 * GET /documents/required/:documentId
 * Get specific required document details for a patient
 * Query: patientId (required)
 */
router.get('/required/:documentId', jwtProtect('medical'), async (req, res) => {
  try {
    const { documentId } = req.params;
    const { patientId } = req.query;

    if (!patientId) {
      return res.status(400).json({ error: 'PATIENT_ID_REQUIRED' });
    }

    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_submitted, patientId);
    if (!isPermitted) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to view this patient\'s documents.' });
    }

    const result = await db.query(
      `SELECT rdt.id, rdt.label, rdt.description, rdt."isActive",
              prd.id as "submissionId", prd.file, prd.status,
              prd."recordedBy", prd."archived_at", prd."created_at" as "submittedAt",
              up.first_name as "recordedByFirstName", up.last_name as "recordedByLastName"
       FROM "rawDocumentTag" rdt
       LEFT JOIN "patientRawDocument" prd ON prd."documentTagId" = rdt.id
         AND prd."patientId" = $1
       LEFT JOIN "UsersPersonal" up ON prd."recordedBy" = up.id
       WHERE rdt.id = $2`,
      [patientId, documentId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'DOCUMENT_TAG_NOT_FOUND' });
    }

    const row = result.rows[0];
    const document = {
      id: row.id,
      label: row.label,
      description: row.description,
      isActive: row.isActive,
      submission: row.submissionId
        ? {
            id: row.submissionId,
            file: row.file,
            status: row.status,
            recordedBy: row.recordedBy
              ? {
                  id: row.recordedBy,
                  name: `${row.recordedByFirstName || ''} ${row.recordedByLastName || ''}`.trim() || 'Unknown',
                }
              : null,
            archivedAt: row.archived_at,
            submittedAt: row.submittedAt,
          }
        : null,
    };

    res.json({ success: true, document });
  } catch (err) {
    logger.error('Error fetching required document', { error: err.message });
    res.status(500).json({ error: 'FETCH_FAILED', message: err.message });
  }
});

/**
 * POST /documents/required/:documentId
 * Record a required document (update status to 'Recorded')
 * Body: patientId (required), file (optional - UUID of uploaded file)
 */
router.post('/required/:documentId', jwtProtect('medical'), async (req, res) => {
  const client = await connect();
  let promotedFile = null;
  let commitStarted = false;
  try {
    await client.query('BEGIN');

    const { documentId } = req.params;
    const { patientId, file } = req.body;

    if (!patientId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'PATIENT_ID_REQUIRED' });
    }

    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_upload, patientId);
    if (!isPermitted) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to manage this patient\'s documents.' });
    }

    await client.query('SELECT pg_advisory_xact_lock($1::int, $2::int)', [patientId, documentId]);

    // Check if the document tag exists
    const tagResult = await client.query(
      `SELECT id, label FROM "rawDocumentTag" WHERE id = $1`,
      [documentId]
    );

    if (tagResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'DOCUMENT_TAG_NOT_FOUND' });
    }

    // Check if submission exists
    const existingResult = await client.query(
      `SELECT id, status, file FROM "patientRawDocument"
       WHERE "documentTagId" = $1 AND "patientId" = $2 AND status <> 'Archived'
       ORDER BY id DESC LIMIT 1`,
      [documentId, patientId]
    );

    const currentSubmission = existingResult.rows[0]?.status === 'Rejected' ? null : existingResult.rows[0];
    const oldFile = currentSubmission?.file;
    if (!file || (currentSubmission && currentSubmission.status !== 'Requested')) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'UPLOAD_NOT_ALLOWED', message: 'Provide a file for a missing or requested document.' });
    }

    // Promote file if provided
    if (file) {
      try {
        promotedFile = await promoteFile(req.user.id, file, 'documents', fileId => lockDocumentFile(client, fileId));
      } catch (err) {
        await client.query('ROLLBACK');
        logger.warn('Failed to promote document file', { error: err.message });
        return res.status(400).json({ error: 'INVALID_FILE', message: 'Failed to process document file' });
      }
    }

    let submissionId;

    if (currentSubmission) {
      // Update existing submission
      const updateResult = await client.query(
        `UPDATE "patientRawDocument"
         SET status = 'Pending', "recordedBy" = $1, file = $2
         WHERE id = $3
         RETURNING id`,
        [req.user.id, promotedFile || null, currentSubmission.id]
      );
      submissionId = updateResult.rows[0].id;
    } else {
      // Create a submission for review
      const insertResult = await client.query(
        `INSERT INTO "patientRawDocument" ("documentTagId", "patientId", status, "recordedBy", file)
         VALUES ($1, $2, 'Pending', $3, $4)
         RETURNING id`,
        [documentId, patientId, req.user.id, promotedFile || null]
      );
      submissionId = insertResult.rows[0].id;
    }

    await setSystemAuditLog({
      client,
      eventType: 'DOCUMENT_MANAGEMENT',
      actorId: req.user.id,
      actorType: 'Staff',
      targetId: Number.isInteger(Number(patientId)) ? Number(patientId) : null,
      action: 'UPLOAD_REQUIRED_DOCUMENT',
      details: JSON.stringify({
        documentTagId: Number(documentId),
        patientId: Number(patientId),
        submissionId,
        fileUploaded: Boolean(promotedFile),
      }),
      changedBy: 'Medical',
    });

    commitStarted = true;
    await client.query('COMMIT');

    // Cleanup after commit without deleting a file used by another record.
    if (oldFile && promotedFile && promotedFile !== oldFile) {
      try {
        await deleteUnreferencedDocumentFile(client, oldFile);
      } catch (err) {
        logger.warn('Failed to delete old document file', { error: err.message });
      }
    }

    logger.info('Required document recorded', {
      documentId,
      patientId,
      submissionId,
      recordedBy: req.user.id,
    });

    res.json({ success: true, submissionId });
  } catch (err) {
    // A failed COMMIT response can mean the database committed. Leave that
    // file for reconciliation, which checks the database before moving it.
    const rolledBack = await client.query('ROLLBACK').then(() => true, () => false);
    if (rolledBack && !commitStarted && promotedFile) {
      try {
        await deleteUnreferencedDocumentFile(client, promotedFile);
      } catch (cleanupErr) {
        logger.error('Failed to cleanup promoted file after error', { error: cleanupErr.message });
      }
    }

    logger.error('Error recording required document', { error: err.message });
    res.status(500).json({ error: 'RECORD_FAILED', message: err.message });
  } finally {
    client.release();
  }
});

/**
 * POST /documents/required/:documentId/approve
 * Approve a submitted document (sets status to 'Recorded')
 * Body: patientId (required), notes (optional)
 */
router.post('/required/:documentId/approve', jwtProtect('medical'), async (req, res) => {
  const client = await connect();
  try {
    await client.query('BEGIN');

    const { documentId } = req.params;
    const { patientId, notes } = req.body;

    if (!patientId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'PATIENT_ID_REQUIRED' });
    }

    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_review, patientId)
      && await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_submitted, patientId);
    if (!isPermitted) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to manage this patient\'s documents.' });
    }    

    await client.query('SELECT pg_advisory_xact_lock($1::int, $2::int)', [patientId, documentId]);

    // Find the CURRENT (non-archived) submission
    const existingResult = await client.query(
      `SELECT prd.id, prd.status, prd.file, rdt.label
       FROM "patientRawDocument" prd
       JOIN "rawDocumentTag" rdt ON rdt.id = prd."documentTagId"
       WHERE prd."documentTagId" = $1 AND prd."patientId" = $2 AND prd.status != 'Archived'
       ORDER BY prd.id DESC
       LIMIT 1`,
      [documentId, patientId]
    );

    if (existingResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'SUBMISSION_NOT_FOUND' });
    }

    const existing = existingResult.rows[0];
    const tagLabel = existing.label;

    if (existing.status !== 'Pending' || !existing.file) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'INVALID_STATUS', message: 'Only a pending submission with a file can be approved.' });
    }

    // Update ONLY this specific submission to Recorded status
    const updateResult = await client.query(
      `UPDATE "patientRawDocument"
       SET status = 'Recorded', "recordedBy" = $1, "notes" = $2
       WHERE id = $3
       RETURNING id`,
      [req.user.id, notes || null, existing.id]
    );

    const submissionId = updateResult.rows[0].id;

    await setSystemAuditLog({
      client,
      eventType: 'DOCUMENT_MANAGEMENT',
      actorId: req.user.id,
      actorType: 'Staff',
      targetId: Number.isInteger(Number(patientId)) ? Number(patientId) : null,
      action: 'APPROVE_REQUIRED_DOCUMENT',
      details: JSON.stringify({
        documentTagId: Number(documentId),
        patientId: Number(patientId),
        submissionId,
        previousStatus: existing.status,
        newStatus: 'Recorded',
      }),
      changedBy: 'Medical',
    });

    await client.query('COMMIT');

    // Notify patient
    try {
      await notifyUser(
        String(patientId),
        'document:approved',
        {
          documentId,
          label: tagLabel,
          message: `Your submitted document "${tagLabel}" has been approved.`,
          notes,
        }
      );
    } catch (notifErr) {
      logger.warn('Document approval notification failed', { error: notifErr.message });
    }

    logger.info('Document approved', {
      documentId,
      patientId,
      submissionId,
      approvedBy: req.user.id,
    });

    res.json({ success: true, submissionId });
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error('Error approving document', { error: err.message });
    res.status(500).json({ error: 'APPROVE_FAILED', message: err.message });
  } finally {
    client.release();
  }
});

/**
 * POST /documents/required/:documentId/reject
 * Reject a submitted document
 * Body: patientId (required), notes (optional)
 * 
 * BEHAVIOR:
 * - Preserves the rejected submission, file, and feedback
 * - Staff can request a new version
 */
router.post('/required/:documentId/reject', jwtProtect('medical'), async (req, res) => {
  const client = await connect();
  try {
    await client.query('BEGIN');

    const { documentId } = req.params;
    const { patientId, notes } = req.body;

    if (!patientId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'PATIENT_ID_REQUIRED' });
    }

    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_review, patientId)
      && await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_submitted, patientId);
    if (!isPermitted) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to manage this patient\'s documents.' });
    }

    await client.query('SELECT pg_advisory_xact_lock($1::int, $2::int)', [patientId, documentId]);

    // Find the current submission.
    const existingResult = await client.query(
      `SELECT prd.id, prd.status, rdt.label
       FROM "patientRawDocument" prd
       JOIN "rawDocumentTag" rdt ON rdt.id = prd."documentTagId"
       WHERE prd."documentTagId" = $1 AND prd."patientId" = $2 
         AND prd.status <> 'Archived'
       ORDER BY prd.id DESC
       LIMIT 1`,
      [documentId, patientId]
    );

    if (existingResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'SUBMISSION_NOT_FOUND' });
    }

    const existing = existingResult.rows[0];
    const tagLabel = existing.label;

    if (existing.status !== 'Pending') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'INVALID_STATUS', message: 'Only a pending submission can be rejected.' });
    }

    // Keep the file and reason linked to the patient as rejection history.
    await client.query(
      `UPDATE "patientRawDocument" SET status = 'Rejected', "recordedBy" = $1, "notes" = $2 WHERE id = $3`,
      [req.user.id, notes || null, existing.id]
    );

    await setSystemAuditLog({
      client,
      eventType: 'DOCUMENT_MANAGEMENT',
      actorId: req.user.id,
      actorType: 'Staff',
      targetId: Number.isInteger(Number(patientId)) ? Number(patientId) : null,
      action: 'REJECT_REQUIRED_DOCUMENT',
      details: JSON.stringify({
        documentTagId: Number(documentId),
        patientId: Number(patientId),
        submissionId: existing.id,
        previousStatus: existing.status,
      }),
      changedBy: 'Medical',
    });

    await client.query('COMMIT');

    // Notify patient
    try {
      await notifyUser(
        String(patientId),
        'document:rejected',
        {
          documentId,
          label: tagLabel,
          message: `Your submitted document "${tagLabel}" has been rejected.${notes ? ` Reason: ${notes}` : ' Please contact your healthcare provider for more information.'}`,
          notes,
        }
      );
    } catch (notifErr) {
      logger.warn('Document rejection notification failed', { error: notifErr.message });
    }

    logger.info('Document rejected', {
      documentId,
      patientId,
      rejectedBy: req.user.id,
    });

    res.json({ success: true });
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error('Error rejecting document', { error: err.message });
    res.status(500).json({ error: 'REJECT_FAILED', message: err.message });
  } finally {
    client.release();
  }
});

/**
 * DELETE /documents/required/:documentId/cancel
 * Cancel a document request (delete the submission)
 * Query: patientId (required)
 * 
 * BEHAVIOR:
 * - Deletes the document submission
 * - Can only cancel Requested or Pending submissions
 * - Cannot cancel Recorded or Archived documents
 * - Document type becomes "Missing" again
 */
router.delete('/required/:documentId/cancel', jwtProtect('medical'), async (req, res) => {
  const client = await connect();
  try {
    await client.query('BEGIN');

    const { documentId } = req.params;
    const { patientId } = req.query;

    if (!patientId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'PATIENT_ID_REQUIRED' });
    }

    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_request, patientId);
    if (!isPermitted) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to manage this patient\'s documents.' });
    }

    await client.query('SELECT pg_advisory_xact_lock($1::int, $2::int)', [patientId, documentId]);

    // Find the current submission
    const existingResult = await client.query(
      `SELECT prd.id, prd.status, prd.file, rdt.label
       FROM "patientRawDocument" prd
       JOIN "rawDocumentTag" rdt ON rdt.id = prd."documentTagId"
       WHERE prd."documentTagId" = $1 AND prd."patientId" = $2 
         AND prd.status <> 'Archived'
       ORDER BY prd.id DESC
       LIMIT 1`,
      [documentId, patientId]
    );

    if (existingResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'SUBMISSION_NOT_FOUND' });
    }

    const existing = existingResult.rows[0];
    const tagLabel = existing.label;

    // Only allow canceling Requested or Pending submissions
    if (existing.status !== 'Requested' && existing.status !== 'Pending') {
      await client.query('ROLLBACK');
      return res.status(400).json({ 
        error: 'CANNOT_CANCEL', 
        message: 'Can only cancel Requested or Pending documents. Use Archive for Recorded documents.' 
      });
    }

    // Delete the submission
    await client.query(
      `DELETE FROM "patientRawDocument" WHERE id = $1`,
      [existing.id]
    );

    await setSystemAuditLog({
      client,
      eventType: 'DOCUMENT_MANAGEMENT',
      actorId: req.user.id,
      actorType: 'Staff',
      targetId: Number.isInteger(Number(patientId)) ? Number(patientId) : null,
      action: 'CANCEL_REQUIRED_DOCUMENT_REQUEST',
      details: JSON.stringify({
        documentTagId: Number(documentId),
        patientId: Number(patientId),
        deletedSubmissionId: existing.id,
        previousStatus: existing.status,
      }),
      changedBy: 'Medical',
    });

    await client.query('COMMIT');

    if (existing.file) {
      try { await deleteUnreferencedDocumentFile(client, existing.file); }
      catch (err) { logger.warn('Failed to delete cancelled document file', { error: err.message }); }
    }

    // Notify patient
    try {
      await notifyUser(
        String(patientId),
        'document:cancelled',
        {
          documentId,
          label: tagLabel,
          message: `The document request for "${tagLabel}" has been cancelled by staff.`,
        }
      );
    } catch (notifErr) {
      logger.warn('Document cancellation notification failed', { error: notifErr.message });
    }

    logger.info('Document request cancelled', {
      documentId,
      patientId,
      cancelledBy: req.user.id,
    });

    res.json({ success: true });
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error('Error cancelling document', { error: err.message });
    res.status(500).json({ error: 'CANCEL_FAILED', message: err.message });
  } finally {
    client.release();
  }
});

/**
 * POST /documents/required/:documentId/request
 * Request a document from patient (create or update submission with 'Requested' status)
 * Body: patientId (required), notes (optional - explains why the document is needed)
 * 
 * BEHAVIOR:
 * - If no active submission exists (Missing or all Archived): Creates new 'Requested' submission
 * - If Recorded submission exists: Must archive first before requesting new
 * - If Requested exists: Updates its notes; Pending must be reviewed first
 * - If Rejected exists: Creates a new request and retains the rejected record
 */
router.post('/required/:documentId/request', jwtProtect('medical'), async (req, res) => {
  const client = await connect();
  try {
    await client.query('BEGIN');

    const { documentId } = req.params;
    const { patientId, notes } = req.body;

    if (!patientId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'PATIENT_ID_REQUIRED' });
    }

    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_request, patientId);
    if (!isPermitted) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to manage this patient\'s documents.' });
    }

    await client.query('SELECT pg_advisory_xact_lock($1::int, $2::int)', [patientId, documentId]);

    // Check if the document tag exists
    const tagResult = await client.query(
      `SELECT id, label FROM "rawDocumentTag" WHERE id = $1 AND "isActive" = true`,
      [documentId]
    );

    if (tagResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'DOCUMENT_TAG_NOT_FOUND' });
    }

    // Check if there's an ACTIVE submission (not Archived)
    const existingResult = await client.query(
      `SELECT id, status FROM "patientRawDocument"
       WHERE "documentTagId" = $1 AND "patientId" = $2 
         AND status != 'Archived'
       ORDER BY id DESC
       LIMIT 1`,
      [documentId, patientId]
    );

    const existing = existingResult.rows[0];

    // Validate: cannot request if currently recorded (must archive first)
    if (existing?.status === 'Recorded') {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'DOCUMENT_ALREADY_RECORDED',
        message: 'This document is already recorded. Archive it first before requesting a new one.',
      });
    }

    if (existing?.status === 'Pending') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'SUBMISSION_PENDING', message: 'Review the pending submission before requesting another.' });
    }

    let submissionId;

    if (existing && existing.status !== 'Rejected') {
      // Update the existing request.
      const updateResult = await client.query(
        `UPDATE "patientRawDocument"
         SET status = 'Requested', "recordedBy" = $1, "notes" = $2, file = NULL
         WHERE id = $3
         RETURNING id`,
        [req.user.id, notes || null, existing.id]
      );
      submissionId = updateResult.rows[0].id;
    } else {
      // No active submission exists (all are Archived, or never requested)
      // Create NEW submission
      const insertResult = await client.query(
        `INSERT INTO "patientRawDocument" ("documentTagId", "patientId", status, "recordedBy", "notes")
         VALUES ($1, $2, 'Requested', $3, $4)
         RETURNING id`,
        [documentId, patientId, req.user.id, notes || null]
      );
      submissionId = insertResult.rows[0].id;
    }

    await setSystemAuditLog({
      client,
      eventType: 'DOCUMENT_MANAGEMENT',
      actorId: req.user.id,
      actorType: 'Staff',
      targetId: Number.isInteger(Number(patientId)) ? Number(patientId) : null,
      action: 'REQUEST_REQUIRED_DOCUMENT',
      details: JSON.stringify({
        documentTagId: Number(documentId),
        patientId: Number(patientId),
        submissionId,
        reusedExistingSubmission: Boolean(existing),
        previousStatus: existing?.status || null,
        newStatus: 'Requested',
      }),
      changedBy: 'Medical',
    });

    await client.query('COMMIT');

    // Notify patient about the document request
    try {
      const tagLabel = tagResult.rows[0].label;
      await notifyUser(
        String(patientId),
        'document:requested',
        {
          documentId,
          label: tagLabel,
          message: `Your healthcare provider has requested you to submit: ${tagLabel}`,
          notes,
        }
      );
    } catch (notifErr) {
      logger.warn('Document request notification failed', { error: notifErr.message, documentId });
    }

    logger.info('Document requested from patient', {
      documentId,
      patientId,
      submissionId,
      requestedBy: req.user.id,
    });

    res.json({ success: true, submissionId });
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error('Error requesting document', { error: err.message });
    res.status(500).json({ error: 'REQUEST_FAILED', message: err.message });
  } finally {
    client.release();
  }
});

/**
 * POST /documents/required/:documentId/archive
 * Archive a recorded document (keeps it as historical record)
 * Body: patientId (required), notes (optional - reason for archiving)
 */
router.post('/required/:documentId/archive', jwtProtect('medical'), async (req, res) => {
  const client = await connect();
  try {
    await client.query('BEGIN');

    const { documentId } = req.params;
    const { patientId, notes } = req.body;

    if (!patientId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'PATIENT_ID_REQUIRED' });
    }

    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_archive, patientId);
    if (!isPermitted) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to manage this patient\'s documents.' });
    }

    await client.query('SELECT pg_advisory_xact_lock($1::int, $2::int)', [patientId, documentId]);

    // Find the current non-archived submission
    const existingResult = await client.query(
      `SELECT prd.id, prd.status, rdt.label
       FROM "patientRawDocument" prd
       JOIN "rawDocumentTag" rdt ON rdt.id = prd."documentTagId"
       WHERE prd."documentTagId" = $1 AND prd."patientId" = $2 AND prd.status != 'Archived'
       ORDER BY prd.id DESC
       LIMIT 1`,
      [documentId, patientId]
    );

    if (existingResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'SUBMISSION_NOT_FOUND' });
    }

    const existing = existingResult.rows[0];

    if (existing.status !== 'Recorded') {
      await client.query('ROLLBACK');
      return res.status(400).json({ 
        error: 'INVALID_STATUS', 
        message: 'Only recorded documents can be archived.' 
      });
    }

    const tagLabel = existing.label;

    // Update to Archived status - keeps the record as history
    const updateResult = await client.query(
      `UPDATE "patientRawDocument"
       SET status = 'Archived', "archived_at" = NOW(), "notes" = $1
       WHERE id = $2
       RETURNING id`,
      [notes || null, existing.id]
    );

    const submissionId = updateResult.rows[0].id;

    await setSystemAuditLog({
      client,
      eventType: 'DOCUMENT_MANAGEMENT',
      actorId: req.user.id,
      actorType: 'Staff',
      targetId: Number.isInteger(Number(patientId)) ? Number(patientId) : null,
      action: 'ARCHIVE_REQUIRED_DOCUMENT',
      details: JSON.stringify({
        documentTagId: Number(documentId),
        patientId: Number(patientId),
        submissionId,
        previousStatus: existing.status,
        newStatus: 'Archived',
      }),
      changedBy: 'Medical',
    });

    await client.query('COMMIT');

    // Notify patient
    try {
      await notifyUser(
        String(patientId),
        'document:archived',
        {
          documentId,
          label: tagLabel,
          message: `Your document "${tagLabel}" has been archived.`,
          notes,
        }
      );
    } catch (notifErr) {
      logger.warn('Document archive notification failed', { error: notifErr.message });
    }

    logger.info('Document archived', {
      documentId,
      patientId,
      submissionId,
      archivedBy: req.user.id,
    });

    res.json({ success: true, submissionId });
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error('Error archiving document', { error: err.message });
    res.status(500).json({ error: 'ARCHIVE_FAILED', message: err.message });
  } finally {
    client.release();
  }
});

// ============================================================
// GENERATED DOCUMENTS - TEMPLATE INFO
// ============================================================

/**
 * GET /documents/templates
 * List available document templates
 */
router.get('/templates', jwtProtect('medical'), async (req, res) => {
  try {

    const { permitted } = await isMedicalPermitted(req.user.id, permissions.document_allow_preview);
    if (!permitted) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to view document templates.' });
    }

    const templates = docGen.getTemplateMetadata();
    res.json({ success: true, templates });
  } catch (err) {
    logger.error('Error fetching templates', { error: err.message });
    res.status(500).json({ error: 'TEMPLATE_FETCH_FAILED' });
  }
});

/**
 * GET /documents/templates/:docType/sample
 * Get sample data for a template
 */
router.get('/templates/:docType/sample', jwtProtect('medical'), async (req, res) => {
  try {
    const { docType } = req.params;
    const sampleData = docGen.getSampleData(docType);

    const { permitted } = await isMedicalPermitted(req.user.id, permissions.document_allow_preview);
    if (!permitted) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to view document templates.' });
    }

    if (!sampleData) {
      return res.status(404).json({ error: 'TEMPLATE_NOT_FOUND' });
    }

    res.json({ success: true, data: sampleData });
  } catch (err) {
    logger.error('Error fetching sample data', { error: err.message });
    res.status(500).json({ error: 'SAMPLE_FETCH_FAILED' });
  }
});

// ============================================================
// GENERATED DOCUMENTS - DOCUMENT GENERATION
// ============================================================

/**
 * POST /documents/:docType/preview
 * Preview a document (stream PDF without saving)
 */
router.post('/:docType/preview', jwtProtect('medical'), async (req, res) => {
  try {
    const { docType } = req.params;
    const { data } = req.body;
    const patientId = data?.patient?.id;
    const isPermitted = await isMedicalPermittedPatientBased(
      req.user.id,
      permissions.document_allow_preview,
      patientId
    );
    if (!isPermitted) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to generate documents for this patient.' });
    }

    const template = docGen.getTemplate(docType);
    if (!template) {
      return res.status(404).json({ error: 'TEMPLATE_NOT_FOUND' });
    }

    const clinical = docType === PRESCRIPTION_DOC_TYPE || docType === MEDICAL_CERTIFICATE_DOC_TYPE;
    const saved = clinical ? await issuance.profile(db, req.user.id) : null;
    const enrichedData = { ...data, physician: await resolvePhysicianData(req.user.id, { title: saved?.title }, clinical) };

    if (clinical) {
      enrichedData.patient = await normalizePrescriptionPatientData(data?.patient?.id, enrichedData.patient);
    }

    logger.info('Document preview requested', {
      docType,
      userId: req.user.id,
      patientId,
    });

    await docGen.previewDocument(docType, enrichedData, res);
  } catch (err) {
    logger.error('Document preview failed', { error: err.message });
    if (!res.headersSent) {
      res.status(500).json({ error: 'PREVIEW_FAILED', message: err.message });
    }
  }
});

/**
 * POST /documents/:docType/generate
 * Generate a document (save to DB for patient documents)
 */
router.post('/:docType/generate', jwtProtect('medical'), async (req, res) => {
  try {
    const { docType } = req.params;
    const { patientId, data, chatId: requestChatId } = req.body;
    const scopedPatientId = patientId || data?.patient?.id;
    const scopedChatId = parseOptionalChatId(
      requestChatId || data?.healthChatTicketId || data?.chatId
    );

    const issueKey = docType === PRESCRIPTION_DOC_TYPE ? permissions.inventory_allow_prescribe
      : docType === MEDICAL_CERTIFICATE_DOC_TYPE ? permissions.document_allow_certificate : permissions.document_allow_forms;
    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, issueKey, scopedPatientId)
      && (!scopedChatId || await canShare(req.user.id, scopedPatientId));
    if (!isPermitted) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to generate documents for this patient.' });
    }

    const template = docGen.getTemplate(docType);
    if (!template) {
      return res.status(404).json({ error: 'TEMPLATE_NOT_FOUND' });
    }

    const shouldPersist = docGen.shouldPersist(docType);
    const isPrescriptionDocument = docType === PRESCRIPTION_DOC_TYPE;
    const isMedicalCertificateDocument = docType === MEDICAL_CERTIFICATE_DOC_TYPE;
    let healthChatAttachment = null;

    const enrichedData = {
      ...data,
      patient: { ...data?.patient, id: scopedPatientId },
      physician: data?.physician || { id: req.user.id },
    };

    if (isPrescriptionDocument || isMedicalCertificateDocument) {
      enrichedData.patient = await normalizePrescriptionPatientData(scopedPatientId);
      if (!enrichedData.patient.lastName) return res.status(422).json({ message: 'Patient identity is unavailable.' });
      enrichedData.clinic = {};
    }

    let verification;
    if (isPrescriptionDocument || isMedicalCertificateDocument) {
      let saved;
      try {
        saved = await issuance.profile(db, req.user.id);
      } catch (error) {
        return issuerProfileUnavailable(res, error, 'issue');
      }
      if (!saved) return res.status(409).json({ error: 'PROFILE_REQUIRED', message: 'Open your sidebar profile and save your document credentials first.' });
      enrichedData.physician = await resolvePhysicianData(req.user.id, saved, true);
      if (!enrichedData.physician.lastName) return res.status(422).json({
        error: 'ISSUER_NAME_REQUIRED',
        message: 'Your staff account has no surname. Ask an administrator to complete your staff record or sign in with your named clinician account.',
      });
      if (!issuerReady(saved, enrichedData.physician)) return res.status(409).json({
        error: 'PROFILE_REQUIRED',
        message: 'Complete your title, PTR number, license number and signature in Document credentials.',
      });
      enrichedData.issuedDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
      verification = await issuance.verification();
    } else {
      enrichedData.physician = await resolvePhysicianData(req.user.id);
    }

    let prescriptionRequirementValues = null;
    let medicalCertificateRequirementValues = null;
    let normalizedPrescriptionPhysician = null;
    let normalizedMedicalCertificatePhysician = null;
    let validatedChat = null;
    if (shouldPersist && (isPrescriptionDocument || isMedicalCertificateDocument)) {
      if (scopedChatId) {
        validatedChat = await validateGeneratedDocumentChatAccess(
          scopedChatId,
          scopedPatientId,
          req.user.id,
          isPrescriptionDocument ? 'Prescription' : 'Medical Certificate'
        );
      }

      if (isPrescriptionDocument) {
        const prescriptionPayload = buildPrescriptionRequirementValues(enrichedData);
        prescriptionRequirementValues = prescriptionPayload.requirementValues;
        enrichedData.prescription = prescriptionPayload.normalizedPrescription;
        normalizedPrescriptionPhysician = prescriptionPayload.normalizedPhysician;
        enrichedData.physician = {
          ...enrichedData.physician,
          ...normalizedPrescriptionPhysician,
        };
      }

      if (isMedicalCertificateDocument) {
        const medicalCertificatePayload = buildMedicalCertificateRequirementValues(enrichedData);
        medicalCertificateRequirementValues = medicalCertificatePayload.requirementValues;
        enrichedData.certificate = medicalCertificatePayload.normalizedCertificate;
        normalizedMedicalCertificatePhysician = medicalCertificatePayload.normalizedPhysician;
        enrichedData.physician = {
          ...enrichedData.physician,
          ...normalizedMedicalCertificatePhysician,
        };
      }
    }

    if (shouldPersist) {
      if (!scopedPatientId) {
        return res.status(400).json({ error: 'PATIENT_ID_REQUIRED' });
      }

      const generatedDocument = await docGen.generateDocumentBuffer(
        docType,
        enrichedData,
        { verificationQR: verification?.qr }
      );
      let generatedPdfAudit = null;
      if (isPrescriptionDocument) {
        assertPrescriptionPdfBuffer(generatedDocument.buffer, {
          templateType: PRESCRIPTION_DOC_TYPE,
          stage: 'persist',
        });
        generatedPdfAudit = createPrescriptionPdfAuditRecord(generatedDocument.buffer, {
          templateType: PRESCRIPTION_DOC_TYPE,
        });
      } else if (isMedicalCertificateDocument) {
        assertMedicalCertificatePdfBuffer(generatedDocument.buffer, {
          templateType: MEDICAL_CERTIFICATE_DOC_TYPE,
          stage: 'persist',
        });
        generatedPdfAudit = createMedicalCertificatePdfAuditRecord(generatedDocument.buffer, {
          templateType: MEDICAL_CERTIFICATE_DOC_TYPE,
        });
      }

      const actualPatientId = scopedPatientId;
      const client = await connect();
      let documentId;

      try {
        await client.query('BEGIN');

        if (isPrescriptionDocument) {
          const prescriptionTemplate = await resolvePrescriptionTemplateRequirements(client);

          const docResult = await client.query(
            `INSERT INTO "PatientDocuments" ("patientId", "templateId", "issuedBy", "expired_at")
             VALUES ($1, $2, $3, $4)
             RETURNING id`,
            [actualPatientId, prescriptionTemplate.templateId, req.user.id, data?.expiredAt || null]
          );

          documentId = docResult.rows[0].id;

          for (const tag of PRESCRIPTION_REQUIRED_TAGS) {
            const requirementId = prescriptionTemplate.requirementByTag.get(tag);
            await client.query(
              `INSERT INTO "documentData" ("documentId", "requirementId", "data")
               VALUES ($1, $2, $3)`,
              [documentId, requirementId, tag === 'doctor_signature' ? '{}' : prescriptionRequirementValues[tag]]
            );
          }

          logger.info('Prescription generated and normalized rows stored', {
            documentId,
            patientId: actualPatientId,
            issuedBy: req.user.id,
            templateId: prescriptionTemplate.templateId,
            requirementCount: PRESCRIPTION_REQUIRED_TAGS.length,
            auditPath: `PatientDocuments/${documentId}`,
            pdfHash: generatedPdfAudit?.sha256 || null,
            pdfBytes: generatedPdfAudit?.byteLength || generatedDocument.buffer.length,
          });
        } else if (isMedicalCertificateDocument) {
          const medicalCertificateTemplate = await resolveMedicalCertificateTemplateRequirements(client);

          const docResult = await client.query(
            `INSERT INTO "PatientDocuments" ("patientId", "templateId", "issuedBy", "expired_at")
             VALUES ($1, $2, $3, $4)
             RETURNING id`,
            [actualPatientId, medicalCertificateTemplate.templateId, req.user.id, data?.expiredAt || null]
          );

          documentId = docResult.rows[0].id;

          for (const tag of MEDICAL_CERTIFICATE_REQUIRED_TAGS) {
            const requirementId = medicalCertificateTemplate.requirementByTag.get(tag);
            await client.query(
              `INSERT INTO "documentData" ("documentId", "requirementId", "data")
               VALUES ($1, $2, $3)`,
              [documentId, requirementId, tag === 'doctor_signature' ? '{}' : medicalCertificateRequirementValues[tag]]
            );
          }

          logger.info('Medical certificate generated and normalized rows stored', {
            documentId,
            patientId: actualPatientId,
            issuedBy: req.user.id,
            templateId: medicalCertificateTemplate.templateId,
            requirementCount: MEDICAL_CERTIFICATE_REQUIRED_TAGS.length,
            auditPath: `PatientDocuments/${documentId}`,
            pdfHash: generatedPdfAudit?.sha256 || null,
            pdfBytes: generatedPdfAudit?.byteLength || generatedDocument.buffer.length,
          });
        } else {
          const templateRecord = await resolveOrCreateTemplate(
            client,
            docType,
            template.displayName,
            req.user.id
          );

          const payloadRequirementId = await resolveOrCreateTemplateRequirement(
            client,
            templateRecord.id,
            GENERIC_BINARY_TAG
          );

          const docResult = await client.query(
            `INSERT INTO "PatientDocuments" ("patientId", "templateId", "issuedBy", "expired_at")
             VALUES ($1, $2, $3, $4)
             RETURNING id`,
            [actualPatientId, templateRecord.id, req.user.id, data?.expiredAt || null]
          );

          documentId = docResult.rows[0].id;

          await client.query(
            `INSERT INTO "documentData" ("documentId", "requirementId", "data")
             VALUES ($1, $2, $3)`,
            [documentId, payloadRequirementId, generatedDocument.buffer.toString('base64')]
          );

          logger.info('Generated document payload stored', {
            documentId,
            docType,
            patientId: actualPatientId,
            issuedBy: req.user.id,
            requirementTag: GENERIC_BINARY_TAG,
          });
        }

        await setSystemAuditLog({
          client,
          eventType: 'DOCUMENT_MANAGEMENT',
          actorId: req.user.id,
          actorType: 'Staff',
          targetId: Number.isInteger(Number(actualPatientId)) ? Number(actualPatientId) : null,
          action: 'GENERATE_PATIENT_DOCUMENT',
          details: JSON.stringify({
            documentId,
            patientId: Number(actualPatientId),
            docType: normalizeTag(docType),
            issuedBy: req.user.id,
            linkedChatId: validatedChat?.id || null,
          }),
          changedBy: 'Medical',
        });

        if (verification) await issuance.archive(client, documentId, verification.tokenHash, generatedDocument.buffer);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }

      // Notify patient about the new document
      const physicianName = enrichedData.physician?.firstName
        ? `${enrichedData.physician.firstName} ${enrichedData.physician.lastName}`.trim()
        : 'your healthcare provider';

      if ((isPrescriptionDocument || isMedicalCertificateDocument) && validatedChat?.id) {
        try {
          const documentLabel = isPrescriptionDocument ? 'Prescription' : 'Medical Certificate';
          healthChatAttachment = await attachGeneratedDocumentToHealthChat({
            chatId: validatedChat.id,
            documentId,
            patientId: actualPatientId,
            medicalId: req.user.id,
            physicianName,
            documentLabel,
          });
        } catch (chatErr) {
          logger.warn('Generated document created but health chat attachment failed', {
            documentId,
            chatId: validatedChat.id,
            docType,
            error: chatErr.message,
          });
          healthChatAttachment = { attached: false, error: 'CHAT_ATTACHMENT_FAILED' };
        }
      }

      try {
        await notifyUser(
          String(actualPatientId),
          'document:new',
          {
            documentId,
            templateType: normalizeTag(docType),
            issuedBy: physicianName,
            message: `A new ${template.displayName.toLowerCase()} has been issued for you by ${physicianName}.`,
          }
        );
      } catch (notifErr) {
        logger.warn('Document notification failed', { error: notifErr.message, documentId });
      }

      res.json({
        success: true,
        documentId,
        filename: generatedDocument.filename,
        metadata: generatedDocument.metadata,
        ...(validatedChat?.id ? { healthChatAttachment } : {}),
      });
    } else {
      logger.info('Document generated (stream only)', {
        docType,
        userId: req.user.id,
        patientId: enrichedData.patient?.id,
      });

      await docGen.downloadDocument(docType, enrichedData, res);
    }
  } catch (err) {
    logger.error('Document generation failed', {
      error: err.message,
      code: err.errorCode,
      details: err.details,
    });
    if (!res.headersSent) {
      const statusCode = err.statusCode || 500;
      const errorCode = err.errorCode || 'GENERATION_FAILED';
      const payload = { error: errorCode, message: err.message };
      if (err.details) payload.details = err.details;
      res.status(statusCode).json(payload);
    }
  }
});

// ============================================================
// GENERATED DOCUMENTS - DOCUMENT ACCESS
// ============================================================

// Only the original issuer may revoke or restore a signed document.
router.put('/generated/:documentId/revocation', jwtProtect('medical'), async (req, res) => {
  const { documentId } = req.params;
  const revoked = req.body?.revoked;
  if (!/^[1-9]\d{0,9}$/.test(documentId) || Number(documentId) > 2147483647 || typeof revoked !== 'boolean')
    return res.status(400).json({ message: 'Choose a document and a revocation state.' });
  try {
    const meta = await resolveGeneratedDocumentMetaForStaff(documentId, req.user.id);
    if (Number(meta.issuedBy) !== Number(req.user.id))
      return res.status(403).json({ message: 'Only the original issuer can change this document.' });
    const result = await db.query(`WITH changed AS (
      UPDATE document_original o SET revoked_at=CASE WHEN $3 THEN now() ELSE NULL END
      FROM "PatientDocuments" pd, document_verification v
      WHERE pd.id=$1 AND pd."issuedBy"=$2 AND pd."patientId"=$4
        AND o.document_id=pd.id AND v.document_id=pd.id AND o.removed_at IS NULL
        AND (o.revoked_at IS NULL)=$3 AND v.expires_at>now()
      RETURNING o.document_id
    ) INSERT INTO document_status_event(document_id,actor_id,action)
      SELECT document_id,$2,CASE WHEN $3 THEN 'revoke' ELSE 'restore' END FROM changed
      RETURNING document_id`, [documentId, req.user.id, revoked, meta.patientId]);
    if (!result.rows.length)
      return res.status(409).json({ message: 'Document changed, expired or unavailable. Refresh the list.' });
    // The document event is already committed atomically with the status change.
    try {
      await setSystemAuditLog({
        eventType: 'DOCUMENT_MANAGEMENT', actorId: req.user.id, actorType: 'Staff',
        targetId: Number(meta.patientId), changedBy: 'Medical',
        action: revoked ? 'REVOKE_PATIENT_DOCUMENT' : 'RESTORE_PATIENT_DOCUMENT',
        details: JSON.stringify({ documentId: meta.id }),
      });
    } catch {
      logger.warn('Document event could not be mirrored to system audit', { documentId: meta.id });
    }
    try {
      await notifyUser(String(meta.patientId), 'document:status', {
        documentId: meta.id,
        message: revoked ? 'The issuer revoked a document. Check My Documents.' : 'The issuer restored a document. Check My Documents.',
      });
    } catch {
      logger.warn('Document status notification failed', { documentId: meta.id });
    }
    return res.json({ success: true, revoked });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Could not update document status.' });
  }
});

router.get('/generated/patient/:patientId', jwtProtect('medical'), async (req, res) => {
  try {
    const { patientId } = req.params;

    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_view, patientId);
    if (!isPermitted) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to view documents for this patient.' });
    }

    const result = await db.query(
      `SELECT pd.id, pd."patientId", pd."templateId", pd."issuedBy", pd."expired_at", pd."created_at",
              v.status AS "qrStatus", v.expires_at AS "qrExpiresAt",
              LOWER(dt.template) as "templateType", dt.description,
              up_patient.first_name as "patientFirstName", up_patient.last_name as "patientLastName",
              up_issuer.first_name as "issuedByFirstName", up_issuer.last_name as "issuedByLastName"
       FROM "PatientDocuments" pd
       LEFT JOIN document_verification v ON v.document_id=pd.id
       JOIN "documentTemplate" dt ON pd."templateId" = dt.id
       LEFT JOIN "UsersPersonal" up_patient ON pd."patientId" = up_patient.id
       LEFT JOIN "UsersPersonal" up_issuer ON pd."issuedBy" = up_issuer.id
       WHERE pd."patientId" = $1
       ORDER BY pd."created_at" DESC`,
      [patientId]
    );

    const documents = result.rows.map((row) => ({
      id: row.id,
      qrStatus: row.qrStatus,
      qrExpiresAt: row.qrExpiresAt,
      canRevoke: Number(row.issuedBy) === Number(req.user.id) && ['Active', 'Revoked'].includes(row.qrStatus)
        && Date.parse(row.qrExpiresAt) > Date.now(),
      patient: {
        id: row.patientId,
        name: `${row.patientFirstName || ''} ${row.patientLastName || ''}`.trim() || 'Unknown',
      },
      templateType: row.templateType,
      description: row.description,
      issuedBy: {
        id: row.issuedBy,
        name: `${row.issuedByFirstName || ''} ${row.issuedByLastName || ''}`.trim() || 'Unknown',
      },
      expiredAt: row.expired_at,
      createdAt: row.created_at,
    }));

    await setSystemAuditLog({ eventType: 'PATIENT_RECORD_ACCESS', actorId: req.user.id, actorType: 'Staff', targetId: Number(patientId), action: 'VIEW_GENERATED_DOCUMENTS', details: JSON.stringify({ section: 'generated_documents', resultCount: result.rows.length }), changedBy: 'Medical' });
    res.json({ success: true, documents });
  } catch (err) {
    logger.error('Generated document list for patient failed', { error: err.message });
    res.status(500).json({ error: 'LIST_FAILED', message: err.message });
  }
});

/**
 * GET /documents/generated/prescription/patient/:patientId
 * List normalized prescriptions for a patient
 */
router.get('/generated/prescription/patient/:patientId', jwtProtect('medical'), async (req, res) => {
  try {
    const { patientId } = req.params;

    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_issued, patientId);
    if (!isPermitted) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to view prescriptions for this patient.' });
    }

    const result = await db.query(
      `SELECT pd.id, pd."patientId", pd."issuedBy", pd."expired_at", pd."created_at",
              up_issuer.first_name as "issuedByFirstName", up_issuer.last_name as "issuedByLastName",
              COALESCE(
                JSON_AGG(
                  JSON_BUILD_OBJECT(
                    'vartag', drt.vartag,
                    'data', dd.data
                  )
                ) FILTER (WHERE dd.id IS NOT NULL),
                '[]'::json
              ) as "normalizedRows"
       FROM "PatientDocuments" pd
       JOIN "documentTemplate" dt ON dt.id = pd."templateId"
       LEFT JOIN "UsersPersonal" up_issuer ON up_issuer.id = pd."issuedBy"
       LEFT JOIN "documentData" dd ON dd."documentId" = pd.id
       LEFT JOIN "documentRequirements" dr ON dr.id = dd."requirementId"
       LEFT JOIN "documentRequirementsTag" drt ON drt.id = dr."requirementtagId"
       WHERE pd."patientId" = $1 AND LOWER(dt.template) = LOWER($2)
         AND NOT EXISTS (SELECT 1 FROM document_verification v WHERE v.document_id=pd.id AND v.status IN ('Removed','Revoked'))
       GROUP BY pd.id, pd."patientId", pd."issuedBy", pd."expired_at", pd."created_at",
                up_issuer.first_name, up_issuer.last_name
       ORDER BY pd."created_at" DESC`,
      [patientId, PRESCRIPTION_TEMPLATE_NAME]
    );

    const prescriptions = result.rows
      .map((row) => {
        try {
          const normalizedRows = Array.isArray(row.normalizedRows) ? row.normalizedRows : [];
          const normalized = parsePrescriptionRequirementRows(normalizedRows);
          const issuedByName = `${row.issuedByFirstName || ''} ${row.issuedByLastName || ''}`.trim() || 'Unknown';

          return toPrescriptionViewPayload(row, normalized, issuedByName);
        } catch (parseErr) {
          logger.warn('Skipping malformed normalized prescription row during list', {
            documentId: row.id,
            error: parseErr.message,
          });
          return null;
        }
      })
      .filter(Boolean);

    res.json({ success: true, prescriptions });
  } catch (err) {
    logger.error('Normalized prescription list failed', { error: err.message });
    res.status(500).json({ error: 'LIST_FAILED', message: err.message });
  }
});

/**
 * GET /documents/generated/prescription/view/:documentId
 * View one normalized prescription document payload
 */
router.get('/generated/prescription/view/:documentId', jwtProtect('medical'), async (req, res) => {
  try {
    const { documentId } = req.params;

    const docMetaResult = await db.query(
      `SELECT pd.id, pd."patientId", pd."issuedBy", pd."expired_at", pd."created_at",
              LOWER(dt.template) as "templateType",
              up_issuer.first_name as "issuedByFirstName", up_issuer.last_name as "issuedByLastName"
       FROM "PatientDocuments" pd
       JOIN "documentTemplate" dt ON dt.id = pd."templateId"
       LEFT JOIN "UsersPersonal" up_issuer ON up_issuer.id = pd."issuedBy"
       WHERE pd.id = $1
         AND NOT EXISTS (SELECT 1 FROM document_verification v WHERE v.document_id=pd.id AND v.status IN ('Removed','Revoked'))
       LIMIT 1`,
      [documentId]
    );

    if (docMetaResult.rows.length === 0) {
      return res.status(404).json({ error: 'DOCUMENT_NOT_FOUND' });
    }

    const documentMeta = docMetaResult.rows[0];
    if (documentMeta.templateType !== PRESCRIPTION_DOC_TYPE) {
      return res.status(400).json({ error: 'NOT_A_PRESCRIPTION', message: 'Requested document is not a prescription.' });
    }

    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_issued, documentMeta.patientId);
    if (!isPermitted) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to view this prescription.' });
    }

    const normalizedRows = await getPrescriptionNormalizedRows(documentId);
    const normalized = parsePrescriptionRequirementRows(normalizedRows);
    const issuedByName = `${documentMeta.issuedByFirstName || ''} ${documentMeta.issuedByLastName || ''}`.trim() || 'Unknown';

    await setSystemAuditLog({
      eventType: 'PATIENT_RECORD_ACCESS', actorId: req.user.id, actorType: 'Staff',
      targetId: documentMeta.patientId, action: 'VIEW_PATIENT_DOCUMENT', changedBy: 'Medical',
      details: JSON.stringify({ documentId }),
    });
    res.json({
      success: true,
      prescription: toPrescriptionViewPayload(documentMeta, normalized, issuedByName),
    });
  } catch (err) {
    logger.error('Normalized prescription view failed', {
      error: err.message,
      code: err.errorCode,
      details: err.details,
    });

    const statusCode = err.statusCode || 500;
    res.status(statusCode).json({
      error: err.errorCode || 'VIEW_FAILED',
      message: err.message,
      details: err.details || null,
    });
  }
});

/**
 * GET /documents/generated/medical-certificate/patient/:patientId
 * List normalized medical certificates for a patient
 */
router.get('/generated/medical-certificate/patient/:patientId', jwtProtect('medical'), async (req, res) => {
  try {
    const { patientId } = req.params;

    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_issued, patientId);
    if (!isPermitted) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to view medical certificates for this patient.' });
    }

    const result = await db.query(
      `SELECT pd.id, pd."patientId", pd."issuedBy", pd."expired_at", pd."created_at",
              up_issuer.first_name as "issuedByFirstName", up_issuer.last_name as "issuedByLastName",
              COALESCE(
                JSON_AGG(
                  JSON_BUILD_OBJECT(
                    'vartag', drt.vartag,
                    'data', dd.data
                  )
                ) FILTER (WHERE dd.id IS NOT NULL),
                '[]'::json
              ) as "normalizedRows"
       FROM "PatientDocuments" pd
       JOIN "documentTemplate" dt ON dt.id = pd."templateId"
       LEFT JOIN "UsersPersonal" up_issuer ON up_issuer.id = pd."issuedBy"
       LEFT JOIN "documentData" dd ON dd."documentId" = pd.id
       LEFT JOIN "documentRequirements" dr ON dr.id = dd."requirementId"
       LEFT JOIN "documentRequirementsTag" drt ON drt.id = dr."requirementtagId"
       WHERE pd."patientId" = $1 AND REPLACE(LOWER(dt.template), ' ', '-') = LOWER($2)
         AND NOT EXISTS (SELECT 1 FROM document_verification v WHERE v.document_id=pd.id AND v.status IN ('Removed','Revoked'))
       GROUP BY pd.id, pd."patientId", pd."issuedBy", pd."expired_at", pd."created_at",
                up_issuer.first_name, up_issuer.last_name
       ORDER BY pd."created_at" DESC`,
      [patientId, MEDICAL_CERTIFICATE_TEMPLATE_NAME]
    );

    const certificates = result.rows
      .map((row) => {
        try {
          const normalizedRows = Array.isArray(row.normalizedRows) ? row.normalizedRows : [];
          const normalized = parseMedicalCertificateRequirementRows(normalizedRows);
          const issuedByName = `${row.issuedByFirstName || ''} ${row.issuedByLastName || ''}`.trim() || 'Unknown';

          return toMedicalCertificateViewPayload(row, normalized, issuedByName);
        } catch (parseErr) {
          logger.warn('Skipping malformed normalized medical certificate row during list', {
            documentId: row.id,
            error: parseErr.message,
          });
          return null;
        }
      })
      .filter(Boolean);

    res.json({ success: true, certificates });
  } catch (err) {
    logger.error('Normalized medical certificate list failed', { error: err.message });
    res.status(500).json({ error: 'LIST_FAILED', message: err.message });
  }
});

/**
 * GET /documents/generated/medical-certificate/view/:documentId
 * View one normalized medical certificate document payload
 */
router.get('/generated/medical-certificate/view/:documentId', jwtProtect('medical'), async (req, res) => {
  try {
    const { documentId } = req.params;

    const docMetaResult = await db.query(
      `SELECT pd.id, pd."patientId", pd."issuedBy", pd."expired_at", pd."created_at",
              REPLACE(LOWER(dt.template), ' ', '-') as "templateType",
              up_issuer.first_name as "issuedByFirstName", up_issuer.last_name as "issuedByLastName"
       FROM "PatientDocuments" pd
       JOIN "documentTemplate" dt ON dt.id = pd."templateId"
       LEFT JOIN "UsersPersonal" up_issuer ON up_issuer.id = pd."issuedBy"
       WHERE pd.id = $1
         AND NOT EXISTS (SELECT 1 FROM document_verification v WHERE v.document_id=pd.id AND v.status IN ('Removed','Revoked'))
       LIMIT 1`,
      [documentId]
    );

    if (docMetaResult.rows.length === 0) {
      return res.status(404).json({ error: 'DOCUMENT_NOT_FOUND' });
    }

    const documentMeta = docMetaResult.rows[0];
    if (documentMeta.templateType !== MEDICAL_CERTIFICATE_DOC_TYPE) {
      return res.status(400).json({ error: 'NOT_A_MEDICAL_CERTIFICATE', message: 'Requested document is not a medical certificate.' });
    }

    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_issued, documentMeta.patientId);
    if (!isPermitted) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to view this medical certificate.' });
    }

    const normalizedRows = await getMedicalCertificateNormalizedRows(documentId);
    const normalized = parseMedicalCertificateRequirementRows(normalizedRows);
    const issuedByName = `${documentMeta.issuedByFirstName || ''} ${documentMeta.issuedByLastName || ''}`.trim() || 'Unknown';

    await setSystemAuditLog({
      eventType: 'PATIENT_RECORD_ACCESS', actorId: req.user.id, actorType: 'Staff',
      targetId: documentMeta.patientId, action: 'VIEW_PATIENT_DOCUMENT', changedBy: 'Medical',
      details: JSON.stringify({ documentId }),
    });
    res.json({
      success: true,
      certificate: toMedicalCertificateViewPayload(documentMeta, normalized, issuedByName),
    });
  } catch (err) {
    logger.error('Normalized medical certificate view failed', {
      error: err.message,
      code: err.errorCode,
      details: err.details,
    });

    const statusCode = err.statusCode || 500;
    res.status(statusCode).json({
      error: err.errorCode || 'VIEW_FAILED',
      message: err.message,
      details: err.details || null,
    });
  }
});

/**
 * GET /documents/prescription/view/:documentId
 * View a generated prescription PDF (inline stream)
 */
router.get('/prescription/view/:documentId', jwtProtect('medical'), async (req, res) => {
  await streamTemplatePdfForStaff(req, res, PRESCRIPTION_DOC_TYPE, 'inline');
});

/**
 * GET /documents/prescription/download/:documentId
 * Download a generated prescription PDF (attachment stream)
 */
router.get('/prescription/download/:documentId', jwtProtect('medical'), async (req, res) => {
  await streamTemplatePdfForStaff(req, res, PRESCRIPTION_DOC_TYPE, 'attachment');
});

/**
 * GET /documents/medical-certificate/view/:documentId
 * View a generated medical certificate PDF (inline stream)
 */
router.get('/medical-certificate/view/:documentId', jwtProtect('medical'), async (req, res) => {
  logger.info('Staff PDF route hit', req.params.documentId);
  await streamTemplatePdfForStaff(req, res, MEDICAL_CERTIFICATE_DOC_TYPE, 'inline');
});

/**
 * GET /documents/medical-certificate/download/:documentId
 * Download a generated medical certificate PDF (attachment stream)
 */
router.get('/medical-certificate/download/:documentId', jwtProtect('medical'), async (req, res) => {
  await streamTemplatePdfForStaff(req, res, MEDICAL_CERTIFICATE_DOC_TYPE, 'attachment');
});

/**
 * GET /documents/generated/download/:documentId
 * Download a generated document for staff (permission-scoped by patient)
 */
router.get('/generated/download/:documentId', jwtProtect('medical'), async (req, res) => {
  try {
    const { documentId } = req.params;
    const docMeta = await resolveGeneratedDocumentMetaForStaff(documentId, req.user.id);
    const pdfResult = await buildGeneratedDocumentPdfBufferForStaff(docMeta);
    await setSystemAuditLog({ eventType: 'PATIENT_RECORD_ACCESS', actorId: req.user.id, actorType: 'Staff', targetId: docMeta.patientId || null, action: 'DOWNLOAD_PATIENT_DOCUMENT', details: JSON.stringify({ documentId }), changedBy: 'Medical' });
    sendPdfBuffer(res, pdfResult.buffer, pdfResult.filename || 'document.pdf', 'attachment');
  } catch (err) {
    logger.error('Generated document download failed', {
      error: err.message,
      code: err.errorCode,
      details: err.details,
    });

    const statusCode = err.statusCode || 500;
    res.status(statusCode).json({
      error: err.errorCode || 'DOWNLOAD_FAILED',
      message: err.message,
      details: err.details || null,
    });
  }
});

/**
 * GET /documents/:docType/patient/:patientId
 * List documents of a specific type for a patient
 */
router.get('/:docType/patient/:patientId', jwtProtect('medical'), async (req, res) => {
  try {
    const { docType, patientId } = req.params;

    const isPermitted = await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_issued, patientId);
    if (!isPermitted) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to view documents for this patient.' });
    }

    const result = await db.query(
      `SELECT pd.id, pd."templateId", pd."issuedBy", pd."expired_at", pd."created_at",
              v.status AS "qrStatus", v.expires_at AS "qrExpiresAt",
              LOWER(dt.template) as "templateType", dt.description,
              up.first_name as "issuedByFirstName", up.last_name as "issuedByLastName"
       FROM "PatientDocuments" pd
       LEFT JOIN document_verification v ON v.document_id=pd.id
       JOIN "documentTemplate" dt ON pd."templateId" = dt.id
       LEFT JOIN "UsersPersonal" up ON pd."issuedBy" = up.id
       WHERE pd."patientId" = $1 AND REPLACE(LOWER(dt.template), ' ', '-') = LOWER($2)
       ORDER BY pd."created_at" DESC`,
      [patientId, docType]
    );

    const documents = result.rows.map((row) => ({
      id: row.id,
      qrStatus: row.qrStatus,
      qrExpiresAt: row.qrExpiresAt,
      canRevoke: Number(row.issuedBy) === Number(req.user.id) && ['Active', 'Revoked'].includes(row.qrStatus)
        && Date.parse(row.qrExpiresAt) > Date.now(),
      templateType: row.templateType,
      description: row.description,
      issuedBy: {
        id: row.issuedBy,
        name: `${row.issuedByFirstName || ''} ${row.issuedByLastName || ''}`.trim() || 'Unknown',
      },
      expiredAt: row.expired_at,
      createdAt: row.created_at,
    }));

    res.json({ success: true, documents });
  } catch (err) {
    logger.error('Document list by type failed', { error: err.message });
    res.status(500).json({ error: 'LIST_FAILED', message: err.message });
  }
});

/**
 * GET /documents/:docType/patients
 * List all patients who have documents of a specific type
 */
router.get('/:docType/patients', jwtProtect('medical'), async (req, res) => {
  try {
    const { docType } = req.params;

    const { permitted } = await isMedicalPermitted(req.user.id, permissions.document_allow_issued);
    if (!permitted) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to view documents.' });
    }

    const result = await db.query(
      `SELECT DISTINCT pd."patientId",
              up.first_name, up.last_name,
              COUNT(pd.id) as "documentCount",
              MAX(pd."created_at") as "lastDocumentAt"
       FROM "PatientDocuments" pd
       JOIN "documentTemplate" dt ON pd."templateId" = dt.id
       LEFT JOIN "UsersPersonal" up ON pd."patientId" = up.id
       WHERE REPLACE(LOWER(dt.template), ' ', '-') = LOWER($1)
       GROUP BY pd."patientId", up.first_name, up.last_name
       ORDER BY "lastDocumentAt" DESC`,
      [docType]
    );

    const permittedRows = await Promise.all(result.rows.map(async (row) => (
      await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_issued, row.patientId)
        ? row
        : null
    )));
    const patients = permittedRows.filter(Boolean).map((row) => ({
      id: row.patientId,
      name: `${row.first_name || ''} ${row.last_name || ''}`.trim() || 'Unknown',
      documentCount: parseInt(row.documentCount, 10),
      lastDocumentAt: row.lastDocumentAt,
    }));

    res.json({ success: true, patients });
  } catch (err) {
    logger.error('Patient list by document type failed', { error: err.message });
    res.status(500).json({ error: 'LIST_FAILED', message: err.message });
  }
});

/**
 * GET /documents/:docType
 * List all documents of a specific type
 */
router.get('/:docType', jwtProtect('medical'), async (req, res) => {
  try {
    const { docType } = req.params;

    const { permitted } = await isMedicalPermitted(req.user.id, permissions.document_allow_issued);
    if (!permitted) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions to view documents.' });
    }

    const result = await db.query(
      `SELECT pd.id, pd."patientId", pd."templateId", pd."issuedBy",
              pd."expired_at", pd."created_at",
              v.status AS "qrStatus", v.expires_at AS "qrExpiresAt",
              LOWER(dt.template) as "templateType", dt.description,
              up_patient.first_name as "patientFirstName", up_patient.last_name as "patientLastName",
              up_issuer.first_name as "issuedByFirstName", up_issuer.last_name as "issuedByLastName"
       FROM "PatientDocuments" pd
       LEFT JOIN document_verification v ON v.document_id=pd.id
       JOIN "documentTemplate" dt ON pd."templateId" = dt.id
       LEFT JOIN "UsersPersonal" up_patient ON pd."patientId" = up_patient.id
       LEFT JOIN "UsersPersonal" up_issuer ON pd."issuedBy" = up_issuer.id
       WHERE REPLACE(LOWER(dt.template), ' ', '-') = LOWER($1)
       ORDER BY pd."created_at" DESC`,
      [docType]
    );

    const permittedRows = await Promise.all(result.rows.map(async (row) => (
      await isMedicalPermittedPatientBased(req.user.id, permissions.document_allow_issued, row.patientId)
        ? row
        : null
    )));
    const documents = permittedRows.filter(Boolean).map((row) => ({
      id: row.id,
      qrStatus: row.qrStatus,
      qrExpiresAt: row.qrExpiresAt,
      canRevoke: Number(row.issuedBy) === Number(req.user.id) && ['Active', 'Revoked'].includes(row.qrStatus)
        && Date.parse(row.qrExpiresAt) > Date.now(),
      patient: {
        id: row.patientId,
        name: `${row.patientFirstName || ''} ${row.patientLastName || ''}`.trim() || 'Unknown',
      },
      templateType: row.templateType,
      description: row.description,
      issuedBy: {
        id: row.issuedBy,
        name: `${row.issuedByFirstName || ''} ${row.issuedByLastName || ''}`.trim() || 'Unknown',
      },
      expiredAt: row.expired_at,
      createdAt: row.created_at,
    }));

    res.json({ success: true, documents });
  } catch (err) {
    logger.error('Document list by type failed', { error: err.message });
    res.status(500).json({ error: 'LIST_FAILED', message: err.message });
  }
});

module.exports = router;
module.exports.attachGeneratedDocumentToHealthChat = attachGeneratedDocumentToHealthChat;
