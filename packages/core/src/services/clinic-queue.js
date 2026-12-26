// Serialize refreshes so an older response cannot overwrite a newer ticket.
export function watchClinicQueue({ load, receive, failed, subscribe = undefined, refreshMs = 20000 }) {
  let stopped = false, pending = false, again = false, timer;
  async function refresh() {
    if (stopped) return;
    if (pending) { again = true; return; }
    clearTimeout(timer);
    pending = true;
    try {
      const value = await load();
      if (!stopped) {
        receive(value);
        if (value.enabled === false) { stop(); return; }
        if (Number.isInteger(value.refreshMs)) refreshMs = value.refreshMs;
      }
    } catch (error) {
      if (!stopped) failed(error);
    } finally {
      pending = false;
      if (!stopped) timer = setTimeout(refresh, again ? 0 : Math.max(5000, refreshMs));
      again = false;
    }
  }
  const unsubscribe = subscribe?.('clinic-queue:changed', refresh);
  function stop() {
    stopped = true;
    clearTimeout(timer);
    unsubscribe?.();
  }
  refresh();
  return { refresh, stop };
}

export function queueMessage(visit) {
  switch (visit.state) {
    case 'Called': return 'Your number has been called. Please go to the clinic desk.';
    case 'Skipped': return 'Please check in with the clinic desk to be called again.';
    case 'Waiting': return visit.ahead
      ? visit.ahead + ' ahead · About ' + visit.estimate + ' min. Priority cases may change the wait.'
      : 'Next in the waiting line. Please stay nearby.';
    default: return visit.state;
  }
}
