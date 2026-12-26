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
export function useNotificationHistory(storageKey, isCurrent, api) {
  const [automated, setAutomated] = useState([]);
  const generation = useRef(0);
  useEffect(() => {
    if (!api || !storageKey) return;
    let disposed = false;
    async function refresh() {
      if (document.hidden || !isCurrent()) return;
      const request = ++generation.current;
      try {
        const { data } = await api.get('/automation-inbox');
        if (disposed || request !== generation.current || !isCurrent() || !Array.isArray(data)) return;
        setAutomated(data.map(row => ({
          ...row, type: ['automation:reminders', 'automation:followups'].includes(row.event) ? 'appointment' : 'automation',
          route: ['automation:reminders', 'automation:followups'].includes(row.event) ? '/appointments' : null,
        })));
      } catch {
        // Retry on focus or on the next poll.
      }
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      disposed = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [api, storageKey, isCurrent]);

  const changeRemote = useCallback((ids, action) => {
    if (!ids.length || !api || !isCurrent()) return;
    ++generation.current;
    api.patch('/automation-inbox', { ids, action }).then(() => {
      if (!isCurrent()) return;
      ++generation.current;
      setAutomated(prev => action === 'delete' ? prev.filter(n => !ids.includes(n.id))
        : prev.map(n => ids.includes(n.id) ? { ...n, unread: action === 'unread' } : n));
    }).catch(() => {}); // Leave the original state visible on failure.
  }, [api, isCurrent]);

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
    if (automated.some(n => n.id === id)) return changeRemote([id], 'delete');
    updateHistory(prev => prev.filter(item => item.id !== id));
  }, [updateHistory, automated, changeRemote]);

  const markAsUnread = useCallback(id => {
    if (automated.some(n => n.id === id)) return changeRemote([id], 'unread');
    updateHistory(prev => prev.map(n => n.id === id ? { ...n, unread: true } : n));
  }, [updateHistory, automated, changeRemote]);

  const markAsRead = useCallback((id) => {
    if (automated.some(n => n.id === id)) return changeRemote([id], 'read');
    updateHistory(prev => prev.map(n => n.id === id ? { ...n, unread: false } : n));
  }, [updateHistory, automated, changeRemote]);

  const markAllAsRead = useCallback(() => {
    changeRemote(automated.map(n => n.id), 'read');
    updateHistory(prev => prev.map(n => ({ ...n, unread: false })));
  }, [updateHistory, automated, changeRemote]);

  const clearAll = useCallback(() => {
    changeRemote(automated.map(n => n.id), 'delete');
    updateHistory(() => []);
  }, [updateHistory, automated, changeRemote]);

  return { notifications, automated, addEntry, updateHistory, markAsRead, markAsUnread, markAllAsRead, deleteNotification, clearAll };
}

export function NotificationActions({ notice, markAsRead, markAsUnread, deleteNotification }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-1 px-2 pb-1 text-xs font-medium">
      <button type="button" className="max-w-full cursor-pointer rounded-lg border-0 bg-transparent px-2 py-2 text-right text-primary-700 hover:underline dark:text-primary-300"
        onClick={() => (notice.unread ? markAsRead : markAsUnread)(notice.id)}>
        {notice.unread ? 'Mark as read' : 'Mark as unread'}
      </button>
      <button type="button" className="cursor-pointer rounded-lg border-0 bg-transparent px-2 py-2 text-red-700 hover:underline dark:text-red-300"
        onClick={() => deleteNotification(notice.id)}>
        Delete
      </button>
    </div>
  );
}
