jest.mock('../../../config/query.js', () => ({ query: jest.fn(), connect: jest.fn(), getUserIdentity: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../../config/multer.js', () => ({ promoteFile: jest.fn(), deleteFile: jest.fn() }));
jest.mock('../query/upsert.js', () => ({ upsertEmergencyNumber: jest.fn() }));
jest.mock('../query/anchor.js', () => ({}));
jest.mock('../query/delete.js', () => ({}));
jest.mock('../../../utils/graphql-helper.js', () => ({ throwGraphQLError: jest.fn(() => { const c = { message: jest.fn(), status: jest.fn(), throw: jest.fn() }; c.message.mockReturnValue(c); c.status.mockReturnValue(c); c.throw.mockImplementation(() => { throw new Error(`${c.status.mock.lastCall[0]}:${c.message.mock.lastCall[0]}`); }); return c; }) }));
jest.mock('../../../utils/logger.js', () => ({ debug: jest.fn(), info: jest.fn(), error: jest.fn() }));
jest.mock('../../../utils/validator.js', () => ({ generateDomainCodes: jest.fn(), normalizeName: jest.fn() }));
jest.mock('../../profile/resolvers/wrapper/wrapper.js', () => ({ Mutation: { _reloadCredentialStatus: jest.fn() } }));
jest.mock('../resolvers/record-validator.js', () => ({ validateUpdateTicket: jest.fn() }));


const Mutation = require('./mutation.js');
const db = require('../../../config/query.js');
const anchor = require('../query/anchor.js');
const remove = require('../query/delete.js');
const { promoteFile, deleteFile } = require('../../../config/multer.js');
const { normalizeName } = require('../../../utils/validator.js');

beforeEach(() => jest.clearAllMocks());

test('a competing staff decision cannot overwrite the winner or write another audit entry', async () => {
  const client = { query: jest.fn(), release: jest.fn() };
  client.query.mockResolvedValueOnce({}).mockResolvedValueOnce({ rowCount: 0 });
  db.connect.mockResolvedValueOnce(client);
  await expect(Mutation._StaffUpdateTicket(null, {
    args: { userId: 8, status: 'Rejected', notes: 'Review completed' },
    recordId: 19, scope: 'Dental', expectedStatus: 'Pending',
  }, { user: { id: 3 }, res: {} })).resolves.toBeNull();
  expect(client.query).toHaveBeenNthCalledWith(2,
    expect.stringContaining('WHERE id = $3 AND "patientId" = $4 AND status = $5'),
    ['Rejected', 'Review completed', 19, 8, 'Pending']);
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(db.setSystemAuditLog).not.toHaveBeenCalled();
  expect(client.release).toHaveBeenCalledTimes(1);
});

test.each([
  ['_AllergyProfile', 'Allergy', 'AllergyRecord', { allergies: [{ status: 'Active', severity: ' ' }] }, 'Select Mild, Moderate, or Severe'],
  ['_AllergyProfile', 'Allergy', 'AllergyRecord', { allergies: [{ status: 'Active', severity: 'Unknown' }] }, 'Select Mild, Moderate, or Severe'],
  ['_AllergyProfile', 'Allergy', 'AllergyRecord', { allergies: [{ status: '', severity: 'Mild' }] }, 'Select Mild, Moderate, or Severe'],
  ['_OperationProfile', 'Operation', 'OperationRecord', { operations: [{ procedureId: 1, operationDate: '2025-02-29' }] }, 'valid operation date'],
])('%s rejects missing details before changing records', async (method, anchorName, removeName, input, message) => {
  anchor[anchorName] = jest.fn();
  remove[removeName] = jest.fn();
  await expect(Mutation[method](null, { args: { input }, recordId: 12 }, { user: { id: 7 }, res: {} })).rejects.toThrow(message);
  expect(anchor[anchorName]).not.toHaveBeenCalled();
  expect(remove[removeName]).not.toHaveBeenCalled();
});

test('retains hospitalization reasons and discharge dates when admission dates are omitted', async () => {
  anchor.Hospitalization = jest.fn();
  remove.HospitalizationRecord = jest.fn();
  db.queryControlled = jest.fn(async (_, [, conditionId, admissionDate, dischargeDate, notes]) => ({
    rows: [{ conditionId, admissionDate, dischargeDate, notes }],
  }));
  const result = await Mutation._HospitalizationProfile(null, {
    recordId: 12,
    args: { input: { hospitalizations: [
      { conditionId: 1 },
      { conditionId: 2, admissionDate: null, dischargeDate: '2025-02-08' },
      { conditionId: 3, admissionDate: '2025-03-01', dischargeDate: '2025-03-04' },
    ] } },
  }, { user: { id: 7 }, res: {} });
  expect(result.hospitalizations).toEqual([
    { conditionId: 1, admissionDate: null, dischargeDate: null, notes: null },
    { conditionId: 2, admissionDate: null, dischargeDate: '2025-02-08', notes: null },
    { conditionId: 3, admissionDate: '2025-03-01', dischargeDate: '2025-03-04', notes: null },
  ]);
});

test.each([
  { left_eye: '20/15660', right_eye: '350' },
  { left_eye: '150', right_eye: '-3213122120' },
  { left_eye: '150', right_eye: '350', notes: 'VA_META::{"grades":{"contactLenses":{"od":"3009991231231221"}}}' },
])('rejects invalid eye grades before modifying records', async (acuity) => {
  anchor.VisualAcuity = jest.fn();
  remove.VisualAcuityRecord = jest.fn();
  await expect(Mutation._VisualAcuityProfile(null, { args: { input: { acuity } }, recordId: 12 }, { user: { id: 7 }, res: {} })).rejects.toThrow('Invalid visual acuity grade');
  expect(anchor.VisualAcuity).not.toHaveBeenCalled();
  expect(remove.VisualAcuityRecord).not.toHaveBeenCalled();
});

test('validates visual acuity metadata in profile notes', async () => {
  anchor.VisualAcuity = jest.fn();
  await expect(Mutation._VisualAcuityProfile(null, { args: { input: { acuity: { left_eye: '150', right_eye: '350' }, notes: 'VA_META::{"grades":{"eyeglasses":{"os":"20/15660"}}}' } }, recordId: 12 }, { user: { id: 7 }, res: {} })).rejects.toThrow('Invalid visual acuity grade');
  expect(anchor.VisualAcuity).not.toHaveBeenCalled();
});

test.each([
  ['_MedicalHistory', 'MedicalHistory', 'MedicalCondition', 'conditions', { conditionId: 3 }],
  ['_ImmunizationProfile', 'Immunization', 'ImmunizationRecord', 'immunizations', { vaccineTypeId: 8 }],
])('%s ignores legacy notes with or without child entries', async (method, table, child, field, entry) => {
  anchor[table] = jest.fn().mockResolvedValue({ id: 12 });
  remove[child] = jest.fn();
  db.queryControlled = jest.fn().mockResolvedValue({ rows: [entry] });
  for (const entries of [[entry], []]) {
    const input = { notes: 'follow-up', [field]: entries };
    const result = await Mutation[method](null, { args: { input }, recordId: 12 }, { user: { id: 7 }, res: {} });
    expect(anchor[table]).toHaveBeenCalledWith(12, undefined, undefined);
    expect(result).toMatchObject({ id: 12, [field]: entries });
    expect(result).not.toHaveProperty('notes');
  }
});

test('preserves the vaccine and dose when the immunization date is unknown', async () => {
  anchor.Immunization = jest.fn();
  remove.ImmunizationRecord = jest.fn();
  const vaccination = { vaccineTypeId: 8, doseNumber: 2, immunizationDate: null };
  db.queryControlled = jest.fn().mockResolvedValue({ rows: [vaccination] });
  const result = await Mutation._ImmunizationProfile(null, {
    recordId: 12, args: { input: { immunizations: [vaccination] } },
  }, { user: { id: 7 }, res: {} });
  expect(db.queryControlled).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "ImmunizationRecord"'), [12, 8, null, 2]);
  expect(result.immunizations).toEqual([vaccination]);
});

test.each([
  { procedureDate: '2025-02-29' },
  { procedureMonth: '2025-13' },
  { procedureDate: '2025-01-01', procedureMonth: '2025-01' },
  { procedureDate: '' },
  { procedureMonth: '' },
])('rejects an invalid dental procedure date before overwriting history', async (date) => {
  anchor.DentalProcedure = jest.fn();
  remove.DentalProcedureRecord = jest.fn();
  await expect(Mutation._DentalProcedureProfile(null, {
    recordId: 12, args: { input: { procedures: [{ procedureTypeId: 3, ...date }] } },
  }, { user: { id: 7 }, res: {} })).rejects.toThrow('400:Enter');
  expect(anchor.DentalProcedure).not.toHaveBeenCalled();
  expect(remove.DentalProcedureRecord).not.toHaveBeenCalled();
});

test('retains selected surgeries with absent, cleared, and existing operation dates', async () => {
  anchor.Operation = jest.fn();
  remove.OperationRecord = jest.fn();
  db.queryControlled = jest.fn(async (_, [, procedureId, operationDate]) => ({
    rows: [{ procedureId, operationDate }],
  }));
  const result = await Mutation._OperationProfile(null, {
    recordId: 12,
    args: { input: { operations: [
      { procedureId: 1 },
      { procedureId: 2, operationDate: null },
      { procedureId: 3, operationDate: '2024-02-29' },
    ] } },
  }, { user: { id: 7 }, res: {} });
  expect(result.operations).toEqual([
    { procedureId: 1, operationDate: null },
    { procedureId: 2, operationDate: null },
    { procedureId: 3, operationDate: '2024-02-29' },
  ]);
});

test('stores undated dental procedures alongside month-only and dated entries', async () => {
  anchor.DentalProcedure = jest.fn();
  remove.DentalProcedureRecord = jest.fn();
  db.queryControlled = jest.fn(async (_, [, procedureTypeId, procedureDate, procedureMonth]) => ({
    rows: [{ procedureTypeId, procedureDate, procedureMonth }],
  }));
  const result = await Mutation._DentalProcedureProfile(null, {
    recordId: 12,
    args: { input: { procedures: [
      { procedureTypeId: 1 },
      { procedureTypeId: 2, procedureDate: null, procedureMonth: null },
      { procedureTypeId: 3, procedureMonth: '2025-01' },
      { procedureTypeId: 4, procedureDate: '2024-02-29' },
    ] } },
  }, { user: { id: 7 }, res: {} });
  expect(result.procedures).toEqual([
    { procedureTypeId: 1, procedureDate: null, procedureMonth: null },
    { procedureTypeId: 2, procedureDate: null, procedureMonth: null },
    { procedureTypeId: 3, procedureDate: null, procedureMonth: '2025-01' },
    { procedureTypeId: 4, procedureDate: '2024-02-29', procedureMonth: null },
  ]);
});

test('retains unchanged photos on a ticket and still requires both on a new record', async () => {
  const photos = { id: 13, upperTeeth: 'upper', lowerTeeth: 'lower' };
  const context = { user: { id: 4 }, res: {} };
  const request = { args: { input: { upperTeeth: null, lowerTeeth: null } }, recordId: 13 };
  db.query.mockResolvedValueOnce({ rows: [photos] }).mockResolvedValueOnce({ rows: [photos] });
  await expect(Mutation._DentalPhotoRecord(null, request, context)).resolves.toMatchObject(photos);
  expect(db.query.mock.calls[1][1]).toEqual([13, null, null]);
  expect(promoteFile).not.toHaveBeenCalled();
  expect(deleteFile).not.toHaveBeenCalled();
  db.query.mockResolvedValueOnce({ rows: [] });
  await expect(Mutation._DentalPhotoRecord(null, request, context)).rejects.toThrow('400:Both upper and lower teeth photos are required.');
});

test('rejects invalid staff ticket statuses before opening a database transaction', async () => {
  await expect(Mutation._StaffUpdateTicket(null, { args: { status: 'Pending' }, recordId: 1, scope: 'Both' }, { user: { id: 3 }, res: {} })).rejects.toThrow("400:Invalid status. Must be 'Approved', 'Revision', or 'Rejected'.");
});

test('stores a valid employee role enum and custom category in its text column', async () => {
  db.getUserIdentity.mockResolvedValue('Employee');
  const client = {
    query: jest.fn().mockResolvedValue({ rows: [{ profileId: 12, role: 'Other', employmentCategoryOther: 'Research officer' }] }),
    release: jest.fn(),
  };
  db.connect.mockResolvedValue(client);

  const result = await Mutation._EmployeeProfile(null, {
    args: { input: { department: 'Science', role: 'Other', position: 'Analyst', employmentCategoryOther: 'Research officer' } },
    recordId: 12,
  }, { user: { id: 4 }, res: {} });

  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('"employmentCategoryOther"'), [12, 'Science', 'Other', 'Analyst', 'Research officer', null, null]);
  expect(result.employmentCategoryOther).toBe('Research officer');
});

test('stores notes and custom appliance details when no catalog appliances are selected', async () => {
  anchor.OralAppliance = jest.fn().mockResolvedValue({ notes: 'ORAL_APPLIANCE_META::{"notes":null,"otherDescription":"Custom guard","otherArch":"Upper"}' });
  remove.OralApplianceRecord = jest.fn();
  const input = { appliances: [], notes: null, otherDescription: 'Custom guard', otherArch: 'Upper' };

  const result = await Mutation._OralApplianceProfile(null, { args: { input }, recordId: 13 }, { user: { id: 4 }, res: {} });

  expect(anchor.OralAppliance).toHaveBeenCalledWith(13, null, { otherDescription: 'Custom guard', otherArch: 'Upper' });
  expect(remove.OralApplianceRecord).toHaveBeenCalledWith(13);
  expect(result).toMatchObject({ id: 13, notes: null, otherDescription: 'Custom guard', otherArch: 'Upper', appliances: [] });
});

test('stores allergy profile notes in the existing allergy record notes field', async () => {
  anchor.Allergy = jest.fn();
  remove.AllergyRecord = jest.fn();
  db.queryControlled = jest.fn().mockResolvedValue({ rows: [{ allergenCatalogId: 8, notes: 'Other: seasonal reactions' }] });
  const result = await Mutation._AllergyProfile(null, {
    args: { input: { notes: 'Other: seasonal reactions', allergies: [{ allergenCatalogId: 8, status: 'Active', severity: 'Mild' }] } },
    recordId: 14,
  }, { user: { id: 4 }, res: {} });

  expect(anchor.Allergy).toHaveBeenCalledWith(14, undefined, undefined);
  expect(db.queryControlled.mock.calls[0][1]).toEqual([14, 8, 'Active', 'Mild', 'Other: seasonal reactions', null]);
  expect(result.allergies[0].notes).toBe('Other: seasonal reactions');
});

test('domain catalog creation deduplicates case and whitespace variants in a batch', async () => {
  normalizeName.mockImplementation(value => String(value).trim().replace(/\s+/g, ' '));
  const existing = { id: 31, domain: 'Medication', name: 'Vitamin C', isValid: true };
  const client = {
    query: jest.fn(async sql => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK' || sql.includes('pg_advisory_xact_lock')) return { rows: [] };
      if (sql.includes('SELECT * FROM "DomainTypeCatalog"')) return { rows: [existing] };
      if (sql.includes('UPDATE "DomainTypeCatalog"')) return { rows: [existing] };
      if (sql.includes('INSERT INTO "DomainTypeCatalog"')) throw new Error('duplicate insert attempted');
      throw new Error(`Unexpected SQL: ${sql}`);
    }),
    release: jest.fn(),
  };
  db.connect.mockResolvedValue(client);
  const result = await Mutation._DomainCatalog(null, {
    domain: 'Medication', names: ['Vitamin C', ' vitamin   c '],
  }, { user: { id: 8 }, res: {} });

  expect(client.query.mock.calls.filter(([sql]) => sql.includes('SELECT * FROM "DomainTypeCatalog"'))).toHaveLength(1);
  expect(client.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO "DomainTypeCatalog"'))).toBe(false);
  expect(result).toEqual([existing]);
  expect(client.release).toHaveBeenCalled();
});

test('allergen catalog returns an existing normalized name instead of inserting a duplicate', async () => {
  normalizeName.mockImplementation(value => String(value).trim().replace(/\s+/g, ' '));
  const existing = { id: 44, allergen: 'Bleach', type: 'Chemical', isValid: true };
  const client = {
    query: jest.fn(async (sql, params) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK' || sql.includes('pg_advisory_xact_lock')) return { rows: [] };
      if (sql.includes('SELECT * FROM "AllergenCatalog"')) return { rows: [existing] };
      if (sql.includes('UPDATE "AllergenCatalog"')) return { rows: [existing] };
      if (sql.includes('INSERT INTO "AllergenCatalog"')) throw new Error('duplicate insert attempted');
      throw new Error(`Unexpected SQL: ${sql}`);
    }),
    release: jest.fn(),
  };
  db.connect.mockResolvedValue(client);

  const result = await Mutation._AllergenCatalogs(null, {
    allergens: [{ allergen: ' bleach  ', type: 'Other' }],
  }, { user: { id: 8 }, res: {} });

  expect(result).toEqual([existing]);
  expect(client.query).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(hashtext($1))', ['allergen:bleach']);
  expect(client.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO "AllergenCatalog"'))).toBe(false);
  expect(client.query).toHaveBeenCalledWith('COMMIT');
  expect(client.release).toHaveBeenCalled();
});

test('allergen catalog deduplicates repeated names within one request before writing', async () => {
  normalizeName.mockImplementation(value => String(value).trim().replace(/\s+/g, ' '));
  const client = {
    query: jest.fn(async sql => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK' || sql.includes('pg_advisory_xact_lock')) return { rows: [] };
      if (sql.includes('SELECT * FROM "AllergenCatalog"')) return { rows: [] };
      if (sql.includes('INSERT INTO "AllergenCatalog"')) return { rows: [{ id: 49, allergen: 'Dust', type: 'Other' }] };
      throw new Error(`Unexpected SQL: ${sql}`);
    }),
    release: jest.fn(),
  };
  db.connect.mockResolvedValue(client);

  const result = await Mutation._AllergenCatalogs(null, {
    allergens: [{ allergen: 'Dust', type: 'Other' }, { allergen: ' dust ', type: 'Food' }],
  }, { user: { id: 8 }, res: {} });

  expect(result).toHaveLength(1);
  expect(client.query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO "AllergenCatalog"'))).toHaveLength(1);
  expect(client.release).toHaveBeenCalled();
});

test.each([['_StudentProfile', 'Student'], ['_EmployeeProfile', 'Employee']])('%s checks the patient identity when staff edit records', async (method, identity) => {
  db.getUserIdentity.mockImplementation(async id => id === 7 ? identity : 'Medical');
  const stored = { programId: '8', year: 'Senior', department: 'Science', role: 'Other', position: 'Analyst', employmentCategoryOther: 'Research officer' };
  const client = { query: jest.fn().mockResolvedValue({ rows: [stored] }), release: jest.fn() };
  db.connect.mockResolvedValue(client);
  await expect(Mutation[method](null, {
    args: { userId: 7, input: identity === 'Student' ? { year: 'Junior' } : { position: 'Supervisor' } }, recordId: 12,
  }, { user: { id: 4, role: 'medical' }, res: {} })).resolves.toMatchObject({ id: 12 });
  expect(db.getUserIdentity).toHaveBeenCalledWith(7);
  if (identity === 'Student') {
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "student_profile"'), [12, '8', 'Junior']);
  }
  if (identity === 'Employee') {
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "employee_profile"'), [12, 'Science', 'Other', 'Supervisor', 'Research officer', null, null]);
  }
});

test('changing employee category clears its obsolete custom description', async () => {
  db.getUserIdentity.mockResolvedValue('Employee');
  const client = { query: jest.fn().mockResolvedValue({ rows: [{ department: 'Science', role: 'Other', position: 'Analyst', employmentCategoryOther: 'Research officer' }] }), release: jest.fn() };
  db.connect.mockResolvedValue(client);
  await Mutation._EmployeeProfile(null, { args: { userId: 7, input: { role: 'Teaching' } }, recordId: 12 }, { user: { id: 4, role: 'medical' }, res: {} });
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "employee_profile"'), [12, 'Science', 'NonStaff', 'Analyst', null, null, null]);
});

test.each([
  ['_DentalHistory', 'DentalHistory', { purpose: null }, { seenByDentist: true, lastVisitDate: '2026-01-01', purpose: null }],
  ['_ObgynHistory', 'ObGynHistory', { notes: 'Updated note' }, { hasDysmenorrhea: true, lastMenstrualPeriod: '2026-01-01', notes: 'Updated note' }],
  ['_Lifestyle', 'Lifestyle', { smoker: false }, { smoker: false, alcoholConsumer: true, vapeUser: false }],
])('%s preserves omitted fields and accepts explicit null/false during staff edits', async (method, table, input, stored) => {
  db.query.mockResolvedValueOnce({ rows: [stored] });
  const result = await Mutation[method](null, { args: { input }, recordId: 12 }, { user: { id: 4, role: 'medical' }, res: {} });
  expect(db.query).toHaveBeenCalledWith(`UPDATE "${table}" SET "${Object.keys(input)[0]}" = $2 WHERE id = $1 RETURNING *;`, [12, Object.values(input)[0]]);
  expect(result).toMatchObject(stored);
});

test.each([
  [{ id: 7, role: 'patient' }, {}, 'Patient', 'Patient'],
  [{ id: 8, role: 'medical' }, { userId: 7 }, 'Staff', 'Medical'],
])('audits the patient account and keeps the ticket ID in details', async (user, args, actorType, changedBy) => {
  db.getUserIdentity.mockResolvedValue('Student');
  const client = { query: jest.fn().mockResolvedValue({ rows: [{}] }), release: jest.fn() };
  db.connect.mockResolvedValue(client);
  await Mutation._StudentProfile(null, { args: { ...args, input: { programId: 2 } }, recordId: 123 }, { user, res: {} });
  expect(db.getUserIdentity).toHaveBeenCalledWith(7);
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({
    client, actorId: user.id, actorType, changedBy, targetId: 7,
  }));
  expect(JSON.parse(db.setSystemAuditLog.mock.lastCall[0].details).ticketId).toBe(123);
});

test.each([
  ['SystemAuditLog_targetId_fkey', 'audit failure'],
  ['VisualAcuityRecord_acuityId_fkey', 'Invalid acuityId: 40'],
])('reports the correct visual acuity failure for %s', async (constraint, message) => {
  anchor.VisualAcuity = jest.fn();
  remove.VisualAcuityRecord = jest.fn();
  const error = Object.assign(new Error('audit failure'), { code: '23503', constraint });
  db.queryControlled = jest.fn().mockResolvedValue({ rows: [{}] });
  if (constraint === 'SystemAuditLog_targetId_fkey') db.setSystemAuditLog.mockRejectedValueOnce(error);
  else db.queryControlled.mockRejectedValueOnce(error);
  const request = { recordId: 123, args: { input: { acuity: { acuityId: 40, left_eye: '0', right_eye: '0' } } } };
  await expect(Mutation._VisualAcuityProfile(null, request, { user: { id: 7 }, res: {} })).rejects.toThrow(message);
});

test('employee catalog IDs take precedence over legacy labels and return catalog readback', async () => {
  db.getUserIdentity.mockResolvedValue('Employee');
  const employee = { departmentId: 41, department: 'Operations', positionId: null, position: null, role: 'Staff' };
  const client = { query: jest.fn().mockResolvedValue({ rows: [employee] }), release: jest.fn() };
  db.connect.mockResolvedValue(client);

  const result = await Mutation._EmployeeProfile(null, {
    recordId: 12,
    args: { input: { departmentId: '41', department: 'Old label', positionId: null, role: 'Non-Teaching' } },
  }, { user: { id: 4 }, res: {} });

  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "employee_profile"'),
    [12, null, 'Staff', null, null, '41', null]);
  expect(result).toMatchObject({ department: 'Operations', departmentId: 41, position: null, profile_type: 'Employee' });
});
