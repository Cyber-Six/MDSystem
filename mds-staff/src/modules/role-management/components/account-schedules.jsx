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
function PatientSearch({ selected, onChange }) {
  const [term, setTerm] = useState('');
  const [query, setQuery] = useState({ search: '', offset: 0 });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  function searchCandidates(nextQuery) {
    setResult(null);
    setError('');
    setQuery(nextQuery);
  }

  useEffect(() => {
    const controller = new AbortController();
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
              searchCandidates({ search: term, offset: 0 });
            }
          }} />
      </label>
      <button type="button" className={button} onClick={() => searchCandidates({ search: term, offset: 0 })}>Search</button>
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
        onClick={() => searchCandidates({ ...query, offset: Math.max(0, query.offset - pageSize) })}>Previous</button>
      <button type="button" className={button} disabled={!result || query.offset + pageSize >= result.total}
        onClick={() => searchCandidates({ ...query, offset: query.offset + pageSize })}>Next</button>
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

export default function AccountEditor({ row, timing, onSaved, onClose, busy, setBusy }) {
  const operation = row.account_operation;
  const inactivation = operation === 'semester-inactivation';
  const selectedOnly = !inactivation && !timing.pattern;
  const [draft, setDraft] = useState(null);
  const [preview, setReview] = useState(null);
  const review = preview?.timing === JSON.stringify(timing) ? preview : null;
  const [error, setError] = useState('');
  useEffect(() => {
    let closed = false;
    async function load() {
      const { data } = row.configured && !row.copy ? await axiosRequest.get(api + '/' + row.job) : { data: {} };
      const config = data.config || {};
      if (!closed) setDraft({
        version: data.version ?? row.version,
        scope: config.department ? 'department' : 'branch', branch: config.branch || 'Manila',
        department: config.department || '', target: config.identities?.length === 1 ? config.identities[0] : 'both',
        inactive: config.inactiveMonths ?? 12, inactiveUnit: 1,
        noLogin: config.noLoginMonths ?? 12, noLoginUnit: 1,
        patients: (selectedOnly && config.ids || []).map(id =>
          data.patients.find(patient => patient.id === id) || { id, name: 'Account unavailable', eligible: false }),
      });
    }
    load().catch(() => setError('Could not load the saved selection.'));
    return () => { closed = true; };
  }, [row.job, row.configured, row.copy, row.version, selectedOnly]);
  function update(values) {
    setDraft({ ...draft, ...values });
    setReview(null);
  }
  async function submit(event) {
    event.preventDefault();
    if (!event.currentTarget.form.reportValidity()) return;
    setBusy(true);
    setError('');
    const config = inactivation ? {
      branch: draft.scope === 'branch' ? draft.branch : null,
      department: draft.scope === 'department' ? draft.department : null,
      identities: draft.target === 'both' ? ['Student', 'Employee'] : [draft.target],
    } : selectedOnly ? { ids: draft.patients.map(patient => patient.id) } : {
      inactiveMonths: Number(draft.inactive) * draft.inactiveUnit,
      noLoginMonths: Number(draft.noLogin) * draft.noLoginUnit,
    };
    const payload = { ...timing, operation, config };
    try {
      if (!review) {
        const { data } = await axiosRequest.post(api + '/preview/' + operation, payload);
        setReview({ ...data, timing: JSON.stringify(timing) });
      } else {
        if (timing.pattern || row.source_job) await axiosRequest.put(api + '/' + row.job, { ...payload, version: draft.version });
        else await axiosRequest.post(api, payload);
        onSaved();
      }
    } catch (err) {
      setReview(null);
      setError(err.response?.data?.message || 'Could not save the account operation.');
    } finally { setBusy(false); }
  }
  return <div className="space-y-4">
    {!draft && !error && <p role="status">Loading account settings...</p>}
    {draft && <fieldset disabled={busy} className="space-y-4">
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
        </div> : selectedOnly ? <>
          <PatientSearch selected={draft.patients} onChange={patients => update({ patients })} />
        </> : <>
          <p>Only inactive patients who meet both conditions will be permanently deleted. For patients who never signed in, the second period starts at account creation.</p>
          <div className="flex flex-wrap gap-5">
            {[['inactive', 'Inactive for more than'], ['noLogin', 'No successful login in the last']].map(([key, label]) => (
              <div key={key} className="flex flex-wrap items-end gap-2">
                <label className="grid gap-1">{label}
                  <input type="number" className={field + ' w-28'} required min="1" max={1200 / draft[key + 'Unit']}
                    value={draft[key]} onChange={e => update({ [key]: e.target.value })} />
                </label>
                <select aria-label={label + ' unit'} className={field} value={draft[key + 'Unit']}
                  onChange={e => update({ [key + 'Unit']: Number(e.target.value) })}>
                  <option value="1">Months</option><option value="12">Years</option>
                </select>
              </div>
            ))}
          </div>
        </>}
        {review && <div role="status" className={panel + ' space-y-1 p-3'}>
          <p className="font-semibold">{timing.pattern ? "Review this recurring operation" : "Review this one-time operation"}</p>
          {inactivation
            ? <p>{review.willUpdateCount} of {review.scopedCount} matching accounts would be set to Inactive today. The worker checks this scope again at run time.</p>
            : !selectedOnly ? <p>Patients matching today: {review.eligible}. Each run permanently deletes all patients matching both rules at that time.</p>
            : <p>{review.eligible} of {review.selected} selected patients are eligible today. The worker permanently deletes selected patients who still qualify at run time.</p>}
        </div>}
      </fieldset>}
      {error && <p role="alert" className="text-red-600 dark:text-red-400">{error}</p>}
      <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-neutral-200 pt-4 dark:border-neutral-700">
        <button type="button" className={button} disabled={busy} onClick={onClose}>Cancel</button>
        {draft && <button type="button" className={primary} disabled={busy || selectedOnly && (!draft.patients.length || draft.patients.length > 500 || (review && review.eligible !== review.selected))} onClick={submit}>
          {busy ? 'Working...' : review ? (inactivation ? 'Schedule inactivation' : 'Schedule permanent deletion') : 'Review schedule'}
        </button>}
      </footer>
  </div>;
}
