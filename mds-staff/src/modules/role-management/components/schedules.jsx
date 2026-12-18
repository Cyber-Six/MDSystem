import ActionGate from '../../../context/action-gate';
import React, { useEffect, useState, useRef } from 'react';
import { axiosRequest } from '../../../packages-core-adapter';
import SegmentedTabs from '../../../components/ui/SegmentedTabs';
import AccountSchedules from './account-schedules';
import { tutorialStep } from '../../../tutorial/tutorial-steps';

const field = 'rounded-lg border border-neutral-300 bg-white px-3 py-2 dark:bg-neutral-900 dark:border-neutral-600';
const button = 'rounded-md px-3 py-2 font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-700 disabled:opacity-40';
const primary = 'rounded-md bg-primary-500 px-4 py-2 font-semibold text-neutral-900 disabled:opacity-40';
const panel = 'rounded-xl border border-neutral-200 dark:border-neutral-700';
const muted = 'text-secondary-500 dark:text-neutral-400';
const date = value => value ? new Date(value).toLocaleString('en-PH', {
  timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit',
}) : '—';

const scheduleViews = [
  { key: 'timer', label: 'Timed schedules', empty: 'No tasks are scheduled by time.' },
  { key: 'event', label: 'Event-triggered schedules', empty: 'No tasks are scheduled to run after an event.' },
  { key: 'manual', label: 'Manual-only schedules', empty: 'No tasks are set to run only on request.' },
  { key: 'history', label: 'Execution history' },
];
const cronPresets = {
  '*/5 * * * *': 'Every five minutes',
  '*/15 * * * *': 'Every 15 minutes',
  '0 * * * *': 'Hourly',
  '0 6 * * *': 'Daily at 6 AM',
  '0 6 * * 1': 'Mondays at 6 AM',
};

const scheduleType = schedule => schedule.stock_event || schedule.parent ? 'event' : schedule.pattern || schedule.account_operation ? 'timer' : 'manual';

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
  const [data, setData] = useState({ schedules: [], catalog: {}, runs: [] });
  const [draft, setDraft] = useState(null);
  const [preview, setPreview] = useState(null);
  const [filter, setFilter] = useState('');
  const [trigger, setTrigger] = useState('');
  const [view, setView] = useState('timer');
  const [category, setCategory] = useState('system');
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const editor = useRef(null);
  const history = useRef(null);
  const [loadedHistory, setLoadedHistory] = useState(null);
  const editing = Boolean(draft);
  const { schedules, catalog, runs, seen, accountOperations = {} } = data;
  const accountCategory = view === 'timer' && Object.hasOwn(accountOperations, category);
  const systemSchedules = schedules.filter(schedule => !schedule.account_operation);
  const visibleSchedules = systemSchedules.filter(schedule => scheduleType(schedule) === view);
  const categories = [{ key: 'system', label: 'System Jobs' }, ...Object.entries(accountOperations)
    .map(([key, label]) => ({ key, label }))];
  const accountFilter = schedules.find(schedule => schedule.job === filter && schedule.account_operation);
  const historyLoading = loadedHistory?.job !== filter || loadedHistory?.trigger !== trigger;
  const available = Object.keys(catalog).filter(key => !schedules.some(s => s.job === key));
  const stale = !seen || Date.now() - Date.parse(seen) > 90000;

  useEffect(() => {
    let disposed = false, timer;
    async function refresh() {
      try {
        const result = await axiosRequest.get('/schedules', { params: { job: filter || undefined, trigger: trigger || undefined } });
        if (!disposed) {
          setData(result.data);
          setLoadedHistory({ job: filter, trigger });
          setOffline(false);
        }
      } catch { if (!disposed) setOffline(true); }
      if (!disposed) timer = setTimeout(refresh, 10000);
    }
    refresh();
    return () => { disposed = true; clearTimeout(timer); };
  }, [filter, trigger, revision]);

  useEffect(() => {
    if (editing) editor.current?.focus();
  }, [editing]);

  useEffect(() => {
    if (view === 'history') history.current?.focus();
  }, [view]);

  async function change(row, method, suffix = '') {
    setBusy(true);
    setError('');
    try {
      const path = '/schedules' + (row.version ? '/' + row.job : '') + suffix;
      const payload = { job: row.job, version: row.version, enabled: row.enabled, pattern: row.pattern, parent: row.parent, threshold: row.threshold, after_failure: row.after_failure, stock_event: row.stock_event };
      if (method === 'delete') await axiosRequest.delete(path, { data: payload });
      else await axiosRequest[method](path, payload);
      if (draft && !suffix) setView(scheduleType(row));
      setDraft(null);
    } catch (err) { setError(err.response?.data?.message || 'Could not save the schedule. Check your access and try again.'); }
    finally { setBusy(false); setRevision(n => n + 1); }
  }

  const rule = data.rules?.[draft?.job];
  async function previewRule() {
    setBusy(true);
    setError('');
    try {
      const { data } = await axiosRequest.post('/schedules/' + draft.job + '/preview', { threshold: draft.threshold });
      setPreview({ draft, count: data.matches });
    } catch { setError('Could not preview this rule. Check its threshold and database setup.'); }
    finally { setBusy(false); }
  }
  const mode = draft?.stock_event ? 'Stock change' : draft?.parent ? (draft.after_failure ? 'After failure' : 'After success') : draft?.pattern === null ? 'Manual' : 'Timer';
  const update = values => setDraft({ ...draft, ...values });
  const addSchedule = () => setDraft({
    job: available[0], enabled: true, pattern: null, parent: null,
  });
  return <section className="space-y-5 text-sm text-secondary-900 dark:text-neutral-100">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-bold text-base">Schedules</h2>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
          <span className={`rounded-full px-2 py-1 font-medium ${stale ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'}`}>{stale ? 'Waiting for worker heartbeat' : 'Worker online'}</span>
          <span className={muted}>{seen ? `Last heartbeat ${date(seen)} (Manila time)` : 'Manila time'}</span>
        </div>
      </div>
      <div className="flex gap-2"><button className={button} onClick={() => setRevision(n => n + 1)}>Refresh</button>
        {!accountCategory && <ActionGate action={'schedules_allow_edit'}><button className={primary} disabled={busy || !available.length || !!draft}
          onClick={addSchedule}>Add schedule</button></ActionGate>}</div>
    </header>
    {offline && <p role="alert">Cannot load schedules. Check worker setup and administrator access.</p>}
    {error && <p role="alert" className="text-red-500">{error}</p>}
    {!accountCategory && Object.keys(catalog).length > 0 && !available.length && <p className="text-xs opacity-75">All tasks have schedules. Edit an existing schedule to change its trigger.</p>}
    {!accountCategory && draft && <ActionGate action={'schedules_allow_edit'}><form className="space-y-4 rounded-xl border border-neutral-300 dark:border-neutral-600 p-4"
      onSubmit={e => { e.preventDefault(); change(draft, draft.version ? 'put' : 'post'); }}>
      <h3 ref={editor} tabIndex={-1} className="font-bold">{draft.version ? 'Edit schedule' : 'New schedule'}</h3>
      <div className="flex flex-wrap items-end gap-4">
        <label className="grid gap-1 max-w-full">Task<select className={field + ' min-w-0'} disabled={!!draft.version}
          value={draft.job} onChange={e => update({ job: e.target.value, threshold: null, after_failure: false, stock_event: false })}>
          {(draft.version ? [draft.job] : available).map(key => <option key={key} value={key}>{catalog[key]}</option>)}
        </select></label>
        <label className="grid gap-1">Trigger<select className={field} value={mode} onChange={e => update({
          pattern: e.target.value === 'Timer' ? '0 * * * *' : null,
          stock_event: e.target.value === 'Stock change',
          after_failure: e.target.value === 'After failure',
          parent: e.target.value.startsWith('After') ? systemSchedules.find(s => s.job !== draft.job)?.job : null,
        })}><option>Timer</option><option>Manual</option>
          <option disabled={!systemSchedules.some(s => s.job !== draft.job)}>After success</option>
          {['lowStock', 'expiry'].includes(draft.job) && <option>Stock change</option>}
          {rule && <option disabled={!systemSchedules.some(s => s.job !== draft.job)}>After failure</option>}
        </select></label>
        {mode === 'Timer' && <label className="grid gap-1">Cron expression<input list="cron-presets" required className={field}
          value={draft.pattern} onChange={e => update({ pattern: e.target.value })}/></label>}
        {draft.parent && <label className="grid gap-1">Wait for<select className={field}
          value={draft.parent} onChange={e => update({ parent: e.target.value })}>
          {systemSchedules.filter(s => s.job !== draft.job).map(s => <option key={s.job} value={s.job}>{catalog[s.job] ?? s.job}</option>)}
        </select></label>}
      </div>
      {rule && <fieldset disabled={busy} className="space-y-3 rounded-lg bg-neutral-50 p-4 dark:bg-neutral-800">
        <legend className="font-semibold">In-app automation</legend>
        <label className="flex flex-wrap items-center gap-3">{rule.label}
          <input className={field + ' w-28'} type="number" required min={1} max={rule.max}
            value={draft.threshold ?? rule.initial}
            onChange={e => update({ threshold: e.target.value === '' ? '' : Number(e.target.value) })}/>
        </label>
        <p className="text-xs">{draft.job === 'reminders'
          ? 'Scheduled patients only. One reminder per appointment date.'
          : 'Active administrators only. One notice per rule per Manila day. Clinic alerts respect assigned branches.'}</p>
        <button type="button" className={button} onClick={previewRule}>Preview recipients</button>
        {preview?.draft === draft && <span role="status">{preview.count} new notices if run now. Nothing sent.</span>}
      </fieldset>}
      <datalist id="cron-presets">
        {Object.entries(cronPresets).map(([expression, label]) => <option key={expression} value={expression}>{label}</option>)}
      </datalist>
      {mode === 'Timer' && <p className="text-xs">Minute, hour, day of month, month, weekday. Use */15 * * * * for every 15 minutes or 0 6 * * * for 6 AM daily.</p>}
      <div className="flex gap-3 items-center"><label><input type="checkbox" checked={draft.enabled}
        onChange={e => update({ enabled: e.target.checked })}/> Enabled</label>
        <button disabled={busy} className={primary}>Save</button>
        <button type="button" className={button} onClick={() => { setDraft(null); setError(''); }}>Cancel</button>
      </div>
    </form></ActionGate>}
    <SegmentedTabs tabs={scheduleViews.map(item => ({
      ...item,
      badge: item.key === 'history' ? undefined : schedules.filter(schedule => scheduleType(schedule) === item.key).length,
    }))} activeKey={view} onChange={setView} ariaLabel="Schedule views" />
    {view === 'timer' && categories.length > 1 &&
      <SegmentedTabs tabs={categories} activeKey={category} onChange={setCategory} ariaLabel="Timed schedule categories"
        tutorial={tutorialStep('timed-categories', 'Timed schedule categories',
          'Open Semester Inactivation or Account Deletion to review the accounts and choose a Manila run date.')} />}
    {accountCategory ? (
      <AccountSchedules key={category} operation={category} title={accountOperations[category]}
        rows={schedules.filter(schedule => schedule.account_operation === category)}
        onRefresh={() => setRevision(value => value + 1)}
        onHistory={job => { setFilter(job); setTrigger(''); setView('history'); }} />
    ) : view !== 'history' ? (
      <div role="region" aria-label={scheduleViews.find(item => item.key === view).label} className="grid gap-3 xl:grid-cols-2">
        {visibleSchedules.map(s => {
          const queued = Boolean(s.requested_by || s.triggered);
          const state = !s.enabled ? 'Paused' : s.status === 'Running' ? 'Running' : queued ? 'Queued' : 'Enabled';
          const scheduleTrigger = s.stock_event ? 'Stock change'
            : s.parent ? triggerLabel((s.after_failure ? 'After failure of ' : 'After ') + s.parent, catalog)
            : s.pattern ? cronPresets[s.pattern] ?? s.pattern : 'Runs on request';
          return (
            <article key={s.job} className={panel + ' flex flex-col bg-neutral-50/50 dark:bg-neutral-900/30'}>
              <header className="flex items-start justify-between gap-3 p-4">
                <div>
                  <h3 className="font-semibold">{catalog[s.job] ?? s.job}</h3>
                  <p className={`mt-1 text-xs ${muted}`}>{scheduleTrigger}</p>
                  {data.rules?.[s.job] && <p className={`mt-1 text-xs ${muted}`}>{data.rules[s.job].label} · {s.threshold}</p>}
                </div>
                <span className="shrink-0 rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-medium dark:bg-neutral-700">{state}</span>
              </header>
              <dl className="grid gap-3 px-4 pb-4 text-xs sm:grid-cols-2">
                <div>
                  <dt className={muted}>Next run</dt>
                  <dd className="mt-1 font-medium">{!s.enabled ? 'Paused' : queued ? 'Queued' : s.next_run ? date(s.next_run) : 'Awaiting trigger'}</dd>
                </div>
                <div>
                  <dt className={muted}>Latest execution</dt>
                  <dd className="mt-1"><Result row={s} /></dd>
                </div>
              </dl>
              <fieldset disabled={busy || !!draft} className="mt-auto flex flex-wrap items-center gap-1 border-t border-neutral-200 px-3 py-2 text-xs dark:border-neutral-700">
                <ActionGate action="schedules_allow_run">
                  <button className={button + ' border border-neutral-300 dark:border-neutral-600'} disabled={!s.enabled || queued || s.status === 'Running'}
                    onClick={() => change(s, 'post', '/run')}>Run now</button>
                </ActionGate>
                <ActionGate action="schedules_allow_edit"><button className={button} onClick={() => setDraft(s)}>Edit</button></ActionGate>
                <ActionGate action="schedules_allow_edit"><button className={button} onClick={() => change({ ...s, enabled: !s.enabled }, 'put')}>{s.enabled ? 'Pause' : 'Resume'}</button></ActionGate>
                <button className={button} onClick={() => { setFilter(s.job); setTrigger(''); setView('history'); }}>History</button>
                <ActionGate action="schedules_allow_delete"><button className={button + ' ml-auto text-red-600 dark:text-red-400'} onClick={() => {
                  if (window.confirm('Delete the schedule for ' + (catalog[s.job] ?? s.job) + '? History is retained. Active runs will finish.')) change(s, 'delete');
                }}>Delete</button></ActionGate>
              </fieldset>
            </article>
          );
        })}
        {!visibleSchedules.length && !offline && <p className={`${panel} p-4 ${muted}`}>{loadedHistory ? scheduleViews.find(item => item.key === view).empty : 'Loading schedules…'}</p>}
      </div>
    ) : (
      <section aria-labelledby="schedule-history" className={panel}>
        <header className="flex flex-wrap items-end justify-between gap-3 p-4">
          <div>
            <h3 id="schedule-history" ref={history} tabIndex={-1} className="font-bold">Execution history</h3>
            <p className={`mt-1 text-xs ${muted}`}>Latest 100 matching runs · Manila time</p>
          </div>
          <div className="flex min-w-0 flex-wrap gap-2">
            <label className="grid min-w-0 max-w-full gap-1 text-xs">Task
              <select className={field + ' min-w-0'} value={filter} onChange={e => setFilter(e.target.value)}>
                <option value="">All tasks</option>
                {Object.entries(catalog).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
                {Object.entries(accountOperations).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
                {accountFilter && <option value={filter}>{accountOperations[accountFilter.account_operation]} · {date(accountFilter.run_at)}</option>}
              </select>
            </label>
            <label className="grid gap-1 text-xs">Run trigger
              <select className={field} value={trigger} onChange={e => setTrigger(e.target.value)}>
                <option value="">All triggers</option>
                <option value="manual">Manual run</option>
                <option value="timer">Scheduled time</option>
                <option value="event">Event trigger</option>
              </select>
            </label>
          </div>
        </header>
        <div className="overflow-x-auto">
          {historyLoading || !runs.length ? (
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
                <td className="px-4 py-3">{accountOperations[r.account_operation] ?? catalog[r.job] ?? r.job}</td>
                <td className="px-4 py-3">{triggerLabel(r.source, catalog)}</td>
                <td className="whitespace-nowrap px-4 py-3">{r.finished ? (Date.parse(r.finished) - Date.parse(r.started)) + ' ms' : '—'}</td>
                <td className="px-4 py-3"><Result row={r} /></td>
              </tr>)}</tbody>
            </table>
          )}
        </div>
      </section>
    )}
  </section>;
}
