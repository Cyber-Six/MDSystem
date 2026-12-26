import { axiosRequest } from '../../../../packages-core-adapter';
import { createDentalProcedureProfile, createHospitalizationProfile, createImmunizationProfile, createLifestyle, createMedicationProfile, createOperationProfile, createOralApplianceProfile, createVisualAcuityProfile, fetchUpdateRecordPrefill, getUpdateTicketStatus, mapRevisionDataToFormData, submitDentalUpdate, submitUpdateRecord } from '../update-record-service';
import { changeUpdateVisionField, getUpdateVisionFields, updateVisionGradesValid } from '../update-vision';

test.each(['StudentProfile', 'EmployeeProfile'])('preserves both sets of visual acuity grades for %s', async (__typename) => {
  const catalog = [{ id: '4', code: 'CONTACTS' }, { id: '9', code: 'GLASSES' }];
  const metadata = {
    version: 2, eyeglasses: true, contactLenses: true,
    grades: { eyeglasses: { os: '-1.75', od: '300' }, contactLenses: { os: '20/40', od: '0' } },
  };
  const form = await mapRevisionDataToFormData({
    emrProfile: { __typename },
    visualAcuityCatalog: catalog,
    visualAcuityProfile: { acuity: { acuityId: '4', left_eye: '20/40', right_eye: '0', notes: 'VA_META::' + JSON.stringify(metadata) } },
  });
  expect(getUpdateVisionFields(form)).toMatchObject({
    gradeOSEyeglasses: '-1.75', gradeODEyeglasses: '300', gradeOSContactLenses: '20/40', gradeODContactLenses: '0',
  });
  const contactsOnly = changeUpdateVisionField(form, 'eyeglasses', false);
  expect(getUpdateVisionFields(contactsOnly).gradeODContactLenses).toBe('0');
  const edited = changeUpdateVisionField(contactsOnly, 'gradeOSContactLenses', '20/30');
  const both = changeUpdateVisionField(edited, 'eyeglasses', true);
  expect(updateVisionGradesValid(changeUpdateVisionField(both, 'gradeODContactLenses', '20/15660'))).toBe(false);
  const request = jest.fn().mockResolvedValue({ createVisualAcuityProfile: {} });
  await createVisualAcuityProfile({ ...both, visualAcuityNotes: 'Patient note' }, request);
  const { input } = request.mock.calls[0][1];
  expect(input.acuity).toMatchObject({ acuityId: '9', left_eye: '-1.75', right_eye: '300' });
  const reloaded = await mapRevisionDataToFormData({ visualAcuityCatalog: catalog, visualAcuityProfile: input });
  expect(getUpdateVisionFields(reloaded)).toEqual(getUpdateVisionFields(both));
  expect(reloaded.visualAcuityNotes).toBe('Patient note');
});

test('keeps structured visual acuity metadata out of editable notes', async () => {
  const metadata = 'VA_META::{"version":2,"eyeglasses":true}';
  const record = { visualAcuityProfile: { acuity: { left_eye: '150', right_eye: '300', notes: metadata } } };
  const result = await mapRevisionDataToFormData(record);
  expect(result.visualAcuityNotes).toBe('');
  expect(result.leftEye).toBe('150');
  expect(result.rightEye).toBe('300');
  const withNotes = await mapRevisionDataToFormData({ visualAcuityProfile: { notes: 'Patient note', acuity: { left_eye: '150', right_eye: '300', notes: metadata } } });
  expect(withNotes.visualAcuityNotes).toBe('Patient note');
  const plain = await mapRevisionDataToFormData({ visualAcuityProfile: { acuity: { left_eye: '150', right_eye: '300', notes: 'Eye strain' } } });
  expect(plain.visualAcuityNotes).toBe('Eye strain');
});

test('omits medication notes when the patient reports no medications', async () => {
  const request = jest.fn().mockResolvedValue({ createMedicationProfile: {} });
  await createMedicationProfile({ hasMedications: 'no', medicationNotes: 'notes entered earlier' }, request);
  expect(request.mock.calls[0][1].input).toEqual({ medications: [], notes: null });
});

test('keeps medication notes when at least one medication is selected', async () => {
  const request = jest.fn().mockResolvedValue({ createMedicationProfile: {} });
  await createMedicationProfile({ hasMedications: 'yes', selectedMedications: { 12: true }, medicationNotes: 'Take with food' }, request);
  expect(request.mock.calls[0][1].input).toMatchObject({ medications: [{ medicineId: 12 }], notes: 'Take with food' });
});
import fs from 'fs';
import path from 'path';

const { buildSchema, parse, validate } = require('../../../../../../Backend/node_modules/graphql');
const emrSchema = buildSchema(fs.readFileSync(path.resolve(__dirname, '../../../../../../Backend/routes/emr/schema.graphql'), 'utf8'));

test('reloads missing visual acuity options before creating an update ticket', async () => {
  axiosRequest.mockReset().mockImplementation(async ({ data }) => {
    if (data.query.includes('UpdateVisualAcuityCatalog')) return { data: { data: { visualAcuityCatalog: [{ id: '9', code: 'GLASSES', name: 'With Eye Glasses', isValid: true }] } } };
    if (data.query.includes('GetUpdateTicketStatus')) return { data: { data: { getUpdateTicket: null } } };
    if (data.query.includes('CreateUpdateTicket')) return { data: { data: { createUpdateTicket: '42' } } };
    if (data.query.includes('SaveRecordUpdate')) return { data: { data: {} } };
    if (data.query.includes('SubmitUpdateTicket')) return { data: { data: { submitUpdateTicket: 'Pending' } } };
    throw new Error('Unexpected request');
  });
  await submitUpdateRecord({ vision: { eyeglasses: true, contactLenses: false, grades: { eyeglasses: { os: '150', od: '300' } } } }, 'medical', { skipPersonalUpdate: true });
  expect(axiosRequest.mock.calls[0][0].data.query).toContain('UpdateVisualAcuityCatalog');
  const batch = axiosRequest.mock.calls.find(([request]) => request.data.query.includes('SaveRecordUpdate'))[0].data;
  expect(Object.values(batch.variables)).toEqual(expect.arrayContaining([expect.objectContaining({ acuity: expect.objectContaining({ acuityId: '9', left_eye: '150', right_eye: '300' }) })]));
});

it('sends medical update profiles in one serial GraphQL request before final submission', async () => {
  axiosRequest.mockReset().mockImplementation(async config => {
    const query = config.data.query;
    if (query.includes('GetUpdateTicketStatus')) return { data: { data: { getUpdateTicket: null } } };
    if (query.includes('CreateUpdateTicket')) return { data: { data: { createUpdateTicket: '42' } } };
    if (query.includes('SaveRecordUpdate')) return { data: { data: {} } };
    if (query.includes('SubmitUpdateTicket')) return { data: { data: { submitUpdateTicket: 'Pending' } } };
    throw new Error('Unexpected request');
  });
  const result = await submitUpdateRecord({ sex: 'Male' }, 'medical', { skipPersonalUpdate: true });
  const queries = axiosRequest.mock.calls.map(([config]) => config.data.query);
  expect(queries).toHaveLength(4);
  expect(validate(emrSchema, parse(queries[2]))).toEqual([]);
  expect(queries[2]).toContain('createMedicalHistory');
  expect(queries[2]).toContain('createMedicationProfile');
  expect(queries[3]).toContain('submitUpdateTicket');
  expect(result.finalStatus).toBe('Pending');
});

it('does not submit the ticket when a profile in the update batch fails', async () => {
  axiosRequest.mockReset().mockImplementation(async config => {
    const query = config.data.query;
    if (query.includes('GetUpdateTicketStatus')) return { data: { data: { getUpdateTicket: { id: '42', status: 'Revision', scope: 'Medical' } } } };
    if (query.includes('SaveRecordUpdate')) return { data: { data: { createMedicalHistory: null }, errors: [{ message: 'Synthetic failure' }] } };
    throw new Error('Unexpected request');
  });
  await expect(submitUpdateRecord({ sex: 'Male' }, 'medical', { skipPersonalUpdate: true, revisionTicketId: '42' })).rejects.toThrow('Stored records could not be loaded');
  expect(axiosRequest.mock.calls.some(([config]) => config.data.query.includes('SubmitUpdateTicket'))).toBe(false);
});

it.each([
  ['dental', 'Student', 'Female', false],
  ['both', 'Employee', 'Female', false],
  ['both', 'Student', 'Female', true],
])('batches %s for %s including revision=%s', async (scope, profileType, sex, revision) => {
  const expectedScope = scope === 'both' ? 'Both' : 'Dental';
  axiosRequest.mockReset().mockImplementation(async config => {
    const query = config.data.query;
    if (query.includes('GetUpdateTicketStatus')) return { data: { data: { getUpdateTicket: revision ? { id: '42', status: 'Revision', scope: expectedScope } : null } } };
    if (query.includes('CreateUpdateTicket')) return { data: { data: { createUpdateTicket: '42' } } };
    if (query.includes('SaveRecordUpdate')) return { data: { data: {} } };
    if (query.includes('SubmitUpdateTicket')) return { data: { data: { submitUpdateTicket: revision ? 'RevisionSubmitted' : 'Pending' } } };
    throw new Error('Unexpected request');
  });
  const result = await submitUpdateRecord({ profileType, sex }, scope, { skipPersonalUpdate: true, revisionTicketId: revision ? '42' : null });
  const queries = axiosRequest.mock.calls.map(([config]) => config.data.query);
  const batch = queries.find(query => query.includes('SaveRecordUpdate'));
  expect(queries).toHaveLength(revision ? 3 : 4);
  expect(validate(emrSchema, parse(batch))).toEqual([]);
  expect(batch).toContain('createDentalPhotoRecord');
  expect(batch.includes('createMedicalHistory')).toBe(scope === 'both');
  expect(batch.includes('createObgynHistory')).toBe(scope === 'both');
  expect(result.finalStatus).toBe(revision ? 'RevisionSubmitted' : 'Pending');
});

it('fails closed when the active ticket status read has GraphQL errors', async () => {
  axiosRequest.mockResolvedValue({ data: { data: { getUpdateTicket: null }, errors: [{ message: 'Synthetic failure' }] } });
  await expect(getUpdateTicketStatus({ strict: true })).rejects.toThrow('Stored records could not be loaded');
});

it('checks all active update tickets with one status query', async () => {
  axiosRequest.mockClear().mockResolvedValue({ data: { data: { getActiveUpdateTickets: [{ id: '42', status: 'Pending', scope: 'Medical' }] } } });

  await expect(getUpdateTicketStatus({ strict: true, all: true })).resolves.toEqual([
    { id: '42', status: 'Pending', scope: 'Medical' },
  ]);
  const query = axiosRequest.mock.calls[0][0].data.query;
  expect(query).toContain('getActiveUpdateTickets');
  expect(query).not.toContain('getUpdateTicket');
});

it.each(['medical', 'dental', 'both'])('loads approved records for %s updates', async scope => {
  axiosRequest.mockReset().mockResolvedValue({ data: { data: {
    emrProfile: { __typename: 'StudentProfile', programId: '4', program: 'Synthetic program', year: 'Junior' },
    emergencyContact: { firstContact: { contactName: 'Synthetic contact', contactNumber: '09170000000' } },
  } } });
  const form = await fetchUpdateRecordPrefill(scope);
  const query = axiosRequest.mock.calls[0][0].data.query;
  expect(validate(emrSchema, parse(query))).toEqual([]);
  expect(query).toContain('getProfile(approved: true)');
  expect(query).toContain('getEmergencyContact(approved: true)');
  expect(query.includes('getMedicalHistory(approved: true)')).toBe(scope !== 'dental');
  expect(query.includes('getDentalHistory(approved: true)')).toBe(scope !== 'medical');
  expect(form).toMatchObject({ profileType: 'Student', programId: '4', schoolYear: 'Junior', emergencyContact1Name: 'Synthetic contact' });
});

it('rejects partial GraphQL responses when loading approved records', async () => {
  axiosRequest.mockResolvedValue({ data: { data: { emrProfile: null }, errors: [{ message: 'Synthetic failure' }] } });
  await expect(fetchUpdateRecordPrefill('both')).rejects.toThrow('Stored records could not be loaded');
});

it('does not log approved patient records or contact details', async () => {
  const spies = ['log', 'warn', 'error'].map(method => jest.spyOn(console, method).mockImplementation(() => {}));
  axiosRequest.mockResolvedValue({ data: { data: { emrProfile: { __typename: 'EmployeeProfile', department: 'Sensitive synthetic department' }, emergencyContact: { firstContact: { contactName: 'Private synthetic contact' } } } } });
  try {
    await fetchUpdateRecordPrefill('medical');
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  } finally {
    spies.forEach(spy => spy.mockRestore());
  }
});

jest.mock('../../../../packages-core-adapter', () => ({
  axiosRequest: Object.assign(jest.fn(), { post: jest.fn(), delete: jest.fn() }),
}));

it('preserves zero smoking years through Record Update prefill and submission', async () => {
  const form = await mapRevisionDataToFormData({
    lifestyle: { smoker: true, numberOfCigarettesPerDay: null, yearsSmoked: 0 },
  });
  const request = jest.fn().mockResolvedValue({});
  await createLifestyle(form, request);
  expect(request.mock.lastCall[1].input).toMatchObject({ numberOfCigarettesPerDay: null, yearsSmoked: 0 });
});

it('submits cleared and existing procedure dates without discarding selections', async () => {
  const form = await mapRevisionDataToFormData({
    operationProfile: { operations: [{ procedureId: '1', operationDate: '2025-01-02' }, { procedureId: '2', operationDate: null }] },
    dentalProcedureProfile: { procedures: [
      { procedureTypeId: '3', procedureDate: '2025-02-08' },
      { procedureTypeId: '4', procedureMonth: '2025-03' },
      { procedureTypeId: '5', procedureDate: '2025-04-02' },
      { procedureTypeId: '6', procedureDate: null, procedureMonth: null },
    ] },
  });
  form.operationDates[1] = '';
  form.dentalProcedures[0].dateInput = { month: '', day: '' };
  const request = jest.fn().mockResolvedValue({});
  await createOperationProfile(form, request);
  await createDentalProcedureProfile(form, request);
  expect(request.mock.calls[0][1].input.operations).toEqual([
    { procedureId: 1, operationDate: null },
    { procedureId: 2, operationDate: null },
  ]);
  expect(request.mock.calls[1][1].input.procedures).toEqual([
    { procedureTypeId: '3', procedureDate: null, procedureMonth: null },
    { procedureTypeId: '4', procedureDate: null, procedureMonth: '2025-03' },
    { procedureTypeId: '5', procedureDate: '2025-04-02', procedureMonth: null },
    { procedureTypeId: '6', procedureDate: null, procedureMonth: null },
  ]);
});

it('loads stored clinical details and stages copies of approved dental photos on submission', async () => {
  const createObjectURL = URL.createObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:synthetic-preview');
  axiosRequest.mockImplementation(async config => {
    if (config.method === 'GET') return { data: new Blob(['synthetic photo'], { type: 'image/png' }) };
    return { data: { data: {} } };
  });
  axiosRequest.post.mockResolvedValueOnce({ data: { fileId: 'new-upper' } }).mockResolvedValueOnce({ data: { fileId: 'new-lower' } });
  try {
    const form = await mapRevisionDataToFormData({
      medicalHistory: { conditions: [{ conditionId: '3', relationship: null }, { conditionId: '4', relationship: 'Mother' }] },
      hospitalizationProfile: { hospitalizations: [{ conditionId: '5', admissionDate: '2026-01-02', dischargeDate: '2026-01-03' }] },
      dentalHistory: { seenByDentist: false, lastVisitDate: '2026-02-01', lastDentalCleaning: '7-12' },
      dentalPhotoRecord: { upperTeeth: 'approved-upper', lowerTeeth: 'approved-lower' },
      oralApplianceProfile: { appliances: [{ tagId: '6', status: 'Active', arch: 'Upper' }] },
    }, { stageExistingPhotos: true });
    expect(form).toMatchObject({
      selfConditions: { 3: true }, familyConditions: { 4: { checked: true, relationship: 'Mother' } },
      hospitalizationDates: { 5: { admissionDate: '2026-01-02', dischargeDate: '2026-01-03' } },
      seenByDentist: false, lastVisitDate: '2026-02', hasOralAppliances: true,
    });
    expect(form.upperTeethPhoto.file).toBeInstanceOf(File);
    expect(form.upperTeethPhoto).not.toHaveProperty('id');
    await submitDentalUpdate(form);
    const photoWrite = axiosRequest.mock.calls.find(([config]) => config.data?.query.includes('mutation CreateDentalPhotoRecord'));
    expect(photoWrite[0].data.variables.input).toEqual({ upperTeeth: 'new-upper', lowerTeeth: 'new-lower' });
  } finally {
    URL.createObjectURL = createObjectURL;
  }
});

it.each(['Follow up in June\nBring vaccine card', null])('round-trips vaccine details without retired profile notes (%s)', async notes => {
  const immunizations = [{ vaccineTypeId: 8, doseNumber: 2, immunizationDate: '2025-01-02' }];
  const form = await mapRevisionDataToFormData({ immunizationProfile: { immunizations, notes } });
  expect(form).not.toHaveProperty('immunizationNotes');
  axiosRequest.mockResolvedValue({ data: { data: { createImmunizationProfile: { id: 12 } } } });
  await createImmunizationProfile(form);
  expect(axiosRequest.mock.lastCall[0].data.variables.input).toEqual({ immunizations });
});

it('restores saved negative dental answers during revision', async () => {
  const form = await mapRevisionDataToFormData({
    dentalProcedureProfile: { procedures: [] },
    oralApplianceProfile: { appliances: [] },
  });
  expect(form).toMatchObject({ hasDentalProcedures: false, hasOralAppliances: false });
});

it.each(['Student', 'Employee'])('restages saved photo IDs on every %s revision attempt', async profileType => {
  let saveAttempts = 0;
  axiosRequest.mockReset().mockImplementation(async config => {
    if (config.method === 'GET') return { data: new Blob(['synthetic photo'], { type: 'image/png' }) };
    const query = config.data.query;
    if (query.includes('GetUpdateTicketStatus')) return { data: { data: { getUpdateTicket: { id: '42', status: 'Revision', scope: 'Dental' } } } };
    if (query.includes('SaveRecordUpdate')) {
      saveAttempts += 1;
      if (saveAttempts === 1) return { data: { data: { createDentalPhotoRecord: null }, errors: [{ message: 'FILE_NOT_FOUND' }] } };
      return { data: { data: {} } };
    }
    if (query.includes('SubmitUpdateTicket')) return { data: { data: { submitUpdateTicket: 'RevisionSubmitted' } } };
    throw new Error('Unexpected request');
  });
  axiosRequest.post.mockReset()
    .mockResolvedValueOnce({ data: { fileId: 'staged-upper-1' } })
    .mockResolvedValueOnce({ data: { fileId: 'staged-lower-1' } })
    .mockResolvedValueOnce({ data: { fileId: 'staged-upper-2' } })
    .mockResolvedValueOnce({ data: { fileId: 'staged-lower-2' } });
  const form = { profileType, upperTeethPhoto: { id: 'saved-upper' }, lowerTeethPhoto: { id: 'saved-lower' } };
  for (let attempt = 1; attempt <= 2; attempt++) {
    const submission = submitUpdateRecord(form, 'dental', { skipPersonalUpdate: true, revisionTicketId: '42' });
    if (attempt === 1) {
      await expect(submission).rejects.toThrow();
      expect(axiosRequest.mock.calls.some(([config]) => config.data?.query.includes('SubmitUpdateTicket'))).toBe(false);
    } else {
      await expect(submission).resolves.toMatchObject({ finalStatus: 'RevisionSubmitted' });
    }
    const batch = axiosRequest.mock.calls.filter(([config]) => config.data?.query.includes('SaveRecordUpdate')).at(-1)[0];
    const photoInput = Object.values(batch.data.variables).find(input => Object.hasOwn(input, 'upperTeeth'));
    expect(photoInput).toEqual({ upperTeeth: `staged-upper-${attempt}`, lowerTeeth: `staged-lower-${attempt}` });
  }
  expect(form.upperTeethPhoto.id).toBe('saved-upper');
  expect(axiosRequest.mock.calls.filter(([config]) => config.method === 'GET')).toHaveLength(4);
});

it('stops before record writes when a saved photo is unavailable', async () => {
  axiosRequest.mockReset().mockRejectedValue(new Error('Synthetic missing file'));
  axiosRequest.post.mockClear();
  await expect(submitDentalUpdate({ upperTeethPhoto: { id: 'missing-photo' } })).rejects.toThrow('Please upload both teeth photos again');
  expect(axiosRequest.post).not.toHaveBeenCalled();
  expect(axiosRequest.mock.calls.every(([config]) => config.method === 'GET')).toBe(true);
});

it('cleans up a staged dental update photo when the other exceeds the configured limit', async () => {
  const message = 'Choose a file of 7 MB or smaller.';
  const file = new File(['fixture'], 'synthetic-photo.png', { type: 'image/png' });
  const request = jest.fn();
  axiosRequest.delete.mockClear();
  axiosRequest.post.mockReset()
    .mockResolvedValueOnce({ data: { fileId: 'staged-upper' } })
    .mockRejectedValueOnce(Object.assign(new Error('Request failed with status code 413'), {
      response: { status: 413, data: { error: 'FILE_TOO_LARGE', message } },
    }));

  await expect(submitDentalUpdate({ upperTeethPhoto: { file }, lowerTeethPhoto: { file } }, request))
    .rejects.toThrow(message);
  expect(axiosRequest.delete).toHaveBeenCalledWith('/media/unstage/staged-upper');
  expect(request).not.toHaveBeenCalled();
});

test('round-trips multiple appliances and notes through a revision', async () => {
  const appliances = [
    { tagId: '6', status: 'Active', dateIssued: '2026-01-02', arch: 'Upper' },
    { tagId: '7', status: 'Active', dateIssued: '2026-02-03', arch: 'Lower' },
  ];
  const request = jest.fn().mockResolvedValue({ createOralApplianceProfile: {} });
  await createOralApplianceProfile({ oralAppliances: appliances, oralApplianceNotes: 'Synthetic note' }, request);
  const { input } = request.mock.calls[0][1];
  expect(input.appliances).toEqual(appliances);
  const restored = await mapRevisionDataToFormData({ oralApplianceProfile: input });
  expect(restored.oralAppliances).toEqual(appliances);
  expect(restored.hasOralAppliances).toBe(true);
  expect(restored.oralApplianceNotes).toBe('Synthetic note');
  const legacy = await mapRevisionDataToFormData({ oralApplianceProfile: { appliances: [], otherDescription: 'Older custom appliance' } });
  expect(legacy.hasOralAppliances).toBe(true);
});

it.each([null, { submitUpdateTicket: null }])('rejects final submission GraphQL failures with data %j', async data => {
  axiosRequest.mockReset().mockImplementation(async config => {
    const query = config.data.query;
    if (query.includes('GetUpdateTicketStatus')) return { data: { data: { getUpdateTicket: { id: '42', status: 'Revision', scope: 'Medical' } } } };
    if (query.includes('SaveRecordUpdate')) return { data: { data: {} } };
    if (query.includes('SubmitUpdateTicket')) return { data: { data, errors: [{ message: 'Required records are incomplete' }] } };
    throw new Error('Unexpected request');
  });
  await expect(submitUpdateRecord({ sex: 'Male' }, 'medical', { skipPersonalUpdate: true, revisionTicketId: '42' })).rejects.toThrow('Stored records could not be loaded');
});

it('preserves an unknown immunization date without substituting today', async () => {
  const request = jest.fn().mockResolvedValue({ createImmunizationProfile: {} });
  await createImmunizationProfile({ immunizations: ['8'] }, request);
  expect(request.mock.calls[0][1].input.immunizations).toEqual([
    { vaccineTypeId: 8, immunizationDate: null, doseNumber: 1 },
  ]);
});

it('preserves selected hospitalizations with blank, partial, or complete dates', async () => {
  const request = jest.fn().mockResolvedValue({ createHospitalizationProfile: {} });
  await createHospitalizationProfile({
    hasHospitalizations: 'yes',
    hospitalizationConditions: { 1: true, 2: true, 3: true },
    hospitalizationDates: {
      2: { admissionDate: '', dischargeDate: '2025-02-08' },
      3: { admissionDate: '2025-03-02', dischargeDate: '2025-03-06' },
    },
  }, request);
  expect(request.mock.calls[0][1].input.hospitalizations).toEqual([
    { conditionId: 1, admissionDate: null, dischargeDate: null },
    { conditionId: 2, admissionDate: null, dischargeDate: '2025-02-08' },
    { conditionId: 3, admissionDate: '2025-03-02', dischargeDate: '2025-03-06' },
  ]);
});
