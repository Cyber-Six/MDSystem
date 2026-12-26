import { CatalogRow, field as fieldClassName, caption as fieldLabelClassName, toolbar, primary, list } from "./catalog-ui";
import ActionGate, { useAction } from '../../../context/action-gate';
import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { axiosRequest } from '../../../packages-core-adapter';

const focusClassName = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500';

export default function ServiceManagement() {
  const can = useAction();
  const [adding, setAdding] = useState(false);
  const [labels, setLabels] = useState([]);
  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');
  const [page, setPage] = useState(1);
  const [editingId, setEditingId] = useState(null);
  const [editLabel, setEditLabel] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const deleteDialog = useRef(null);
  const pageSize = 10;
  const normalizedLabel = label.trim().replace(/\s+/g, ' ').toLowerCase();
  const filteredLabels = normalizedLabel
    ? labels.filter(item => item.label.replace(/\s+/g, ' ').toLowerCase().includes(normalizedLabel))
    : labels;
  const exactMatchExists = normalizedLabel
    ? labels.some(item => item.label.trim().replace(/\s+/g, ' ').toLowerCase() === normalizedLabel)
    : false;
  const pageCount = Math.max(1, Math.ceil(filteredLabels.length / pageSize));
  const visibleLabels = filteredLabels.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => {
    const dialog = deleteDialog.current;
    if (deleteTarget && dialog && !dialog.open) dialog.showModal();
    if (!deleteTarget && dialog?.open) dialog.close();
  }, [deleteTarget]);

  const load = useCallback(async () => {
    try {
      const response = await axiosRequest.get('/documents/service-labels');
      if (!response.data?.success || !Array.isArray(response.data.labels)) {
        setReady(false);
        setError('Document title service is unavailable. Check that the staff server is running the latest version.');
        return;
      }
      if (response.data.labelDetailsVersion !== 1 || response.data.labels.some(item => !Object.hasOwn(item, 'description') || !Number.isInteger(item.recordCount))) {
        setReady(false);
        setLabels([]);
        setError('The connected staff server cannot provide title descriptions and record counts. Update and restart the staff server, then reload this page.');
        return;
      }
      setLabels(response.data.labels);
      setPage(1);
      setReady(true);
      setError('');
    } catch (err) {
      setReady(false);
      setError(err.response?.data?.message || 'Unable to load document titles.');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const create = async (event) => {
    event.preventDefault();
    if (busy || !ready || !normalizedLabel || exactMatchExists || !can("labels_allow_edit")) return;
    if (!adding) { setAdding(true); setEditingId(null); return; }
    if (!description.trim()) return;
    setBusy(true);
    setError('');
    try {
      await axiosRequest.post('/documents/service-labels', { label, description });
      setAdding(false);
      setLabel('');
      setDescription('');
      setPage(1);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to add the title.');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (item) => {
    setAdding(false);
    setDescription('');
    setEditingId(item.id);
    setEditLabel(item.label || '');
    setEditDescription(item.description || '');
    setError('');
  };

  const saveEdit = async (event, item) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await axiosRequest.put(`/documents/service-labels/${item.id}`, { label: editLabel, description: editDescription });
      setEditingId(null);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to update the title.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleteTarget || busy) return;
    setBusy(true);
    setDeleteError('');
    try {
      await axiosRequest.delete(`/documents/service-labels/${deleteTarget.id}`);
      setDeleteTarget(null);
      setPage(1);
      await load();
    } catch (err) {
      setDeleteError(err.response?.data?.message || 'Unable to delete the title. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return <div className="max-w-7xl space-y-4">
    <div>
      <h3 className="m-0 text-base font-semibold text-secondary-900 dark:text-white">Document titles</h3>
      <p className="m-0 mt-0.5 text-sm text-secondary-500 dark:text-neutral-400">Manage the document types staff can request from patients.</p>
    </div>

    <form onSubmit={create} className={toolbar}>
      <div className="min-w-0 basis-full grow sm:basis-48">
        <label htmlFor="service-label" className={fieldLabelClassName}>{can('labels_allow_edit') ? 'Search or add title' : 'Search titles'}</label>
        <input {...tutorialStep("labels", "Document titles", "Search for a title. Choose Add title to enter a description for a new title.")}
          id="service-label" type="search" value={label} disabled={busy} maxLength={250} required
          onChange={event => {
            setLabel(event.target.value);
            setAdding(false);
            setDescription('');
            setEditingId(null);
            setPage(1);
          }} placeholder="Type a document title" className={`${fieldClassName} block h-11`} />
      </div>
      <ActionGate action="labels_allow_edit">
        {adding && !exactMatchExists && <>
          <div className="min-w-0 basis-full grow sm:basis-48">
            <label htmlFor="service-description" className={fieldLabelClassName}>Description</label>
            <textarea autoFocus disabled={busy} id="service-description" value={description} onChange={event => setDescription(event.target.value)}
              maxLength={2000} required rows={1} placeholder="What is this document used for?" className={`${fieldClassName} block h-11 resize-y`} />
          </div>
          <button type="button" disabled={busy} onClick={() => { setAdding(false); setDescription(''); }} className="min-h-11 px-3 text-sm dark:text-white">Cancel</button>
        </>}
        <button type="submit" disabled={busy || !ready || !normalizedLabel || exactMatchExists || (adding && !description.trim())} className={primary}>
          {exactMatchExists ? 'Already exists' : adding ? 'Save title' : 'Add title'}
        </button>
      </ActionGate>
    </form>
    {error && <p role="alert" className="text-sm text-error-700 dark:text-error-400">{error}</p>}
    {!ready && error && <button type="button" onClick={load} className={primary}>Retry loading</button>}
    {!ready && !error && <p role="status">Loading titles...</p>}
    {ready && <p className="text-right text-xs text-secondary-500 dark:text-neutral-400" aria-live="polite">
      {filteredLabels.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filteredLabels.length)} of ${filteredLabels.length}` : '0'} {filteredLabels.length === 1 ? 'title' : 'titles'}
    </p>}
    {ready && visibleLabels.length > 0 && <ul className={list}>
      {visibleLabels.map(item => <CatalogRow key={item.id} busy={busy} expanded={editingId === item.id}
        manageable={can('labels_allow_edit') || can('labels_allow_delete')}
        onToggle={() => editingId === item.id ? setEditingId(null) : startEdit(item)}
        summary={<span className="grid min-w-0 flex-1 gap-1 break-words sm:grid-cols-[1fr_2fr_auto] sm:items-center sm:gap-4">
          <span className="font-medium">{item.label}</span>
          <span className="text-secondary-600 dark:text-neutral-300">{item.description || 'No description'}</span>
          <span className="text-xs tabular-nums text-secondary-500 dark:text-neutral-400">{item.recordCount} {Number(item.recordCount) === 1 ? 'record' : 'records'}</span>
        </span>}>
        <ActionGate action="labels_allow_edit">
          <form onSubmit={event => saveEdit(event, item)} className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <label className="grid gap-1 text-xs font-medium text-secondary-700 dark:text-neutral-200">Title
              <input value={editLabel} onChange={event => setEditLabel(event.target.value)} maxLength={250} required className={`${fieldClassName} h-11`} />
            </label>
            <label className="grid gap-1 text-xs font-medium text-secondary-700 dark:text-neutral-200">Description
              <textarea value={editDescription} onChange={event => setEditDescription(event.target.value)} maxLength={2000} rows={1} className={`${fieldClassName} h-11 resize-y`} />
            </label>
            <button disabled={busy || !editLabel.trim()} className={primary}>Save changes</button>
          </form>
        </ActionGate>
        <ActionGate action="labels_allow_delete">
          <button type="button" disabled={busy || Number(item.recordCount) > 0} onClick={() => { setDeleteError(''); setDeleteTarget(item); }}
            className="min-h-11 rounded border border-red-500 px-3 text-sm text-red-600 disabled:opacity-50 dark:text-red-400">Delete</button>
          {Number(item.recordCount) > 0 && <span className="ml-3 text-xs dark:text-neutral-300">Titles linked to patient documents cannot be deleted.</span>}
        </ActionGate>
      </CatalogRow>)}
    </ul>}
    {ready && !visibleLabels.length && !adding && <p className="py-6 text-center text-sm text-secondary-500 dark:text-neutral-400">{normalizedLabel ? 'No titles match your search.' : 'No document titles yet.'}</p>}
    {ready && pageCount > 1 && <nav aria-label="Document title pages" className="mt-3 flex items-center justify-center gap-3">
      <button type="button" disabled={page === 1} onClick={() => setPage(current => Math.max(1, current - 1))} className="min-h-9 rounded-lg border border-neutral-300 px-3 text-sm font-medium text-secondary-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">Previous</button>
      <span className="text-sm text-secondary-600 dark:text-neutral-300" aria-live="polite">Page {page} of {pageCount}</span>
      <button type="button" disabled={page === pageCount} onClick={() => setPage(current => Math.min(pageCount, current + 1))} className="min-h-9 rounded-lg border border-neutral-300 px-3 text-sm font-medium text-secondary-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">Next</button>
    </nav>}
    <dialog data-tutorial-view="management-delete-label" ref={deleteDialog} onCancel={event => { event.preventDefault(); if (!busy) setDeleteTarget(null); }} aria-labelledby="delete-label-title" aria-describedby="delete-label-description" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-neutral-200 bg-white p-0 text-secondary-900 shadow-2xl backdrop:bg-black/60 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white">
      <div className="p-6">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-error-50 text-error-700 dark:bg-error-900/30 dark:text-error-400" aria-hidden="true">
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M10 11v6m4-6v6M5 7l1 13h12l1-13M9 7V4h6v3" /></svg>
        </div>
        <h2 {...tutorialStep("review", "Review title deletion", "Check the title before deleting it. If it is in use, the portal will explain the available options.")} id="delete-label-title" className="text-lg font-semibold">Delete document title?</h2>
        <p id="delete-label-description" className="mt-2 break-words text-sm leading-relaxed text-secondary-600 dark:text-neutral-300">Delete <strong className="text-secondary-900 dark:text-white">{deleteTarget?.label}</strong>? Titles linked to patient documents cannot be deleted.</p>
        {deleteError && <p role="alert" className="mt-4 rounded-lg border border-error-200 bg-error-50 p-3 text-sm text-error-700 dark:border-error-800 dark:bg-error-900/20 dark:text-error-400">{deleteError}</p>}
      </div>
      <div className="flex justify-end gap-3 border-t border-neutral-200 px-6 py-4 dark:border-neutral-700">
        <button type="button" autoFocus disabled={busy} onClick={() => setDeleteTarget(null)} className={`min-h-11 rounded-lg border border-neutral-300 px-4 text-sm font-medium text-secondary-700 hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-700 ${focusClassName}`}>Cancel</button>
        <ActionGate action={'labels_allow_delete'}><button type="button" disabled={busy} onClick={remove} className={`min-h-11 rounded-lg bg-error-600 px-4 text-sm font-semibold text-white hover:bg-error-700 disabled:opacity-50 ${focusClassName}`}>{busy ? 'Deleting…' : 'Delete title'}</button></ActionGate>
      </div>
    </dialog>
  </div>;
}
