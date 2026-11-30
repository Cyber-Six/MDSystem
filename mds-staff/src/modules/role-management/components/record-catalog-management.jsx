import React, { useEffect, useRef, useState } from 'react';
import { axiosRequest } from '../../../packages-core-adapter';

const catalogs = [
  ['programs', 'School programs'], ['allergens', 'Allergens'],
  ['vaccines', 'Vaccines'], ['hospitalizations', 'Hospitalization conditions'],
  ['operations', 'Operations'], ['medications', 'Medications'], ['appliances', 'Oral appliances'],
];
const field = 'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-secondary-900 focus:outline-none focus:ring-2 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-white';
const unavailableMessage = 'The staff server does not support catalog management. Check that the staff API is selected and running the latest version, then retry.';
const readItems = response => {
  if (response.data?.success !== true || !Array.isArray(response.data.items)) throw new Error(unavailableMessage);
  return response.data.items;
};
const errorMessage = (error, fallback) => error.response?.status === 404 || typeof error.response?.data === 'string'
  ? unavailableMessage : error.response?.data?.message || error.message || fallback;

export default function RecordCatalogManagement({ catalogType = 'catalogs' }) {
  const choices = catalogType === 'programs' ? catalogs.slice(0, 1) : catalogs.slice(1);
  const compact = catalogType === 'programs';
  const [kind, setKind] = useState(() => catalogType === 'programs' ? 'programs' : catalogs[1][0]);
  const [items, setItems] = useState([]);
  const [name, setName] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [archable, setArchable] = useState(false);
  const [editing, setEditing] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [retry, setRetry] = useState(0);
  const dialog = useRef(null);
  const pageSize = 10;
  const normalizedName = name.trim().replace(/\s+/g, ' ').toLowerCase();
  const filteredItems = items.filter(item => {
    const matchesSearch = !normalizedName || item.name.replace(/\s+/g, ' ').toLowerCase().includes(normalizedName);
    // Keep the full catalog visible on initial load. Validity is a refinement
    // of a name search, so a status selection alone never hides the list.
    const matchesStatus = !normalizedName || statusFilter === 'all'
      || (statusFilter === 'valid' && item.active === true)
      || (statusFilter === 'invalid' && item.active === false)
      || (statusFilter === 'unknown' && item.active == null);
    return matchesSearch && matchesStatus;
  });
  const exactMatchExists = normalizedName
    ? items.some(item => item.name.trim().replace(/\s+/g, ' ').toLowerCase() === normalizedName)
    : false;
  const pageCount = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const visibleItems = filteredItems.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => {
    let current = true;
    setLoading(true); setReady(false); setError(''); setItems([]); setName(''); setStatusFilter('all'); setPage(1); setEditing(null); setArchable(false);
    axiosRequest.get(`/documents/service-catalogs/${kind}`).then(response => {
      const nextItems = readItems(response);
      if (current) { setItems(nextItems); setReady(true); }
    }).catch(err => { if (current) setError(errorMessage(err, 'Unable to load catalog.')); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [kind, retry]);

  useEffect(() => { setKind(choices[0][0]); }, [catalogType]);

  useEffect(() => {
    if (pendingDelete && !dialog.current.open) dialog.current.showModal();
    if (!pendingDelete && dialog.current?.open) dialog.current.close();
  }, [pendingDelete]);

  const reload = async () => {
    const response = await axiosRequest.get(`/documents/service-catalogs/${kind}`);
    setItems(readItems(response));
  };
  const save = async event => {
    event.preventDefault();
    if (!editing && exactMatchExists) { setError('This entry already exists in the selected catalog.'); return; }
    setBusy(true); setError('');
    try {
      if (editing) await axiosRequest.put(`/documents/service-catalogs/${kind}/${editing.id}`, { name });
      else await axiosRequest.post(`/documents/service-catalogs/${kind}`, { name, archable });
      setName(''); setEditing(null); setArchable(false); setPage(1); await reload();
    } catch (err) {
      if (err.response?.status === 404 || typeof err.response?.data === 'string') setReady(false);
      setError(errorMessage(err, 'Unable to save the entry.'));
    }
    finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true); setError('');
    try { await axiosRequest.delete(`/documents/service-catalogs/${kind}/${pendingDelete.id}`); setPendingDelete(null); setPage(1); await reload(); }
    catch (err) { setError(err.response?.data?.message || 'Unable to delete the entry.'); setPendingDelete(null); }
    finally { setBusy(false); }
  };

  return <section className="max-w-6xl">
    <h3 className="text-base font-semibold text-secondary-900 dark:text-white">{catalogType === 'programs' ? 'School programs' : 'Record catalogs'}</h3>
    <p className="mt-1 text-sm text-secondary-500 dark:text-neutral-400">{catalogType === 'programs' ? 'Manage the programs patients can select in their school information.' : 'Manage the other choices available in patient medical and dental records.'} Entries linked to records cannot be deleted.</p>
    {choices.length > 1 && <div className="mt-4 max-w-sm"><label htmlFor="record-catalog" className="mb-1 block text-sm font-medium text-secondary-700 dark:text-neutral-200">Catalog</label><select id="record-catalog" value={kind} disabled={busy} onChange={e => setKind(e.target.value)} className={field}>{choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>}
    <form onSubmit={save} className={`mt-3 flex flex-wrap items-end rounded-xl border border-neutral-200 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900/40 ${compact ? 'gap-2 p-3' : 'gap-3 p-4'}`}>
      <div className="min-w-48 flex-1"><label htmlFor="catalog-name" className="mb-1 block text-sm font-medium text-secondary-700 dark:text-neutral-200">{editing ? 'Edit name' : 'Search or add entry'}</label><input id="catalog-name" value={name} onChange={e => { setName(e.target.value); setPage(1); }} maxLength={kind === 'appliances' ? 50 : 100} required placeholder={editing ? '' : 'Type a name to search or add'} className={`${field} ${compact ? 'px-2.5 py-1.5' : ''}`} /></div>
      {kind === 'appliances' && !editing && !exactMatchExists && <label className="flex min-h-10 items-center gap-2 text-sm text-secondary-700 dark:text-neutral-200"><input type="checkbox" checked={archable} onChange={e => setArchable(e.target.checked)} /> Specify upper or lower arch</label>}
      <button disabled={busy || loading || !ready || !name.trim() || (!editing && exactMatchExists)} className={`rounded-lg bg-primary-500 text-sm font-medium text-white disabled:opacity-50 ${compact ? 'min-h-9 px-3' : 'min-h-10 px-4'}`}>{editing ? 'Save' : exactMatchExists ? 'Already exists' : 'Add'}</button>
      {editing && <button type="button" disabled={busy} onClick={() => { setEditing(null); setName(''); }} className={`text-sm text-secondary-700 dark:text-neutral-200 ${compact ? 'min-h-9 px-2' : 'min-h-10 px-3'}`}>Cancel</button>}
    </form>
    {!compact && <div className="mt-3 flex justify-end">
      <div className="w-full max-w-xs">
        <label htmlFor="catalog-validity" className="mb-1 block text-sm font-medium text-secondary-700 dark:text-neutral-200">{kind === 'appliances' ? 'Status' : 'Validity'}</label>
        <select id="catalog-validity" value={statusFilter} onChange={event => { setStatusFilter(event.target.value); setPage(1); }} className={field}>
          <option value="all">All entries</option>
          <option value="valid">{kind === 'appliances' ? 'Active' : 'Valid'}</option>
          <option value="invalid">{kind === 'appliances' ? 'Inactive' : 'Not validated'}</option>
          <option value="unknown">Status unavailable</option>
        </select>
      </div>
    </div>}
    {!compact && ready && <p className="mt-2 text-right text-xs text-secondary-500 dark:text-neutral-400" aria-live="polite">
      {filteredItems.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filteredItems.length)} of ${filteredItems.length} entries` : '0 entries'}
      {normalizedName && !exactMatchExists && <span className="ml-2 text-primary-700 dark:text-primary-300">New catalog entry</span>}
    </p>}
    {compact && ready && <p className="mt-3 text-right text-xs text-secondary-500 dark:text-neutral-400" aria-live="polite">
      {filteredItems.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filteredItems.length)} of ${filteredItems.length} programs` : '0 programs'}
      {normalizedName && !exactMatchExists && <span className="ml-2 text-primary-700 dark:text-primary-300">New program name</span>}
    </p>}
    {error && <p role="alert" className="mt-3 text-sm text-error-700 dark:text-error-400">{error}</p>}
    {!loading && !ready && <button type="button" onClick={() => setRetry(value => value + 1)} className="mt-2 min-h-10 rounded border border-neutral-300 px-3 text-sm dark:border-neutral-600">Retry loading</button>}
    {loading ? <p className="mt-3 text-sm text-secondary-500 dark:text-neutral-400">Loading catalog…</p> : ready && <ul className="mt-3 divide-y divide-neutral-200 rounded-xl border border-neutral-200 dark:divide-neutral-700 dark:border-neutral-700">{visibleItems.map(item => <li key={item.id} className={`flex flex-wrap items-center justify-between gap-2 ${compact ? 'px-3 py-2' : 'p-4'} transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800/50`}><div className="min-w-0"><p className="break-words font-medium text-secondary-900 dark:text-white">{item.name}</p>{item.active === true && !compact && <span className="mt-1 inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300">{kind === 'appliances' ? 'Active' : 'Valid'}</span>}{item.active === false && <span className="mt-1 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/30 dark:text-amber-300">{kind === 'appliances' ? 'Inactive' : 'Not validated'}</span>}{item.active == null && !compact && <span className="mt-1 inline-flex rounded-full bg-neutral-200 px-2 py-0.5 text-xs font-medium text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200">Status unavailable</span>}</div><div className="flex shrink-0 gap-1"><button type="button" disabled={busy} onClick={() => { setEditing(item); setName(item.name); setPage(1); setError(''); }} className={`rounded px-2 text-sm text-primary-700 hover:bg-primary-50 disabled:opacity-50 dark:text-primary-300 dark:hover:bg-primary-900/20 ${compact ? 'min-h-9' : 'min-h-10 px-3'}`}>Edit</button><button type="button" disabled={busy} onClick={() => setPendingDelete(item)} className={`rounded px-2 text-sm text-error-700 hover:bg-error-50 disabled:opacity-50 dark:text-error-400 dark:hover:bg-error-900/20 ${compact ? 'min-h-9' : 'min-h-10 px-3'}`}>Delete</button></div></li>)}</ul>}
    {!loading && !visibleItems.length && !error && <p className="mt-4 text-sm text-secondary-500 dark:text-neutral-400">{normalizedName ? `No entries match “${name.trim()}”. Add this name if it is new.` : statusFilter !== 'all' ? 'No entries match these filters.' : 'No entries found.'}</p>}
    {!loading && pageCount > 1 && <nav aria-label={compact ? 'Program pages' : 'Catalog pages'} className="mt-3 flex items-center justify-center gap-3">
      <button type="button" disabled={page === 1} onClick={() => setPage(current => Math.max(1, current - 1))} className="min-h-9 rounded-lg border border-neutral-300 px-3 text-sm font-medium text-secondary-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">Previous</button>
      <span className="text-sm text-secondary-600 dark:text-neutral-300" aria-live="polite">Page {page} of {pageCount}</span>
      <button type="button" disabled={page === pageCount} onClick={() => setPage(current => Math.min(pageCount, current + 1))} className="min-h-9 rounded-lg border border-neutral-300 px-3 text-sm font-medium text-secondary-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">Next</button>
    </nav>}
    <dialog ref={dialog} onCancel={e => { e.preventDefault(); if (!busy) setPendingDelete(null); }} aria-labelledby="catalog-delete-title" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-neutral-200 bg-white p-6 text-secondary-900 shadow-xl backdrop:bg-black/60 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"><h3 id="catalog-delete-title" className="text-lg font-semibold">Delete entry?</h3><p className="mt-2 break-words text-sm text-secondary-600 dark:text-neutral-300">Delete {pendingDelete?.name}? Entries linked to records cannot be deleted.</p><div className="mt-5 flex justify-end gap-3"><button type="button" autoFocus disabled={busy} onClick={() => setPendingDelete(null)} className="min-h-10 px-4 text-sm">Cancel</button><button type="button" disabled={busy} onClick={remove} className="min-h-10 rounded-lg bg-error-600 px-4 text-sm text-white">{busy ? 'Deleting…' : 'Delete'}</button></div></dialog>
  </section>;
}
