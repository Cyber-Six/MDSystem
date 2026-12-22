import { ReviewActions } from './catalog-review';
import { CatalogRow, field, toolbar, primary, list } from './catalog-ui';
import ActionGate, { useAction } from '../../../context/action-gate';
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
      ['conditions', 'Medical conditions'], ['dental', 'Dental procedures'],
      ['allergens', 'Allergens'], ['vaccines', 'Vaccines'],
      ['hospitalizations', 'Hospitalization conditions'], ['operations', 'Operations'],
      ['medications', 'Medications'], ['appliances', 'Oral appliances'],
    ],
    heading: 'Record catalogs',
    description: 'Manage the choices available in patient medical and dental records.',
    pickerHelp: 'Select the type of medical or dental options you intend to review.',
  },
};
const unavailableMessage = 'The staff server does not support catalog management. Check that the staff API is selected and running the latest version, then retry.';
const readItems = response => {
  if (response.data?.success !== true || !Array.isArray(response.data.items)) throw new Error(unavailableMessage);
  return response.data.items;
};
const errorMessage = (error, fallback) => error.response?.status === 404 || typeof error.response?.data === 'string'
  ? unavailableMessage : error.response?.data?.message || error.message || fallback;

async function loadCatalogs(choices, selected) {
  const catalogs = selected === 'all' ? choices : choices.filter(([kind]) => kind === selected);
  const groups = await Promise.all(catalogs.map(async ([kind, catalog]) => {
    const response = await axiosRequest.get(`/documents/service-catalogs/${kind}`);
    return readItems(response).map(item => ({ ...item, kind, catalog }));
  }));
  return groups.flat();
}

export default function RecordCatalogManagement({ catalogType = 'catalogs' }) {
  const { choices, heading, description, pickerHelp } = catalogGroups[catalogType];
  const isProgramCatalog = catalogType === 'programs';
  const showRecordControls = catalogType === 'catalogs';
  const editPermission = isProgramCatalog ? 'programs_allow_edit' : 'emr_allow_edit_catalogs';
  const deletePermission = isProgramCatalog ? 'programs_allow_delete' : 'catalogs_allow_delete';
  const can = useAction();
  const [kind, setKind] = useState(showRecordControls ? 'all' : choices[0][0]);
  const allCatalogs = kind === 'all';
  const [items, setItems] = useState([]);
  const [name, setName] = useState('');
  const maxLength = kind === 'appliances' || catalogType === 'employees' ? 50 : 100;
  const [statusFilter, setStatusFilter] = useState(showRecordControls ? 'invalid' : 'all');
  const [page, setPage] = useState(1);
  const [archable, setArchable] = useState(false);
  const [editing, setEditing] = useState(null);
  const [editName, setEditName] = useState('');
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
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
  const singular = { programs: 'program', departments: 'department', positions: 'position' }[kind];
  const pendingCount = items.filter(item => item.state === 'pending').length;
  const filteredItems = items.filter(item => {
    if (allCatalogs && item.kind === 'appliances' && ['invalid','valid','unknown'].includes(statusFilter)) return false;
    const matchesSearch = !normalizedName || (item.name || '').replace(/\s+/g, ' ').toLowerCase().includes(normalizedName);
    if (statusFilter === 'archived') return item.archived && matchesSearch;
    if (item.archived && statusFilter !== 'all') return false;
    if (statusFilter === 'pending') return item.state === 'pending' && matchesSearch;
    if (statusFilter === 'alias') return item.state === 'approved' && matchesSearch;
    if (item.state && statusFilter !== 'all') return false;
    const matchesStatus = statusFilter === 'all'
      || (statusFilter === 'valid' && item.active === true)
      || (statusFilter === 'invalid' && item.active === false)
      || (statusFilter === 'unknown' && item.active == null);
    return matchesSearch && matchesStatus;
  });
  const newName = showRecordControls ? name : draft;
  const keyName = newName.trim().replace(/\s+/g, " ").toLowerCase();
  const exactMatchExists = keyName
    ? items.some(item => !item.request && (item.name || '').trim().replace(/\s+/g, ' ').toLowerCase() === keyName)
    : false;
  const pageCount = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const visibleItems = filteredItems.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => {
    let current = true;
    setLoading(true); setReady(false); setError(''); setNotice(''); setItems([]);
    loadCatalogs(choices, kind).then(nextItems => {
      if (current) { setItems(nextItems); setReady(true); }
    }).catch(err => { if (current) setError(errorMessage(err, 'Unable to load catalog.')); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [choices, kind, retry]);

  useEffect(() => {
    if (pendingDelete && !dialog.current.open) dialog.current.showModal();
    if (!pendingDelete && dialog.current?.open) dialog.current.close();
  }, [pendingDelete]);

  const reload = async () => {
    try {
      setItems(await loadCatalogs(choices, kind));
    } catch {
      setReady(false);
      setError('Change saved. Retry loading to see the updated catalog.');
    }
  };
  const selectKind = next => {
    setKind(next);
    if (!showRecordControls) { setStatusFilter('all'); setName(''); }
    setReady(false); setLoading(true); setItems([]);
    if (next === 'appliances' || kind === 'appliances') setStatusFilter(next === 'appliances' ? 'all' : 'invalid');
    setPage(1); setEditing(null); setAdding(false); setDraft(''); setArchable(false); setError(''); setNotice('');
  };
  const save = async event => {
    event.preventDefault();
    if (allCatalogs || !ready || busy || !keyName || newName.length > maxLength || !can(editPermission)) return;
    if (exactMatchExists) { setError('This entry already exists in the selected catalog.'); return; }
    setBusy(true); setError('');
    try {
      await axiosRequest.post(`/documents/service-catalogs/${kind}`, { name: newName, archable });
      if (!showRecordControls) setStatusFilter('all');
      setNotice('Entry added.'); setAdding(false); setDraft(''); setName(''); setEditing(null); setArchable(false); setPage(1); await reload();
    } catch (err) {
      if (err.response?.status === 404 || typeof err.response?.data === 'string') setReady(false);
      setError(errorMessage(err, 'Unable to save the entry.'));
    }
    finally { setBusy(false); }
  };
  const saveEdit = async event => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await axiosRequest.put(`/documents/service-catalogs/${editing.kind}/${editing.id}`, { name: editName });
      await reload(); setEditing(null); setPage(1); setNotice('Entry updated.');
    } catch (err) { setError(errorMessage(err, 'Unable to update the entry.')); }
    finally { setBusy(false); }
  };
  const changeStatus = async (item, nextStatus = !item.active, archive = false) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await axiosRequest.patch(`/documents/service-catalogs/${item.kind}/${item.id}/status`, archive ? { archived: !item.archived } : { active: nextStatus });
      await reload(); setEditing(null); setPage(1); setNotice('Status updated.');
    } catch (err) { setError(errorMessage(err, 'Unable to change the status.')); }
    finally { setBusy(false); }
  };
  const decide = async (item, action, targetId, reason) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await axiosRequest.post(`/documents/service-catalogs/${item.kind}/reviews`, {
        action, targetId, reason, reviewId: item.reviewId, sourceId: item.request ? undefined : item.id,
      });
      setNotice(action === 'propose' ? 'Submitted for independent review.' : 'Decision saved.');
      setEditing(null); setPage(1); await reload();
    } catch (err) { setError(errorMessage(err, 'Could not save the decision.')); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true); setError('');
    try { await axiosRequest.delete(`/documents/service-catalogs/${pendingDelete.kind}/${pendingDelete.id}`); setPendingDelete(null); setEditing(null); setPage(1); await reload(); }
    catch (err) { setError(err.response?.data?.message || 'Unable to delete the entry.'); setPendingDelete(null); }
    finally { setBusy(false); }
  };

  return <section className="max-w-7xl space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h3 className="m-0 text-base font-semibold text-secondary-900 dark:text-white">{heading}</h3>
        <p className="m-0 mt-0.5 text-sm text-secondary-500 dark:text-neutral-400">{description} Entries linked to records cannot be deleted.</p>
      </div>
    </div>
    <form onSubmit={showRecordControls ? save : event => event.preventDefault()} className={toolbar}>
      {choices.length > 1 && <div className="w-full sm:w-56"><label htmlFor="record-catalog" className="mb-1 block text-xs font-medium text-secondary-700 dark:text-neutral-200">Catalog</label><select {...tutorialStep("kind", "Choose a catalog", pickerHelp)} id="record-catalog" value={kind} disabled={busy} onChange={e => selectKind(e.target.value)} className={field}>{showRecordControls && <option value="all">All catalogs</option>}{choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>}
      {showRecordControls && <div className="w-full sm:w-48">
        <label htmlFor="catalog-validity" className="mb-1 block text-xs font-medium text-secondary-700 dark:text-neutral-200">{kind === 'appliances' ? 'Status' : 'Validity'}</label>
        <select id="catalog-validity" disabled={busy} value={statusFilter} onChange={event => { setStatusFilter(event.target.value); setPage(1); setEditing(null); }} className={field}>
          <option value="all">All entries</option>
          <option value="valid">{kind === 'appliances' ? 'Active' : 'Valid'}</option>
          <option value="invalid">{kind === 'appliances' ? 'Inactive' : 'Not validated'}</option>
          <option value="pending">Pending approval</option>
          <option value="alias">Aliases</option>
          <option value="archived">Archived</option>
          <option value="unknown">Status unavailable</option>
        </select>
      </div>}
      <div className="min-w-0 basis-56 grow"><label htmlFor="catalog-name" className="mb-1 block text-xs font-medium text-secondary-700 dark:text-neutral-200">{!showRecordControls || allCatalogs || !can(editPermission) ? 'Search entries' : 'Search or add entry'}</label><input {...tutorialStep("lookup", "Search or add an entry", "Search for the existing entry before adding a new one. When there is a catalog selector, check which catalog is open.")} id="catalog-name" type="search" disabled={busy} value={name} onChange={e => { setName(e.target.value); setPage(1); setEditing(null); }} maxLength={maxLength} required placeholder="Search by name" className={field} /></div>
      <ActionGate action={editPermission}>
      {kind === 'appliances' && !exactMatchExists && <label className="flex min-h-10 items-center gap-2 text-sm text-secondary-700 dark:text-neutral-200"><input type="checkbox" checked={archable} onChange={e => setArchable(e.target.checked)} /> Specify upper or lower arch</label>}
      {!showRecordControls && <button type="button" className={primary} disabled={!ready || busy} onClick={() => { setAdding(true); setEditing(null); }}>Add {singular}</button>}
      {showRecordControls && !allCatalogs && <button disabled={name.length > maxLength || busy || loading || !ready || !name.trim() || exactMatchExists} className={primary}>{exactMatchExists ? 'Already exists' : 'Add entry'}</button>}
      </ActionGate>
    </form>
    {adding && <ActionGate action={editPermission}><form className={toolbar} onSubmit={save}>
      <label className="min-w-0 grow text-sm dark:text-neutral-200">New {singular}
        <input autoFocus className={field} required maxLength={maxLength} disabled={busy} value={draft} onChange={e => setDraft(e.target.value)} />
      </label>
      <button type="button" disabled={busy} className="min-h-11 px-3 dark:text-white" onClick={() => { setDraft(''); setAdding(false); }}>Cancel</button>
      <button className={primary} disabled={!keyName || exactMatchExists || busy}>{exactMatchExists ? 'Already exists' : 'Save'}</button>
    </form></ActionGate>}
    {ready && (pendingCount > 0 || statusFilter === 'pending') && <button type="button" disabled={busy}
      className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium dark:border-neutral-600 dark:text-white"
      onClick={() => { setStatusFilter(statusFilter === 'pending' ? (showRecordControls && kind !== 'appliances' ? 'invalid' : 'all') : 'pending'); setPage(1); setName(''); setEditing(null); }}>
      {statusFilter === 'pending' ? 'Clear review filter' : 'Pending approval (' + pendingCount + ')'}
    </button>}
    {allCatalogs && <ActionGate action={editPermission}><p className="text-xs text-secondary-600 dark:text-neutral-300">Select a catalog to add an entry.</p></ActionGate>}
    {!isProgramCatalog && ready && <p className="mt-2 text-right text-xs text-secondary-500 dark:text-neutral-400" aria-live="polite">
      {filteredItems.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filteredItems.length)} of ${filteredItems.length} entries` : '0 entries'}
      {showRecordControls && !allCatalogs && can(editPermission) && normalizedName && !exactMatchExists && <span className="ml-2 text-primary-700 dark:text-primary-300">New catalog entry</span>}
    </p>}
    {isProgramCatalog && ready && <p className="mt-3 text-right text-xs text-secondary-500 dark:text-neutral-400" aria-live="polite">
      {filteredItems.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filteredItems.length)} of ${filteredItems.length} programs` : '0 programs'}
      {showRecordControls && !allCatalogs && can(editPermission) && normalizedName && !exactMatchExists && <span className="ml-2 text-primary-700 dark:text-primary-300">New program name</span>}
    </p>}
    {error && <p role="alert" className="mt-3 text-sm text-error-700 dark:text-error-400">{error}</p>}
    {notice && <p role="status" className="mt-3 text-sm text-green-700 dark:text-green-300">{notice}</p>}
    {!loading && !ready && <button type="button" onClick={() => setRetry(value => value + 1)} className="mt-2 min-h-10 rounded border border-neutral-300 px-3 text-sm dark:border-neutral-600">Retry loading</button>}
    {loading ? <p className="mt-3 text-sm text-secondary-500 dark:text-neutral-400">Loading catalog...</p> : ready && visibleItems.length > 0 && <ul className={list}>
      {visibleItems.map(item => <CatalogRow key={`${item.kind}-${item.id}`} busy={busy} expanded={editing === item}
        manageable={can(editPermission) || can(deletePermission) || (showRecordControls && (can('catalogs_allow_status') || can('catalogs_allow_transfer')))}
        onToggle={() => { setEditing(editing === item ? null : item); setEditName(item.name || ''); setAdding(false); setDraft(''); setError(''); }}
        summary={<span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="min-w-0 grow basis-40 break-words font-medium">{item.name || 'Unnamed entry'}</span>
          {allCatalogs && <span className="text-xs text-secondary-600 sm:w-48 dark:text-neutral-300">{item.catalog}</span>}
          {item.archived && <span className="text-xs">Archived</span>}
          {item.recordCount != null && <span className="text-xs text-secondary-600 dark:text-neutral-300">{item.recordCount} linked</span>}
          {item.state && <span className="rounded-full bg-blue-100 px-2 py-1 text-xs font-medium text-blue-900 dark:bg-blue-900 dark:text-blue-100">{item.state === 'pending' ? 'Pending approval' : 'Alias of ' + item.targetName}</span>}
          {showRecordControls && !item.state && !item.archived && <span className={`rounded-full px-2 py-0.5 font-medium ${item.active === true ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300' : item.active === false ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-neutral-100 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300'}`}>{item.active == null ? 'Unknown' : item.active ? (item.kind === 'appliances' ? 'Active' : 'Valid') : (item.kind === 'appliances' ? 'Inactive' : 'Not validated')}</span>}
        </span>}>
        {showRecordControls && !item.state && !item.locked && !item.recordCount && <ActionGate action="catalogs_allow_status">
          <button type="button" disabled={busy} onClick={() => changeStatus(item, item.active, true)}
            className="min-h-11 rounded border border-neutral-400 px-3 text-sm dark:text-white">
            {item.archived ? 'Restore entry' : 'Archive unused entry'}
          </button>
        </ActionGate>}
        {!item.archived && (showRecordControls || item.request) && <ReviewActions item={item} items={items} busy={busy} decide={decide} editPermission={editPermission} />}
        {!item.archived && !item.state && !item.locked && <>
          {item.recordCount > 0 ? <p className="text-xs dark:text-neutral-300">Linked names are protected from editing and deletion.</p> :
            <ActionGate action={editPermission}><form onSubmit={saveEdit} className="flex flex-wrap items-end gap-2">
              <label className="min-w-0 grow text-sm dark:text-neutral-200">Name
                <input value={editName} onChange={e => setEditName(e.target.value)} maxLength={item.kind === 'appliances' ? 50 : maxLength} required className={field} />
              </label>
              <button disabled={busy || !editName.trim() || editName === item.name} className={primary}>Save name</button>
            </form></ActionGate>}
          <div className="flex flex-wrap gap-2">
            {showRecordControls && <ActionGate action="catalogs_allow_status">
              <button type="button" disabled={busy} onClick={() => changeStatus(item)}
                className="min-h-11 rounded border border-neutral-400 px-3 text-sm dark:text-white">
                {item.kind === 'appliances' ? (item.active ? 'Deactivate' : 'Activate') : (item.active ? 'Mark not validated' : 'Validate')}
              </button>
              {item.active == null && <button disabled={busy} onClick={() => changeStatus(item, false)} className="min-h-11 px-3 text-sm dark:text-white">
                {item.kind === 'appliances' ? 'Deactivate' : 'Mark not validated'}
              </button>}
            </ActionGate>}
            {!item.recordCount && <ActionGate action={deletePermission}><button type="button" disabled={busy} onClick={() => setPendingDelete(item)}
              className="min-h-11 rounded border border-red-500 px-3 text-sm text-red-600 dark:text-red-400">Delete</button></ActionGate>}
          </div>
        </>}
      </CatalogRow>)}
    </ul>}
    {!loading && !visibleItems.length && !error && <p className="mt-4 text-sm text-secondary-500 dark:text-neutral-400">{normalizedName ? `No entries match “${name.trim()}”. Try changing the filters.` : statusFilter !== 'all' ? 'No entries match these filters.' : 'No entries found.'}</p>}
    {!loading && pageCount > 1 && <nav aria-label={isProgramCatalog ? 'Program pages' : 'Catalog pages'} className="mt-3 flex items-center justify-center gap-3">
      <button type="button" disabled={page === 1} onClick={() => setPage(current => Math.max(1, current - 1))} className="min-h-9 rounded-lg border border-neutral-300 px-3 text-sm font-medium text-secondary-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">Previous</button>
      <span className="text-sm text-secondary-600 dark:text-neutral-300" aria-live="polite">Page {page} of {pageCount}</span>
      <button type="button" disabled={page === pageCount} onClick={() => setPage(current => Math.min(pageCount, current + 1))} className="min-h-9 rounded-lg border border-neutral-300 px-3 text-sm font-medium text-secondary-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">Next</button>
    </nav>}
    <ActionGate action={deletePermission}><dialog data-tutorial-view="management-delete-entry" ref={dialog} onCancel={e => { e.preventDefault(); if (!busy) setPendingDelete(null); }} aria-labelledby="catalog-delete-title" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-neutral-200 bg-white p-6 text-secondary-900 shadow-xl backdrop:bg-black/60 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"><h3 {...tutorialStep("review", "Review entry deletion", "Check the selected entry before deleting it. Entries linked to patient records must remain available.")} id="catalog-delete-title" className="text-lg font-semibold">Delete entry?</h3><p className="mt-2 break-words text-sm text-secondary-600 dark:text-neutral-300">Delete {pendingDelete?.name}? Entries linked to records cannot be deleted.</p><div className="mt-5 flex justify-end gap-3"><button type="button" autoFocus disabled={busy} onClick={() => setPendingDelete(null)} className="min-h-10 px-4 text-sm">Cancel</button><button type="button" disabled={busy} onClick={remove} className="min-h-10 rounded-lg bg-error-600 px-4 text-sm text-white">{busy ? 'Deleting…' : 'Delete'}</button></div></dialog></ActionGate>
  </section>;
}
