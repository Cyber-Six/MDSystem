// Run the staff route, normalization and PDFKit together without issuing real documents.
jest.mock('../../../../utils/logger', () => ({ info: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock('../../../../config/middleware/jwtProtect', () => ({
  jwtProtect: () => (req, res, next) => { req.user = { id: 7 }; next(); },
}));
jest.mock('../../../../config/db', () => ({ query: jest.fn(), connect: jest.fn() }));
jest.mock('../../../../config/query', () => ({ connect: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../../../config/multer', () => ({}));
jest.mock('../../../../config/sockets', () => ({ notifyUser: jest.fn(), emitToAuthorizedHealthChatRoom: jest.fn() }));
jest.mock('../../../health-chat/resolvers/wrapper/helper', () => ({ formatMessage: row => row }));
jest.mock('../../../../services/authorization/permit', () => ({
  permissions: { inventory_allow_prescribe: 'prescribe', document_allow_preview: 'preview' },
  isMedicalPermittedPatientBased: jest.fn(),
}));
jest.mock('../../../../services/doc-generate-module/issuance', () => ({
  profile: jest.fn(), verification: jest.fn(), archive: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const QRCode = require('qrcode');
const db = require('../../../../config/db');
const { connect } = require('../../../../config/query');
const { notifyUser } = require('../../../../config/sockets');
const { isMedicalPermittedPatientBased } = require('../../../../services/authorization/permit');
const issuance = require('../../../../services/doc-generate-module/issuance');
const { PRESCRIPTION_REQUIRED_TAGS } = require('../../../../services/doc-generate-module/prescription-normalized');
const Prescription = require('../../../../services/doc-generate-module/templates/prescription');
const app = express().use(express.json()).use('/documents', require('../document-staff'));
const patient = { id: 9, first_name: 'Test', last_name: 'Patient', sex: 'Female' };
const clinician = { first_name: 'Test', last_name: 'Clinician', title: 'MD' };
const chat = { id: 12, patientId: 9, medicalId: 7, status: 'Ongoing' };
const data = {
  patient: { id: 9 }, issuedDate: '2026-12-23',
  prescription: { diagnosis: 'Example', medications: [{ name: 'Sample', duration: '5 days', quantity: 10 }] },
};

beforeEach(() => {
  jest.clearAllMocks();
  isMedicalPermittedPatientBased.mockResolvedValue(true);
  db.query.mockImplementation(async sql => {
    if (sql.includes('FROM "HealthChat"')) return { rows: [chat] };
    return { rows: [sql.includes('"MedicalPersonnel"') ? clinician : patient] };
  });
});
afterEach(() => jest.restoreAllMocks());

function checkPage(buffer) {
  expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
  expect(buffer.toString('latin1').match(/\/MediaBox \[.*?\]/g)).toEqual(['/MediaBox [0 0 419.53 595.28]']);
}

test('preview uses the A5 prescription template without saving or sending', async () => {
  const preview = await request(app).post('/documents/prescription/preview').send({ data }).expect(200);
  checkPage(preview.body);
  expect(connect).not.toHaveBeenCalled();
  expect(issuance.archive).not.toHaveBeenCalled();
  expect(notifyUser).not.toHaveBeenCalled();
}, 15000);

test('Issue Prescription archives the compact signed PDF and shares that document in the assigned chat', async () => {
  const qr = await QRCode.toBuffer('Synthetic document');
  issuance.profile.mockResolvedValueOnce({
    title: 'MD', licenseNo: 'TEST', ptrNo: 'TEST', signature: { base64: qr.toString('base64') },
  });
  issuance.verification.mockResolvedValueOnce({ qr, tokenHash: 'fixture' });
  const client = { release: jest.fn(), query: jest.fn(async sql => {
    if (sql.includes('FROM "documentTemplate"')) return { rows: [{ id: 3 }] };
    if (sql.includes('FROM "documentRequirements"')) return {
      rows: PRESCRIPTION_REQUIRED_TAGS.map((vartag, i) => ({ requirementId: i + 1, vartag })),
    };
    if (sql.includes('INSERT INTO "PatientDocuments"')) return { rows: [{ id: 42 }] };
    if (sql.includes('FROM "HealthChat"')) return { rows: [{ ...chat, documentPatientId: 9 }] };
    if (sql.includes('INSERT INTO "HealthChatPrompt"')) return { rowCount: 1, rows: [{ documentId: 42 }] };
    return { rows: [] };
  }) };
  connect.mockResolvedValueOnce(client);
  db.connect.mockResolvedValueOnce(client);
  const text = jest.spyOn(Prescription.prototype, '_text');
  const result = await request(app).post('/documents/prescription/generate')
    .send({ patientId: 9, chatId: 12, data }).expect(200);
  expect(result.body).toMatchObject({ documentId: 42, healthChatAttachment: { attached: true } });
  const printed = text.mock.calls.map(([value]) => value);
  expect(printed).toEqual(expect.arrayContaining(['Diagnosis', 'Example', 'Qty 10', 'Scan to verify']));
  expect(printed).not.toContain('Chief complaints');
  expect(issuance.archive).toHaveBeenCalledWith(client, 42, 'fixture', expect.any(Buffer));
  checkPage(issuance.archive.mock.calls[0][3]);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "HealthChatPrompt"'),
    [12, expect.stringContaining('/documents/prescription/view/42'), 7, 42]);
  expect(notifyUser).toHaveBeenCalledWith('9', 'document:new', expect.objectContaining({ documentId: 42 }));
}, 15000);

test('denied issuers never generate, archive or share a prescription', async () => {
  isMedicalPermittedPatientBased.mockResolvedValueOnce(false);
  await request(app).post('/documents/prescription/generate').send({ patientId: 9, data }).expect(403);
  expect(isMedicalPermittedPatientBased).toHaveBeenCalledWith(7, 'prescribe', 9);
  expect(issuance.verification).not.toHaveBeenCalled();
  expect(issuance.archive).not.toHaveBeenCalled();
  expect(notifyUser).not.toHaveBeenCalled();
});
