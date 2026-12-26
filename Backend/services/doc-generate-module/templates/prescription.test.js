jest.mock('../../../utils/logger', () => ({ info: jest.fn() }));
const fs = require('fs');
const pdf = require('../../rendering/pdfkit');
const Prescription = require('./prescription');
const { buildPrescriptionRequirementValues } = require('../prescription-normalized');

const image = fs.readFileSync(require.resolve('../../rendering/tip-logo.jpg'));
const physician = {
  firstName: 'Demo', lastName: 'Clinician', title: 'MD', licenseNo: 'L1', ptrNo: 'P2',
  signature: { base64: image.toString('base64') },
};
const patient = { firstName: 'Test', lastName: 'Patient', age: '21', sex: 'Female' };
const medicine = { name: 'Example', dosage: '1 tablet', frequency: 'Daily', duration: '5 days', quantity: 5, instructions: 'After meals' };

afterEach(() => jest.restoreAllMocks());

async function render(prescription, options = {}, overrides = {}) {
  const template = new Prescription({ useSampleDefaults: false, ...options });
  const init = template.init.bind(template);
  const calls = [];
  jest.spyOn(template, 'init').mockImplementation(() => {
    init();
    const doc = template.doc;
    // Avoid re-encoding the full-resolution transparent watermark on every fixture.
    const drawImage = doc.image.bind(doc);
    jest.spyOn(doc, 'image').mockImplementation((source, ...args) =>
      drawImage(source === require.resolve('../../rendering/mdsystem-logo.png') ? image : source, ...args));
    const text = doc.text.bind(doc);
    jest.spyOn(doc, 'text').mockImplementation((value, x, y, opts) => {
      calls.push({ value, x, y, page: doc.bufferedPageRange().count });
      return text(value, x, y, opts);
    });
    return template;
  });
  template.setData({ patient, physician, prescription, issuedDate: '2026-01-02', ...overrides });
  await template.build();
  const pages = template.doc.bufferedPageRange().count;
  const buffer = await template.toBuffer();
  expect(buffer.subarray(0, 4).toString()).toBe('%PDF');
  return { calls, pages, texts: calls.map(c => c.value) };
}

test('prints aligned, compact label and value columns and keeps wrapped text indented on A5', async () => {
  const { normalizedPrescription } = buildPrescriptionRequirementValues({ prescription: {
    chiefComplaints: 'First line\nSecond line', peFindings: 'Finding', diagnosis: 'Diagnosis text',
    medications: [medicine], specialInstructions: 'Bring copy', advice: 'Rest', followUpDate: '2026-01-10',
  } });
  const { calls, pages, texts } = await render(normalizedPrescription, { verificationQR: image });
  expect(pages).toBe(1);
  const at = text => calls.find(call => call.value === text);
  const labels = ['Chief complaints', 'PE findings', 'Diagnosis', 'Special instructions', 'Advice', 'Follow-up'];
  const values = ['First line', 'Finding', 'Diagnosis text', 'Bring copy', 'Rest', '10 Jan 2026'];
  labels.forEach((label, i) => {
    const row = at(label);
    expect(row.x).toEqual(at(labels[0]).x);
    expect(calls).toContainEqual(expect.objectContaining({ value: ':', y: row.y, x: row.x + 98 }));
    expect(at(values[i])).toMatchObject({ x: at('First line').x, y: row.y });
  });
  expect(at('Second line').x).toEqual(at('First line').x);
  expect(at('Diagnosis').y - at('PE findings').y).toBeLessThan(15);
  expect(texts).toEqual(expect.arrayContaining(['1. Example', '1 tablet', 'Daily', '5 days', 'Qty 5', 'After meals', 'Scan to verify']));
});

test('omits placeholders and unused medication columns and does not duplicate diagnosis as a complaint', async () => {
  const payload = { prescription: { diagnosis: 'Only diagnosis', medications: [{ name: 'Item', quantity: 2 }] } };
  const { normalizedPrescription } = buildPrescriptionRequirementValues(payload);
  const { texts } = await render(normalizedPrescription, {}, { patient: { ...patient, age: 'Unknown', sex: '' } });
  expect(texts).toEqual(expect.arrayContaining(['Diagnosis', 'Only diagnosis', 'Medicine', 'Qty', '2']));
  for (const value of ['Chief complaints', 'PE findings', 'Advice', 'Special instructions', 'Follow-up',
    'Unknown', 'Dose', 'Frequency', 'Duration', 'Not specified']) expect(texts).not.toContain(value);
  const empty = buildPrescriptionRequirementValues({ prescription: { medications: [{ name: 'Item' }] } });
  const blank = await render(empty.normalizedPrescription);
  expect(blank.texts).not.toContain('Diagnosis');
  expect(blank.texts).not.toContain('Qty');
  expect(blank.texts).not.toContain('Chief complaints');
});

test('preserves direct quantities and repeats patient and column headers on overflow', async () => {
  const meds = Array.from({ length: 22 }, (_, i) => ({ ...medicine, name: 'Example ' + i }));
  const { pages, calls, texts } = await render({ medications: meds }, { verificationQR: image });
  expect(pages).toBeGreaterThan(1);
  for (let page = 1; page <= pages; page++) {
    const content = calls.filter(c => c.page === page).map(c => c.value);
    expect(content).toEqual(expect.arrayContaining(['Test Patient', 'Medicine', 'Dose and frequency', 'Qty 5']));
    expect(content.includes('Scan to verify')).toBe(page === pages);
  }
  expect(texts).toContain('22. Example 21');
});

test('keeps oversized findings and long medicine instructions readable across pages', async () => {
  const { pages, calls } = await render({
    peFindings: 'Finding '.repeat(400) + '\nLast finding',
    medications: [{ name: 'Test medicine', instructions: 'Long instruction. '.repeat(140) + '\nLast note' }],
  });
  expect(pages).toBeGreaterThan(2);
  expect(calls.map(c => c.value)).toEqual(expect.arrayContaining(['Last finding', 'Last note']));
  expect(calls.filter(c => c.value === 'PE findings')).toHaveLength(2);
});

test('supports legacy signatures but fails closed on missing or broken signed images', async () => {
  const example = { medications: [medicine] };
  for (const signature of [undefined, { path: require.resolve('../../rendering/tip-logo.jpg') },
    { path: 'missing-signature.png' }, { base64: 'broken' }, { base64: 'data:image/png;base64,' + image.toString('base64') }]) {
    const { texts } = await render(example, {}, { physician: { ...physician, signature } });
    expect(texts).toContain('Demo Clinician, MD');
  }
  await expect(render(example, { verificationQR: image }, { physician: {} })).rejects.toThrow('saved signature');
  await expect(render(example, { verificationQR: image }, { physician: { signature: { base64: 'broken' } } })).rejects.toThrow();
});

test('supplies samples and delegates stream and download operations', () => {
  expect([Prescription.type, Prescription.displayName, Prescription.persistToDatabase]).toEqual(['prescription', 'Prescription', true]);
  expect(Prescription.getSampleData().prescription.medications).toHaveLength(2);
  const template = new Prescription().init();
  for (const method of ['streamToResponse', 'downloadToResponse']) {
    const delegate = jest.spyOn(pdf, method).mockImplementation(() => {});
    const response = {};
    template[method](response, 'rx.pdf');
    expect(delegate).toHaveBeenCalledWith(template.doc, response, 'rx.pdf');
  }
});
