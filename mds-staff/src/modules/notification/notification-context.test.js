import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { StaffNotificationProvider, useStaffNotifications } from './notification-context';

jest.mock('@mdsystem/core/services/socket-service', () => ({
  createSocketService: () => ({ connect: async () => {}, on: jest.fn(), emit: jest.fn(), disconnect: jest.fn(), receivePendingNotifications: jest.fn() }),
}));
jest.mock('../../packages-core-adapter', () => ({ apiBaseUrlProvider: {}, tokenService: { TokenStorage: {} } }));
jest.mock('../../hooks/use-staff-profile', () => ({ useStaffProfile: () => ({ profile: null }) }));
jest.mock('../../context/use-banner', () => ({ useBanner: () => ({}) }));
jest.mock('../../context/settings-context', () => ({ getStaffSettings: () => ({ soundEnabled: false }) }));
jest.mock('../medical-inventory/medical-inventory-service', () => ({}));
jest.mock('../../context/use-staff-account', () => ({
  __esModule: true, default: () => mockAccount, getStaffAccountId: () => mockAccount,
}));
jest.mock('../../context/permissions-context', () => ({
  usePermissions: () => ({ branch: mockBranch, isLoading: mockLoading, verifiedAccount: mockAccount, hasPermission: mockHasPermission }),
}));

let mockAccount, mockBranch, mockLoading, mockHasPermission;

test('restores only history for the current staff account, branch, and permissions', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  const root = createRoot(host);
  mockAccount = 'staff-1';
  mockBranch = 'Manila';
  mockLoading = true;
  mockHasPermission = () => false;
  sessionStorage.setItem('staff_notifications:staff-1:Manila', JSON.stringify([
    { id: '1', title: 'Saved notice', type: 'general', unread: false },
    { id: '2', title: 'Restricted notice', type: 'record', unread: true },
  ]));

  function Consumer() {
    const { notifications, unreadCount } = useStaffNotifications();
    return <div>{notifications.map(item => item.title).join(', ')}|{unreadCount}</div>;
  }
  const render = () => act(async () => root.render(<StaffNotificationProvider><Consumer /></StaffNotificationProvider>));
  try {
    await render();
    expect(host.textContent).toBe('|0');
    mockLoading = false;
    await render();
    expect(host.textContent).toBe('Saved notice|0');
    for (const [account, branch] of [[null, 'Manila'], ['staff-2', 'Manila'], ['staff-1', 'QuezonCity']]) {
      mockAccount = account;
      mockBranch = branch;
      await render();
      expect(host.textContent).toBe('|0');
    }
    mockBranch = 'Manila';
    await render();
    expect(host.textContent).toBe('Saved notice|0');
  } finally {
    act(() => root.unmount());
    sessionStorage.clear();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
