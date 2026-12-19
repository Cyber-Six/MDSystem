import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ActionContext } from '../../../context/action-gate';
import { fetchActiveRefreshTokenCount, fetchAllSessions, fetchMaxActiveUsersInHours, fetchUsers, setUserSuperiorStatus } from '../staff-service';
import UserManagement from './user-management';

jest.mock('../../../context/permissions-context', () => ({ usePermissions: () => ({ isAdmin: false }) }));
jest.mock('./patient-activity-timeline', () => () => null);
jest.mock('../staff-service', () => ({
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
