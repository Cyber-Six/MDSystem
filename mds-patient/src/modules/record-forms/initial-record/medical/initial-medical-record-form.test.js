import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import InitialMedicalRecordForm from './initial-medical-record-form';
import InitialEmployeeRecordForm from '../employee/initial-employee-record-form';
import InitialRecordModal from '../initial-record-modal';
import { readRecordFormDraft, saveRecordFormDraft } from '../../record-form-draft-storage';
import { createInitialEmployeeRecord, createInitialMedicalRecord, fetchAllCatalogs } from '@core/services/emr-service';
import { sendGraphQLRequest } from '../../../../utils/graphql-client';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('@core/services/emr-service', () => ({
  ...jest.requireActual('../../../../services/emr-service'),
  fetchAllCatalogs: jest.fn(async () => ({})),
  createInitialEmployeeRecord: jest.fn(),
  createInitialMedicalRecord: jest.fn(),
}), { virtual: true });
jest.mock('../../../../packages-core-adapter', () => ({
  axiosRequest: { get: jest.fn(async () => ({ data: { fileSizeMB: 7 } })) },
}));
jest.mock('../../../../utils/graphql-client', () => ({ sendGraphQLRequest: jest.fn() }));
jest.mock('@core/utils/data-transformer', () => jest.requireActual('../../../../utils/data-transformer'), { virtual: true });
jest.mock('@core/components/modals/validation-warning-modal', () => ({ isOpen, title }) => isOpen ? <div role="alert">{title}</div> : null, { virtual: true });
jest.mock('./personal-info', () => ({ data }) => <div data-testid="personal-info-name">{data.firstName}</div>);

const submissionFixture = {
  personalInfo: {
    firstName: 'Synthetic', surname: 'Patient', birthday: '2000-01-01', gender: 'Male',
    civilStatus: 'Single', nationality: 'Filipino', contactNumber: '09170000001',
    address: 'Synthetic address', programId: '1', program: 'Synthetic Program',
    studentNumber: '100000001', studentCategory: 'Senior', employeeId: '100000002',
    department: 'Synthetic department', employmentCategory: 'Teaching', branch: 'Manila',
    emergencyContacts: [
      { name: 'First contact', relationship: 'Parent', contactNumber: '09170000002', address: 'Synthetic address' },
      { name: 'Second contact', relationship: 'Sibling', contactNumber: '09170000003', address: 'Synthetic address' },
    ],
  },
  medicalBackground: { hasAllergies: 'No', hasHospitalization: 'No', hasOperation: 'No' },
  dentalHistory: {
    firstTimeDentist: 'No', lastDentalCleaning: '0 to 6 months ago', hasIntraOralAppliance: 'No',
    upperTeethPhoto: { name: 'synthetic-upper.png' }, lowerTeethPhoto: { name: 'synthetic-lower.png' },
  },
};

it.each([
  ['student', InitialMedicalRecordForm, createInitialMedicalRecord, false, 'Pending'],
  ['employee', InitialEmployeeRecordForm, createInitialEmployeeRecord, true, 'RevisionSubmitted'],
])('preserves the %s draft on failure and completes directly on successful submission', async (kind, Form, submit, isRevision, submitStatus) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem('patient_refreshToken', 'synthetic:device:token');
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const onComplete = jest.fn();
  const flow = 'initial-' + kind + (isRevision ? '-revision' : '');
  const result = { success: true, data: { submitStatus } };
  const button = (name) => [...container.querySelectorAll('button')].find(item => item.textContent.trim() === name);
  fetchAllCatalogs.mockResolvedValue({});
  sendGraphQLRequest.mockResolvedValue({ getUpdateTicket: null });
  submit.mockRejectedValueOnce(new Error('Synthetic submission failure')).mockResolvedValueOnce(result);
  try {
    await act(async () => root.render(<Form isModal isRevision={isRevision} revisionData={submissionFixture} onComplete={onComplete} />));
    for (let step = 0; step < 4; step += 1) await act(async () => button('Next').click());
    await act(async () => container.querySelector('[data-record-field="verified"]').click());
    await act(async () => button('Submit').click());
    expect(submit).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]').textContent).toBe('Submission Failed');
    expect(readRecordFormDraft(flow).data.formData.personalInfo.firstName).toBe('Synthetic');

    await act(async () => button('Submit').click());
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith(result);
    expect(button('Continue')).toBeUndefined();
    expect(readRecordFormDraft(flow)).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    sessionStorage.clear();
    submit.mockReset();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

it.each([
  ['student initial', InitialMedicalRecordForm, false],
  ['employee initial', InitialEmployeeRecordForm, false],
  ['student revision', InitialMedicalRecordForm, true],
  ['employee revision', InitialEmployeeRecordForm, true],
])('renders the shared header progress through the %s modal entry point', async (_, Form, isRevision) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement('div'));
  sendGraphQLRequest.mockResolvedValue({ getUpdateTicket: null });
  try {
    await act(async () => root.render(
      <InitialRecordModal isOpen isRevision={isRevision}>
        <Form isModal isRevision={isRevision} />
      </InitialRecordModal>
    ));
    const modal = document.querySelector('[role="dialog"]');
    expect(modal.querySelector('h1').textContent).toBe(isRevision ? 'Revise Your Medical Record' : 'Complete Your Medical Record');
    expect(modal.querySelectorAll('nav[aria-label="Record progress"]')).toHaveLength(1);
    expect(modal.querySelector('.record-form-header .record-progress-track')).not.toBeNull();
    expect(modal.querySelectorAll('.record-progress-track')).toHaveLength(5);
    const next = [...modal.querySelectorAll('button')].find(button => button.textContent.trim() === 'Next');
    await act(async () => next.click());
    expect(modal.querySelector('[aria-current="step"]').textContent).toContain('Personal Info');
    expect(modal.querySelector('[data-record-validation-summary]').textContent).toContain('Surname is required');
  } finally {
    act(() => root.unmount());
    sessionStorage.clear();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

it('reopens a fresh Student form after rejection without starting another ticket', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement('div'));
  sendGraphQLRequest.mockResolvedValue({ getUpdateTicket: { id: '1', status: 'Rejected' } });
  try {
    await act(async () => root.render(<InitialMedicalRecordForm isModal isRevision={false} />));
    expect(fetchAllCatalogs).toHaveBeenCalled();
    const operations = sendGraphQLRequest.mock.calls.map(([query]) => query);
    expect(operations.filter(query => /\bmutation\b/.test(query))).toEqual([]);
  } finally {
    act(() => root.unmount());
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

it.each([
  ['student', InitialMedicalRecordForm],
  ['employee', InitialEmployeeRecordForm],
])('keeps %s lens grades separate as selections change', async (kind, Form) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem('patient_refreshToken', 'synthetic:device:token');
  saveRecordFormDraft('initial-' + kind, {
    currentStep: 2,
    formData: { medicalBackground: { eyeglasses: true, gradeOS: '-1.75', gradeOD: 0 } },
  });
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const panels = () => Array.from(container.querySelectorAll('.visual-acuity-grade-panel'), panel => [
    panel.getAttribute('aria-label'),
    ...Array.from(panel.querySelectorAll('input'), input => input.value),
  ]);
  try {
    sendGraphQLRequest.mockResolvedValue({ getUpdateTicket: null });
    await act(async () => root.render(<Form isModal />));
    const accordion = Array.from(container.querySelectorAll('button')).find(button => button.textContent.trim() === 'Visual Acuity');
    act(() => accordion.click());
    const [glasses, contacts] = container.querySelectorAll('.visual-acuity-fields input[type="checkbox"]');
    const glassesPanel = ['Eyeglasses Grade', '-1.75', '0'];
    expect(panels()).toEqual([glassesPanel]);

    act(() => contacts.click());
    expect(panels()).toEqual([glassesPanel, ['Contact Lenses Grade', '', '']]);
    const contactOS = container.querySelector('[aria-label="Contact Lenses Grade"] input');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(contactOS, '20/40');
      contactOS.dispatchEvent(new Event('input', { bubbles: true }));
    });

    act(() => contacts.click());
    expect(panels()).toEqual([glassesPanel]);
    act(() => contacts.click());
    act(() => glasses.click());
    expect(panels()).toEqual([['Contact Lenses Grade', '20/40', '']]);
    act(() => contacts.click());
    expect(panels()).toEqual([]);
    act(() => glasses.click());
    expect(panels()).toEqual([glassesPanel]);
  } finally {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    sessionStorage.clear();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

it.each([
  ['student', InitialMedicalRecordForm],
  ['employee', InitialEmployeeRecordForm],
])('opens and focuses the missing allergy severity on the %s form', async (kind, Form) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem('patient_refreshToken', 'synthetic:device:token');
  const medicalBackground = { hasAllergies: 'Yes', allergies: { 7: { checked: true, severity: '', status: 'Active' } }, hasHospitalization: 'No', hasOperation: 'No' };
  saveRecordFormDraft('initial-' + kind, { currentStep: 2, formData: { medicalBackground } });
  fetchAllCatalogs.mockResolvedValue({ allergenCatalog: [{ id: '7', allergen: 'Synthetic allergen', type: 'Food' }], operationCatalog: [{ id: '8', name: 'Synthetic surgery' }] });
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const frames = [];
  const scheduler = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { frames.push(callback); return frames.length; });
  try {
    await act(async () => root.render(<Form />));
    const next = [...container.querySelectorAll('button')].find(button => button.textContent.trim() === 'Next');
    await act(async () => next.click());
    for (let i = 0; i < 10 && frames.length; i++) await act(async () => frames.shift()());
    const field = container.querySelector('[data-invalid-allergy-severity="true"]');
    expect(container.querySelector('.record-form-ui').classList.contains('validation-attempted')).toBe(true);
    expect(field.closest('[inert]')).toBeNull();
    expect(document.activeElement).toBe(field);
    expect(field.classList.contains('record-validation-target')).toBe(true);
    expect(field.closest('label').textContent).toContain('Severity *');
    expect(field.getAttribute('aria-required')).toBe('true');
  } finally {
    scheduler.mockRestore();
    act(() => root.unmount());
    container.remove();
    localStorage.clear(); sessionStorage.clear();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

it.each([
  ['student', InitialMedicalRecordForm],
  ['employee', InitialEmployeeRecordForm],
])('advances the %s initial form with an undated surgery and dental procedure', async (kind, Form) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem('patient_refreshToken', 'synthetic:device:token');
  saveRecordFormDraft('initial-' + kind, { currentStep: 2, formData: {
    medicalBackground: { hasAllergies: 'No', hasHospitalization: 'No', hasOperation: 'Yes', operationConditions: { 8: true }, operationDates: {}, smoker: 'yes', smokerSticksPerDay: '201', smokerYears: 0, alcoholDrinker: 'No' },
    dentalHistory: {
      firstTimeDentist: 'No', lastDentalCleaning: 'Never', hasIntraOralAppliance: 'yes',
      intraOralAppliances: { 10: true, 11: { checked: true, arch: '' } },
      selectedDentalProcedures: { 9: true },
    },
  } });
  fetchAllCatalogs.mockResolvedValue({
    operationCatalog: [{ id: '8', name: 'Synthetic surgery' }],
    dentalProcedureCatalog: [{ id: '9', name: 'Synthetic dental procedure' }],
    oralApplianceCatalog: [{ id: '10', name: 'Dentures', archable: true }, { id: '11', name: 'Spacer', archable: false }],
  });
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const readPhoto = jest.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function () {
    Object.defineProperty(this, 'result', { value: 'data:image/png;base64,AA==' });
    this.onloadend();
  });
  try {
    await act(async () => root.render(<Form />));
    const operationDate = container.querySelector('[data-record-field="operationDate"]');
    expect(operationDate.value).toBe('');
    expect(operationDate.required).toBe(false);
    const next = async () => {
      const button = [...container.querySelectorAll('button')].find(item => item.textContent.trim() === 'Next');
      await act(async () => button.click());
    };
    await next();
    const sticks = container.querySelector('[data-record-field="smokerSticksPerDay"]');
    expect(sticks.getAttribute('aria-invalid')).toBe('true');
    expect(container.querySelector('[data-record-field="smokerYears"]').value).toBe('0');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(sticks, '200');
      sticks.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await next();
    const dentalDate = container.querySelector('[aria-label="Synthetic dental procedure month and year"]');
    expect(dentalDate.value).toBe('');
    expect(dentalDate.getAttribute('aria-required')).toBeNull();
    for (const input of container.querySelectorAll('input[type="file"]')) {
      Object.defineProperty(input, 'files', { value: [new File(['synthetic'], 'teeth.png', { type: 'image/png' })] });
      await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    }
    await next();
    const location = container.querySelector('[data-record-field="applianceArch"]');
    expect(location.textContent).toContain('Dentures location');
    expect(location.textContent).toContain('Choose Upper, Lower, or Both.');
    expect(container.querySelectorAll('[data-record-field="applianceArch"]')).toHaveLength(1);
    await act(async () => location.querySelector('input[value="Both"]').click());
    await next();
    expect(container.textContent).toContain('Synthetic surgery');
    expect(container.textContent).toContain('Synthetic dental procedure');
    expect(container.querySelector('.record-form-ui').classList.contains('validation-attempted')).toBe(false);
  } finally {
    readPhoto.mockRestore();
    act(() => root.unmount());
    container.remove();
    localStorage.clear(); sessionStorage.clear();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

it('restores a saved student draft after a page reload and asks for omitted uploads again', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem('patient_refreshToken', 'synthetic-student:device:token');
  saveRecordFormDraft('initial-student', {
    currentStep: 0,
    requiresPhotoReupload: true,
    formData: { personalInfo: { firstName: 'Synthetic patient' }, dentalHistory: { upperTeethPhoto: null, lowerTeethPhoto: null } },
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<InitialMedicalRecordForm isModal isRevision={false} />));
    expect(container.querySelector('[data-testid="personal-info-name"]').textContent).toBe('Synthetic patient');
    expect(container.textContent).toContain('Saved draft restored.');
    expect(container.textContent).toContain('upload your dental photos again');
  } finally {
    act(() => root.unmount());
    localStorage.clear();
    sessionStorage.clear();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
