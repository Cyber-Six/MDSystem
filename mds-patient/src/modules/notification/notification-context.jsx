import React, { createContext, useContext, useEffect, useRef, useState, useCallback, useSyncExternalStore } from 'react';
import { createSocketService } from '@mdsystem/core/services/socket-service';
import { apiBaseUrlProvider, tokenService } from '../../packages-core-adapter';
import SettingsContext, { DEFAULT_SETTINGS as DEFAULT_PATIENT_SETTINGS } from '../../context/settings-context.jsx';
import { playNotificationSound } from '../../utils/notification-sound';

/**
 * Patient notification events emitted by the backend to this user.
 * Each entry maps a socket event name to a notification factory.
 */
const EVENT_MAP = {
  'appointment:responded': (data) => ({
    type: 'appointment',
    route: '/appointments',
    title: `Appointment ${data?.status === 'Approved' ? 'Confirmed' : data?.status ?? 'Updated'}`,
    message: data?.notes
      ? `Your appointment has been ${(data?.status ?? '').toLowerCase()}. Note: ${data.notes}`
      : `Your appointment has been ${(data?.status ?? '').toLowerCase()}.`,
  }),
  'appointment:attendance-recorded': () => ({
    type: 'appointment',
    route: '/appointments',
    title: 'Attendance Recorded',
    message: 'Your visit attendance has been recorded.',
  }),
  'healthchat:new-message': (data) => ({
    type: 'chat',
    route: '/health-chat',
    title: 'New Message',
    message: data?.message?.promptType === 'file'
      ? 'Your doctor sent an attachment.'
      : (data?.message?.text || data?.message?.content)
        ? `Doctor: ${String(data.message.text || data.message.content).slice(0, 80)}`
        : 'You have a new message from your doctor.',
  }),
  'healthchat:ticket-approved': () => ({
    type: 'chat',
    route: '/health-chat',
    title: 'Health Chat Approved',
    message: 'Your health chat request has been approved.',
  }),
  'healthchat:ticket-rejected': () => ({
    type: 'chat',
    route: '/health-chat',
    title: 'Health Chat Declined',
    message: 'Your health chat request was declined.',
  }),
  'healthchat:ticket-closed': () => ({
    type: 'chat',
    route: '/health-chat',
    title: 'Chat Session Closed',
    message: 'Your health chat session has been closed.',
  }),
  'medicine:request:approved': () => ({
    type: 'medicine',
    route: '/medicine-request',
    title: 'Medicine Request Approved',
    message: 'Your medicine request has been approved.',
  }),
  'medicine:request:rejected': () => ({
    type: 'medicine',
    route: '/medicine-request',
    title: 'Medicine Request Declined',
    message: 'Your medicine request was declined.',
  }),
  'medicine:request:cancelled': (data) => ({
    type: 'medicine',
    route: '/medicine-request',
    title: 'Medicine Request Cancelled',
    message: 'Your medicine request was cancelled.',
    refId: data?.requestId ?? null,
  }),
  'medicine:request:pending': () => ({
    type: 'medicine',
    route: '/medicine-request',
    title: 'Medicine Request Received',
    message: 'Your medicine request is now being processed.',
  }),
  // Older servers send this event for pickup as well as new prescriptions.
  'medicine:prescription:issued': (data) => data?.isNewPrescription === true ? ({
    type: 'medicine',
    route: '/medicine-request',
    title: 'Prescription Ready',
    message: 'A new prescription has been issued for you.',
  }) : null,
  'document:new': (data) => ({
    type: 'document',
    route: '/my-documents',
    title: 'New Document Available',
    message: data?.message || `A new ${data?.templateType || 'document'} has been issued for you.`,
  }),
  'document:requested': (data) => ({
    type: 'document',
    route: '/my-documents',
    title: 'Document Requested',
    message: data?.notes 
      ? `${data?.label || 'A document'}\nNote: ${data.notes}`
      : `${data?.label || 'A document'}`,
    refId: data?.documentId ?? null,
  }),
  'document:approved': (data) => ({
    type: 'document',
    route: '/my-documents',
    title: 'Document Approved',
    message: data?.message || (data?.notes
      ? `Your submitted document "${data?.label}" has been approved. Note: ${data.notes}`
      : `Your submitted document "${data?.label}" has been approved.`),
    refId: data?.documentId ?? null,
  }),
  'document:rejected': (data) => ({
    type: 'document',
    route: '/my-documents',
    title: 'Document Rejected',
    message: data?.message || (data?.notes
      ? `Your document "${data?.label}" was rejected. Reason: ${data.notes}`
      : `Your document "${data?.label}" was rejected. Please resubmit.`),
    refId: data?.documentId ?? null,
  }),
  'document:archived': (data) => ({
    type: 'document',
    route: '/my-documents',
    title: 'Document Archived',
    message: data?.message || 'Your document was archived.',
    refId: data?.documentId ?? null,
  }),
  'document:cancelled': (data) => ({
    type: 'document',
    route: '/my-documents',
    title: 'Document Request Cancelled',
    message: data?.message || `The request for "${data?.label || 'a document'}" has been cancelled.`,
    refId: data?.documentId ?? null,
  }),
  'updateTicket:statusChanged': (data) => {
    const status = String(data?.newStatus || '').trim();
    const normalizedStatus = status.toLowerCase();
    const notes = typeof data?.notes === 'string' ? data.notes.trim() : '';

    if (normalizedStatus === 'approved') {
      return {
        type: 'record',
        route: '/',
        title: 'Record Submission Approved',
        message: data?.message || (notes
          ? `Your submitted record has been approved. Staff notes: ${notes}`
          : 'Your submitted record has been approved.'),
      };
    }

    if (normalizedStatus === 'revision') {
      return {
        type: 'record',
        route: '/record-update',
        title: 'Record Revision Required',
        message: data?.message || (notes
          ? `Your submitted record needs revision. Staff notes: ${notes}`
          : 'Your submitted record needs revision. Please review your form and resubmit.'),
      };
    }

    if (normalizedStatus === 'rejected') {
      return {
        type: 'record',
        route: '/record-update',
        title: 'Record Submission Rejected',
        message: data?.message || (notes
          ? `Your submitted record was rejected. Reason: ${notes}`
          : 'Your submitted record was rejected. Please contact the clinic for guidance.'),
      };
    }

    return {
      type: 'record',
      route: '/record-update',
      title: `Record Update ${status || 'Updated'}`,
      message: data?.message || `Your record update request has been ${status ? status.toLowerCase() : 'updated'}.`,
    };
  },
  'staff:notification': (data) => {
    // Parse message field which may contain JSON with title and body
    let title = 'Message from Staff';
    let message = '';
    
    if (data?.message) {
      // Try to parse as JSON first
      if (typeof data.message === 'string' && data.message.startsWith('{')) {
        try {
          const parsed = JSON.parse(data.message);
          title = parsed.title || title;
          message = parsed.body || '';
        } catch {
          // If parsing fails, use message as-is
          message = data.message;
        }
      } else {
        message = data.message;
      }
    }
    
    // Include sender name if available
    const senderName = data?.fromName || 'Staff Member';
    
    return {
      type: 'general',
      route: null, // No specific route for general notifications
      title: title,
      message: message,
      senderName: senderName, // Include sender information
    };
  },
};

const EVENT_MODULE_MAP = {
  'appointment:responded': 'appointments',
  'appointment:attendance-recorded': 'appointments',
  'healthchat:new-message': 'healthChat',
  'healthchat:ticket-approved': 'healthChat',
  'healthchat:ticket-rejected': 'healthChat',
  'healthchat:ticket-closed': 'healthChat',
  'medicine:request:approved': 'medicineRequests',
  'medicine:request:rejected': 'medicineRequests',
  'medicine:request:cancelled': 'medicineRequests',
  'medicine:request:pending': 'medicineRequests',
  'medicine:prescription:issued': 'medicineRequests',
  'document:new': 'documents',
  'document:requested': 'documents',
  'document:approved': 'documents',
  'document:rejected': 'documents',
  'document:archived': 'documents',
  'document:cancelled': 'documents',
  'updateTicket:statusChanged': 'emr',
  'staff:notification': 'general',
};

function getStorageKey() {
  const patientId = tokenService.TokenStorage.getRefreshToken()?.split(':')[0];
  return patientId ? `patient_notifications:${patientId}` : null;
}
const MAX_NOTIFICATIONS = 50;

function loadPersistedNotifications(storageKey) {
  try {
    const raw = storageKey && (localStorage.getItem(storageKey) || sessionStorage.getItem(storageKey));
    const records = raw ? JSON.parse(raw) : [];
    return Array.isArray(records) ? records.slice(0, MAX_NOTIFICATIONS) : [];
  } catch {
    return null;
  }
}

function persistNotifications(storageKey, notifications) {
  try {
    if (!storageKey) return false;
    localStorage.setItem(storageKey, JSON.stringify(notifications.slice(0, MAX_NOTIFICATIONS)));
    return true;
  } catch {
    return false;
  }
}

/** @type {React.Context} */
const NotificationContext = createContext(null);

function subscribeToSession(change) {
  window.addEventListener('storage', change);
  window.addEventListener('mds:auth-changed', change);
  return () => {
    window.removeEventListener('storage', change);
    window.removeEventListener('mds:auth-changed', change);
  };
}

export function PatientNotificationProvider({ children }) {
  const storageKey = useSyncExternalStore(subscribeToSession, getStorageKey);
  useEffect(() => {
    try {
      sessionStorage.removeItem('patient_notifications');
    } catch {
      // Storage may be unavailable.
    }
  }, []);
  return <PatientSessionNotifications key={storageKey ?? 'signed-out'} storageKey={storageKey}>{children}</PatientSessionNotifications>;
}

function PatientSessionNotifications({ children, storageKey }) {
  const settingsContext = useContext(SettingsContext);
  const [notifications, setNotifications] = useState(() => loadPersistedNotifications(storageKey) ?? []);
  const notificationsRef = useRef(notifications);
  const socketRef = useRef(null);
  const subscribersRef = useRef({});
  const settingsRef = useRef(settingsContext?.settings ?? DEFAULT_PATIENT_SETTINGS);

  useEffect(() => {
    settingsRef.current = settingsContext?.settings ?? DEFAULT_PATIENT_SETTINGS;
  }, [settingsContext]);

  const showNotifications = useCallback((next) => {
    notificationsRef.current = next;
    setNotifications(next);
  }, []);

  useEffect(() => {
    if (!storageKey) return;
    const syncHistory = (event) => {
      if (event.storageArea !== localStorage || (event.key !== storageKey && event.key !== null)) return;
      if (storageKey !== getStorageKey()) return;
      const saved = loadPersistedNotifications(storageKey);
      if (saved) showNotifications(saved);
    };
    window.addEventListener('storage', syncHistory);
    return () => window.removeEventListener('storage', syncHistory);
  }, [showNotifications, storageKey]);

  const updateHistory = useCallback((update) => {
    if (!storageKey || storageKey !== getStorageKey()) return { saved: false, changed: false };
    const stored = loadPersistedNotifications(storageKey);
    const previous = stored ?? notificationsRef.current;
    const next = update(previous);
    const saved = persistNotifications(storageKey, next);
    showNotifications(next);
    return { saved, changed: next !== previous };
  }, [showNotifications, storageKey]);

  const isWebNotificationEnabled = useCallback((event, data) => {
    const activeSettings = settingsRef.current ?? DEFAULT_PATIENT_SETTINGS;
    const moduleKey = data?.type === 'dental_grading_completed' ? 'emr' : (EVENT_MODULE_MAP[event] || 'general');
    return (activeSettings.moduleChannels?.[moduleKey]?.web ?? activeSettings.channels?.web) !== false;
  }, []);

  const addNotification = useCallback((event, data, receipt) => {
    const factory = EVENT_MAP[event];
    if (!factory) return;
    if (!isWebNotificationEnabled(event, data)) return;

    const notif = factory(data);
    if (!notif) return;
    const entry = {
      id: receipt?.notificationId ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      ...notif,
      time: new Date().toISOString(),
      unread: true,
    };

    const { saved, changed } = updateHistory((prev) => {
      if (prev.some(item => item.id === entry.id)) return prev;
      return [entry, ...prev].slice(0, MAX_NOTIFICATIONS);
    });

    // Play notification sound honoring global patient sound settings.
    const s = settingsRef.current ?? DEFAULT_PATIENT_SETTINGS;
    if (changed && s.soundEnabled) {
      playNotificationSound(s.soundVolume, s.notificationSound || 'synthesis');
    }
    return saved;
  }, [isWebNotificationEnabled, updateHistory]);

  const markAsRead = useCallback((id) => {
    updateHistory(prev => prev.map(n => n.id === id ? { ...n, unread: false } : n));
  }, [updateHistory]);

  const markAllAsRead = useCallback(() => {
    updateHistory(prev => prev.map(n => ({ ...n, unread: false })));
  }, [updateHistory]);

  const clearAll = useCallback(() => {
    updateHistory(() => []);
  }, [updateHistory]);

  // Connect socket for patient notifications and silent status updates.
  useEffect(() => {
    let isMounted = true;
    let service = null;

    const connect = async () => {
      service = createSocketService({
        getApiBaseUrl: apiBaseUrlProvider.getApiBaseUrl,
        getToken: () => tokenService.TokenStorage.getAccessToken(),
        onAuthError: async () => { await tokenService.refreshAccessToken(); },
        options: {
          reconnectionDelay: 1000,
          reconnectionDelayMax: 10000,
          reconnectionAttempts: 10,
          transports: ['websocket', 'polling'],
        },
      });

      try {
        await service.connect();
      } catch {
        // Auth failed or network error — bail out silently
        return;
      }

      if (!isMounted) {
        service.disconnect();
        return;
      }

      socketRef.current = service;

      [...Object.keys(EVENT_MAP), 'medicine:request:dispensed'].forEach((event) => {
        service.on(event, (data, receipt) => {
          if (!isMounted || storageKey !== getStorageKey()) return false;
          const saved = addNotification(event, data, receipt);
          const subs = subscribersRef.current[event];
          if (subs) subs.forEach((cb) => cb(data));
          return saved;
        });
      });
      service.on('record:statusInvalidated', (data) => {
        if (!isMounted || storageKey !== getStorageKey()) return;
        subscribersRef.current['record:statusInvalidated']?.forEach(callback => callback(data));
      });
      // Re-read state after reconnecting: live invalidations can be missed offline.
      service.on('connect', () => {
        if (isMounted && storageKey === getStorageKey()) {
          subscribersRef.current['record:statusInvalidated']?.forEach(callback => callback());
        }
      });
      if (isMounted && storageKey === getStorageKey()) {
        subscribersRef.current['record:statusInvalidated']?.forEach(callback => callback());
      }
      service.receivePendingNotifications();
    };

    if (storageKey) connect();

    return () => {
      isMounted = false;
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const subscribe = useCallback((event, callback) => {
    const subs = subscribersRef.current;
    if (!subs[event]) subs[event] = new Set();
    subs[event].add(callback);
    return () => subs[event].delete(callback);
  }, []);

  const unreadCount = notifications.filter((n) => n.unread).length;

  return (
    <NotificationContext.Provider value={{ notifications, unreadCount, markAsRead, markAllAsRead, clearAll, subscribe }}>
      {children}
    </NotificationContext.Provider>
  );
}

export function usePatientNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('usePatientNotifications must be used inside PatientNotificationProvider');
  return ctx;
}
