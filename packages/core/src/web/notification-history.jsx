import React, { useCallback, useEffect, useRef, useState } from 'react';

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
    sessionStorage.removeItem(storageKey);
    return true;
  } catch {
    return false;
  }
}

// Each portal remounts the provider when the account or branch key changes.
export function useNotificationHistory(storageKey, isCurrent) {
  const [notifications, setNotifications] = useState(() => loadPersistedNotifications(storageKey) ?? []);
  const notificationsRef = useRef(notifications);
  useEffect(() => {
    if (!storageKey || !isCurrent()) return;
    try {
      if (sessionStorage.getItem(storageKey) && !localStorage.getItem(storageKey)) {
        persistNotifications(storageKey, notificationsRef.current);
      }
    } catch {
      // Private browsing may disable storage.
    }
  }, [storageKey, isCurrent]);

  const showNotifications = useCallback((next) => {
    notificationsRef.current = next;
    setNotifications(next);
  }, []);

  useEffect(() => {
    if (!storageKey) return;
    const syncHistory = (event) => {
      if (event.storageArea !== localStorage || (event.key !== storageKey && event.key !== null)) return;
      if (!isCurrent()) return;
      const saved = loadPersistedNotifications(storageKey);
      if (saved) showNotifications(saved);
    };
    window.addEventListener('storage', syncHistory);
    return () => window.removeEventListener('storage', syncHistory);
  }, [showNotifications, storageKey, isCurrent]);

  const updateHistory = useCallback((update) => {
    if (!storageKey || !isCurrent()) return { saved: false, changed: false };
    const stored = loadPersistedNotifications(storageKey);
    const previous = stored ?? notificationsRef.current;
    const next = update(previous);
    if (next === previous) return { saved: stored !== null, changed: false };
    const saved = persistNotifications(storageKey, next);
    showNotifications(next);
    return { saved, changed: true };
  }, [showNotifications, storageKey, isCurrent]);

  const addEntry = useCallback(entry => updateHistory(prev =>
    prev.some(item => item.id === entry.id) ? prev : [entry, ...prev].slice(0, MAX_NOTIFICATIONS)
  ), [updateHistory]);

  const deleteNotification = useCallback(id => {
    updateHistory(prev => prev.filter(item => item.id !== id));
  }, [updateHistory]);

  const markAsUnread = useCallback(id => {
    updateHistory(prev => prev.map(n => n.id === id ? { ...n, unread: true } : n));
  }, [updateHistory]);

  const markAsRead = useCallback((id) => {
    updateHistory(prev => prev.map(n => n.id === id ? { ...n, unread: false } : n));
  }, [updateHistory]);

  const markAllAsRead = useCallback(() => {
    updateHistory(prev => prev.map(n => ({ ...n, unread: false })));
  }, [updateHistory]);

  const clearAll = useCallback(() => {
    updateHistory(() => []);
  }, [updateHistory]);

  return { notifications, addEntry, updateHistory, markAsRead, markAsUnread, markAllAsRead, deleteNotification, clearAll };
}

export function NotificationActions({ notice, markAsRead, markAsUnread, deleteNotification }) {
  return (
    <div className="flex items-center justify-end gap-1 px-2 pb-1 text-xs font-medium">
      <button type="button" className="cursor-pointer rounded-lg border-0 bg-transparent px-3 py-2 text-primary-700 hover:underline dark:text-primary-300"
        onClick={() => (notice.unread ? markAsRead : markAsUnread)(notice.id)}>
        {notice.unread ? 'Mark as read' : 'Mark as unread'}
      </button>
      <button type="button" className="cursor-pointer rounded-lg border-0 bg-transparent px-3 py-2 text-red-700 hover:underline dark:text-red-300"
        onClick={() => deleteNotification(notice.id)}>
        Delete
      </button>
    </div>
  );
}
