import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import Dashboard from './Dashboard';
import { checkInitialRecordStatus, fetchRevisionPrefill } from '../services/emr-service';
import { usePatientNotifications } from '../modules/notification/notification-context';

jest.mock('../services/emr-service', () => ({
  checkInitialRecordStatus: jest.fn(), fetchRevisionPrefill: jest.fn(),
  getMyPatientType: jest.fn(async () => 'Student'), getPatientProfile: jest.fn(async () => null),
}));
jest.mock('react-router-dom', () => ({
  useNavigate: () => jest.fn(), useLocation: () => ({ pathname: '/' }),
  useMatch: () => null,
  Routes: ({ children }) => <div>{children}</div>, Route: () => null, Navigate: () => null,
}));
jest.mock('../components/layout/layout.jsx', () => ({ children }) => <div>{children}</div>);
jest.mock('../modules/notification/notification-context', () => ({ usePatientNotifications: jest.fn() }));
jest.mock('../modules/record-forms/initial-record/initial-record-modal.jsx', () => ({ isOpen, children }) => isOpen ? <div>{children}</div> : null);
jest.mock('../modules/record-forms/initial-record/initial-record-form-selector.jsx', () => ({ isRevision, revisionData, onComplete }) => (
  <div>
    {isRevision ? 'Revision form' : 'Initial form'} {revisionData?.personalInfo?.firstName}
    <button onClick={() => onComplete({ success: true, data: { submitStatus: isRevision ? 'RevisionSubmitted' : 'Pending' } })}>Finish submission</button>
  </div>
));

test('a revision invalidation opens the prefilled form without reloading or reapplying an existing draft', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  let status = { needsInitialRecord: true, status: 'Pending', credentialStatus: 'Unverified', ticketId: '1', scope: 'Both' };
  const listeners = new Map();
  const subscribe = jest.fn((event, callback) => { listeners.set(event, callback); return () => listeners.delete(event); });
  usePatientNotifications.mockReturnValue({ subscribe });
  checkInitialRecordStatus.mockImplementation(async () => ({ ...status }));
  fetchRevisionPrefill.mockResolvedValue({ personalInfo: { firstName: 'Synthetic' } });
  try {
    await act(async () => root.render(<Dashboard />));
    expect(host.textContent).toContain('Initial Record Submitted Successfully');
    status = { ...status, status: 'Revision', notes: null };
    await act(async () => { await listeners.get('record:statusInvalidated')(); });
    expect(host.textContent).toContain('Revision form Synthetic');
    expect(fetchRevisionPrefill).toHaveBeenCalledTimes(1);
    await act(async () => { await listeners.get('record:statusInvalidated')(); });
    expect(fetchRevisionPrefill).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount()); host.remove(); jest.clearAllMocks(); delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('waiting patients recover a missed revision signal on the next status check', async () => {
  jest.useFakeTimers();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  let status = { needsInitialRecord: true, status: 'Pending', credentialStatus: 'Unverified', ticketId: '2', scope: 'Both' };
  usePatientNotifications.mockReturnValue({ subscribe: jest.fn(() => () => {}) });
  checkInitialRecordStatus.mockImplementation(async () => ({ ...status }));
  fetchRevisionPrefill.mockResolvedValue({ personalInfo: { firstName: 'Synthetic' } });
  try {
    await act(async () => root.render(<Dashboard />));
    expect(host.textContent).toContain('Initial Record Submitted Successfully');
    status = { ...status, status: 'Revision' };
    await act(async () => jest.advanceTimersByTime(30000));
    expect(host.textContent).toContain('Revision form Synthetic');
  } finally {
    act(() => root.unmount()); host.remove(); jest.clearAllMocks(); jest.useRealTimers(); delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('a new signal during an in-flight read triggers a fresh status read', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const pending = { needsInitialRecord: true, status: 'Pending', credentialStatus: 'Unverified', ticketId: '3', scope: 'Both' };
  const revision = { ...pending, status: 'Revision' };
  let resolveRead;
  const listeners = new Map();
  usePatientNotifications.mockReturnValue({ subscribe: (event, callback) => { listeners.set(event, callback); return () => listeners.delete(event); } });
  checkInitialRecordStatus.mockImplementation(async () => pending);
  fetchRevisionPrefill.mockResolvedValue({ personalInfo: { firstName: 'Synthetic' } });
  try {
    await act(async () => root.render(<Dashboard />));
    checkInitialRecordStatus.mockImplementationOnce(() => new Promise(resolve => { resolveRead = resolve; }))
      .mockResolvedValue(revision);
    let first;
    await act(async () => { first = listeners.get('record:statusInvalidated')(); });
    await act(async () => { void listeners.get('record:statusInvalidated')(); resolveRead(pending); await first; });
    expect(host.textContent).toContain('Revision form Synthetic');
  } finally {
    act(() => root.unmount()); host.remove(); jest.clearAllMocks(); delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

test.each([
  ['InProgress', 'Initial Record Submitted Successfully'],
  ['Revision', 'Revision Submitted Successfully'],
])('submitting from %s immediately shows the confirmation and discards an older status read', async (status, heading) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const original = { needsInitialRecord: true, status, credentialStatus: 'Unverified', ticketId: '4', scope: 'Both' };
  const listeners = new Map();
  usePatientNotifications.mockReturnValue({ subscribe: (event, callback) => {
    listeners.set(event, callback);
    return () => listeners.delete(event);
  } });
  checkInitialRecordStatus.mockResolvedValue(original);
  fetchRevisionPrefill.mockResolvedValue({ personalInfo: { firstName: 'Synthetic' } });
  try {
    await act(async () => root.render(<Dashboard />));
    let resolveRead;
    checkInitialRecordStatus.mockImplementationOnce(() => new Promise(resolve => { resolveRead = resolve; }));
    const staleRefresh = listeners.get('record:statusInvalidated')();
    const callsBeforeSubmit = checkInitialRecordStatus.mock.calls.length;

    await act(async () => host.querySelector('button').click());
    expect(host.querySelector('h2').textContent).toBe(heading);
    expect(host.textContent).not.toContain('Finish submission');
    expect(checkInitialRecordStatus).toHaveBeenCalledTimes(callsBeforeSubmit);

    await act(async () => { resolveRead(original); await staleRefresh; });
    expect(host.querySelector('h2').textContent).toBe(heading);

    checkInitialRecordStatus.mockResolvedValue({ ...original, status: 'Approved', credentialStatus: 'Active', needsInitialRecord: false });
    await act(async () => { await listeners.get('record:statusInvalidated')(); });
    expect(host.textContent).not.toContain(heading);
    expect(host.textContent).not.toContain('Finish submission');
  } finally {
    act(() => root.unmount()); host.remove(); jest.clearAllMocks(); delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
