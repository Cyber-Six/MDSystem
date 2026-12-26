// The same owner-only API is used by the patient portal and the Expo screen.
export function engagementSession(api, render) {
  let active = true;
  let busy = false;
  let data = { tasks: [], visits: [], topics: [], responses: [] };
  async function run(path, body) {
    if (busy || !active) return;
    busy = true;
    render({ ...data, busy });
    let notice = '';
    try {
      if (path) {
        await api.post('/engagement/' + path, body);
        notice = path === 'feedback' ? 'Thank you for rating your visit.' : 'Response saved.';
      }
      const result = await api.get('/engagement/mine');
      if (!Array.isArray(result.data?.tasks) || !Array.isArray(result.data?.visits)) {
        throw new Error('Invalid engagement data');
      }
      data = result.data;
      if (active) render({ ...data, notice, busy: false });
    } catch (err) {
      const status = err.response?.status;
      data = { tasks: [], visits: [], topics: [], responses: [] };
      const error = status === 409 ? 'This item changed. Refresh before trying again.'
        : 'Follow-ups unavailable. Refresh to try again.';
      if (active) render({ ...data, notice, error: status === 404 ? '' : error, busy: false });
    } finally { busy = false; }
  }
  return {
    refresh: () => run(),
    respond: (task, response) => run('respond', { id: task.id, version: task.version, response }),
    rate: (visit, rating, topic) => run('feedback', { id: visit.id, source: visit.source, rating, topic }),
    stop: () => { active = false; },
  };
}

export const responseLabels = {
  Acknowledged: 'Acknowledge',
  'Contact requested': 'Request contact',
  Declined: 'Decline',
};
export function visitLabel(item) {
  return [item.clinic === 'QuezonCity' ? 'Quezon City' : item.clinic,
    new Date((item.due || item.day) + 'T00:00:00').toLocaleDateString('en-PH', { month:'short',day:'numeric',year:'numeric' })].join(' · ');
}
