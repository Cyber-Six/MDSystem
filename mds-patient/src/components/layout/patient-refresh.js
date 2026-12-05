import { useEffect, useRef } from 'react';

const refreshEvent = 'mds:refresh-patient-module';

export function refreshPatientModule() {
  const requests = [];
  window.dispatchEvent(new CustomEvent(refreshEvent, {
    detail: refresh => requests.push(Promise.resolve().then(refresh)),
  }));
  return Promise.allSettled(requests);
}

export function usePatientRefresh(refresh) {
  const refreshRef = useRef(refresh);
  useEffect(() => { refreshRef.current = refresh; }, [refresh]);
  useEffect(() => {
    const listener = event => event.detail(() => refreshRef.current());
    window.addEventListener(refreshEvent, listener);
    return () => window.removeEventListener(refreshEvent, listener);
  }, []);
}

export function canStartRefresh(target, scrollArea) {
  if (scrollArea.scrollTop > 0 ||
      target.closest('input, textarea, button, a, select, [contenteditable], [role="dialog"]')) return false;
  for (let node = target; node && node !== scrollArea; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (node.scrollHeight > node.clientHeight && /auto|scroll/.test(style.overflowY)) return false;
  }
  return true;
}
