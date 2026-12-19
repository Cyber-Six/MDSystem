import TimePattern, { describePattern } from './schedule-timing';
import ScheduleSwitch from './schedule-switch';
import ActionGate, { useAction } from '../../../context/action-gate';
import React, { useEffect, useLayoutEffect, useState, useRef } from 'react';
import { axiosRequest } from '../../../packages-core-adapter';
import SegmentedTabs from '../../../components/ui/SegmentedTabs';
import AccountEditor from './account-schedules';

const field = 'rounded-lg border border-neutral-300 bg-white px-3 py-2 dark:bg-neutral-900 dark:border-neutral-600';
const button = 'rounded-md px-3 py-2 font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-700 disabled:opacity-40';
const primary = 'rounded-md bg-primary-500 px-4 py-2 font-semibold text-neutral-900 disabled:opacity-40';
const panel = 'rounded-xl border border-neutral-200 dark:border-neutral-700';
const muted = 'text-secondary-500 dark:text-neutral-400';
const date = value => value ? new Date(value).toLocaleString('en-PH', {
  timeZone: 'Asia/Manila', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit',
}) : '—';

const initialHistory = { job: '', trigger: '', status: '', from: '', to: '', limit: 10, cursors: [] };

const scheduleViews = [
  { key: 'timer', label: 'Time-based schedules', empty: 'No tasks are scheduled by time.' },
  { key: 'scheduled', label: 'Scheduled Jobs', empty: 'No pending one-time jobs.' },
  { key: 'history', label: 'Execution history' },
];
const jobDescriptions = {
  'semester-inactivation': 'Sets students and employees in the selected scope to inactive while preserving locked accounts.',
  'account-deletion': 'Permanently deletes patients who meet the saved eligibility rules at execution.',
  maintenance: 'Pauses patient web and mobile access for the selected range. Staff access stays available.',
  appointments: 'Expires past pending appointments and counts unattended scheduled visits as potential no-shows.',
  chat: 'Closes inactive health chat tickets.',
  documents: 'Checks document records against stored files and quarantines unreferenced files.',
  email: 'Reports waiting and failed email jobs.',
  inventory: 'Counts expired and soon-to-expire medicine batches that still have stock.',
  staging: 'Clears temporary uploads older than 24 hours.',
  storage: 'Reports available space on the media drive.',
  notifications: 'Removes up to 1,000 expired notification history entries per run.',
  'module-activity': 'Captures the last 15 minutes of module activity for System Status.',
  reminders: 'Notifies patients about upcoming appointments.',
  overdue: 'Alerts administrators when appointment requests have been waiting past the selected threshold.',
  lowStock: 'Alerts administrators when available medicine stock reaches the selected threshold.',
  expiry: 'Alerts administrators about medicine stock nearing expiry.',
  diskAlert: 'Alerts administrators when media disk usage reaches the selected threshold.',
  failures: 'Alerts administrators when scheduled jobs fail.',
};

const explanations = {
  'semester-inactivation': 'Choose a branch or department and the account types to include. The preview shows today\'s count. Each run checks the scope again and leaves locked accounts unchanged.',
  'account-deletion': 'Both periods must be met. A successful patient login restarts the login period. For someone who never signed in, it starts at account creation. Review the count carefully because deletion is permanent.',
  maintenance: 'Patients see a maintenance notice until the last overlapping window ends. Staff can still sign in and manage schedules. Disabling a window ends its effect immediately.',
  appointments: 'Past pending requests without an arrival expire. Scheduled visits without attendance are counted for review and keep their scheduled status.',
  chat: 'Inactive tickets are closed so they leave the active chat queue. The execution result shows how many closed.',
  documents: 'Compares stored files with document records. Unreferenced files go into quarantine and missing files are reported for review.',
  email: 'Checks the queue for failed and waiting messages. The result reports counts without resending messages.',
  inventory: 'Checks batches with remaining stock and reports expired batches and those expiring within 30 days. Stock quantities stay unchanged.',
  staging: 'Removes temporary files left in staging for more than 24 hours. The execution result shows how many were removed.',
  storage: 'Measures free space on the media volume. Use the storage warning job to notify administrators when usage reaches a threshold.',
  notifications: 'Each run removes up to 1,000 expired history records. Further runs can clear a larger backlog.',
  'module-activity': 'Set how often System Status captures a summary. Each run uses the preceding 15 minutes of recorded operations.',
  reminders: 'Choose how many days before the appointment to remind the patient. Only scheduled visits without an arrival qualify.',
  overdue: 'Choose a waiting time in hours. Administrators receive a notice about pending requests for today or later in their branch.',
  lowStock: 'Checks the available units of each medicine per clinic, excluding expired batches. Administrators receive a notice at or below the threshold.',
  expiry: 'Checks medicine with remaining stock. Administrators receive a notice for expired batches or those expiring within the selected number of days.',
  diskAlert: 'Set a percentage of used media storage. Administrators receive a notice when usage reaches that level.',
  failures: 'Counts failed scheduler runs in the past hour and notifies administrators when the count reaches the threshold.',
};

const manilaInput = value => value ? new Date(Date.parse(value) + 28800000).toISOString().slice(0, 16) : '';
const scheduleType = row => row.source_job ? 'scheduled' : 'timer';

function triggerLabel(source, catalog) {
  if (source === 'Timer') return 'Scheduled time';
  if (source === 'Manual') return 'Manual run';
  if (source.startsWith('After failure of ')) {
    const job = source.slice('After failure of '.length);
    return `After failure of ${catalog[job] ?? job}`;
  }
  if (source.startsWith('After ')) {
    const job = source.slice('After '.length);
    return `After success of ${catalog[job] ?? job}`;
  }
  return source;
}

function Result({ row }) {
  return <div>
    <strong className={row.status === 'Failed' ? 'text-red-500' : row.status === 'Succeeded' ? 'text-emerald-600 dark:text-emerald-400' : ''}>
      {row.status || 'No runs yet'}
    </strong>
    <div className="mt-1 opacity-75">{row.detail}</div>
  </div>;
}

export default function Schedules() {
  const can = useAction();
  const [data, setData] = useState({ schedules: [], catalog: {}, runs: [] });
  const [draft, setDraft] = useState(null);
  const [preview, setPreview] = useState(null);
  const [query, setQuery] = useState(initialHistory);
  const { job: filter, trigger, status, from, to, limit, cursors } = query;
  const invalidRange = Boolean(from && to && from > to);
  const page = cursors.length + 1;
  function applyFilters(values) {
    setQuery(current => ({ ...current, ...values, cursors: [] }));
  }
  function changePage(forward) {
    setQuery({ ...query, cursors: forward ? [...cursors, runs.at(-1).id] : cursors.slice(0, -1) });
    history.current?.focus();
  }
  const [view, setView] = useState('timer');
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const editor = useRef(null);
  const history = useRef(null);
  const [loadedHistory, setLoadedHistory] = useState(null);
  const editing = Boolean(draft);
  const { schedules, catalog, runs, seen, accountOperations = {} } = data;
  const titles = { ...catalog, ...accountOperations };
  const admin = Boolean(accountOperations['account-deletion']);
  const entries = schedules.filter(s => !s.source_job || (s.ends_at ? Date.parse(s.ends_at) > Date.now() : !s.status));
  const visibleSchedules = entries.filter(s => scheduleType(s) === view);
  const [expanded, setExpanded] = useState(null);
  const historyLoading = loadedHistory !== query;
  const stale = !seen || Date.now() - Date.parse(seen) > 90000;

  useEffect(() => {
    if (invalidRange && view === 'history') return;
    let disposed = false, timer;
    async function refresh() {
      try {
        const result = await axiosRequest.get('/schedules', { params: {
          job: query.job || undefined, trigger: query.trigger || undefined, status: query.status || undefined,
          from: invalidRange ? undefined : query.from || undefined, to: invalidRange ? undefined : query.to || undefined, limit: query.limit, before: query.cursors.at(-1),
        } });
        if (!disposed) {
          setData(result.data);
          setLoadedHistory(query);
          setOffline(false);
        }
      } catch { if (!disposed) setOffline(true); }
      if (!disposed) timer = setTimeout(refresh, 10000);
    }
    refresh();
    return () => { disposed = true; clearTimeout(timer); };
  }, [query, invalidRange, view, revision]);

  useLayoutEffect(() => {
    if (!editing) return;
    const dialog = editor.current;
    const opener = document.activeElement;
    const previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    dialog.showModal();
    return () => {
      dialog.close();
      document.documentElement.style.overflow = previousOverflow;
      opener?.focus({ preventScroll: true });
    };
  }, [editing]);

  useEffect(() => {
    if (view === 'history') history.current?.focus();
  }, [view]);

  function saved() {
    if (draft) setView(draft.copy || draft.source_job ? 'scheduled' : 'timer');
    setDraft(null);
    setRevision(n => n + 1);
  }
  async function change(row, action = 'save') {
    setBusy(true);
    setError('');
    try {
      const path = '/schedules/' + (row.account_operation ? 'accounts/' : '') + row.job;
      const version = row.version;
      if (action === 'delete') {
        await axiosRequest.delete(path, { data: { version } });
      } else if (action === 'toggle') {
        const suffix = row.account_operation ? (row.enabled ? '/pause' : '/resume') : '/toggle';
        await axiosRequest.post(path + suffix, { version, enabled: !row.enabled });
      } else if (row.copy) {
        await axiosRequest.post(path + '/run', { version, ...timing });
      } else {
        await axiosRequest.put(path, { version, ...timing, enabled: row.enabled, threshold: row.threshold });
      }
      saved();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save the schedule. Check your access and try again.');
      setRevision(n => n + 1);
    } finally { setBusy(false); }
  }
  const draftKey = draft?.source_job || draft?.job;
  const rule = data.rules?.[draftKey];
  async function previewRule() {
    setBusy(true);
    setError('');
    try {
      const { data } = await axiosRequest.post('/schedules/' + draftKey + '/preview', { threshold: draft.threshold });
      setPreview({ draft, count: data.matches });
    } catch { setError('Could not preview this rule. Check its threshold and database setup.'); }
    finally { setBusy(false); }
  }
  const update = values => setDraft({ ...draft, ...values });
  function closeEditor() {
    if (busy) return;
    setDraft(null);
    setError('');
    setPreview(null);
  }
  function open(row, copy = false) {
    setError('');
    setDraft({ ...row, copy, immediate: copy, pattern: row.pattern || '0 6 * * 1',
      enabled: row.source_job ? row.enabled : row.enabled || !row.pattern,
      runAt: copy ? '' : manilaInput(row.run_at), endsAt: copy ? '' : manilaInput(row.ends_at) });
  }
  const maintenance = draftKey === 'maintenance';
  const oneTime = draft?.copy || draft?.source_job;
  const timing = oneTime || maintenance
    ? { ...(draft.immediate ? { immediate: true } : { runAt: draft.runAt }), ...(maintenance ? { endsAt: draft.endsAt } : {}) }
    : { pattern: draft?.pattern, enabled: draft?.enabled };
  return <section className="space-y-5 text-sm text-secondary-900 dark:text-neutral-100">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-bold text-base">Schedules</h2>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
          <span className={`rounded-full px-2 py-1 font-medium ${stale ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'}`}>{stale ? 'Waiting for worker heartbeat' : 'Worker online'}</span>
          <span className={muted}>{seen ? `Last heartbeat ${date(seen)} (Manila time)` : 'Manila time'}</span>
        </div>
      </div>
      <div className="flex gap-2"><button className={button} onClick={() => setRevision(n => n + 1)}>Refresh</button>
      </div>
    </header>
    {offline && <p role="alert">Cannot load schedules. Check worker setup and administrator access.</p>}
    {!draft && error && <p role="alert" className="text-red-500">{error}</p>}
    <dialog ref={editor} aria-labelledby="schedule-editor-title"
      onCancel={event => { event.preventDefault(); closeEditor(); }}
      className="m-auto w-[min(42rem,94vw)] max-h-[90dvh] overflow-hidden rounded-2xl border border-neutral-200 bg-white p-0 text-secondary-900 shadow-2xl backdrop:bg-black/55 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100">
    {draft && <form className="flex max-h-[90dvh] flex-col text-sm [&_input]:min-h-11 [&_select]:min-h-11 [&_button]:min-h-11 [&_label]:min-w-0 [&_select]:max-w-full [&_input]:max-w-full [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-primary-500"
      onSubmit={e => { e.preventDefault(); if (!busy && !draft.account_operation) change(draft); }}>
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-neutral-200 px-5 py-4 dark:border-neutral-700">
        <div>
          <p className={muted + ' text-xs font-semibold uppercase tracking-wide'}>{draft.copy ? 'One-time run' : draft.source_job ? 'Edit scheduled job' : 'Edit schedule'}</p>
          <h3 id="schedule-editor-title" className="mt-1 text-lg font-semibold leading-snug">{titles[draft.account_operation || draftKey]}</h3>
        </div>
        <button type="button" aria-label="Close editor" disabled={busy} onClick={closeEditor} className={button + ' grid w-11 shrink-0 place-items-center'}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M6 18L18 6" /></svg>
        </button>
      </header>
      <div className="min-h-0 space-y-5 overflow-y-auto overscroll-contain p-5">
      <p className={muted}>{jobDescriptions[draft.account_operation || draftKey]}</p>
      <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-xl bg-neutral-50 p-4 dark:bg-neutral-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">Timing <span className={muted + ' text-xs font-normal'}>(Manila time)</span></span>
          {!oneTime && !maintenance && <ScheduleSwitch label="Enable schedule" enabled={draft.enabled} disabled={busy} onToggle={() => update({ enabled: !draft.enabled })} />}
        </div>
        <div className="flex flex-wrap items-end gap-4">
        {draft.copy && <label className="grid gap-1">When
          <select className={field} value={draft.immediate ? 'now' : 'later'} onChange={e => update({ immediate: e.target.value === 'now' })}>
            <option value="now">Immediately</option><option value="later">At a set time</option>
          </select>
        </label>}
        {!oneTime && !maintenance && <TimePattern pattern={draft.pattern} onChange={pattern => update({ pattern })} />}
        {(oneTime || maintenance) && !draft.immediate && <label className="grid gap-1">Run date and time (Manila)
          <input required type="datetime-local" disabled={!!draft.active} className={field} value={draft.runAt} onChange={e => update({ runAt: e.target.value })} />
        </label>}
        {maintenance && <label className="grid gap-1">End date and time (Manila)
          <input required type="datetime-local" className={field} value={draft.endsAt} onChange={e => update({ endsAt: e.target.value })} />
        </label>}
        </div>
        {!oneTime && !maintenance && <p className={muted + ' text-xs'} aria-live="polite">{draft.enabled ? describePattern(draft.pattern) : 'Paused until you enable this timer.'}</p>}
        {draft.source_job && !draft.enabled && <p className={muted}>This job will stay paused after saving.</p>}
      </fieldset>
      {draft.account_operation ? <AccountEditor key={draft.job} row={draft} timing={timing} onSaved={saved} onClose={closeEditor} busy={busy} setBusy={setBusy} /> : <>
      {rule && !draft.copy && <fieldset disabled={busy} className="space-y-3 rounded-lg bg-neutral-50 p-4 dark:bg-neutral-800">
        <legend className="font-semibold">In-app automation</legend>
        <label className="flex flex-wrap items-center gap-3">{rule.label}
          <input className={field + ' w-28'} type="number" required min={1} max={rule.max}
            value={draft.threshold ?? rule.initial}
            onChange={e => update({ threshold: e.target.value === '' ? '' : Number(e.target.value) })}/>
        </label>
        <p className="text-xs">{draftKey === 'reminders'
          ? 'Scheduled patients only. One reminder per appointment date.'
          : 'Active administrators only. One notice per rule per Manila day. Clinic alerts respect assigned branches.'}</p>
        <button type="button" className={button} onClick={previewRule}>Preview recipients</button>
        {preview?.draft === draft && <span role="status">{preview.count} new notices if run now. Nothing sent.</span>}
      </fieldset>}
      {error && <p role="alert" className="text-red-600 dark:text-red-400">{error}</p>}
      </>}
      </div>
      {!draft.account_operation && <footer className="flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-neutral-200 px-5 py-3 dark:border-neutral-700">
        <button type="button" disabled={busy} className={button} onClick={closeEditor}>Cancel</button>
        <button disabled={busy} className={primary}>{busy ? 'Working...' : draft.copy ? draft.immediate ? 'Run now' : 'Schedule job' : maintenance && !draft.source_job ? 'Enable maintenance' : 'Save'}</button>
      </footer>}
    </form>}
    </dialog>
    <SegmentedTabs tabs={scheduleViews.map(item => ({
      ...item,
      badge: item.key === 'history' ? undefined : entries.filter(schedule => scheduleType(schedule) === item.key).length,
    }))} activeKey={view} onChange={setView} ariaLabel="Schedule views" />
    {view !== 'history' ? (
      <>
      <div role="region" aria-label={scheduleViews.find(item => item.key === view).label} className="grid gap-3 xl:grid-cols-2">
        {visibleSchedules.map(s => {
          const key = s.account_operation || s.source_job || s.job;
          const title = titles[key] || key;
          const restricted = key === 'maintenance' && !admin;
          const active = s.enabled && s.ends_at && Date.parse(s.run_at) <= Date.now() && Date.parse(s.ends_at) > Date.now();
          const showDetails = expanded === s.job;
          const toggleDetails = () => setExpanded(showDetails ? null : s.job);
          const scheduleTrigger = s.run_at ? date(s.run_at) + (s.ends_at ? ' to ' + date(s.ends_at) : '')
            : s.pattern ? describePattern(s.pattern) : 'Set timing to enable';
          const toggle = () => {
            if (!s.source_job && !s.enabled && !s.pattern && !(Date.parse(s.ends_at) > Date.now())) open(s);
            else change(s, 'toggle');
          };
          return (
            <article onClick={s.source_job ? undefined : event => {
              if (!event.target.closest('button, fieldset')) toggleDetails();
            }} aria-label={title} key={s.job} className={panel + ' flex flex-col bg-neutral-50/50 dark:bg-neutral-900/30'}>
              <header className="flex items-start justify-between gap-3 p-4">
                <div>
                  <h3 className="font-semibold">{s.source_job ? title :
                    <button className="text-left hover:underline" aria-expanded={showDetails} onClick={toggleDetails}>
                      {title} <span aria-hidden="true" className="text-xs">{showDetails ? '?' : '+'}</span>
                    </button>}</h3>
                  <p className={`mt-1 text-xs ${muted}`}>{jobDescriptions[key]}</p>
                  <p className={`mt-2 text-xs ${muted}`}>{scheduleTrigger}</p>
                  {data.rules?.[key] && <p className={`mt-1 text-xs ${muted}`}>{data.rules[key].label} · {s.threshold}</p>}
                  {s.scope && <p className={muted}>{s.scope.branch || s.scope.department} / {s.scope.identities.join(' and ')}</p>}
                  {s.inactive_months && <p>Inactive over {s.inactive_months} months and no login for {s.no_login_months} months</p>}
                  {s.selected_count != null && <p>{s.selected_count} selected patients</p>}
                </div>
                {can('schedules_allow_edit') && !restricted ? (
                  <ScheduleSwitch label={`Enable ${title}`} enabled={s.enabled} disabled={busy && !draft}
                    onToggle={toggle} />
                ) : <span className="shrink-0 text-xs">{s.enabled ? 'Enabled' : 'Paused'}</span>}
              </header>
              {!s.source_job && showDetails && <div className="mx-4 mb-4 rounded-lg bg-neutral-100 p-3 text-sm dark:bg-neutral-800">
                <strong>How it works</strong>
                <p className="mt-1">{key === 'account-deletion' && s.selected_count != null
                  ? 'This saved selection deletes only the selected patients who still qualify when it runs.'
                  : explanations[key] || jobDescriptions[key]}</p>
              </div>}
              <dl className="grid gap-3 px-4 pb-4 text-xs sm:grid-cols-2">
                <div>
                  <dt className={muted}>Next run</dt>
                  <dd className="mt-1 font-medium">{!s.enabled ? 'Paused' : active ? 'In progress' : s.requested_by ? 'Queued' : s.next_run ? date(s.next_run) : 'Awaiting trigger'}</dd>
                </div>
                <div>
                  <dt className={muted}>Latest execution</dt>
                  <dd className="mt-1"><Result row={s} /></dd>
                </div>
              </dl>
              <fieldset disabled={busy && !draft} className="mt-auto flex flex-wrap items-center gap-1 border-t border-neutral-200 px-3 py-2 text-xs dark:border-neutral-700">
                {!restricted && <>
                  {!s.source_job && <ActionGate action="schedules_allow_run"><button className={button} onClick={() => open(s, true)}>Run now</button></ActionGate>}
                  <ActionGate action="schedules_allow_edit"><button className={button} onClick={() => open({ ...s, active: s.source_job && active })}>Edit</button></ActionGate>
                  {s.source_job && <ActionGate action="schedules_allow_delete">
                    <button className={button + ' ml-auto text-red-600 dark:text-red-400'} onClick={() => {
                      if (window.confirm(active ? 'Delete this maintenance window and end it now?' :
                        'Delete the scheduled run of ' + title + ' on ' + date(s.run_at) + '? The base timer will stay unchanged.')) change(s, 'delete');
                    }}>Delete</button>
                  </ActionGate>}
                </>}
                {!s.source_job && <button className={button} onClick={() => { setQuery({ ...initialHistory, job: key, limit }); setView('history'); }}>History</button>}
              </fieldset>
            </article>
          );
        })}
        {!visibleSchedules.length && !offline && <p className={panel + ' p-4'}>{loadedHistory ? scheduleViews.find(item => item.key === view).empty : 'Loading schedules...'}</p>}
      </div>
      </>
    ) : (
      <section aria-labelledby="schedule-history" className={panel}>
        <header className="space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 id="schedule-history" ref={history} tabIndex={-1} className="font-bold">Execution history</h3>
              <p className={muted + ' mt-1 text-xs'}>Newest first &middot; Dates and times in Manila</p>
            </div>
            <button type="button" className={button + ' min-h-11'} disabled={!filter && !trigger && !status && !from && !to}
              onClick={() => setQuery({ ...initialHistory, limit })}>Clear filters</button>
          </div>
          <div role="group" aria-label="Execution filters" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-[2fr_repeat(4,minmax(0,1fr))] [&_label]:min-w-0 [&_input]:min-w-0 [&_input]:min-h-11 [&_select]:min-w-0 [&_select]:min-h-11">
            <label className="grid min-w-0 max-w-full gap-1 text-xs">Task
              <select className={field + ' min-w-0'} value={filter} onChange={e => applyFilters({ job: e.target.value })}>
                <option value="">All tasks</option>
                {Object.entries(catalog).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
                {Object.entries(accountOperations).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-xs">Run trigger
              <select className={field} value={trigger} onChange={e => applyFilters({ trigger: e.target.value })}>
                <option value="">All triggers</option>
                <option value="manual">Manual run</option>
                <option value="timer">Scheduled time</option>
                <option value="event">Event trigger</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs">Outcome
              <select className={field} value={status} onChange={e => applyFilters({ status: e.target.value })}>
                <option value="">All outcomes</option>
                {['Succeeded', 'Failed', 'Running'].map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-xs">From
              <input className={field} type="date" max={to || undefined} value={from} onChange={e => applyFilters({ from: e.target.value })} />
            </label>
            <label className="grid gap-1 text-xs">Through
              <input className={field} type="date" min={from || undefined} value={to} onChange={e => applyFilters({ to: e.target.value })} />
            </label>
          </div>
        </header>
        <div className="overflow-x-auto">
          {invalidRange ? <p role="alert" className="px-4 pb-4 text-red-600 dark:text-red-400">Choose an end date on or after the start date.</p> : historyLoading || !runs.length ? (
            <p role="status" className={`border-t border-neutral-200 p-4 dark:border-neutral-700 ${muted}`}>
              {historyLoading ? (offline ? 'Execution history is unavailable.' : 'Loading executions…') : 'No executions match these filters.'}
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-neutral-100 dark:bg-neutral-900/50">
                <tr>{['Started', 'Task', 'Trigger', 'Duration', 'Outcome'].map(h => <th scope="col" className="px-4 py-2" key={h}>{h}</th>)}</tr>
              </thead>
              <tbody>{runs.map(r => <tr className="border-t border-neutral-200 dark:border-neutral-700" key={r.id}>
                <td className="whitespace-nowrap px-4 py-3">{date(r.started)}</td>
                <td className="px-4 py-3">{accountOperations[r.account_operation] ?? catalog[r.source_job || r.job] ?? r.job}</td>
                <td className="px-4 py-3">{triggerLabel(r.source, catalog)}</td>
                <td className="whitespace-nowrap px-4 py-3">{r.finished ? (Date.parse(r.finished) - Date.parse(r.started)) + ' ms' : '—'}</td>
                <td className="px-4 py-3"><Result row={r} /></td>
              </tr>)}</tbody>
            </table>
          )}
        </div>
        <nav aria-label="Execution pages" className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 px-4 py-3 text-sm dark:border-neutral-700">
          <label className="flex items-center gap-2">Rows per page
            <select className={field + ' min-h-11'} value={limit} onChange={e => applyFilters({ limit: Number(e.target.value) })}>
              {[10, 25, 50, 100].map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button className={button + ' min-h-11'} disabled={page === 1} onClick={() => changePage(false)}>Previous</button>
            <span aria-live="polite" className="tabular-nums">Page {page}</span>
            <button className={button + ' min-h-11'} disabled={invalidRange || historyLoading || !data.hasMore || !runs.length} onClick={() => changePage(true)}>Next</button>
          </div>
        </nav>
      </section>
    )}
  </section>;
}
