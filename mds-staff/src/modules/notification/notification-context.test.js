jest.mock('react-router-dom', () => ({
  Link: ({ to, ...props }) => <a href={to} {...props} />,
}));
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { StaffNotificationProvider, useStaffNotifications } from './notification-context';

jest.mock('@mdsystem/core/services/socket-service', () => ({
  createSocketService: () => ({ connect: async () => {}, on: (event, callback) => mockHandlers.set(event, callback), emit: jest.fn(), disconnect: jest.fn(), receivePendingNotifications: jest.fn() }),
}));
jest.mock('../../packages-core-adapter', () => ({ apiBaseUrlProvider: {}, tokenService: { TokenStorage: {} } }));
jest.mock('../../hooks/use-staff-profile', () => ({ useStaffProfile: () => ({ profile: mockProfile }) }));
jest.mock('../../context/use-banner', () => ({ useBanner: () => ({}) }));
jest.mock('../../context/settings-context', () => ({ getStaffSettings: () => ({ soundEnabled: false }) }));
jest.mock('../medical-inventory/medical-inventory-service', () => ({
  fetchMedicalItems: async () => [{ id: 1, item_name: 'Fixture', isLowStock: true, lowStockBranches: [{ location: 'Casal', stock: 1 }] }],
  fetchAllBatchesForItems: async () => [],
}));
jest.mock('../medical-inventory/inventory-seed-data', () => ({ computeItemStats: items => items }));
const mockHandlers = new Map();
let mockProfile = null;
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

  let history;
  function Consumer() {
    history = useStaffNotifications();
    const { notifications, unreadCount } = history;
    return <div>{notifications.map(item => item.title).join(', ')}|{unreadCount}</div>;
  }
  const render = () => act(async () => root.render(<StaffNotificationProvider><Consumer /></StaffNotificationProvider>));
  try {
    await render();
    expect(host.textContent).toBe('|0');
    mockLoading = false;
    await render();
    expect(host.textContent).toBe('Saved notice|0');
    act(() => history.markAsUnread('1'));
    expect(host.textContent).toBe('Saved notice|1');
    sessionStorage.clear();
    for (const [account, branch] of [[null, 'Manila'], ['staff-2', 'Manila'], ['staff-1', 'QuezonCity']]) {
      mockAccount = account;
      mockBranch = branch;
      await render();
      expect(host.textContent).toBe('|0');
    }
    mockBranch = 'Manila';
    await render();
    expect(host.textContent).toBe('Saved notice|1');
    act(() => history.markAsRead('1'));
    expect(history.unreadCount).toBe(0);
    act(() => history.deleteNotification('1'));
    expect(host.textContent).toBe('|0');
    expect(localStorage.getItem('staff_notifications:staff-1:Manila')).toBe('[]');
  } finally {
    act(() => root.unmount());
    sessionStorage.clear();
    localStorage.clear();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('inventory actions survive sign-in and stay scoped to the account', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement('div'));
  mockProfile = { branch: 'Manila' };
  mockBranch = 'Manila';
  mockLoading = false;
  mockHasPermission = module => module === 'inventory';
  let history;
  function Consumer() {
    history = useStaffNotifications();
    return null;
  }
  const signIn = async account => {
    mockAccount = account;
    await act(async () => root.render(<StaffNotificationProvider><Consumer /></StaffNotificationProvider>));
  };
  try {
    await signIn('one');
    expect(history.unseenInventoryCount).toBe(1);
    const id = history.inventoryAlerts[0].id;
    act(() => history.setInventoryAction(id, 'read'));
    await signIn(null);
    await signIn('one');
    expect(history.unseenInventoryCount).toBe(0);
    act(() => history.setInventoryAction(id, 'unread'));
    expect(history.unseenInventoryCount).toBe(1);
    act(() => history.setInventoryAction(id, 'deleted'));
    expect(history.inventoryAlerts).toEqual([]);
    await signIn('two');
    expect(history.unseenInventoryCount).toBe(1);
    await signIn('one');
    expect(history.inventoryAlerts).toEqual([]);
  } finally {
    act(() => root.unmount());
    mockProfile = null;
    localStorage.clear();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('urgent staff alert links to the queue and clears when staff acknowledge', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  const root = createRoot(host);
  mockAccount = 'urgent-test';
  mockBranch = 'Manila';
  mockLoading = false;
  mockHasPermission = key => key === 'healthChat';
  try {
    await act(async () => root.render(<StaffNotificationProvider><div /></StaffNotificationProvider>));
    const created = mockHandlers.get('healthchat:ticket-created');
    await act(async () => created({ chat: { id: 41 } }));
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await act(async () => created({ chat: { id: 42, patientId: 101 }, urgentActionNeeded: true }));
    expect(host.querySelector('[role="alert"] a')?.getAttribute('href')).toBe('/health-chat');
    await act(async () => mockHandlers.get('healthchat:priority-changed')({ chatId: '42', urgentActionNeeded: false }));
    expect(host.querySelector('[role="alert"]')).toBeNull();
  } finally {
    act(() => root.unmount());
    localStorage.clear();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
