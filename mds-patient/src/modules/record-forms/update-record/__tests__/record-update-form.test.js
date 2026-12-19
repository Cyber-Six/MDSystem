import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { axiosRequest } from '../../../../packages-core-adapter';
import RecordUpdateForm from '../record-update-form';
import { cancelUpdateTicket, fetchUpdateRevisionPrefill, fetchUpdateRecordPrefill, getCachedActiveUpdateTickets, getUpdateTicketStatus, submitUpdateRecord } from '../update-record-service';
import { readRecordFormDraft, saveRecordFormDraft } from '../../record-form-draft-storage';
import { refreshPatientModule } from '../../../../components/layout/patient-refresh';

jest.mock('../../../../packages-core-adapter', () => ({ axiosRequest: Object.assign(jest.fn(), { post: jest.fn() }) }));
jest.mock('@core/services/emr-service', () => ({ searchStudentProgram: jest.fn() }), { virtual: true });
jest.mock('../../../notification/notification-context', () => {
  const subscribe = () => () => {};
  return { usePatientNotifications: () => ({ subscribe }) };
});
jest.mock('../update-record-service', () => ({
  cancelUpdateTicket: jest.fn(),
  getCachedActiveUpdateTickets: jest.fn().mockReturnValue(null),
  getUpdateTicketStatus: jest.fn().mockResolvedValue(null),
  fetchUpdateRevisionPrefill: jest.fn(),
  fetchUpdateRecordPrefill: jest.fn(),
  submitUpdateRecord: jest.fn(),
}));
jest.mock('../medical-history-step', () => () => null);
jest.mock('../dental-history-step', () => () => null);
jest.mock('../medical-history-service', () => ({
  fetchAllMedicalCatalogs: jest.fn().mockResolvedValue({
    operations: [{ id: '8', name: 'Synthetic surgery' }],
    hospitalizations: [{ id: '12', name: 'First synthetic condition' }, { id: '13', name: 'Second synthetic condition' }],
  }),
}));
jest.mock('../dental-history-service', () => ({
  fetchAllDentalCatalogs: jest.fn().mockResolvedValue({
    dentalProcedures: [{ id: '9', name: 'Synthetic dental procedure' }],
    oralAppliances: [{ id: '10', name: 'Dentures', archable: true }],
  }),
}));

describe('approved patient opening an update', () => {
  let container;
  let root;

  beforeEach(() => {
    jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    root = createRoot(container);
    fetchUpdateRecordPrefill.mockReset().mockResolvedValue({ profileType: 'Employee', employeeDepartment: 'Facilities', employeeRole: 'Other', employeePosition: 'Consultant', employeeCategoryOther: 'Research officer' });
    getUpdateTicketStatus.mockReset().mockResolvedValue(null);
    cancelUpdateTicket.mockReset();
    submitUpdateRecord.mockReset();
    axiosRequest.mockResolvedValue({ data: { data: { getPersonalRecord: { sex: 'Female' } } } });
  });

  afterEach(() => {
    act(() => root.unmount());
    jest.useRealTimers();
    jest.restoreAllMocks();
    localStorage.removeItem('patient_refreshToken');
    sessionStorage.clear();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  const clickButton = async (label) => {
    const button = [...container.querySelectorAll('button')].find(el => el.textContent.includes(label));
    await act(async () => button.click());
  };

  const employee = {
    __typename: 'EmployeeProfile', department: 'Facilities', role: 'Other',
    position: 'Consultant', employmentCategoryOther: 'Research officer',
  };

  it.each(['Pending', 'Revision', 'InProgress'])('shows the %s ticket and permits only the other single scope', async status => {
    getUpdateTicketStatus.mockResolvedValue({ id: '42', status, scope: 'Dental' });
    await act(async () => root.render(<RecordUpdateForm />));
    expect(container.textContent).toContain(status === 'Revision' ? 'Corrections requested' : status === 'Pending' ? 'Awaiting staff review' : 'Update in progress');
    expect(container.querySelectorAll('button')).toBeTruthy();
    expect([...container.querySelectorAll('button')].some(button => button.textContent.includes('Medical Update'))).toBe(true);
    expect([...container.querySelectorAll('button')].some(button => button.textContent.includes('Dental Update'))).toBe(false);
    expect(fetchUpdateRecordPrefill).not.toHaveBeenCalled();
  });

  it.each(['medical', 'dental', 'both'])('confirms a %s submission and keeps tickets after a late status response', async scope => {
    localStorage.setItem('patient_refreshToken', 'test-user:device:token');
    const otherScope = scope === 'medical' ? 'Dental' : 'Medical';
    getUpdateTicketStatus.mockResolvedValue(scope === 'both' ? [] : [{ id: '41', status: 'Pending', scope: otherScope }]);
    fetchUpdateRecordPrefill.mockResolvedValue({
      profileType: 'Employee', smoker: 'no', alcoholDrinker: 'no',
      seenByDentist: false, lastDentalCleaning: 'Never', hasOralAppliances: false,
      upperTeethPhoto: { id: '10' }, lowerTeethPhoto: { id: '11' },
      hasSurgeries: 'yes', operationConditions: { 8: true }, operationDates: {},
      hasHospitalizations: 'yes', hospitalizationConditions: { 12: true, 13: true },
      hospitalizationDates: { 13: { admissionDate: '', dischargeDate: '2025-02-08' } },
      dentalProcedures: [{ procedureTypeId: '9', dateInput: { month: '', day: '' } }],
    });
    submitUpdateRecord.mockResolvedValue({ ticketId: '42', finalStatus: 'Pending' });
    saveRecordFormDraft('record-update', { currentStep: 3, recordType: scope, formData: { smoker: 'no' } });
    const onSubmissionSuccess = jest.fn();
    await act(async () => root.render(<RecordUpdateForm skipPersonalStep onSubmissionSuccess={onSubmissionSuccess} />));

    let resolveStaleStatus;
    let refresh;
    getUpdateTicketStatus.mockReturnValueOnce(new Promise(resolve => { resolveStaleStatus = resolve; }));
    await act(async () => { refresh = refreshPatientModule(); });
    await clickButton('Submit');
    await act(async () => {
      resolveStaleStatus([]);
      await refresh;
    });
    if (scope !== 'dental') {
      expect(submitUpdateRecord).toHaveBeenCalledWith(expect.objectContaining({
        hospitalizationConditions: { 12: true, 13: true },
        hospitalizationDates: { 13: { admissionDate: '', dischargeDate: '2025-02-08' } },
      }), scope, expect.any(Object));
    }
    expect(container.textContent).toContain('Record Updated Successfully!');
    expect(container.textContent).not.toContain('Submission Failed');
    expect(readRecordFormDraft('record-update')).toBeNull();
    await clickButton('Back to Updates');
    expect(onSubmissionSuccess).toHaveBeenCalledWith({ recordType: scope });
    const pending = container.textContent.match(/Awaiting staff review/g);
    expect(pending).toHaveLength(scope === 'both' ? 1 : 2);
  });

  it('keeps choices unavailable when the ticket status cannot be checked', async () => {
    getUpdateTicketStatus.mockRejectedValue(new Error('Synthetic status failure'));
    await act(async () => root.render(<RecordUpdateForm />));
    expect(container.textContent).toContain('could not check your update request status');
    expect([...container.querySelectorAll('button')].some(button => button.textContent.includes('Medical Update'))).toBe(false);
  });

  it.each([
    ['medical', { smoker: 'yes', smokerSticksPerDay: '201' }, 'Sticks per day. Enter a whole number from 1 to 200.'],
    ['dental', { hasOralAppliances: true, oralAppliances: [{ tagId: '10', arch: 'None' }] }, 'Dentures. Choose Upper, Lower, or Both.'],
  ])('blocks a %s submission when a detail is invalid', async (scope, details, message) => {
    localStorage.setItem('patient_refreshToken', 'test-user:device:token');
    fetchUpdateRecordPrefill.mockResolvedValue({
      profileType: 'Employee', smoker: 'no', alcoholDrinker: 'no',
      seenByDentist: false, lastDentalCleaning: 'Never', hasOralAppliances: false,
      upperTeethPhoto: { id: '10' }, lowerTeethPhoto: { id: '11' }, ...details,
    });
    saveRecordFormDraft('record-update', { currentStep: 3, recordType: scope, formData: {} });
    await act(async () => root.render(<RecordUpdateForm skipPersonalStep />));
    await clickButton('Submit');
    expect(container.textContent).toContain(message);
    expect(submitUpdateRecord).not.toHaveBeenCalled();
  });

  it('labels both separate revisions by scope and cancels only the confirmed dental request', async () => {
    localStorage.setItem('patient_refreshToken', 'synthetic-user:device:token');
    saveRecordFormDraft('record-update-revision-42', { formData: { careNotes: 'Synthetic dental draft' } });
    saveRecordFormDraft('record-update-revision-43', { formData: { careNotes: 'Synthetic medical draft' } });
    const dental = { id: '42', status: 'Revision', scope: 'Dental' };
    const medical = { id: '43', status: 'Revision', scope: 'Medical' };
    getUpdateTicketStatus.mockResolvedValue([medical, dental]);
    cancelUpdateTicket.mockImplementation(async () => {
      getUpdateTicketStatus.mockResolvedValue([medical]);
      return 'Cancelled';
    });

    await act(async () => root.render(<RecordUpdateForm />));
    expect(container.textContent).toContain('Start Dental Revision');
    expect(container.textContent).toContain('Start Medical Revision');
    const openCancellation = async () => {
      await act(async () => container.querySelector('[aria-label="Cancel request for Dental record"]').click());
      return document.querySelector('[role="dialog"]');
    };
    let dialog = await openCancellation();
    expect(dialog.textContent).toContain('withdraw your dental update request');
    await act(async () => dialog.querySelector('button').click());
    expect(cancelUpdateTicket).not.toHaveBeenCalled();

    dialog = await openCancellation();
    await act(async () => dialog.querySelectorAll('button')[1].click());
    expect(cancelUpdateTicket).toHaveBeenCalledWith('42');
    expect(container.textContent).toContain('Dental update request cancelled');
    expect(container.textContent).toContain('Start Medical Revision');
    expect(container.textContent).not.toContain('Start Dental Revision');
    expect([...container.querySelectorAll('button')].some(button => button.textContent.includes('Dental Update'))).toBe(true);
    expect(readRecordFormDraft('record-update-revision-42')).toBeNull();
    expect(readRecordFormDraft('record-update-revision-43')).not.toBeNull();
  });

  it('keeps a Both revision and its draft when cancellation fails', async () => {
    localStorage.setItem('patient_refreshToken', 'synthetic-user:device:token');
    saveRecordFormDraft('record-update-revision-42', { formData: { careNotes: 'Synthetic draft' } });
    getUpdateTicketStatus.mockResolvedValue([{ id: '42', status: 'Revision', scope: 'Both' }]);
    cancelUpdateTicket.mockResolvedValue(null);

    await act(async () => root.render(<RecordUpdateForm />));
    expect(container.textContent).toContain('Start Revision');
    await clickButton('Cancel request');
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog.textContent).toContain('withdraw your medical and dental update request');
    await act(async () => dialog.querySelectorAll('button')[1].click());
    expect(dialog.querySelector('[role="alert"]').textContent).toContain('could not confirm the cancellation');
    expect(container.textContent).toContain('Start Revision');
    expect(readRecordFormDraft('record-update-revision-42')).not.toBeNull();
  });

  it.each(['Dental', 'Medical', 'Both'].flatMap(scope => ['Pending', 'RevisionSubmitted'].map(status => [scope, status])))('cancels a %s update in %s after confirmation', async (scope, status) => {
    const ticket = { id: '42', status, scope };
    getUpdateTicketStatus.mockResolvedValue([ticket]);
    cancelUpdateTicket.mockImplementation(async () => {
      getUpdateTicketStatus.mockResolvedValue([]);
      return 'Cancelled';
    });
    await act(async () => root.render(<RecordUpdateForm />));
    await act(async () => container.querySelector(`[aria-label="Cancel request for ${scope} record"]`).click());
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog.textContent).toContain('withdraw your');
    await act(async () => [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Cancel request').click());
    expect(cancelUpdateTicket).toHaveBeenCalledWith('42');
    expect(container.textContent).toContain('update request cancelled');
    expect([...container.querySelectorAll('button')].some(button => button.textContent.includes(`${scope === 'Both' ? 'Both' : scope} Update`))).toBe(true);
  });

  it('allows a new choice after the previous ticket is approved', async () => {
    getUpdateTicketStatus.mockResolvedValue({ id: '41', status: 'Approved', scope: 'Medical' });
    await act(async () => root.render(<RecordUpdateForm />));
    await clickButton('Dental Update');
    expect(fetchUpdateRecordPrefill).toHaveBeenCalledWith('dental');
  });

  it('confirms a saved update and keeps the other pending ticket visible', async () => {
    localStorage.setItem('patient_refreshToken', 'synthetic-user:device:token');
    saveRecordFormDraft('record-update', {
      recordType: 'medical',
      currentStep: 2,
      formData: {
        smoker: 'no', alcoholDrinker: 'no',
        emergencyContact1Name: 'Primary', emergencyContact1Relationship: 'Parent', emergencyContact1Number: '09000000001',
        emergencyContact2Name: 'Secondary', emergencyContact2Relationship: 'Sibling', emergencyContact2Number: '09000000002',
      },
    });
    getUpdateTicketStatus.mockResolvedValue([{ id: '22', scope: 'Dental', status: 'Pending' }]);
    submitUpdateRecord.mockResolvedValueOnce({ ticketId: '23', finalStatus: 'Pending' });

    await act(async () => root.render(<RecordUpdateForm />));
    await clickButton('Submit');
    expect(submitUpdateRecord).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Record Updated Successfully!');
    expect(document.body.textContent).not.toContain('Submission Failed');
    await clickButton('Back to Updates');
    expect(container.textContent).toContain('Awaiting staff review');
    expect(container.textContent).toContain('Medical Update');
    expect(container.textContent).toContain('Dental Update');
    expect(container.textContent).not.toContain('Saved draft restored.');
  });
  it.each([['Medical', 'Dental'], ['Dental', 'Medical']])(
    'confirms %s and then %s while preserving both pending requests',
    async (first, second) => {
      jest.useFakeTimers();
      const tickets = [];
      const onSubmissionSuccess = jest.fn();
      getUpdateTicketStatus.mockImplementation(async () => [...tickets]);
      submitUpdateRecord.mockImplementation(async (_form, recordType) => {
        const scope = recordType === 'medical' ? 'Medical' : 'Dental';
        const id = String(tickets.length + 1);
        tickets.push({ id, scope, status: 'Pending' });
        return { ticketId: id, finalStatus: 'Pending' };
      });
      fetchUpdateRecordPrefill.mockResolvedValue({
        profileType: 'Employee', employeeDepartment: 'Facilities', employeeRole: 'Teaching',
        emergencyContact1Name: 'Primary Contact', emergencyContact1Relationship: 'Sibling', emergencyContact1Number: '09170000000',
        emergencyContact2Name: 'Secondary Contact', emergencyContact2Relationship: 'Parent', emergencyContact2Number: '09180000000',
        smoker: 'no', alcoholDrinker: 'no',
        seenByDentist: true, lastDentalCleaning: 'Within a year', hasOralAppliances: false,
        upperTeethPhoto: { id: 'upper-fixture' }, lowerTeethPhoto: { id: 'lower-fixture' },
      });

      await act(async () => root.render(<RecordUpdateForm onSubmissionSuccess={onSubmissionSuccess} />));
      const submitScope = async (scope) => {
        await clickButton(scope + ' Update');
        for (let step = 0; step < 2; step += 1) {
          await clickButton('Next');
          await act(async () => jest.advanceTimersByTimeAsync(700));
        }
        const submit = [...container.querySelectorAll('button')].find(button => button.textContent.trim() === 'Submit');
        await act(async () => submit.click());
        expect(submitUpdateRecord).toHaveBeenLastCalledWith(expect.any(Object), scope.toLowerCase(), expect.any(Object));
        expect(container.textContent).not.toContain('Submission Failed');
        expect(container.textContent).toContain('Your ' + scope + ' record has been submitted for review.');
        await clickButton('Back to Updates');
      };

      await submitScope(first);
      expect(container.textContent).toContain('Awaiting staff review · ' + first + ' record');
      expect([...container.querySelectorAll('button')].some(button => button.textContent.includes(second + ' Update'))).toBe(true);
      await submitScope(second);

      expect(submitUpdateRecord.mock.calls.map(([, scope]) => scope)).toEqual([first.toLowerCase(), second.toLowerCase()]);
      expect(onSubmissionSuccess.mock.calls).toEqual([
        [{ recordType: first.toLowerCase() }],
        [{ recordType: second.toLowerCase() }],
      ]);
      for (const scope of [first, second]) {
        expect(container.textContent).toContain('Awaiting staff review · ' + scope + ' record');
      }
    },
  );

  it('requests only the chosen scope and clears the form after another account signs in', async () => {
    localStorage.setItem('patient_refreshToken', 'patient-a:device:token');
    fetchUpdateRecordPrefill.mockResolvedValue({ profileType: 'Employee', employeeDepartment: 'Stored department', emergencyContact1Name: 'Stored private contact' });
    await act(async () => root.render(<RecordUpdateForm />));
    expect(fetchUpdateRecordPrefill).not.toHaveBeenCalled();
    await clickButton('Dental Update');
    expect(fetchUpdateRecordPrefill).toHaveBeenCalledTimes(1);
    expect(fetchUpdateRecordPrefill).toHaveBeenCalledWith('dental');
    expect(container.querySelector('[placeholder="Contact Name"]').value).toBe('Stored private contact');
    localStorage.setItem('patient_refreshToken', 'patient-b:device:token');
    await act(async () => window.dispatchEvent(new StorageEvent('storage', { key: 'patient_refreshToken' })));
    expect(container.querySelector('[role="alert"]').textContent).toContain('Your sign-in changed');
    expect(container.querySelector('[placeholder="Contact Name"]')).toBeNull();
    expect(sessionStorage.getItem('mds:patient-record-draft:v2:patient-b:record-update')).toBeNull();
  });

  it.each(['Student', 'Employee'].flatMap(profileType => ['medical', 'dental', 'both'].map(scope => [profileType, scope])))('prefills %s personal fields for %s scope', async (profileType, scope) => {
    fetchUpdateRecordPrefill.mockResolvedValue({
      profileType, programId: '4', program: 'Synthetic program', schoolYear: 'Junior',
      employeeDepartment: 'Science', employeeRole: 'Teaching', employeePosition: 'Faculty',
      emergencyContact1Name: 'Stored primary', emergencyContact1Number: '09170000000',
      emergencyContact2Name: 'Stored secondary', emergencyContact2Address: 'Synthetic address',
    });
    await act(async () => root.render(<RecordUpdateForm forceRecordType={scope} />));
    expect(fetchUpdateRecordPrefill).toHaveBeenCalledWith(scope);
    expect(container.querySelector('[placeholder="Contact Name"]').value).toBe('Stored primary');
    expect(container.querySelector('[placeholder="Contact\'s home address"]').value).toBe('');
    if (profileType === 'Student') {
      expect(container.querySelector('[data-record-field="programId"]').value).toBe('Synthetic program');
      expect([...container.querySelectorAll('select')].some(select => select.value === 'Junior')).toBe(true);
    } else {
      expect(container.querySelector('[data-record-field="position"]').value).toBe('Faculty');
    }
  });

  it('blocks navigation after a failed load and supports retry', async () => {
    fetchUpdateRecordPrefill.mockRejectedValueOnce(new Error('Synthetic failure'));
    await act(async () => root.render(<RecordUpdateForm forceRecordType="both" />));
    expect(container.querySelector('[role="alert"]').textContent).toContain('could not be loaded');
    expect([...container.querySelectorAll('button')].find(button => button.textContent.includes('Next')).disabled).toBe(true);
    await clickButton('Try again');
    expect(container.textContent).toContain('Employment Information');
  });

  it('ignores a late response after the selected scope changes', async () => {
    let resolveMedical;
    fetchUpdateRecordPrefill.mockImplementation(scope => scope === 'medical'
      ? new Promise(resolve => { resolveMedical = resolve; })
      : Promise.resolve({ profileType: 'Student', program: 'Dental scope program', programId: '4' }));
    await act(async () => root.render(<RecordUpdateForm forceRecordType="medical" />));
    await act(async () => root.render(<RecordUpdateForm forceRecordType="dental" />));
    await act(async () => resolveMedical({ profileType: 'Employee', employeeDepartment: 'Old response' }));
    expect(container.textContent).toContain('School Information');
    expect(container.textContent).not.toContain('Employment Information');
  });

  it.each([
    [employee, 'Employment Information'],
    [{ __typename: 'StudentProfile', program: 'BS Computer Science', year: 'Freshman' }, 'School Information'],
  ])('keeps %s when choosing and changing scope', async (profile, heading) => {
    fetchUpdateRecordPrefill.mockResolvedValue(profile.__typename === 'EmployeeProfile' ? {
      profileType: 'Employee', employeeDepartment: profile.department, employeeRole: 'Other', employeePosition: profile.position, employeeCategoryOther: profile.employmentCategoryOther,
    } : { profileType: 'Student', program: profile.program, programId: '4', schoolYear: profile.year });

    await act(async () => root.render(<RecordUpdateForm />));
    await clickButton('Both Update');
    expect(container.textContent).toContain(heading);
    expect(container.querySelectorAll('.record-form-header nav[aria-label="Record progress"]')).toHaveLength(1);
    expect(container.querySelectorAll('.record-progress-track')).toHaveLength(4);
    await clickButton('Cancel');
    await clickButton('Medical Update');
    expect(container.textContent).toContain(heading);
    if (profile.__typename === 'EmployeeProfile') {
      expect(container.querySelector('[data-record-field="position"]').value).toBe('Consultant');
      expect(container.querySelector('[placeholder="Enter your employment category"]').value).toBe('Research officer');
    } else {
      const label = [...container.querySelectorAll('label')].find(el => el.textContent.startsWith('Student Category'));
      const category = label.control;
      expect(category.tagName).toBe('SELECT');
      expect(category.disabled).toBe(false);
      act(() => {
        category.value = 'Sophomore';
        category.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(category.value).toBe('Sophomore');
    }
  });

  it('waits for a delayed profile before offering category-specific fields', async () => {
    let resolveProfile;
    fetchUpdateRecordPrefill.mockReturnValue(new Promise(resolve => { resolveProfile = resolve; }));
    await act(async () => root.render(<RecordUpdateForm />));
    await clickButton('Dental Update');
    expect(container.textContent).not.toContain('School Information');
    expect(container.querySelector('[role="status"]').textContent).toContain('Loading your saved records');
    await act(async () => resolveProfile({ profileType: 'Employee', employeeDepartment: 'Facilities' }));
    expect(container.textContent).toContain('Employment Information');
  });

  it('waits for the update draft before starting a revision', async () => {
    const notes = 'Please update your emergency contact.';
    let resolvePrefill;
    getUpdateTicketStatus.mockResolvedValueOnce({ id: '12', status: 'Revision', scope: 'Both', notes });
    fetchUpdateRevisionPrefill.mockReturnValueOnce(new Promise(resolve => { resolvePrefill = resolve; }));
    axiosRequest.post.mockResolvedValueOnce({ data: { data: { getMyProfile: employee } } });

    await act(async () => root.render(<RecordUpdateForm />));
    const start = [...container.querySelectorAll('button')].find(button => button.textContent.includes('Preparing Revision'));
    expect(container.textContent).toContain('Corrections requested');
    expect(start.textContent).toContain('Preparing Revision');
    expect(start.disabled).toBe(true);
    await act(async () => resolvePrefill({ emergencyContact1Name: 'Saved Contact' }));
    const readyStart = [...container.querySelectorAll('button')].find(button => button.textContent.includes('Start Revision'));
    expect(readyStart.disabled).toBe(false);
    await act(async () => readyStart.click());
    expect(container.querySelector('[placeholder="Contact Name"]').value).toBe('Saved Contact');
  });

  it('restores an update draft and its selected record scope', async () => {
    localStorage.setItem('patient_refreshToken', 'synthetic-user:device:token');
    saveRecordFormDraft('record-update', {
      currentStep: 0,
      recordType: 'medical',
      formData: { emergencyContact1Name: 'Synthetic saved contact' },
    });
    axiosRequest.post.mockResolvedValueOnce({ data: { data: { getMyProfile: employee } } });

    await act(async () => root.render(<RecordUpdateForm />));
    expect(container.textContent).toContain('Saved draft restored.');
    expect(container.textContent).toContain('Update Medical Record');
    expect(container.querySelector('[placeholder="Contact Name"]').value).toBe('Synthetic saved contact');
  });

  it('restores a revision draft without replacing it with the older prefill', async () => {
    localStorage.setItem('patient_refreshToken', 'synthetic-user:device:token');
    getUpdateTicketStatus.mockResolvedValueOnce({ id: '12', status: 'Revision', scope: 'Medical', notes: 'Please update your contact.' });
    fetchUpdateRevisionPrefill.mockResolvedValueOnce({ emergencyContact1Name: 'Old server contact' });
    saveRecordFormDraft('record-update-revision', {
      currentStep: 0,
      recordType: 'medical',
      formData: { emergencyContact1Name: 'Synthetic revised contact' },
    });
    axiosRequest.post.mockResolvedValueOnce({ data: { data: { getMyProfile: employee } } });

    await act(async () => root.render(<RecordUpdateForm />));
    await act(async () => { await Promise.resolve(); });
    // A restored revision draft opens its saved step directly.
    expect(container.querySelector('[placeholder="Contact Name"]').value).toBe('Synthetic revised contact');
    expect(container.textContent).toContain('Saved draft restored.');
  });
});
