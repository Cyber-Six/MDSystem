import { createInitialMedicalRecord, createInitialEmployeeRecord, mapRevisionDataToFormData } from './emr-service';
import { sendGraphQLRequest } from '../utils/graphql-client';
import { axiosRequest } from '../packages-core-adapter';

jest.mock('../utils/graphql-client', () => ({ sendGraphQLRequest: jest.fn() }));
jest.mock('../packages-core-adapter', () => ({ axiosRequest: { post: jest.fn(), delete: jest.fn() } }));

beforeEach(() => {
  jest.resetAllMocks();
  for (const method of ['log', 'warn', 'error']) jest.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const form = () => ({
  personalInfo: { studentNumber: '700001', firstName: 'Synthetic', surname: 'Fixture', gender: 'Male' },
  medicalHistory: { self: { 3: true }, family: { 4: true }, familyWhoHasIt: { 4: 'Mother' } },
  medicalBackground: { immunizations: { 8: true }, immunizationDates: { 8: '2025-01-02' }, immunizationDoses: { 8: 2 }, medicationNotes: 'Keep medication notes' },
  dentalHistory: {},
});

it.each([createInitialMedicalRecord, createInitialEmployeeRecord])('submits and restores an entered vaccine dose number', async submit => {
  sendGraphQLRequest.mockImplementation(async document => {
    if (document.includes('GetCurrentUpdateTicket')) return { getUpdateTicket: { id: '12', status: 'InProgress' } };
    if (document.includes('FetchAllCatalogs')) return { immunizationCatalog: [{ id: '8' }] };
    return {};
  });

  await expect(submit(form())).resolves.toMatchObject({ success: true });
  const [, { immuInput }] = sendGraphQLRequest.mock.calls.find(([document]) => document.includes('BatchCreateInitialRecords'));
  expect(immuInput.immunizations).toEqual([{ vaccineTypeId: '8', immunizationDate: '2025-01-02', doseNumber: 2 }]);
  expect(mapRevisionDataToFormData({}, { immunizationProfile: immuInput }).medicalBackground.immunizationDoses).toEqual({ 8: 2 });
});

it.each([createInitialMedicalRecord, createInitialEmployeeRecord])('submits and restores hospitalization reasons with optional dates', async submit => {
  sendGraphQLRequest.mockImplementation(async document => {
    if (document.includes('GetCurrentUpdateTicket')) return { getUpdateTicket: { id: '12', status: 'InProgress' } };
    return {};
  });
  const fixture = form();
  Object.assign(fixture.medicalBackground, {
    hasHospitalization: 'Yes',
    hospitalizationConditions: { 21: true, 22: true, 23: true },
    hospitalizationDates: {
      22: { dischargeDate: '2026-01-06' },
      23: { admissionDate: '2025-08-01', dischargeDate: '2025-08-03' },
    },
    hospitalizationNotes: 'Preserved from a saved draft',
  });
  await expect(submit(fixture)).resolves.toMatchObject({ success: true });
  const [, { hospInput }] = sendGraphQLRequest.mock.calls.find(([document]) => document.includes('BatchCreateInitialRecords'));
  expect(hospInput.hospitalizations).toMatchObject([
    { conditionId: '21', admissionDate: null, dischargeDate: null },
    { conditionId: '22', admissionDate: null, dischargeDate: '2026-01-06' },
    { conditionId: '23', admissionDate: '2025-08-01', dischargeDate: '2025-08-03' },
  ]);
  expect(mapRevisionDataToFormData({}, { hospitalizationProfile: hospInput }).medicalBackground).toMatchObject({
    hospitalizationConditions: { 21: true, 22: true, 23: true },
    hospitalizationDates: {
      21: { admissionDate: '', dischargeDate: '' },
      22: { admissionDate: '', dischargeDate: '2026-01-06' },
      23: { admissionDate: '2025-08-01', dischargeDate: '2025-08-03' },
    },
    hospitalizationNotes: 'Preserved from a saved draft',
  });
});

it.each([createInitialMedicalRecord, createInitialEmployeeRecord])('stops before tickets, media, or EMR writes when personal setup fails', async submit => {
  const failure = new Error('Failed to create initial personal record. Please try again later.');
  sendGraphQLRequest.mockRejectedValueOnce(failure);
  await expect(submit(form())).rejects.toBe(failure);
  expect(sendGraphQLRequest).toHaveBeenCalledTimes(1);
  expect(sendGraphQLRequest).toHaveBeenCalledWith(expect.stringContaining('createInitialPersonalRecord'),
    expect.any(Object), { endpoint: '/profile/patient' });
  expect(axiosRequest.post).not.toHaveBeenCalled();
});

it.each([createInitialMedicalRecord, createInitialEmployeeRecord])('submits and restores selected procedures with optional dates', async submit => {
  sendGraphQLRequest.mockImplementation(async document =>
    document.includes('GetCurrentUpdateTicket') ? { getUpdateTicket: { id: '12', status: 'InProgress' } } : {});
  const fixture = form();
  Object.assign(fixture.medicalBackground, {
    hasOperation: 'Yes', operationConditions: { 21: true, 22: true }, operationDates: { 22: '2025-08-01' },
    smoker: 'yes', smokerSticksPerDay: '', smokerYears: 0,
  });
  fixture.dentalHistory = {
    selectedDentalProcedures: { 31: true, 32: true, 33: true },
    procedureDates: { 32: { month: '2025-08' }, 33: { month: '2025-09', day: '02' } },
  };
  const catalogs = {
    operationCatalog: [{ id: '21' }, { id: '22' }],
    dentalProcedureCatalog: [{ id: '31' }, { id: '32' }, { id: '33' }],
  };
  await expect(submit(fixture, { catalogs })).resolves.toMatchObject({ success: true });
  const [, { opInput, dentalProcInput, lifeInput }] = sendGraphQLRequest.mock.calls.find(([query]) => query.includes('BatchCreateInitialRecords'));
  expect(lifeInput).toMatchObject({ numberOfCigarettesPerDay: null, yearsSmoked: 0 });
  expect(opInput.operations).toMatchObject([
    { procedureId: '21', operationDate: null },
    { procedureId: '22', operationDate: '2025-08-01' },
  ]);
  expect(dentalProcInput.procedures).toEqual([
    { procedureTypeId: '31', procedureDate: null, procedureMonth: null },
    { procedureTypeId: '32', procedureDate: null, procedureMonth: '2025-08' },
    { procedureTypeId: '33', procedureDate: '2025-09-02', procedureMonth: null },
  ]);
  const restored = mapRevisionDataToFormData({}, { operationProfile: opInput, dentalProcedureProfile: dentalProcInput });
  expect(restored.medicalBackground).toMatchObject({ operationConditions: { 21: true, 22: true }, operationDates: { 21: '', 22: '2025-08-01' } });
  expect(restored.dentalHistory).toMatchObject({
    selectedDentalProcedures: { 31: true, 32: true, 33: true },
    procedureDates: { 31: { month: '', day: '' }, 32: { month: '2025-08', day: '' }, 33: { month: '2025-09', day: '02' } },
  });
});

it.each([createInitialMedicalRecord, createInitialEmployeeRecord])('surfaces the configured limit, cleans up a staged photo, and submits once on retry', async submit => {
  const message = 'Choose a file of 7 MB or smaller.';
  const failure = Object.assign(new Error('Request failed with status code 413'), {
    response: { status: 413, data: { error: 'FILE_TOO_LARGE', message } },
  });
  const fixture = form();
  fixture.dentalHistory = {
    upperTeethPhoto: { file: new File(['fixture'], 'synthetic-upper.png', { type: 'image/png' }) },
    lowerTeethPhoto: { file: new File(['fixture'], 'synthetic-lower.png', { type: 'image/png' }) },
  };
  axiosRequest.post.mockResolvedValueOnce({ data: { fileId: 'first-upper' } }).mockRejectedValueOnce(failure);
  await expect(submit(fixture)).rejects.toMatchObject({ message, cause: failure });
  expect(sendGraphQLRequest).not.toHaveBeenCalled();
  expect(axiosRequest.delete).toHaveBeenCalledWith('/media/unstage/first-upper');

  axiosRequest.post.mockResolvedValueOnce({ data: { fileId: 'retry-upper' } })
    .mockResolvedValueOnce({ data: { fileId: 'retry-lower' } });
  sendGraphQLRequest.mockImplementation(async document => {
    if (document.includes('mutation CreateUpdateTicket')) return { createUpdateTicket: '12' };
    if (document.includes('mutation SubmitUpdateTicket')) return { submitUpdateTicket: 'Pending' };
    return {};
  });
  await expect(submit(fixture)).resolves.toMatchObject({ success: true, data: { ticketId: '12', submitStatus: 'Pending' } });
  expect(sendGraphQLRequest.mock.calls.filter(([document]) => document.includes('mutation SubmitUpdateTicket'))).toHaveLength(1);
});

it.each([
  ['student initial', createInitialMedicalRecord, false],
  ['employee initial', createInitialEmployeeRecord, false],
  ['student revision', createInitialMedicalRecord, true],
  ['employee revision', createInitialEmployeeRecord, true],
])('ignores retired OB-GYN values from a legacy draft during %s submission', async (_, submit, isRevision) => {
  sendGraphQLRequest.mockImplementation(async document => {
    if (document.includes('GetCurrentUpdateTicket')) return { getUpdateTicket: { id: '12', status: isRevision ? 'Revision' : 'InProgress' } };
    return {};
  });
  const fixture = form();
  fixture.personalInfo.gender = 'Female';
  fixture.obgyne = { lastMenstrualPeriod: '2026-11-12', menstruationDuration: '5', dysmenorrhea: 'Yes', menarcheYearAge: '12', padsPerDay: '3' };
  await expect(submit(fixture, { isRevision })).resolves.toMatchObject({ success: true });
  const [, variables] = sendGraphQLRequest.mock.calls.find(([document]) => document.includes('BatchCreateInitialRecords'));
  expect(variables.obgynInput).toEqual({ lastMenstrualPeriod: '2026-11-12', hasDysmenorrhea: true, notes: 'Duration: 5 days' });
});

it('round-trips contacts-only grades and omits an unchecked eyeglasses grade', async () => {
  sendGraphQLRequest.mockImplementation(async document => {
    if (document.includes('GetCurrentUpdateTicket')) return { getUpdateTicket: { id: '12', status: 'InProgress' } };
    if (document.includes('FetchAllCatalogs')) return {
      visualAcuityCatalog: [{ id: '1', code: 'GLASSES' }, { id: '2', code: 'CONTACTS' }],
    };
    return {};
  });
  const fixture = form();
  Object.assign(fixture.medicalBackground, {
    eyeglasses: false, contactLenses: true,
    gradeOSEyeglasses: 'invalid hidden grade', gradeOSContactLenses: '20/40', gradeODContactLenses: 0,
  });

  await expect(createInitialMedicalRecord(fixture)).resolves.toMatchObject({ success: true });
  const [, { vaInput }] = sendGraphQLRequest.mock.calls.find(([document]) => document.includes('BatchCreateInitialRecords'));
  expect(vaInput.acuity).toMatchObject({ acuityId: '2', left_eye: '20/40', right_eye: '0' });
  expect(JSON.parse(vaInput.acuity.notes.slice('VA_META::'.length))).toMatchObject({
    eyeglasses: false, contactLenses: true,
    grades: { eyeglasses: { os: '', od: '' }, contactLenses: { os: '20/40', od: '0' } },
  });
  const { medicalBackground } = mapRevisionDataToFormData({}, { visualAcuity: vaInput });
  expect(medicalBackground).toMatchObject({
    eyeglasses: false, contactLenses: true,
    gradeOSEyeglasses: '', gradeODEyeglasses: '', gradeOSContactLenses: '20/40', gradeODContactLenses: '0',
  });
});

it('sends child records without retired notes, then submits last and cleans up after batch failure', async () => {
  const failure = new Error('synthetic batch failure');
  sendGraphQLRequest.mockImplementation(async (document, variables) => {
    if (document.includes('BatchCreateInitialRecords')) {
      expect(variables.medHistInput).toEqual({ noSelfConditions: false, noFamilyConditions: false, conditions: [
        { conditionId: '3', diagnosedDate: null, relationship: null, description: null },
        { conditionId: '4', diagnosedDate: null, relationship: 'Mother', description: null },
      ] });
      expect(variables.immuInput).toEqual({ immunizations: [{ vaccineTypeId: '8', immunizationDate: '2025-01-02', doseNumber: 2 }] });
      expect(document).not.toContain('submitUpdateTicket');
      throw failure;
    }
    if (document.includes('FetchAllCatalogs')) return { immunizationCatalog: [{ id: '8' }] };
    if (document.includes('GetCurrentUpdateTicket')) return { getUpdateTicket: { id: '12', status: 'InProgress' } };
    return {};
  });
  await expect(createInitialMedicalRecord(form())).rejects.toBe(failure);
  const operations = sendGraphQLRequest.mock.calls.map(([document]) => document);
  expect(operations[0]).toContain('createInitialPersonalRecord');
  expect(operations.some(document => /mutation SubmitUpdateTicket/.test(document))).toBe(false);
  expect(operations.at(-2)).toContain('cancelUpdateTicket');
  expect(operations.at(-1)).toContain('cancelPersonalRecordLog');
});

it.each([createInitialMedicalRecord, createInitialEmployeeRecord])('submits an initial record only after all section mutations succeed', async submit => {
  sendGraphQLRequest.mockImplementation(async document => {
    if (document.includes('GetCurrentUpdateTicket')) return { getUpdateTicket: { id: '12', status: 'Revision' } };
    if (document.includes('BatchCreateInitialRecords')) {
      expect(document).not.toContain('submitUpdateTicket');
      return {};
    }
    if (document.includes('mutation SubmitUpdateTicket')) return { submitUpdateTicket: 'RevisionSubmitted' };
    return {};
  });
  await expect(submit(form(), { isRevision: true })).resolves.toMatchObject({ success: true, data: { submitStatus: 'RevisionSubmitted' } });
  const operations = sendGraphQLRequest.mock.calls.map(([document]) => document);
  expect(operations.at(-2)).toContain('BatchCreateInitialRecords');
  expect(operations.at(-1)).toContain('mutation SubmitUpdateTicket');
});

it.each([createInitialMedicalRecord, createInitialEmployeeRecord])('leaves an initial revision open when a section write fails', async submit => {
  sendGraphQLRequest.mockImplementation(async document => {
    if (document.includes('GetCurrentUpdateTicket')) return { getUpdateTicket: { id: '12', status: 'Revision' } };
    if (document.includes('BatchCreateInitialRecords')) throw new Error('Synthetic section failure');
    return {};
  });
  await expect(submit(form(), { isRevision: true })).rejects.toThrow('Synthetic section failure');
  const operations = sendGraphQLRequest.mock.calls.map(([document]) => document);
  expect(operations.some(document => /mutation SubmitUpdateTicket|cancelUpdateTicket|cancelPersonalRecordLog/.test(document))).toBe(false);
});
