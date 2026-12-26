import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createSocketService } from '@mdsystem/core/services/socket-service';
import { PatientNotificationProvider, usePatientNotifications } from './notification-context';

jest.mock('@mdsystem/core/services/socket-service', () => ({ createSocketService: jest.fn() }));
jest.mock('../../packages-core-adapter', () => ({
  apiBaseUrlProvider: {},
  tokenService: { TokenStorage: { getRefreshToken: () => globalThis.localStorage.getItem('patient_refreshToken') } },
}));
jest.mock('../../context/settings-context.jsx', () => ({
  __esModule: true,
  default: require('react').createContext({
    settings: { soundEnabled: false, channels: { web: false }, moduleChannels: { medicineRequests: { web: true } } },
  }),
  DEFAULT_SETTINGS: {},
}));

test('renders allowed notices and refreshes subscribers without sharing history across patient sessions', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const rootElement = document.createElement('div');
  const root = createRoot(rootElement);
  const listeners = new Map();
  const noticeConsumer = jest.fn();
  const dispenseConsumer = jest.fn();
  createSocketService.mockImplementation(() => ({
    connect: async () => {},
    disconnect: () => listeners.clear(),
    on: (event, handler) => listeners.set(event, handler),
    receivePendingNotifications: jest.fn(),
  }));

  let history;
  function Consumer() {
    history = usePatientNotifications();
    const { notifications, subscribe } = history;
    React.useEffect(() => subscribe('document:archived', noticeConsumer), [subscribe]);
    React.useEffect(() => subscribe('record:statusInvalidated', noticeConsumer), [subscribe]);
    React.useEffect(() => subscribe('medicine:request:dispensed', dispenseConsumer), [subscribe]);
    React.useEffect(() => subscribe('medicine:prescription:issued', dispenseConsumer), [subscribe]);
    return notifications.map(notice => notice.title).join(', ');
  }

  const signIn = id => {
    localStorage.setItem('patient_refreshToken', `${id}:device:token`);
    window.dispatchEvent(new Event('mds:auth-changed'));
  };

  try {
    sessionStorage.setItem('patient_notifications', JSON.stringify([{ title: 'Legacy notice' }]));
    signIn('synthetic-first');
    await act(async () => root.render(<PatientNotificationProvider><Consumer /></PatientNotificationProvider>));
    expect(sessionStorage.getItem('patient_notifications')).toBeNull();

    act(() => listeners.get('medicine:request:cancelled')({ requestId: 5 }, { notificationId: 'queued-5' }));
    expect(rootElement.textContent).toBe('Medicine Request Cancelled');
    act(() => listeners.get('document:archived')({ documentId: 6 }));
    expect(noticeConsumer).toHaveBeenCalledWith({ documentId: 6 });
    expect(rootElement.textContent).toBe('Medicine Request Cancelled');
    act(() => listeners.get('record:statusInvalidated')({}));
    expect(noticeConsumer).toHaveBeenCalledWith({});
    expect(rootElement.textContent).toBe('Medicine Request Cancelled');

    act(() => listeners.get('medicine:request:dispensed')({ requestId: 5 }));
    expect(dispenseConsumer).toHaveBeenCalledWith({ requestId: 5 });
    expect(rootElement.textContent).toBe('Medicine Request Cancelled');

    act(() => listeners.get('medicine:prescription:issued')({ transactionId: 12 }));
    expect(dispenseConsumer).toHaveBeenCalledWith({ transactionId: 12 });
    expect(rootElement.textContent).toBe('Medicine Request Cancelled');

    act(() => listeners.get('medicine:prescription:issued')({ transactionId: 13, isNewPrescription: true }));
    expect(rootElement.textContent).toBe('Prescription Ready, Medicine Request Cancelled');

    act(() => history.markAsRead('queued-5'));
    expect(history.unreadCount).toBe(1);
    await act(async () => {
      localStorage.removeItem('patient_refreshToken');
      window.dispatchEvent(new Event('mds:auth-changed'));
    });
    expect(rootElement.textContent).toBe('');
    await act(async () => signIn('synthetic-second'));
    expect(rootElement.textContent).toBe('');
    sessionStorage.clear();
    await act(async () => signIn('synthetic-first'));
    expect(rootElement.textContent).toBe('Prescription Ready, Medicine Request Cancelled');
    expect(history.unreadCount).toBe(1);
    act(() => history.markAsUnread('queued-5'));
    expect(history.unreadCount).toBe(2);
    act(() => history.deleteNotification('queued-5'));
    await act(async () => signIn('synthetic-second'));
    await act(async () => signIn('synthetic-first'));
    expect(rootElement.textContent).toBe('Prescription Ready');
    expect(history.unreadCount).toBe(1);
  } finally {
    act(() => root.unmount());
    sessionStorage.clear();
    localStorage.clear();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});
