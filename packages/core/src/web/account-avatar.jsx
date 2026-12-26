import React, { useEffect, useState } from 'react';
import { normalizeAvatar, ProfileAvatar } from './profile-avatar';

export function createAccountAvatar(axiosRequest) {
  // Coalesce lists and repeated message senders into one request per render batch.
  const pending = new Map();
  const cache = new Map();
  let scheduled = false;

  function flush() {
    scheduled = false;
    const batch = [...pending].filter(([, entry]) => !entry.loading);
    while (batch.length) {
      const entries = batch.splice(0, 100);
      const ids = entries.map(([id, entry]) => {
        entry.loading = true;
        return id;
      });
      axiosRequest.post('/settings/avatars', { ids }).then(({ data }) => {
        for (const [id, entry] of entries) {
          const avatar = data?.avatars?.[id];
          if (!avatar) continue;
          if (cache.size >= 500) cache.delete(cache.keys().next().value);
          cache.set(id, { avatar, expires: Date.now() + 60000 });
          entry.listeners.forEach(update => update({ id, avatar }));
        }
      }).catch(() => {
        // Leave the stable generated portrait in place during outages.
      }).finally(() => ids.forEach(id => pending.delete(id)));
    }
  }

  return function AccountAvatar({ userId, size = '100%' }) {
    const id = Number(userId);
    const [result, setResult] = useState(null);
    useEffect(() => {
      if (!Number.isInteger(id) || id <= 0 || id > 2147483647 || cache.get(id)?.expires > Date.now()) return;
      if (!pending.has(id)) pending.set(id, { listeners: new Set() });
      const entry = pending.get(id);
      entry.listeners.add(setResult);
      if (!scheduled) {
        scheduled = true;
        queueMicrotask(flush);
      }
      return () => entry.listeners.delete(setResult);
    }, [id]);
    const avatar = cache.get(id)?.avatar ?? (result?.id === id ? result.avatar : null);
    return <ProfileAvatar avatar={avatar || normalizeAvatar(null, String(userId))} size={size} />;
  };
}
