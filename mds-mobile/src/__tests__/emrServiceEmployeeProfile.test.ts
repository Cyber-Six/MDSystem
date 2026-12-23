/**
 * Tests for buildBatchInputs employee vs student profile differentiation.
 *
 * Verifies that the correct profile type is built depending on whether
 * the user is an employee (has `department`) or a student (has `programId`).
 */

jest.mock('../services/graphql-client', () => ({
  sendGraphQLRequest: jest.fn(),
}));
jest.mock('../core', () => ({
  axiosRequest: jest.fn(),
}));
jest.mock('expo-file-system/legacy', () => ({}));

import { sendGraphQLRequest } from '../services/graphql-client';
import { fetchAllCatalogs, buildBatchInputs, createEmptyFormData, createInitialMedicalRecord, fetchRevisionPrefill, type AllCatalogs } from '../services/emr-service';

const EMPTY_CATALOGS: AllCatalogs = {
  medicalConditionCatalog: [],
  hospitalizationCatalog: [],
  operationCatalog: [],
  medicationCatalog: [],
  immunizationCatalog: [],
  allergenCatalog: [],
  oralApplianceCatalog: [],
  visualAcuityCatalog: [],
  dentalProcedureCatalog: [],
};

const NO_PHOTOS = { upperTeethFileId: null, lowerTeethFileId: null };

it.each(['student', 'employee'])('ignores retired OB-GYN values in restored %s data', patientType => {
  const form = createEmptyFormData();
  expect(form.obgyne).not.toHaveProperty('menarcheYearAge');
  expect(form.obgyne).not.toHaveProperty('padsPerDay');
  form.personalInfo.gender = 'Female';
  if (patientType === 'employee') form.personalInfo.department = 'Science';
  const legacyObgyne = { lastMenstrualPeriod: '2026-11-12', menstruationDuration: '5', dysmenorrhea: 'Yes', menarcheYearAge: '12', padsPerDay: '3' };
  form.obgyne = legacyObgyne;
  const inputs = buildBatchInputs(form, NO_PHOTOS, EMPTY_CATALOGS);
  expect(inputs.obgynHistory).toEqual({ lastMenstrualPeriod: '2026-11-12', hasDysmenorrhea: true, notes: 'Duration: 5 days' });
});

it('builds notes-free history and vaccine profiles while retaining child details and other notes', () => {
  const form = createEmptyFormData();
  form.medicalHistory.self = { '3': true };
  form.medicalHistory.family = { '4': true };
  form.medicalHistory.familyWhoHasIt = { '4': 'Mother' };
  form.medicalBackground.immunizations = { '8': true };
  form.medicalBackground.immunizationDetails = { '8': { date: '2025-01-02', doseNumber: '2' } };
  form.medicalBackground.hasMedications = 'Yes';
  form.medicalBackground.medicationNotes = 'Keep this note';
  const inputs = buildBatchInputs(form, NO_PHOTOS, { ...EMPTY_CATALOGS, immunizationCatalog: [{ id: '8', name: 'Synthetic vaccine' }] });
  expect(inputs.medicalHistory).not.toHaveProperty('notes');
  expect(inputs.medicalHistory.conditions.map((c: any) => [c.conditionId, c.relationship])).toEqual([['3', null], ['4', 'Mother']]);
  expect(inputs.immunizationProfile).toEqual({ immunizations: [{ vaccineTypeId: '8', immunizationDate: '2025-01-02', doseNumber: 2 }] });
  expect(inputs.medicationProfile.notes).toBe('Keep this note');
});

it('stops mobile submission before EMR writes when personal record creation fails', async () => {
  const send = jest.mocked(sendGraphQLRequest);
  send.mockReset();
  const failure = new Error('Failed to create initial personal record');
  send.mockRejectedValueOnce(failure);
  await expect(createInitialMedicalRecord(createEmptyFormData())).rejects.toBe(failure);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0]).toContain('createInitialPersonalRecord');
});

it.each([3, 0, null])('round-trips saved vaping duration %p during mobile revision', async (yearsVaping) => {
  const send = jest.mocked(sendGraphQLRequest);
  send.mockReset();
  send.mockImplementation(async (document) => {
    if (!document.includes('GetRevisionEMRData')) return {};
    return { lifestyle: { vapeUser: true, vapeType: 'Nicotine', vapeFrequency: 'Weekly', yearsVaping } };
  });

  const formData = await fetchRevisionPrefill('medical');
  const [document] = send.mock.calls.find(([query]) => query.includes('GetRevisionEMRData'))!;
  expect(document).toMatch(/getLifestyle\s*\{[^}]*\byearsVaping\b/);
  expect(document).toContain('getMedicalHistory { conditions { conditionId relationship } }');
  expect(document).toContain('getImmunizationProfile { immunizations { vaccineTypeId immunizationDate doseNumber } }');
  expect(formData?.medicalBackground.yearsVaping).toBe(yearsVaping?.toString() ?? '');
  const { lifestyle } = buildBatchInputs(formData!, NO_PHOTOS, EMPTY_CATALOGS);
  expect(lifestyle).toMatchObject({ vapeUser: true, vapeType: 'Nicotine', vapeFrequency: 'Weekly', yearsVaping, notes: null });
});

it('omits unsupported school and drug test fields from initial form data', () => {
  const { personalInfo } = createEmptyFormData();
  expect(personalInfo).not.toHaveProperty('lastSchoolAttended');
  expect(personalInfo).not.toHaveProperty('drugTestDone');
});

function makeStudentFormData(overrides: Record<string, any> = {}) {
  const fd = createEmptyFormData();
  fd.personalInfo = {
    ...fd.personalInfo,
    programId: 'prog-001',
    program: 'BSCS',
    studentCategory: 'Sophomore',
    studentNumber: '2022-00001',
    ...overrides,
  };
  return fd;
}

function makeEmployeeFormData(overrides: Record<string, any> = {}) {
  const fd = createEmptyFormData();
  fd.personalInfo = {
    ...fd.personalInfo,
    employeeId: 'EMP-001',
    department: 'Information Technology',
    employmentCategory: 'Teaching',
    employmentStatus: 'Full time',
    position: 'Instructor',
    ...overrides,
  };
  return fd;
}

// ─── Student profile ──────────────────────────────────────────────────────────

describe('buildBatchInputs — student profile', () => {
  it('builds studentProfile when programId is set and department is empty', () => {
    const inputs = buildBatchInputs(makeStudentFormData(), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.studentProfile).toBeDefined();
    expect(inputs.employeeProfile).toBeUndefined();
  });

  it('studentProfile contains programId and year', () => {
    const inputs = buildBatchInputs(makeStudentFormData(), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.studentProfile.programId).toBe('prog-001');
    expect(inputs.studentProfile.year).toBeTruthy(); // mapped from studentCategory
  });

  it('maps Sophomore studentCategory to Sophomore year enum', () => {
    const inputs = buildBatchInputs(makeStudentFormData({ studentCategory: 'Sophomore' }), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.studentProfile.year).toBe('Sophomore');
  });

  it('maps Grade11 studentCategory to Grade11 year enum', () => {
    const inputs = buildBatchInputs(makeStudentFormData({ studentCategory: 'Grade11' }), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.studentProfile.year).toBe('Grade11');
  });

  it('does not build studentProfile when programId is missing', () => {
    const inputs = buildBatchInputs(makeStudentFormData({ programId: '' }), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.studentProfile).toBeUndefined();
  });
});

// ─── Employee profile ─────────────────────────────────────────────────────────

describe('buildBatchInputs — employee profile', () => {
  it('builds employeeProfile when department is set', () => {
    const inputs = buildBatchInputs(makeEmployeeFormData(), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.employeeProfile).toBeDefined();
    expect(inputs.studentProfile).toBeUndefined();
  });

  it('employeeProfile contains department, role, and position', () => {
    const inputs = buildBatchInputs(makeEmployeeFormData(), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.employeeProfile.department).toBe('Information Technology');
    expect(inputs.employeeProfile.role).toBeTruthy();
    expect(inputs.employeeProfile.position).toBe('Instructor');
  });

  it('maps Teaching employment category to Faculty role', () => {
    const inputs = buildBatchInputs(makeEmployeeFormData({ employmentCategory: 'Teaching' }), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.employeeProfile.role).toBe('NonStaff');
  });

  it('maps Teaching (Officer) to NonStaffOfficer role', () => {
    const inputs = buildBatchInputs(makeEmployeeFormData({ employmentCategory: 'Teaching (Officer)' }), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.employeeProfile.role).toBe('NonStaffOfficer');
  });

  it('maps Non-Teaching to Staff role', () => {
    const inputs = buildBatchInputs(makeEmployeeFormData({ employmentCategory: 'Non-Teaching' }), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.employeeProfile.role).toBe('Staff');
  });

  it('maps Non-Teaching (Officer) to StaffOfficer role', () => {
    const inputs = buildBatchInputs(makeEmployeeFormData({ employmentCategory: 'Non-Teaching (Officer)' }), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.employeeProfile.role).toBe('StaffOfficer');
  });

  it('maps Other category to Other role', () => {
    const inputs = buildBatchInputs(makeEmployeeFormData({ employmentCategory: 'Other' }), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.employeeProfile.role).toBe('Other');
  });

  it('uses employmentCategoryOther as raw category when category is Other', () => {
    const inputs = buildBatchInputs(
      makeEmployeeFormData({ employmentCategory: 'Other', employmentCategoryOther: 'Consultant' }),
      NO_PHOTOS,
      EMPTY_CATALOGS,
    );
    expect(inputs.employeeProfile.role).toBe('Other');
    expect(inputs.employeeProfile.employmentCategoryOther).toBe('Consultant');
  });

  it('falls back to Staff role for unknown category', () => {
    const inputs = buildBatchInputs(makeEmployeeFormData({ employmentCategory: 'Unknown' }), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.employeeProfile.role).toBe('Staff');
  });

  it('position is empty string when not provided', () => {
    const inputs = buildBatchInputs(makeEmployeeFormData({ position: '' }), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.employeeProfile.position).toBe('');
  });
});

// ─── Mutual exclusivity ───────────────────────────────────────────────────────

describe('buildBatchInputs — student vs employee mutual exclusivity', () => {
  it('does not build employeeProfile for students even when programId is set', () => {
    const inputs = buildBatchInputs(makeStudentFormData(), NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.employeeProfile).toBeUndefined();
  });

  it('does not build studentProfile for employees even when programId is accidentally set', () => {
    // If both department and programId are somehow set, employee takes precedence
    const inputs = buildBatchInputs(
      makeEmployeeFormData({ programId: 'prog-001' }),
      NO_PHOTOS,
      EMPTY_CATALOGS,
    );
    // department is set, so employee profile should be built
    expect(inputs.employeeProfile).toBeDefined();
    // programId AND department means student profile is NOT built (department guard)
    expect(inputs.studentProfile).toBeUndefined();
  });

  it('builds neither profile when both programId and department are missing', () => {
    const fd = createEmptyFormData(); // all empty
    const inputs = buildBatchInputs(fd, NO_PHOTOS, EMPTY_CATALOGS);
    expect(inputs.studentProfile).toBeUndefined();
    expect(inputs.employeeProfile).toBeUndefined();
  });
});

// ─── createEmptyFormData ─────────────────────────────────────────────────────

describe('createEmptyFormData — employee fields initialization', () => {
  it('initializes all employee fields to empty string', () => {
    const fd = createEmptyFormData();
    expect(fd.personalInfo.employeeId).toBe('');
    expect(fd.personalInfo.department).toBe('');
    expect(fd.personalInfo.employmentCategory).toBe('');
    expect(fd.personalInfo.employmentCategoryOther).toBe('');
    expect(fd.personalInfo.employmentStatus).toBe('');
    expect(fd.personalInfo.position).toBe('');
  });

  it('still initializes student fields as before', () => {
    const fd = createEmptyFormData();
    expect(fd.personalInfo.studentNumber).toBe('');
    expect(fd.personalInfo.studentCategory).toBe('');
    expect(fd.personalInfo.programId).toBe('');
    expect(fd.personalInfo.program).toBe('');
  });
});

it('loads the signed-in patient pending terms on later catalog pages', async () => {
  const request = sendGraphQLRequest as jest.Mock;
  request.mockReset();
  request.mockResolvedValueOnce({ ...EMPTY_CATALOGS, operationCatalog: Array.from({ length: 200 }, (_, i) => ({ id: String(i) })) })
    .mockResolvedValueOnce({ ...EMPTY_CATALOGS, operationCatalog: [{ id: '200', name: 'Xray' }] });
  const rows = await fetchAllCatalogs(true);
  expect(request).toHaveBeenLastCalledWith(expect.stringContaining('includeOwn: true'), { offset: 200 });
  expect(rows.operationCatalog).toHaveLength(201);
  expect(rows.operationCatalog[200].name).toBe('Xray');
});
