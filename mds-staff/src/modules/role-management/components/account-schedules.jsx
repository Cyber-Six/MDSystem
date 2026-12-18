import React, { useEffect, useState } from 'react';
import { axiosRequest } from '../../../packages-core-adapter';

const field = 'rounded-lg border border-neutral-300 bg-white px-3 py-2 dark:border-neutral-600 dark:bg-neutral-900';
const button = 'rounded-md px-3 py-2 font-semibold hover:bg-neutral-100 disabled:opacity-40 dark:hover:bg-neutral-700';
const primary = 'rounded-md bg-primary-500 px-4 py-2 font-semibold text-neutral-900 disabled:opacity-40';
const panel = 'rounded-xl border border-neutral-200 dark:border-neutral-700';
const muted = 'text-secondary-500 dark:text-neutral-400';
const pageSize = 20;
const api = '/schedules/accounts';
const branches = { Manila: 'Manila', QuezonCity: 'Quezon City', Both: 'Manila and Quezon City' };
const manilaInput = value => new Date(Date.parse(value) + 8 * 60 * 60 * 1000).toISOString().slice(0, 16);
const formatManila = value => new Date(value).toLocaleString('en-PH', {
  timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short',
});

function PatientSearch({ selected, onChange }) {
  const [term, setTerm] = useState('');
  const [query, setQuery] = useState({ search: '', offset: 0 });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError('');
    axiosRequest.get(api + '/candidates', { params: query, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResult(data); })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load patient candidates. Search again to retry.'); });
    return () => controller.abort();
  }, [query]);

  return <section aria-label="Patient selection" className="space-y-3">
    <p className={muted}>Select patients inactive for more than a year, or search for a locked patient by name, email, or ID.</p>
    <div className="flex flex-wrap items-end gap-2">
      <label className="grid gap-1">Find eligible patients
        <input className={field} value={term} maxLength={255} onChange={event => setTerm(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              setQuery({ search: term, offset: 0 });
            }
          }} />
      </label>
      <button type="button" className={button} onClick={() => setQuery({ search: term, offset: 0 })}>Search</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {!result && !error && <p role="status">Loading eligible patients…</p>}
    {result && !result.patients.length && <p className={muted}>No eligible patients match this search.</p>}
    {!!result?.patients.length && <div className={panel + ' divide-y divide-neutral-200 dark:divide-neutral-700'}>
      {result.patients.map(patient => <label className="flex items-center gap-3 p-3" key={patient.id}>
        <input type="checkbox" checked={selected.some(item => item.id === patient.id)}
          onChange={event => onChange(event.target.checked ? [...selected, patient] : selected.filter(item => item.id !== patient.id))} />
        <span>{patient.name}<span className={'ml-2 text-xs ' + muted}>{patient.email} · {patient.branch || 'No branch'} · {patient.status}</span></span>
      </label>)}
    </div>}
    {(query.offset > 0 || (result && query.offset + pageSize < result.total)) && <div className="flex gap-2">
      <button type="button" className={button} disabled={!result || query.offset === 0}
        onClick={() => setQuery({ ...query, offset: Math.max(0, query.offset - pageSize) })}>Previous</button>
      <button type="button" className={button} disabled={!result || query.offset + pageSize >= result.total}
        onClick={() => setQuery({ ...query, offset: query.offset + pageSize })}>Next</button>
    </div>}
    <div>
      <p aria-live="polite" className="font-semibold">{selected.length} selected</p>
      {!!selected.length && <ul className="mt-2 max-h-40 overflow-auto">
        {selected.map(patient => <li key={patient.id} className="flex items-center justify-between gap-2">
          <span>{patient.name}{patient.email ? ' · ' + patient.email : ''}{patient.eligible === false ? ' · No longer eligible' : ''}</span>
          <button type="button" className={button} aria-label={`Remove ${patient.name}`}
            onClick={() => onChange(selected.filter(item => item.id !== patient.id))}>Remove</button>
        </li>)}
      </ul>}
    </div>
  </section>;
}

export default function AccountSchedules({ operation, title, rows, onRefresh, onHistory }) {
  const [draft, setDraft] = useState(null);
  const [review, setReview] = useState(null);
  const [resume, setResume] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inactivation = operation === 'semester-inactivation';

  async function perform(action) {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (err) { setError(err.response?.data?.message || 'Could not complete the request. Refresh and try again.'); }
    finally { setBusy(false); }
  }

  const update = values => {
    setDraft(current => ({ ...current, ...values }));
    setReview(null);
  };

  const newSchedule = () => {
    setError('');
    setDraft({ runAt: '', scope: 'branch', branch: 'Manila', department: '', target: 'both', patients: [] });
  };

  function edit(row) {
    return perform(async () => {
      const { data } = await axiosRequest.get(`${api}/${row.job}`);
      const { config } = data;
      setDraft({
        job: row.job, version: data.version, runAt: Date.parse(data.run_at) > Date.now() ? manilaInput(data.run_at) : '',
        scope: config.department ? 'department' : 'branch', branch: config.branch || 'Manila',
        department: config.department || '', target: config.identities?.length === 1 ? config.identities[0] : 'both',
        patients: (config.ids || []).map(id =>
          data.patients.find(patient => patient.id === id) || { id, name: 'Account unavailable', eligible: false }),
      });
    });
  }

  function preview(event) {
    event.preventDefault();
    const config = inactivation ? {
      branch: draft.scope === 'branch' ? draft.branch : null,
      department: draft.scope === 'department' ? draft.department : null,
      identities: draft.target === 'both' ? ['Student', 'Employee'] : [draft.target],
    } : { ids: draft.patients.map(patient => patient.id) };
    return perform(async () => {
      const { data } = await axiosRequest.post(`${api}/preview/${operation}`, { config, runAt: draft.runAt });
      setReview({ ...data, config });
    });
  }

  function save() {
    return perform(async () => {
      const payload = { operation, config: review.config, runAt: draft.runAt, version: draft.version };
      if (draft.job) await axiosRequest.put(`${api}/${draft.job}`, payload);
      else await axiosRequest.post(api, payload);
      setDraft(null);
      setReview(null);
      onRefresh();
    });
  }

  function change(row, action, runAt) {
    return perform(async () => {
      const path = `${api}/${row.job}`;
      const payload = { version: row.version, runAt };
      if (action === 'cancel') await axiosRequest.delete(path, { data: payload });
      else await axiosRequest.post(`${path}/${action}`, payload);
      setResume(null);
      onRefresh();
    });
  }

  return <section aria-label={title} className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className={muted}>One-time schedules run in Manila time.</p>
      {!draft && <button type="button" className={primary} disabled={busy || !!resume} onClick={newSchedule}>
        Schedule {inactivation ? 'inactivation' : 'deletion'}
      </button>}
    </div>
    {error && <p role="alert" className="text-red-700 dark:text-red-400">{error}</p>}
    {draft && <form aria-label={draft.job ? 'Edit account schedule' : 'New account schedule'} className={panel + ' space-y-4 p-4'} onSubmit={preview}>
      <fieldset disabled={busy} className="space-y-4">
        <label className="grid w-fit gap-1">Run date and time (Manila)
          <input type="datetime-local" required className={field} value={draft.runAt} onChange={event => update({ runAt: event.target.value })} />
        </label>
        {inactivation ? <div className="flex flex-wrap gap-3">
          <label className="grid gap-1">Scope
            <select className={field} value={draft.scope} onChange={event => update({ scope: event.target.value })}>
              <option value="branch">Branch</option>
              <option value="department">Department</option>
            </select>
          </label>
          {draft.scope === 'branch' ? <label className="grid gap-1">Branch
            <select className={field} value={draft.branch} onChange={event => update({ branch: event.target.value })}>
              {Object.entries(branches).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label> : <label className="grid gap-1">Employee department
            <input className={field} required maxLength={255} value={draft.department} onChange={event => update({ department: event.target.value })} />
          </label>}
          <label className="grid gap-1">Accounts
            <select className={field} value={draft.target} onChange={event => update({ target: event.target.value })}>
              <option value="both">Students and Employees</option>
              <option value="Student">Students only</option>
              <option value="Employee">Employees only</option>
            </select>
          </label>
        </div> : <PatientSearch selected={draft.patients} onChange={patients => update({ patients })} />}
        {review && <div role="status" className={panel + ' space-y-1 p-3'}>
          <p className="font-semibold">Review for {formatManila(draft.runAt + ':00+08:00')} Manila time</p>
          {inactivation
            ? <p>{review.willUpdateCount} of {review.scopedCount} matching accounts would be set to Inactive today. The worker checks this scope again at run time.</p>
            : <p>{review.eligible} of {review.selected} selected patients are eligible today. The worker permanently deletes selected patients who still qualify at run time.</p>}
        </div>}
        <div className="flex flex-wrap gap-2">
          {!review ? <button type="submit" className={primary} disabled={!inactivation && (draft.patients.length === 0 || draft.patients.length > 500)}>Review schedule</button>
            : <button type="button" className={primary} disabled={!inactivation && review.eligible !== review.selected} onClick={save}>Confirm schedule</button>}
          <button type="button" className={button} onClick={() => { setDraft(null); setReview(null); setError(''); }}>Close editor</button>
        </div>
      </fieldset>
    </form>}
    {resume && <form className={panel + ' flex flex-wrap items-end gap-2 p-4'}
      onSubmit={event => { event.preventDefault(); change(resume.row, 'resume', resume.runAt); }}>
      <label className="grid gap-1">New run date and time (Manila)
        <input type="datetime-local" required className={field} value={resume.runAt}
          onChange={event => setResume({ ...resume, runAt: event.target.value })} />
      </label>
      <button className={primary} disabled={busy}>Resume schedule</button>
      <button type="button" className={button} disabled={busy} onClick={() => setResume(null)}>Close</button>
    </form>}
    {!rows.length && <p className={panel + ' p-4 ' + muted}>No schedules for this operation.</p>}
    <div className="grid gap-3 xl:grid-cols-2">
      {rows.map(row => <article key={row.job} className={panel}>
        <div className="space-y-1 p-4">
          <h3 className="font-semibold">{formatManila(row.run_at)}</h3>
          <p>{inactivation
            ? `${branches[row.scope?.branch] || row.scope?.department} · ${row.scope?.identities.join(' and ')}`
            : `${row.selected_count} selected patients`}</p>
          <p>{row.status || (row.enabled ? 'Scheduled' : 'Paused')}</p>
          {row.detail && <p className={muted}>{row.detail}</p>}
        </div>
        <fieldset disabled={busy || !!draft || !!resume} className="flex flex-wrap gap-1 border-t border-neutral-200 p-2 dark:border-neutral-700">
          {!row.status && <>
            <button type="button" className={button} onClick={() => edit(row)}>Edit</button>
            <button type="button" className={button} onClick={() => {
              if (row.enabled) change(row, 'pause');
              else if (Date.parse(row.run_at) > Date.now()) change(row, 'resume');
              else setResume({ row, runAt: '' });
            }}>{row.enabled ? 'Pause' : 'Resume'}</button>
            <button type="button" className={button + ' text-red-700 dark:text-red-400'} onClick={() => {
              if (window.confirm('Cancel this account schedule?')) change(row, 'cancel');
            }}>Cancel schedule</button>
          </>}
          <button type="button" className={button} onClick={() => onHistory(row.job)}>History</button>
        </fieldset>
      </article>)}
    </div>
  </section>;
}
