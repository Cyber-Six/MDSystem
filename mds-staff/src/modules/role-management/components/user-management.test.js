import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ActionContext } from '../../../context/action-gate';
import { fetchUserSessions, setUserSessionRevoked, setAllUserSessionsRevoked, fetchActiveRefreshTokenCount, fetchAllSessions, fetchMaxActiveUsersInHours, fetchUsers, setUserSuperiorStatus } from '../staff-service';
import UserManagement from './user-management';

jest.mock('../../../context/permissions-context', () => ({ usePermissions: () => ({ isAdmin: false }) }));
jest.mock('../../../components/profile/account-avatar', () => () => null);
jest.mock('./patient-activity-timeline', () => () => null);
jest.mock('../staff-service', () => ({
  fetchUserSessions: jest.fn(),
  setUserSessionRevoked: jest.fn(),
  setAllUserSessionsRevoked: jest.fn(),
  fetchActiveRefreshTokenCount: jest.fn(),
  fetchAllSessions: jest.fn(),
  fetchMaxActiveUsersInHours: jest.fn(),
  fetchUsers: jest.fn(),
  setUserSuperiorStatus: jest.fn(),
}));

test('Current Sessions loads on open and can be refreshed', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  fetchActiveRefreshTokenCount.mockResolvedValue(2);
  fetchMaxActiveUsersInHours.mockResolvedValue(1);
  fetchAllSessions.mockResolvedValue({
    sessions: [{ userId: '12', email: 'patient@example.test', numberOfSessions: 2, status: 'active' }],
    totalCount: 1,
  });

  try {
    await act(async () => root.render(
      <ActionContext.Provider value={() => true}>
        <UserManagement tab="active-sessions" />
      </ActionContext.Provider>
    ));
    expect(fetchActiveRefreshTokenCount).toHaveBeenCalledTimes(1);
    expect(fetchMaxActiveUsersInHours).toHaveBeenCalledWith(24);
    expect(fetchAllSessions).toHaveBeenCalledWith(0, 10);
    expect(container.textContent).toContain('patient accounts only');
    expect(container.querySelector('table').textContent).toContain('patient@example.test');

    const expiryWindow = container.querySelector('#active-users-days');
    await act(async () => {
      expiryWindow.value = '6';
      expiryWindow.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(fetchMaxActiveUsersInHours).toHaveBeenLastCalledWith(6);
    expect(fetchAllSessions).toHaveBeenCalledTimes(1);

    await act(async () => container.querySelector('button[aria-label="Refresh sessions"]').click());
    expect(fetchActiveRefreshTokenCount).toHaveBeenCalledTimes(2);
    expect(fetchMaxActiveUsersInHours).toHaveBeenLastCalledWith(6);
    expect(fetchAllSessions).toHaveBeenCalledTimes(2);
    expect(container.querySelector('table').textContent).toContain('patient@example.test');
  } finally {
    act(() => root.unmount());
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('Superior control displays save failures and uses the patient type returned by the server', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  fetchUsers.mockResolvedValue({
    users: [{ id: '12', name: 'Sample Patient', email: 'patient@example.test', type: 'Superior', status: 'Active', createdAt: new Date().toISOString(), hasOngoingSession: true }],
    totalCount: 1,
  });
  setUserSuperiorStatus
    .mockResolvedValueOnce({ ok: false, message: 'Unable to save patient profile.' })
    .mockResolvedValueOnce({ ok: true, patientType: 'Student' });
  const button = (label) => [...container.querySelectorAll('button')].find((element) => element.textContent.trim() === label);
  const allowedActions = (action) => ['users_allow_view', 'users_allow_superior'].includes(action);

  try {
    await act(async () => root.render(
      <ActionContext.Provider value={allowedActions}>
        <UserManagement tab="patients-list" />
      </ActionContext.Provider>
    ));
    expect(container.querySelector('tbody tr td:last-child').textContent).toBe('Uninitiated');
    expect(container.querySelector('tbody tr td:nth-child(5)').textContent).toContain('New Account');
    expect(container.querySelector('tbody tr td:nth-child(5)').textContent).toContain('Active (Ongoing)');
    expect(container.querySelector('tbody tr td:nth-child(5)').textContent).not.toContain('Locked');
    await act(async () => container.querySelector('tbody tr').click());
    expect(container.textContent).toContain('Uninitiated');
    await act(async () => button('Remove protection').click());
    await act(async () => button('Verify & Remove protection').click());
    expect(container.querySelector('[role="alert"]').textContent).toContain('Unable to save patient profile.');
    expect(button('Remove protection')).toBeDefined();

    await act(async () => button('Remove protection').click());
    await act(async () => button('Verify & Remove protection').click());
    expect(setUserSuperiorStatus).toHaveBeenLastCalledWith('12', false);
    expect(button('Mark as Protected')).toBeDefined();
    expect(container.querySelector('tbody tr td:nth-child(4)').textContent).toBe('Student');
  } finally {
    act(() => root.unmount());
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('Device sessions require confirmation, report failures and refresh the snapshot after success', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const deviceId = 'abcdef'.repeat(10);
  fetchAllSessions.mockResolvedValue({
    sessions: [{ userId: '12', email: 'patient@example.test', numberOfSessions: 1, status: 'active' }],
    totalCount: 1,
  });
  fetchUserSessions.mockResolvedValue({ sessions: [{ deviceId, status: 'active' }] });
  setUserSessionRevoked.mockResolvedValue({ ok: false, message: 'Session update failed' });
  setAllUserSessionsRevoked.mockResolvedValue({ ok: true });
  const click = label => act(async () => {
    Array.from(container.querySelectorAll('dialog button')).find(button => button.textContent.trim() === label).click();
  });
  const original = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  try {
    await act(async () => root.render(
      <ActionContext.Provider value={() => true}>
        <UserManagement tab="active-sessions" />
      </ActionContext.Provider>
    ));
    const initialCalls = fetchAllSessions.mock.calls.length;
    await act(async () => container.querySelector('tbody button').click());
    expect(container.querySelector('dialog[open] details code:last-child')).toBeTruthy();
    expect(container.querySelector('details > code').textContent).toBe(deviceId);
    await click('Revoke');
    await click('Cancel');
    expect(setUserSessionRevoked).not.toHaveBeenCalled();
    await click('Revoke');
    await click('Confirm revoke');
    expect(setUserSessionRevoked).toHaveBeenCalledWith('12', deviceId, true);
    expect(container.querySelector('dialog [role="alert"]').textContent).toBe('Session update failed');
    await click('Refresh');
    await click('Revoke all');
    expect(setAllUserSessionsRevoked).not.toHaveBeenCalled();
    await click('Confirm revoke all');
    expect(setAllUserSessionsRevoked).toHaveBeenCalledWith('12', true);
    expect(fetchAllSessions).toHaveBeenCalledTimes(initialCalls + 1);
    expect(container.querySelector('dialog li').textContent).toContain('Revoked');
  } finally {
    if (original) HTMLDialogElement.prototype.showModal = original;
    else delete HTMLDialogElement.prototype.showModal;
    act(() => root.unmount());
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
