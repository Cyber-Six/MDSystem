import ActionGate from '../../../context/action-gate';
import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useEffect, useRef, useState } from 'react';
import { axiosRequest } from '../../../packages-core-adapter';

const catalogGroups = {
  programs: {
    choices: [['programs', 'School programs']],
    heading: 'School programs',
    description: 'Manage the programs patients can select in their school information.',
  },
  employees: {
    choices: [['departments', 'Departments'], ['positions', 'Positions']],
    heading: 'Employee departments and positions',
    description: 'Manage the departments and positions patients can select in their employee profiles.',
    pickerHelp: 'Choose Departments or Positions to manage the options used in employee profiles.',
  },
  catalogs: {
    choices: [
      ['allergens', 'Allergens'], ['vaccines', 'Vaccines'],
      ['hospitalizations', 'Hospitalization conditions'], ['operations', 'Operations'],
      ['medications', 'Medications'], ['appliances', 'Oral appliances'],
    ],
    heading: 'Record catalogs',
    description: 'Manage the choices available in patient medical and dental records.',
    pickerHelp: 'Select the type of medical or dental options you intend to review.',
  },
};
const field = 'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-secondary-900 focus:outline-none focus:ring-2 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-white';
const unavailableMessage = 'The staff server does not support catalog management. Check that the staff API is selected and running the latest version, then retry.';
const readItems = response => {
  if (response.data?.success !== true || !Array.isArray(response.data.items)) throw new Error(unavailableMessage);
  return response.data.items;
};
const errorMessage = (error, fallback) => error.response?.status === 404 || typeof error.response?.data === 'string'
  ? unavailableMessage : error.response?.data?.message || error.message || fallback;

export default function RecordCatalogManagement({ catalogType = 'catalogs' }) {
  const { choices, heading, description, pickerHelp } = catalogGroups[catalogType];
  const isProgramCatalog = catalogType === 'programs';
  const showRecordControls = catalogType === 'catalogs';
  const editPermission = isProgramCatalog ? 'programs_allow_edit' : 'emr_allow_edit_catalogs';
  const deletePermission = isProgramCatalog ? 'programs_allow_delete' : 'catalogs_allow_delete';
  const [kind, setKind] = useState(choices[0][0]);
  const [items, setItems] = useState([]);
  const [name, setName] = useState('');
  const maxLength = kind === 'appliances' || catalogType === 'employees' ? 50 : 100;
  const [statusFilter, setStatusFilter] = useState(showRecordControls ? 'invalid' : 'all');
  const [page, setPage] = useState(1);
  const [archable, setArchable] = useState(false);
  const [editing, setEditing] = useState(null);
  const [editName, setEditName] = useState('');
  const [targetId, setTargetId] = useState('');
  const [transferTarget, setTransferTarget] = useState(null);
  const [notice, setNotice] = useState('');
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
    const matchesStatus = statusFilter === 'all'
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
    setLoading(true); setReady(false); setError(''); setNotice(''); setItems([]); setName(''); setStatusFilter(showRecordControls && kind !== 'appliances' ? 'invalid' : 'all'); setPage(1); setEditing(null); setTargetId(''); setArchable(false);
    axiosRequest.get(`/documents/service-catalogs/${kind}`).then(response => {
      const nextItems = readItems(response);
      if (current) { setItems(nextItems); setReady(true); }
    }).catch(err => { if (current) setError(errorMessage(err, 'Unable to load catalog.')); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [kind, retry, showRecordControls]);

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
      await axiosRequest.post(`/documents/service-catalogs/${kind}`, { name, archable });
      setName(''); setEditing(null); setArchable(false); setPage(1); await reload();
    } catch (err) {
      if (err.response?.status === 404 || typeof err.response?.data === 'string') setReady(false);
      setError(errorMessage(err, 'Unable to save the entry.'));
    }
    finally { setBusy(false); }
  };
  const saveEdit = async event => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await axiosRequest.put(`/documents/service-catalogs/${kind}/${editing.id}`, { name: editName });
      await reload(); setEditing(null); setNotice('Entry updated.');
    } catch (err) { setError(errorMessage(err, 'Unable to update the entry.')); }
    finally { setBusy(false); }
  };
  const changeStatus = async (item, nextStatus = !item.active) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await axiosRequest.patch(`/documents/service-catalogs/${kind}/${item.id}/status`, { active: nextStatus });
      await reload(); setEditing(null); setPage(1); setNotice('Status updated.');
    } catch (err) { setError(errorMessage(err, 'Unable to change the status.')); }
    finally { setBusy(false); }
  };
  const transfer = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await axiosRequest.post(`/documents/service-catalogs/${kind}/${editing.id}/transfer`, { targetId: transferTarget.id });
      setNotice(`${response.data.transferred} linked records transferred.`); setTransferTarget(null); setTargetId('');
    } catch (err) { setError(errorMessage(err, 'Unable to transfer records.')); setTransferTarget(null); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true); setError('');
    try { await axiosRequest.delete(`/documents/service-catalogs/${kind}/${pendingDelete.id}`); setPendingDelete(null); setPage(1); await reload(); }
    catch (err) { setError(err.response?.data?.message || 'Unable to delete the entry.'); setPendingDelete(null); }
    finally { setBusy(false); }
  };

  return <section className="max-w-7xl space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h3 className="m-0 text-base font-semibold text-secondary-900 dark:text-white">{heading}</h3>
        <p className="m-0 mt-0.5 text-sm text-secondary-500 dark:text-neutral-400">{description} Entries linked to records cannot be deleted.</p>
      </div>
      {choices.length > 1 && <div className="w-full sm:w-64"><label htmlFor="record-catalog" className="mb-1 block text-xs font-medium text-secondary-700 dark:text-neutral-200">Catalog</label><select {...tutorialStep("kind", "Choose a catalog", pickerHelp)} id="record-catalog" value={kind} disabled={busy} onChange={e => setKind(e.target.value)} className={field}>{choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>}
    </div>
    <ActionGate action={editPermission}><form onSubmit={save} className="flex flex-wrap items-end gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-700 dark:bg-neutral-900/40">
      <div className="min-w-48 flex-1"><label htmlFor="catalog-name" className="mb-1 block text-xs font-medium text-secondary-700 dark:text-neutral-200">Search or add entry</label><input {...tutorialStep("lookup", "Search or add an entry", "Search for the existing entry before adding a new one. When there is a catalog selector, check which catalog is open.")} id="catalog-name" value={name} onChange={e => { setName(e.target.value); setPage(1); }} maxLength={maxLength} required placeholder="Type a name to search or add" className={field} /></div>
      {kind === 'appliances' && !editing && !exactMatchExists && <label className="flex min-h-10 items-center gap-2 text-sm text-secondary-700 dark:text-neutral-200"><input type="checkbox" checked={archable} onChange={e => setArchable(e.target.checked)} /> Specify upper or lower arch</label>}
      <button disabled={busy || loading || !ready || !name.trim() || exactMatchExists} className="min-h-10 rounded-lg bg-primary-500 px-4 text-sm font-medium text-white transition-colors hover:bg-primary-600 disabled:cursor-not-allowed disabled:opacity-50">{exactMatchExists ? 'Already exists' : 'Add entry'}</button>
    </form></ActionGate>
    {showRecordControls && <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="w-full max-w-xs">
        <label htmlFor="catalog-validity" className="mb-1 block text-xs font-medium text-secondary-700 dark:text-neutral-200">{kind === 'appliances' ? 'Status' : 'Validity'}</label>
        <select id="catalog-validity" value={statusFilter} onChange={event => { setStatusFilter(event.target.value); setPage(1); }} className={field}>
          <option value="all">All entries</option>
          <option value="valid">{kind === 'appliances' ? 'Active' : 'Valid'}</option>
          <option value="invalid">{kind === 'appliances' ? 'Inactive' : 'Not validated'}</option>
          <option value="unknown">Status unavailable</option>
        </select>
      </div>
    </div>}
    {!isProgramCatalog && ready && <p className="mt-2 text-right text-xs text-secondary-500 dark:text-neutral-400" aria-live="polite">
      {filteredItems.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filteredItems.length)} of ${filteredItems.length} entries` : '0 entries'}
      {normalizedName && !exactMatchExists && <span className="ml-2 text-primary-700 dark:text-primary-300">New catalog entry</span>}
    </p>}
    {isProgramCatalog && ready && <p className="mt-3 text-right text-xs text-secondary-500 dark:text-neutral-400" aria-live="polite">
      {filteredItems.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filteredItems.length)} of ${filteredItems.length} programs` : '0 programs'}
      {normalizedName && !exactMatchExists && <span className="ml-2 text-primary-700 dark:text-primary-300">New program name</span>}
    </p>}
    {error && <p role="alert" className="mt-3 text-sm text-error-700 dark:text-error-400">{error}</p>}
    {notice && <p role="status" className="mt-3 text-sm text-green-700 dark:text-green-300">{notice}</p>}
    {!loading && !ready && <button type="button" onClick={() => setRetry(value => value + 1)} className="mt-2 min-h-10 rounded border border-neutral-300 px-3 text-sm dark:border-neutral-600">Retry loading</button>}
    {loading ? <p className="mt-3 text-sm text-secondary-500 dark:text-neutral-400">Loading catalog?</p> : ready && <ul className="mt-3 divide-y divide-neutral-200 rounded-xl border border-neutral-200 dark:divide-neutral-700 dark:border-neutral-700">
      {visibleItems.map(item => <li key={item.id}>
        <button type="button" disabled={busy} aria-expanded={editing?.id === item.id} onClick={() => { setEditing(editing?.id === item.id ? null : item); setEditName(item.name); setTargetId(''); setError(''); }} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-neutral-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:bg-neutral-800">
          <span className="min-w-0 break-words font-medium text-secondary-900 dark:text-white">{item.name}</span>
          <span className="flex shrink-0 items-center gap-2 text-xs">
            {showRecordControls && <span className={`rounded-full px-2 py-0.5 font-medium ${item.active === true ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300' : item.active === false ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-neutral-100 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300'}`}>{item.active == null ? 'Unknown' : item.active ? (kind === 'appliances' ? 'Active' : 'Valid') : (kind === 'appliances' ? 'Inactive' : 'Not validated')}</span>}
            <span className="text-secondary-500 dark:text-neutral-400">{editing?.id === item.id ? 'Close' : 'Manage'}</span>
          </span>
        </button>
        {editing?.id === item.id && <div className="space-y-3 border-t border-neutral-200 bg-neutral-50 p-3 sm:p-4 dark:border-neutral-700 dark:bg-neutral-900/40">
          <ActionGate action={editPermission}><form onSubmit={saveEdit} className="flex flex-wrap items-end gap-2"><div className="min-w-48 flex-1"><label htmlFor={`edit-catalog-${item.id}`} className="mb-1 block text-sm font-medium dark:text-neutral-200">Name</label><input id={`edit-catalog-${item.id}`} value={editName} onChange={e => setEditName(e.target.value)} maxLength={maxLength} required className={field} /></div><button disabled={busy || !editName.trim()} className="min-h-10 rounded bg-primary-500 px-3 text-sm text-white disabled:opacity-50">Save name</button></form></ActionGate>
          <div className="flex flex-wrap gap-2">{showRecordControls && <ActionGate action="catalogs_allow_status"><button type="button" disabled={busy} onClick={() => changeStatus(item)} className="min-h-10 rounded border border-neutral-400 px-3 text-sm dark:text-white">{kind === 'appliances' ? (item.active ? 'Deactivate' : 'Activate') : (item.active ? 'Mark not validated' : 'Validate')}</button></ActionGate>}{showRecordControls && item.active == null && <ActionGate action="catalogs_allow_status"><button type="button" disabled={busy} onClick={() => changeStatus(item, false)} className="min-h-10 rounded border border-neutral-400 px-3 text-sm dark:text-white">{kind === 'appliances' ? 'Deactivate' : 'Mark not validated'}</button></ActionGate>}<ActionGate action={deletePermission}><button type="button" disabled={busy} onClick={() => setPendingDelete(item)} className="min-h-10 rounded border border-red-500 px-3 text-sm text-red-600 dark:text-red-400">Delete</button></ActionGate></div>
          {showRecordControls && <ActionGate action={'catalogs_allow_transfer'}><div className="flex flex-wrap items-end gap-2"><div className="min-w-48 flex-1"><label htmlFor={`transfer-${item.id}`} className="mb-1 block text-sm font-medium dark:text-neutral-200">Move linked records to</label><select id={`transfer-${item.id}`} value={targetId} onChange={e => setTargetId(e.target.value)} className={field}><option value="">Choose an entry</option>{items.filter(target => String(target.id) !== String(item.id)).map(target => <option key={target.id} value={target.id}>{target.name}</option>)}</select></div><button type="button" disabled={busy || !targetId} onClick={() => setTransferTarget(items.find(target => String(target.id) === targetId))} className="min-h-10 rounded border border-neutral-400 px-3 text-sm dark:text-white disabled:opacity-50">Transfer records</button></div></ActionGate>}
        </div>}
      </li>)}
    </ul>}
    {transferTarget && <div data-tutorial-view="management-transfer-catalog" role="alertdialog" aria-modal="true" aria-labelledby="transfer-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"><div className="w-full max-w-md rounded-xl bg-white p-5 text-secondary-900 shadow-xl dark:bg-neutral-800 dark:text-white"><h3 {...tutorialStep("review", "Review linked records", "Verify the source and destination entries. Transferring changes which entry the linked records reference.")} id="transfer-title" className="text-lg font-semibold">Transfer linked records?</h3><p className="mt-2 text-sm">All patient records linked to <strong>{editing?.name}</strong> will refer to <strong>{transferTarget.name}</strong>. Both catalog entries will remain.</p><div className="mt-5 flex justify-end gap-2"><button type="button" disabled={busy} onClick={() => setTransferTarget(null)} className="min-h-10 rounded border border-neutral-400 px-3">Cancel</button><button type="button" disabled={busy} onClick={transfer} className="min-h-10 rounded bg-primary-500 px-3 text-white">{busy ? 'Transferring?' : 'Transfer'}</button></div></div></div>}
    {!loading && !visibleItems.length && !error && <p className="mt-4 text-sm text-secondary-500 dark:text-neutral-400">{normalizedName ? `No entries match “${name.trim()}”. Add this name if it is new.` : statusFilter !== 'all' ? 'No entries match these filters.' : 'No entries found.'}</p>}
    {!loading && pageCount > 1 && <nav aria-label={isProgramCatalog ? 'Program pages' : 'Catalog pages'} className="mt-3 flex items-center justify-center gap-3">
      <button type="button" disabled={page === 1} onClick={() => setPage(current => Math.max(1, current - 1))} className="min-h-9 rounded-lg border border-neutral-300 px-3 text-sm font-medium text-secondary-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">Previous</button>
      <span className="text-sm text-secondary-600 dark:text-neutral-300" aria-live="polite">Page {page} of {pageCount}</span>
      <button type="button" disabled={page === pageCount} onClick={() => setPage(current => Math.min(pageCount, current + 1))} className="min-h-9 rounded-lg border border-neutral-300 px-3 text-sm font-medium text-secondary-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">Next</button>
    </nav>}
    <ActionGate action={deletePermission}><dialog data-tutorial-view="management-delete-entry" ref={dialog} onCancel={e => { e.preventDefault(); if (!busy) setPendingDelete(null); }} aria-labelledby="catalog-delete-title" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-neutral-200 bg-white p-6 text-secondary-900 shadow-xl backdrop:bg-black/60 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"><h3 {...tutorialStep("review", "Review entry deletion", "Check the selected entry before deleting it. Entries linked to patient records must remain available.")} id="catalog-delete-title" className="text-lg font-semibold">Delete entry?</h3><p className="mt-2 break-words text-sm text-secondary-600 dark:text-neutral-300">Delete {pendingDelete?.name}? Entries linked to records cannot be deleted.</p><div className="mt-5 flex justify-end gap-3"><button type="button" autoFocus disabled={busy} onClick={() => setPendingDelete(null)} className="min-h-10 px-4 text-sm">Cancel</button><button type="button" disabled={busy} onClick={remove} className="min-h-10 rounded-lg bg-error-600 px-4 text-sm text-white">{busy ? 'Deleting…' : 'Delete'}</button></div></dialog></ActionGate>
  </section>;
}
