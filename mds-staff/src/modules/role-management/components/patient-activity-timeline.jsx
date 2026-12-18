import React, { useEffect, useState } from 'react';
import { sendGraphQL } from '../staff-service';

const QUERY = `query PatientTimeline($userId: ID!, $offset: Int!, $limit: Int!, $from: String, $before: String) {
  patientActivityTimeline(userId: $userId, offset: $offset, limit: $limit, from: $from, before: $before) { timestamp kind label }
}`;
const PAGE_SIZE = 20;

export default function PatientActivityTimeline({ userId }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [range, setRange] = useState({});
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    sendGraphQL(QUERY, { userId, offset: page * PAGE_SIZE, limit: PAGE_SIZE + 1, ...range })
      .then((data) => { if (active) setRows(data.patientActivityTimeline || []); })
      .catch((err) => { if (active) { setRows([]); setError(err.message || 'Unable to load activity.'); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, page, range]);
  const invalid = from && to && from > to;
  return <section className="space-y-3" aria-label="Patient activity timeline">
    <div><h4 className="m-0 text-sm font-semibold text-secondary-900 dark:text-white">Activity timeline</h4>
      <p className="mt-1 text-xs text-secondary-500 dark:text-neutral-400">Login attempts and recorded patient actions are shown together in local time. Actions cannot be linked to a specific login; multiple sessions may overlap. Only audited actions are shown.</p></div>
    <form className="flex flex-wrap items-end gap-2 rounded-lg border border-neutral-200 dark:border-neutral-700 p-3" onSubmit={(event) => {
      event.preventDefault(); if (invalid) return;
      const next = {};
      if (from) next.from = new Date(`${from}T00:00:00`).toISOString();
      if (to) { const end = new Date(`${to}T00:00:00`); end.setDate(end.getDate() + 1); next.before = end.toISOString(); }
      setPage(0); setRange(next);
    }}>
      <label className="text-xs text-secondary-600 dark:text-neutral-300">From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 block rounded border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-700 p-1.5 dark:text-white" /></label>
      <label className="text-xs text-secondary-600 dark:text-neutral-300">To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 block rounded border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-700 p-1.5 dark:text-white" /></label>
      <button disabled={!!invalid || loading} className="rounded bg-primary-500 px-3 py-1.5 text-xs font-semibold text-neutral-900 disabled:opacity-50">Search range</button>
      <button type="button" disabled={loading} onClick={() => { setFrom(''); setTo(''); setPage(0); setRange({}); }} className="rounded border border-neutral-300 dark:border-neutral-600 px-3 py-1.5 text-xs dark:text-white disabled:opacity-50">Clear</button>
      {invalid && <span role="alert" className="text-xs text-error-700 dark:text-error-300">From date must be on or before To date.</span>}
    </form>
    {error ? <p role="alert" className="text-xs text-error-700 dark:text-error-300">{error}</p> : loading ? <p className="text-xs dark:text-neutral-300">Loading activity…</p> : rows.length === 0 ? <p className="text-xs dark:text-neutral-300">No recorded events in this range.</p> : <>
      <ol className="m-0 list-none rounded-lg border border-neutral-200 dark:border-neutral-700 p-0">
        {rows.slice(0, PAGE_SIZE).map((row, index) => <li key={`${row.timestamp}-${row.kind}-${index}`} className="flex flex-wrap gap-x-4 gap-y-1 border-b border-neutral-200 dark:border-neutral-700 px-3 py-2 last:border-0">
          <time dateTime={row.timestamp} className="min-w-[180px] text-xs tabular-nums text-secondary-500 dark:text-neutral-400">{new Date(row.timestamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })}</time>
          <span className={`text-xs font-semibold ${row.kind === 'login' ? 'text-primary-700 dark:text-primary-300' : 'text-secondary-800 dark:text-white'}`}>{row.kind === 'login' ? row.label : row.label.replace(/_/g, ' ').toLowerCase()}</span>
          <span className="ml-auto text-xs text-secondary-500 dark:text-neutral-400">{row.kind === 'login' ? 'Login' : 'Patient action'}</span>
        </li>)}
      </ol>
      <div className="flex items-center justify-between text-xs text-secondary-500 dark:text-neutral-400"><span>Page {page + 1}</span><div className="flex gap-2"><button disabled={page === 0} onClick={() => setPage(page - 1)} className="rounded border border-neutral-300 dark:border-neutral-600 px-3 py-1 disabled:opacity-50">Previous</button><button disabled={rows.length <= PAGE_SIZE} onClick={() => setPage(page + 1)} className="rounded border border-neutral-300 dark:border-neutral-600 px-3 py-1 disabled:opacity-50">Next</button></div></div>
    </>}
  </section>;
}
