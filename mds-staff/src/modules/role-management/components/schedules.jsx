import ActionGate from '../../../context/action-gate';
import React, { useEffect, useState, useRef } from 'react';
import { axiosRequest } from '../../../packages-core-adapter';

const field = 'rounded-lg border border-neutral-300 bg-white px-3 py-2 dark:bg-neutral-900 dark:border-neutral-600';
const button = 'rounded-md px-3 py-2 font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-700 disabled:opacity-40';
const primary = 'rounded-md bg-primary-500 px-4 py-2 font-semibold text-neutral-900 disabled:opacity-40';
const date = value => value ? new Date(value).toLocaleString('en-PH', {
  timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit',
}) : '?';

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
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const history = useRef(null);
  const { schedules, catalog, runs, seen } = data;
  const available = Object.keys(catalog).filter(key => !schedules.some(s => s.job === key));
  const stale = !seen || Date.now() - Date.parse(seen) > 90000;

  useEffect(() => {
    let disposed = false, timer;
    async function refresh() {
      try {
        const result = await axiosRequest.get('/schedules', { params: { job: filter || undefined } });
        if (!disposed) { setData(result.data); setOffline(false); }
      } catch { if (!disposed) setOffline(true); }
      if (!disposed) timer = setTimeout(refresh, 10000);
    }
    refresh();
    return () => { disposed = true; clearTimeout(timer); };
  }, [filter, revision]);

  async function change(row, method, suffix = '') {
    setBusy(true);
    setError('');
    try {
      const path = '/schedules' + (row.version ? '/' + row.job : '') + suffix;
      const payload = { job: row.job, version: row.version, enabled: row.enabled, pattern: row.pattern, parent: row.parent, threshold: row.threshold, after_failure: row.after_failure, stock_event: row.stock_event };
      if (method === 'delete') await axiosRequest.delete(path, { data: payload });
      else await axiosRequest[method](path, payload);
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
  return <section className="space-y-5 text-sm text-secondary-900 dark:text-neutral-100">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-bold text-base">Schedules</h2>
        <p className="mt-1 text-xs opacity-80">Manila time | {stale ? 'Waiting for worker heartbeat' : 'Worker online'} | Last heartbeat {date(seen)}</p>
      </div>
      <div className="flex gap-2"><button className={button} onClick={() => setRevision(n => n + 1)}>Refresh</button>
        <ActionGate action={'schedules_allow_edit'}><button className={primary} disabled={busy || !available.length || !!draft}
          onClick={() => setDraft({ job: available[0], enabled: true, pattern: null, parent: null })}>Add schedule</button></ActionGate></div>
    </header>
    {offline && <p role="alert">Cannot load schedules. Check worker setup and administrator access.</p>}
    {error && <p role="alert" className="text-red-500">{error}</p>}
    {!available.length && <p className="text-xs opacity-75">All tasks have schedules. Edit an existing schedule to change its trigger.</p>}
    {draft && <ActionGate action={'schedules_allow_edit'}><form className="space-y-4 rounded-xl border border-neutral-300 dark:border-neutral-600 p-4"
      onSubmit={e => { e.preventDefault(); change(draft, draft.version ? 'put' : 'post'); }}>
      <h3 className="font-bold">{draft.version ? 'Edit schedule' : 'New schedule'}</h3>
      <div className="flex flex-wrap items-end gap-4">
        <label className="grid gap-1 max-w-full">Task<select className={field + ' min-w-0'} disabled={!!draft.version}
          value={draft.job} onChange={e => update({ job: e.target.value, threshold: null, after_failure: false, stock_event: false })}>
          {(draft.version ? [draft.job] : available).map(key => <option key={key} value={key}>{catalog[key]}</option>)}
        </select></label>
        <label className="grid gap-1">Trigger<select className={field} value={mode} onChange={e => update({
          pattern: e.target.value === 'Timer' ? '0 * * * *' : null,
          stock_event: e.target.value === 'Stock change',
          after_failure: e.target.value === 'After failure',
          parent: e.target.value.startsWith('After') ? schedules.find(s => s.job !== draft.job)?.job : null,
        })}><option>Timer</option><option>Manual</option>
          <option disabled={!schedules.some(s => s.job !== draft.job)}>After success</option>
          {['lowStock', 'expiry'].includes(draft.job) && <option>Stock change</option>}
          {rule && <option disabled={!schedules.some(s => s.job !== draft.job)}>After failure</option>}
        </select></label>
        {mode === 'Timer' && <label className="grid gap-1">Cron expression<input list="cron-presets" required className={field}
          value={draft.pattern} onChange={e => update({ pattern: e.target.value })}/></label>}
        {draft.parent && <label className="grid gap-1">Wait for<select className={field}
          value={draft.parent} onChange={e => update({ parent: e.target.value })}>
          {schedules.filter(s => s.job !== draft.job).map(s => <option key={s.job}>{s.job}</option>)}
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
        <option value="*/5 * * * *">Every five minutes</option>
        <option value="*/15 * * * *">Every 15 minutes</option>
        <option value="0 * * * *">Hourly</option>
        <option value="0 6 * * *">Daily at 6 AM</option>
        <option value="0 6 * * 1">Mondays at 6 AM</option>
      </datalist>
      {mode === 'Timer' && <p className="text-xs">Minute, hour, day of month, month, weekday. Use */15 * * * * for every 15 minutes or 0 6 * * * for 6 AM daily.</p>}
      <div className="flex gap-3 items-center"><label><input type="checkbox" checked={draft.enabled}
        onChange={e => update({ enabled: e.target.checked })}/> Enabled</label>
        <button disabled={busy} className={primary}>Save</button>
        <button type="button" className={button} onClick={() => { setDraft(null); setError(''); }}>Cancel</button>
      </div>
    </form></ActionGate>}
    <div className="divide-y divide-neutral-200 dark:divide-neutral-700 rounded-xl border border-neutral-200 dark:border-neutral-700">
      {schedules.map(s => <article key={s.job} className="grid items-center gap-3 p-4 lg:grid-cols-[2fr_1fr_1.3fr_auto]">
        <div><strong>{catalog[s.job]}</strong><p className="text-xs mt-1 opacity-75">{s.stock_event ? 'Stock change' : s.parent ? (s.after_failure ? 'After failure of ' : 'After ') + s.parent : s.pattern || 'Manual'}</p>{data.rules?.[s.job] && <p className="text-xs">{data.rules[s.job].label} / {s.threshold}</p>}</div>
        <div className="text-xs">{!s.enabled ? 'Paused' : s.requested_by || s.triggered ? 'Queued' : s.next_run ? 'Next run ' + date(s.next_run) : 'Awaiting trigger'}</div>
        <div className="text-xs"><Result row={s}/></div>
        <fieldset disabled={busy || !!draft} className="flex flex-wrap text-xs">
          <ActionGate action={'schedules_allow_run'}><button className={button} disabled={!s.enabled || !!s.requested_by || s.triggered || s.status === 'Running'}
            onClick={() => change(s, 'post', '/run')}>Run now</button></ActionGate>
          <ActionGate action={'schedules_allow_edit'}><button className={button} onClick={() => setDraft(s)}>Edit</button></ActionGate>
          <ActionGate action={'schedules_allow_edit'}><button className={button} onClick={() => change({ ...s, enabled: !s.enabled }, 'put')}>{s.enabled ? 'Pause' : 'Resume'}</button></ActionGate>
          <button className={button} onClick={() => { setFilter(s.job); history.current.scrollIntoView(); }}>History</button>
          <ActionGate action={'schedules_allow_delete'}><button className={button + ' text-red-500'} onClick={() => {
            if (window.confirm('Delete the ' + s.job + ' schedule? History is retained. Active runs will finish.')) change(s, 'delete');
          }}>Delete</button></ActionGate>
        </fieldset>
      </article>)}
    </div>
    <div ref={history} className="flex items-center gap-4"><h3 className="font-bold">Execution history</h3>
      <select className={field} aria-label="Filter executions" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">All tasks</option>{Object.keys(catalog).map(k => <option key={k}>{k}</option>)}
      </select><span className="text-xs">Latest 100</span></div>
    <div className="overflow-auto"><table className="w-full text-left text-xs">
      <thead><tr>{['Started', 'Task', 'Trigger', 'Duration', 'Outcome'].map(h => <th className="p-2" key={h}>{h}</th>)}</tr></thead>
      <tbody>{runs.map(r => <tr className="border-t border-neutral-200 dark:border-neutral-700" key={r.id}>
        <td className="p-2">{date(r.started)}</td><td>{r.job}</td><td>{r.source}</td>
        <td>{r.finished ? (Date.parse(r.finished) - Date.parse(r.started)) + ' ms' : '?'}</td>
        <td className="p-2"><Result row={r}/></td></tr>)}</tbody>
    </table>{!runs.length && <p className="p-3">No executions yet.</p>}</div>
  </section>;
}
