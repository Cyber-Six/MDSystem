import React, { useEffect, useState } from 'react';
import { axiosRequest } from '../../../packages-core-adapter';

const field = 'rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-600 dark:bg-neutral-800';
const button = 'rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700 disabled:opacity-50';
const panel = 'rounded-xl border border-neutral-200 p-4 dark:border-neutral-700';
const filters = { Open: 'All open', Mine: 'My tasks', Requests: 'Contact requests', Overdue: 'Overdue', Missed: 'Missed visits', Closed: 'Closed' };
const dateLabel = value => new Date(value + 'T00:00:00').toLocaleDateString('en-PH', { month:'short',day:'numeric',year:'numeric' });

export default function PatientEngagement() {
  const [config, setConfig] = useState(null);
  const [clinic, setClinic] = useState('');
  const [filter, setFilter] = useState('Open');
  const [page, setPage] = useState(0);
  const [board, setBoard] = useState(null);
  const [revision, reload] = useState(0);
  const [identifier, setIdentifier] = useState('');
  const [selection, select] = useState(null);
  const [kind, setKind] = useState('Follow-up');
  const [due, setDue] = useState('');
  const [consultation, setConsultation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    axiosRequest.get('/engagement/config').then(({ data }) => {
      if (active) { setConfig(data); setClinic(data.clinics[0] || ''); }
    }).catch(() => { if (active) setError('Patient engagement is unavailable. Reopen this tab to retry.'); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!clinic) return;
    let active = true;
    setBoard(null);
    axiosRequest.get('/engagement', { params: { clinic, filter, page } }).then(({ data }) => {
      if (active) setBoard(data);
    }).catch(() => { if (active) setError('Unable to load tasks. Check your clinic access and refresh.'); });
    return () => { active = false; };
  }, [clinic,filter,page,revision]);

  function reset() {
    select(null);
    setNotice('');
    setError('');
    setIdentifier('');
  }

  async function send(endpoint, payload, row) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data } = await axiosRequest.post('/engagement/' + endpoint, { clinic, ...payload });
      if (endpoint === 'inspect') {
        select({ ...data, source:payload, row });
        setKind(payload.slot ? 'Missed visit' : 'Follow-up');
        setDue('');
        setConsultation('');
      } else {
        reset();
        setNotice(endpoint === 'tasks' ? 'Task #' + data.id + ' created and assigned to you.' : 'Task #' + data.id + ' updated.');
        if (endpoint === 'tasks') setFilter('Mine');
        setPage(0);
        reload(n => n + 1);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to save or load the task. Refresh and try again.');
      if ([403,409].includes(err.response?.status)) { select(null); reload(n => n + 1); }
    } finally { setBusy(false); }
  }

  if (!clinic) return <p role="status" className="p-4">{error || (config ? 'No authorized clinics.' : 'Loading clinics…')}</p>;
  const stats = board?.stats;
  const task = selection?.row;
  const actions = task?.state !== 'Open' ? [] : task.available ? ['Claim'] :
    task.mine ? ['Complete','Release','Cancel'] : config.admin ? ['Claim','Release'] : [];
  const needsContact = task?.state === 'Open' && task.mine && task.response === 'Contact requested' && !task.contacted_at;

  return (
    <section className="space-y-4 py-4 text-neutral-900 dark:text-neutral-100">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-lg font-bold">Patient engagement</h2>
        <select aria-label="Clinic" className={field} disabled={busy} value={clinic} onChange={e => { reset(); setPage(0); setClinic(e.target.value); }}>
          {config.clinics.map(c => <option key={c} value={c}>{c === 'QuezonCity' ? 'Quezon City' : c}</option>)}
        </select>
        <button className={field} disabled={busy} onClick={() => { reset(); reload(n => n+1); }}>Refresh</button>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[['Open tasks',stats?.open],['Overdue',stats?.overdue],['Contact requests',stats?.requests],
          ['Completed / resolved',stats ? stats.completed + ' / ' + stats.resolved : null]].map(([label,value]) =>
          <div key={label} className={panel}>
            <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{label}</div>
            <strong className="mt-1 block text-2xl tabular-nums">{value ?? '—'}</strong>
          </div>)}
      </div>

      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <form className="flex flex-wrap items-center gap-2 rounded-xl bg-primary-50 p-4 dark:bg-primary-950"
          onSubmit={e => { e.preventDefault(); select(null); send('inspect',{ identifier:Number(identifier) }); }}>
          <label className="mr-auto text-sm font-semibold" htmlFor="engagement-id">New follow-up or recall</label>
          <input id="engagement-id" className={field + ' min-w-0'} placeholder="Student or employee ID" required
            inputMode="numeric" pattern="[0-9]{1,10}" value={identifier} onChange={e => { select(null); setIdentifier(e.target.value); }} />
          <button className={button}>Verify patient</button>
        </form>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {notice && <p role="status" className="text-sm font-medium text-primary-700 dark:text-primary-200">{notice}</p>}

        {selection && <div className={panel + ' space-y-3'}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>{selection.profile.name} · ID {selection.profile.identifier}</strong>
            <button className={field} onClick={reset}>Close details</button>
          </div>
          {selection.source.id ? <>
            <p className="text-sm">#{task.id} · {task.kind} · Due {dateLabel(task.due)} · {task.contacted_at ? 'Contact made' : task.response || task.state}</p>
            {selection.consultations.map(c => <p key={c.id} className="text-sm">Consultation #{c.id} · {c.type} · {dateLabel(c.day)}</p>)}
            {needsContact && <div className="space-y-2 rounded-lg bg-primary-50 p-3 text-sm dark:bg-primary-950">
              <p>Use the clinic’s approved contact channel, then log the outcome here. These buttons do not send messages.</p>
              <div className="flex flex-wrap gap-2">
                {['Contact attempted','Contact made'].map(action => <button key={action} className={field}
                  onClick={() => send('update',{id:task.id,version:task.version,action})}>{action}</button>)}
              </div>
            </div>}
            <ol className="max-h-48 overflow-auto text-sm">
              {selection.timeline.map((item,i) => <li className="flex flex-wrap justify-between gap-2 py-1" key={i}>
                <span>{item.action}</span>
                <time>{new Date(item.created).toLocaleString('en-PH',{ timeZone:'Asia/Manila' })}</time>
              </li>)}
            </ol>
            <div className="flex flex-wrap gap-2">
              {actions.map(action => <button key={action} className={action === 'Cancel' ? field : button}
                onClick={() => {
                  if (['Cancel','Complete'].includes(action) && !window.confirm(action + ' task #' + task.id + '? This closes the task.')) return;
                  send('update',{id:task.id,version:task.version,action});
                }}>{action === 'Claim' && !task.available ? 'Take ownership' : action + ' task'}</button>)}
            </div>
          </> : <form className="flex flex-wrap items-end gap-3" onSubmit={e => {
            e.preventDefault();
            send('tasks',{...selection.source,patient:selection.patient,kind,due,consultation:consultation ? Number(consultation) : null});
          }}>
            {selection.source.slot ? <div className="w-full text-sm">Review booking #{selection.source.slot} from {dateLabel(task.due)}. Confirm the need for follow-up before creating a task.</div> :
              <label className="grid gap-1 text-xs">Task type
                <select className={field} value={kind} onChange={e => { setKind(e.target.value); setConsultation(''); }}>
                  {config.kinds.filter(k => k !== 'Missed visit').map(k => <option key={k}>{k}</option>)}
                </select>
              </label>}
            {kind === 'Follow-up' && selection.consultations.length > 0 && <label className="grid gap-1 text-xs">Related consultation
              <select className={field} value={consultation} onChange={e => setConsultation(e.target.value)}>
                <option value="">No linked consultation</option>
                {selection.consultations.map(c => <option key={c.id} value={c.id}>#{c.id} · {c.type} · {dateLabel(c.day)}</option>)}
              </select>
            </label>}
            <label className="grid gap-1 text-xs">Due date · Manila
              <input className={field} type="date" required min={config.today} max={config.latest} value={due} onChange={e => setDue(e.target.value)} />
            </label>
            <button className={button}>Create task</button>
            <p className="m-0 w-full text-xs">The patient will see this in Appointments. Creating a task does not book a slot.</p>
          </form>}
        </div>}

        <div className="flex flex-wrap gap-2" aria-label="Task filters">
          {Object.entries(filters).map(([key,label]) => <button key={key} aria-pressed={filter===key}
            className={filter === key ? button : field} onClick={() => { reset(); setFilter(key); setPage(0); }}>{label}</button>)}
        </div>
        {filter === 'Missed' && <p className="text-sm">Last {config.reviewDays} days. A missing attendance record needs review and does not confirm a no-show.</p>}
        <div className="divide-y divide-neutral-200 dark:divide-neutral-700">
          {board?.rows.map(r => <article key={r.slot || r.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="mr-auto">
              <strong className="text-sm">{r.slot ? 'Booking #' + r.slot : '#' + r.id + ' · ' + r.kind}</strong>
              <div className="text-xs text-neutral-500 dark:text-neutral-400">{r.slot ? (r.state === 'NoShow' ? 'Recorded no-show' : 'Attendance unconfirmed') :
                [r.state,r.contacted_at ? 'Contact made' : r.response,r.available ? 'Unassigned' : r.mine ? 'Assigned to me' : 'Assigned'].filter(Boolean).join(' · ')}</div>
            </div>
            <span className={r.overdue ? 'text-sm font-semibold text-red-600 dark:text-red-300' : 'text-sm'}>{r.overdue && 'Overdue · '}{dateLabel(r.due)}</span>
            <button className={field} onClick={() => send('inspect',r.slot ? { slot:r.slot } : { id:r.id },r)}>Review</button>
          </article>)}
          {!board?.rows.length && <p className="py-6 text-center text-sm">{board ? 'Nothing in this view.' : error ? 'Refresh to retry.' : 'Loading…'}</p>}
        </div>
        {(page > 0 || board?.more) && <div className="flex items-center justify-end gap-3">
          <button className={field} disabled={!page} onClick={() => { reset(); setPage(page-1); }}>Previous</button>
          <span>Page {page+1}</span>
          <button className={field} disabled={!board?.more} onClick={() => { reset(); setPage(page+1); }}>Next</button>
        </div>}
      </fieldset>
      <aside className={panel}>
        <h3 className="text-sm font-semibold">Visit ratings · Last {config.reviewDays} days</h3>
        <div className="mt-2 flex flex-wrap gap-4 text-sm">
          {board?.feedback.map(f => <span key={f.topic}>{f.topic} <strong>{f.score}/5</strong> ({f.count})</span>)}
          {board && !board.feedback.length && <span>No ratings yet.</span>}
        </div>
      </aside>
    </section>
  );
}
