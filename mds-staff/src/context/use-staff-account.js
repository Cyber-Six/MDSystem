import { useSyncExternalStore } from 'react';
import { TokenStorage } from '../packages-core-adapter';

export function getStaffAccountId() {
  const token = TokenStorage?.getRefreshToken();
  if (!TokenStorage?.validateRefreshToken(token)) return null;
  const id = token.split(':', 1)[0];
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id) ? id : null;
}

function subscribe(listener) {
  window.addEventListener('mds:auth-changed', listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener('mds:auth-changed', listener);
    window.removeEventListener('storage', listener);
  };
}

export default function useStaffAccount() {
  return useSyncExternalStore(subscribe, getStaffAccountId);
}
