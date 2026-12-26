jest.mock('../../../../config/query.js', () => ({ query: jest.fn(), connect: jest.fn(), setSystemAuditLog: jest.fn(), isUserValidated: jest.fn(), getUserBranch: jest.fn() }));
jest.mock('./helper.js', () => ({ assertActiveUpdateTicket: jest.fn() }));
jest.mock('../../wrapper/mutation.js', () => ({}));
jest.mock('../../../../utils/graphql-helper.js', () => ({ throwGraphQLError: jest.fn(() => { const c = { message: jest.fn(), status: jest.fn(), throw: jest.fn() }; c.message.mockReturnValue(c); c.status.mockReturnValue(c); c.throw.mockImplementation(() => { throw new Error(`${c.status.mock.lastCall[0]}:${c.message.mock.lastCall[0]}`); }); return c; }) }));
jest.mock('../../../../config/sockets', () => ({ emitToRole: jest.fn() }));
jest.mock('../record-validator.js', () => ({ validateUpdateTicket: jest.fn() }));

const db = require('../../../../config/query.js');
const Query = require('./query.js');
const Mutation = require('./mutation.js');
const Wrapper = require('../../wrapper/mutation.js');
const { assertActiveUpdateTicket } = require('./helper.js');
const { validateUpdateTicket } = require('../record-validator.js');
const { emitToRole } = require('../../../../config/sockets');

beforeEach(() => {
  jest.clearAllMocks();
  db.query.mockResolvedValue({ rowCount: 1, rows: [] });
  db.connect.mockResolvedValue({
    query: (sql, params) => params ? db.query(sql, params) : Promise.resolve({}),
    release: jest.fn(),
  });
});

const context = { user: { id: 6 }, res: {} };

test.each(['N/A', 'n / a', 'NA', 'not applicable', 'None', 'none of the above', 'no applicable conditions', 'No medical condition'])('rejects patient-created medical condition %s', async name => {
  Wrapper._DomainCatalog = jest.fn();
  await expect(Mutation.createDomainCatalogs(null, { domain: 'MedicalCondition', names: ['Asthma', name] }, context))
    .rejects.toThrow('Use the N/A option');
  expect(Wrapper._DomainCatalog).not.toHaveBeenCalled();
});

function mockTicketTransaction(active = [], verified = true) {
  db.isUserValidated.mockResolvedValue(verified);
  const client = {
    query: jest.fn(async sql => {
      if (sql.includes('SELECT id, "patientId"')) return { rows: active };
      if (sql.includes('INSERT INTO "patientUpdateLog"')) return { rows: [{ id: 15 }] };
      return { rows: [] };
    }),
    release: jest.fn(),
  };
  db.connect.mockResolvedValue(client);
  return client;
}

test.each([
  ['Medical', 'Dental'], ['Dental', 'Medical'],
])('allows %s beside %s under the patient lock', async (scope, other) => {
  const client = mockTicketTransaction([{ scope: other, status: 'Revision' }]);
  await expect(Mutation.createUpdateTicket(null, { scope }, context)).resolves.toBe(15);
  expect(client.query.mock.calls[1]).toEqual(['SELECT pg_advisory_xact_lock(hashtext($1))', ['patient-update:6']]);
  expect(db.isUserValidated).toHaveBeenCalledWith(6, client);
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  expect(client.release).toHaveBeenCalled();
});

test.each([
  ['Medical', 'Medical'], ['Dental', 'Dental'], ['Medical', 'Both'],
  ['Dental', 'Both'], ['Both', 'Medical'], ['Both', 'Dental'], ['Both', 'Both'],
])('blocks %s when %s is active', async (scope, other) => {
  const client = mockTicketTransaction([{ scope: other, status: 'Pending' }]);
  await expect(Mutation.createUpdateTicket(null, { scope }, context)).rejects.toThrow('already in progress');
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.query.mock.calls.some(([sql]) => sql.includes('INSERT'))).toBe(false);
});

test('requires verification for a partial scope and permits first Both ticket', async () => {
  mockTicketTransaction([], false);
  await expect(Mutation.createUpdateTicket(null, { scope: 'Dental' }, context)).rejects.toThrow('partial scopes');
  await expect(Mutation.createUpdateTicket(null, { scope: 'Both' }, context)).resolves.toBe(15);
});

test('submits complete tickets, selects pending versus revision status, and notifies staff', async () => {
  const context = { user: { id: 6 }, res: {} };
  Query.getUpdateTicket = jest.fn().mockResolvedValue({ id: 30, scope: 'Both', status: 'InProgress' });
  assertActiveUpdateTicket.mockReturnValue(true);
  validateUpdateTicket.mockResolvedValue([]);
  db.getUserBranch.mockResolvedValue('Manila');
  await expect(Mutation.submitUpdateTicket(null, {}, context)).resolves.toBe('Pending');
  expect(db.query).toHaveBeenCalledWith('UPDATE "patientUpdateLog" SET status = $1 WHERE id = $2 AND status = $3', ['Pending', 30, 'InProgress']);
  expect(emitToRole).toHaveBeenCalledWith('Manila::staff', 'updateTicket', expect.objectContaining({ ticketId: 30, patientId: 6, status: 'Pending', scope: 'Both' }));

  Query.getUpdateTicket.mockResolvedValueOnce({ id: 31, scope: 'Dental', status: 'Revision' });
  await expect(Mutation.submitUpdateTicket(null, {}, context)).resolves.toBe('RevisionSubmitted');
  expect(emitToRole).toHaveBeenLastCalledWith('Manila::staff', 'updateTicket', expect.objectContaining({ status: 'RevisionSubmitted', scope: 'Dental' }));
  validateUpdateTicket.mockResolvedValueOnce(['address', 'phone']);
  await expect(Mutation.submitUpdateTicket(null, {}, context)).rejects.toThrow('400:Cannot submit update ticket. Required records are missing or incomplete: address, phone');
});

test('cancels drafts silently and notifies staff only for submitted requests', async () => {
  const context = { user: { id: 6 }, res: {} };
  Query.getUpdateTicket = jest.fn().mockResolvedValue({ id: 40, scope: 'Profile', status: 'InProgress' });
  db.getUserBranch.mockResolvedValue('QuezonCity');
  await expect(Mutation.cancelUpdateTicket(null, {}, context)).resolves.toBe('Cancelled');
  expect(emitToRole).not.toHaveBeenCalled();
  Query.getUpdateTicket.mockResolvedValueOnce({ id: 41, scope: 'Both', status: 'Pending' });
  await expect(Mutation.cancelUpdateTicket(null, {}, context)).resolves.toBe('Cancelled');
  expect(emitToRole).toHaveBeenCalledWith('QuezonCity::staff', 'updateTicket', expect.objectContaining({ ticketId: 41, status: 'Cancelled' }));
});

test.each(['Dental', 'Medical', 'Both'].flatMap(scope => ['Revision', 'RevisionSubmitted'].map(status => [scope, status])))('cancels only the selected %s request in %s and notifies staff', async (scope, status) => {
  Query.getUpdateTicket = jest.fn().mockResolvedValue({ id: 42, scope, status });
  db.isUserValidated.mockResolvedValue(true);
  db.getUserBranch.mockResolvedValue('Manila');

  await expect(Mutation.cancelUpdateTicket(null, { ticketId: '42' }, context)).resolves.toBe('Cancelled');
  expect(Query.getUpdateTicket).toHaveBeenCalledWith(null, { ticketId: '42', requireUnambiguous: true }, context);
  expect(db.query).toHaveBeenCalledWith(expect.stringContaining('AND "patientId" = $4'), ['Cancelled', 42, status, 6]);
  expect(emitToRole).toHaveBeenCalledWith('Manila::staff', 'updateTicket', { ticketId: 42, patientId: 6, scope, status: 'Cancelled' });
});

test.each([
  ['Revision', undefined, true], ['Revision', '42', false], ['RevisionSubmitted', '42', false], ['Approved', '42', true],
])('blocks cancellation of %s with ticket %s and validation %s', async (status, ticketId, validated) => {
  Query.getUpdateTicket = jest.fn().mockResolvedValue({ id: 42, scope: 'Both', status });
  db.isUserValidated.mockResolvedValue(validated);
  await expect(Mutation.cancelUpdateTicket(null, { ticketId }, context)).rejects.toThrow('400:Cannot cancel update ticket in its current status.');
  expect(db.query).not.toHaveBeenCalled();
  expect(emitToRole).not.toHaveBeenCalled();
});

test('does not overwrite or notify staff when a revision was submitted before cancellation', async () => {
  Query.getUpdateTicket = jest.fn().mockResolvedValue({ id: 42, scope: 'Both', status: 'Revision' });
  db.isUserValidated.mockResolvedValue(true);
  db.query.mockResolvedValueOnce({ rowCount: 0 });
  await expect(Mutation.cancelUpdateTicket(null, { ticketId: '42' }, context)).rejects.toThrow('409:The ticket status changed.');
  expect(emitToRole).not.toHaveBeenCalled();
});

test.each([
  ['createStudentProfile', '_StudentProfile', 'Both'],
  ['createEmployeeProfile', '_EmployeeProfile', 'Both'],
  ['createDentalHistory', '_DentalHistory', 'Dental'],
  ['createObgynHistory', '_ObgynHistory', 'Medical'],
  ['createLifestyle', '_Lifestyle', 'Medical'],
  ['createDentalPhotoRecord', '_DentalPhotoRecord', 'Dental'],
  ['createOralApplianceProfile', '_OralApplianceProfile', 'Dental'],
  ['createEmergencyContact', '_EmergencyContact', 'Both'],
  ['createVisualAcuityProfile', '_VisualAcuityProfile', 'Medical'],
  ['createMedicalHistory', '_MedicalHistory', 'Medical'],
  ['createHospitalizationProfile', '_HospitalizationProfile', 'Medical'],
  ['createOperationProfile', '_OperationProfile', 'Medical'],
  ['createImmunizationProfile', '_ImmunizationProfile', 'Medical'],
  ['createDentalProcedureProfile', '_DentalProcedureProfile', 'Dental'],
  ['createAllergyProfile', '_AllergyProfile', 'Medical'],
  ['createMedicationProfile', '_MedicationProfile', 'Medical'],
])('routes %s through its ticket scope and matching mutation wrapper', async (resolver, wrapperKey, scope) => {
  const record = { id: 50, status: 'Pending', scope };
  const args = { input: { example: true } };
  const context = { user: { id: 6 }, res: {} };
  Query.getUpdateTicket = jest.fn().mockResolvedValue(record);
  assertActiveUpdateTicket.mockReturnValue(true);
  const wrapperResult = { ok: true };
  Wrapper[wrapperKey] = jest.fn().mockResolvedValue(wrapperResult);
  const result = await Mutation[resolver](null, args, context);
  expect(assertActiveUpdateTicket).toHaveBeenCalledWith(record, context.res, scope);
  const transactional = ['_MedicalHistory', '_HospitalizationProfile', '_OperationProfile', '_ImmunizationProfile',
    '_DentalProcedureProfile', '_AllergyProfile', '_MedicationProfile'].includes(wrapperKey);
  const expectedContext = transactional ? { ...context, client: expect.any(Object) } : context;
  expect(Wrapper[wrapperKey]).toHaveBeenCalledWith(null, { args, recordId: 50 }, expectedContext);
  expect(result).toBe(wrapperResult);
  if (resolver === 'createStudentProfile') expect(result.status).toBe('Pending');
});

test.each([
  ['createDomainCatalogs', '_DomainCatalog'],
  ['createAllergenCatalogs', '_AllergenCatalogs'],
])('routes catalog resolver %s without creating an update ticket', async (resolver, wrapperKey) => {
  const args = { input: { name: 'sample' } };
  const context = { user: { id: 6 }, res: {} };
  const value = { id: 7 };
  Wrapper[wrapperKey] = jest.fn().mockResolvedValue(value);
  await expect(Mutation[resolver](null, args, context)).resolves.toBe(value);
  expect(Wrapper[wrapperKey]).toHaveBeenCalledWith(null, args, { ...context, patientAudit: true });
  expect(Query.getUpdateTicket).not.toHaveBeenCalled();
});

test('routes oral-appliance catalog through a dental ticket', async () => {
  const record = { id: 60, status: 'InProgress', scope: 'Dental' };
  const args = { input: { name: 'retainer' } };
  const context = { user: { id: 6 }, res: {} };
  Query.getUpdateTicket = jest.fn().mockResolvedValue(record);
  assertActiveUpdateTicket.mockReturnValue(true);
  Wrapper._OralApplianceCatalogs = jest.fn().mockResolvedValue({ id: 8 });
  await expect(Mutation.createOralApplianceCatalogs(null, args, context)).resolves.toEqual({ id: 8 });
  expect(assertActiveUpdateTicket).toHaveBeenCalledWith(record, context.res, 'Dental');
  expect(Wrapper._OralApplianceCatalogs).toHaveBeenCalledWith(null, args, { ...context, patientAudit: true });
});

test.each([null, 'Cancelled', 'Expired', 'Rejected', 'Approved', 'Completed'])('allows an unverified initial form to add an appliance after ticket %s', async status => {
  const record = status ? { id: 3, status } : null;
  const context = { user: { id: 6 }, res: {} };
  Query.getUpdateTicket = jest.fn().mockResolvedValue(record);
  db.isUserValidated.mockResolvedValue(false);
  Wrapper._OralApplianceCatalogs = jest.fn().mockResolvedValue([{ id: 8 }]);
  await expect(Mutation.createOralApplianceCatalogs(null, {}, context)).resolves.toEqual([{ id: 8 }]);
  expect(assertActiveUpdateTicket).not.toHaveBeenCalled();
});

test.each([
  [false, 'Pending'], [false, 'RevisionSubmitted'], [false, 'InProgress'],
  [false, 'Revision'], [true, 'Cancelled'], [true, null],
])('requires dental ticket validation for verified=%s and ticket=%s', async (verified, status) => {
  const record = status ? { id: 3, status, scope: 'Medical' } : null;
  const context = { user: { id: 6 }, res: {} };
  Query.getUpdateTicket = jest.fn().mockResolvedValue(record);
  db.isUserValidated.mockResolvedValue(verified);
  assertActiveUpdateTicket.mockImplementationOnce(() => { throw new Error('ticket rejected'); });
  Wrapper._OralApplianceCatalogs = jest.fn();
  await expect(Mutation.createOralApplianceCatalogs(null, {}, context)).rejects.toThrow('ticket rejected');
  expect(assertActiveUpdateTicket).toHaveBeenCalledWith(record, context.res, 'Dental');
  expect(Wrapper._OralApplianceCatalogs).not.toHaveBeenCalled();
});

test('does not open another Both ticket while a revision awaits staff review', async () => {
  const client = mockTicketTransaction([{ scope: 'Medical', status: 'RevisionSubmitted' }]);
  await expect(Mutation.createUpdateTicket(null, { scope: 'Both' }, context)).rejects.toThrow('already in progress');
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
});

test('reports a missing ticket when cancelling instead of throwing a TypeError', async () => {
  Query.getUpdateTicket = jest.fn().mockResolvedValue(null);
  await expect(Mutation.cancelUpdateTicket(null, { ticketId: '42' }, context)).rejects.toThrow('Cannot cancel update ticket');
  expect(db.query).not.toHaveBeenCalled();
});
