import ActionGate from '../../../context/action-gate';
import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { axiosRequest } from '../../../packages-core-adapter';

const fieldClassName = 'w-full min-h-11 rounded border border-neutral-300 bg-white px-3 py-2 text-base text-secondary-900 placeholder:text-secondary-400 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/40 sm:text-sm dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100 dark:placeholder:text-neutral-500';
const fieldLabelClassName = 'mb-1 block text-sm font-medium text-secondary-700 dark:text-neutral-200';
const focusClassName = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500';

export default function ServiceManagement() {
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
        setError('Document label service is unavailable. Check that the staff server is running the latest version.');
        return;
      }
      if (response.data.labelDetailsVersion !== 1 || response.data.labels.some(item => !Object.hasOwn(item, 'description') || !Number.isInteger(item.recordCount))) {
        setReady(false);
        setLabels([]);
        setError('The connected staff server cannot provide label descriptions and record counts. Update and restart the staff server, then reload this page.');
        return;
      }
      setLabels(response.data.labels);
      setPage(1);
      setReady(true);
      setError('');
    } catch (err) {
      setReady(false);
      setError(err.response?.data?.message || 'Unable to load document labels.');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const create = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await axiosRequest.post('/documents/service-labels', { label, description });
      setLabel('');
      setDescription('');
      setPage(1);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to add the label.');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (item) => {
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
      setError(err.response?.data?.message || 'Unable to update the label.');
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
      setDeleteError(err.response?.data?.message || 'Unable to delete the label. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return <div className="max-w-7xl space-y-4">
    <div>
      <h3 className="m-0 text-base font-semibold text-secondary-900 dark:text-white">Document labels</h3>
      <p className="m-0 mt-0.5 text-sm text-secondary-500 dark:text-neutral-400">Manage the document types staff can request from patients.</p>
    </div>

    <ActionGate action={'labels_allow_edit'}><form onSubmit={create} className="space-y-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3 sm:p-4 dark:border-neutral-700 dark:bg-neutral-900/40">
      <div><h4 className="text-sm font-semibold text-secondary-900 dark:text-white">Add a document label</h4><p className="mt-1 text-sm text-secondary-500 dark:text-neutral-400">Give the document type a name and description.</p></div>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <div>
        <label htmlFor="service-label" className={fieldLabelClassName}>Search or add label</label>
        <input {...tutorialStep("labels", "Document labels", "Search existing labels here. If the label is new, enter its name and choose Add label.")} id="service-label" value={label} onChange={event => { setLabel(event.target.value); setPage(1); }} maxLength={250} required placeholder="Type a document label" className={fieldClassName} />
      </div>
      <div>
        <label htmlFor="service-description" className={fieldLabelClassName}>Description</label>
        <textarea id="service-description" value={description} onChange={event => setDescription(event.target.value)} maxLength={2000} required={!exactMatchExists} rows={2} placeholder="What is this document used for?" className={fieldClassName} />
      </div>
      </div>
      <div className="flex justify-end border-t border-neutral-200 pt-3 dark:border-neutral-700">
      <button type="submit" disabled={busy || !ready || !label.trim() || !description.trim() || exactMatchExists} className={`min-h-11 cursor-pointer rounded bg-primary-500 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-600 disabled:cursor-not-allowed disabled:bg-neutral-400 disabled:text-neutral-700 dark:disabled:bg-neutral-700 dark:disabled:text-neutral-400 ${focusClassName}`}>{exactMatchExists ? 'Already exists' : 'Add label'}</button>
      </div>
    </form></ActionGate>

    {ready && normalizedLabel && <p className="-mt-4 text-xs text-secondary-500 dark:text-neutral-400" aria-live="polite">
      {exactMatchExists ? 'This label already exists. Use Edit to change its details.' : 'New label name'}
    </p>}

    {error && <p role="alert" className="text-sm text-error-700 dark:text-error-400">{error}</p>}
    <section aria-labelledby="document-label-list">
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2"><div><h4 id="document-label-list" className="text-sm font-semibold text-secondary-900 dark:text-white">Available labels</h4><p className="mt-1 text-sm text-secondary-500 dark:text-neutral-400">Labels linked to patient documents cannot be deleted.</p></div>{ready && <span className="text-xs font-medium text-secondary-500 dark:text-neutral-400">{filteredLabels.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filteredLabels.length)} of ${filteredLabels.length}` : '0'} {filteredLabels.length === 1 ? 'label' : 'labels'}</span>}</div>
    <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-700">
    <table className="w-full min-w-[640px] text-left text-sm">
      <thead className="bg-neutral-50 text-xs uppercase tracking-wide text-secondary-600 dark:bg-neutral-900/40 dark:text-neutral-300"><tr><th scope="col" className="px-3 py-2">Label</th><th scope="col" className="px-3 py-2">Description</th><th scope="col" className="px-3 py-2">Records</th><th scope="col" className="px-3 py-2"><span className="sr-only">Actions</span></th></tr></thead>
      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-700">
      {visibleLabels.map(item => <tr key={item.id}>
        {editingId === item.id ? (
          <td colSpan={4} className="p-3">
          <ActionGate action={'labels_allow_edit'}><form onSubmit={event => saveEdit(event, item)} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-end">
            <div>
              <label htmlFor={`edit-label-${item.id}`} className="mb-1 block text-sm font-medium text-secondary-700 dark:text-neutral-200">Label</label>
              <input id={`edit-label-${item.id}`} value={editLabel} onChange={event => setEditLabel(event.target.value)} maxLength={250} required className={fieldClassName} />
            </div>
            <div>
              <label htmlFor={`edit-description-${item.id}`} className="mb-1 block text-sm font-medium text-secondary-700 dark:text-neutral-200">Description</label>
              <textarea id={`edit-description-${item.id}`} value={editDescription} onChange={event => setEditDescription(event.target.value)} maxLength={2000} rows={2} className={fieldClassName} />
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={busy || !editLabel.trim()} className={`min-h-11 cursor-pointer rounded bg-primary-500 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-600 disabled:cursor-not-allowed disabled:opacity-50 ${focusClassName}`}>Save</button>
              <button type="button" disabled={busy} onClick={() => setEditingId(null)} className={`min-h-11 cursor-pointer rounded border border-neutral-300 px-3 py-2 text-sm font-medium text-secondary-700 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-700 ${focusClassName}`}>Cancel</button>
            </div>
          </form></ActionGate>
          </td>
        ) : (
          <>
            <td className="px-3 py-2 font-medium text-secondary-900 dark:text-white">{item.label}</td>
            <td className="max-w-md whitespace-pre-wrap break-words px-3 py-2 text-secondary-600 dark:text-neutral-300">{item.description || 'No description provided'}</td>
            <td className="px-3 py-2 tabular-nums text-secondary-600 dark:text-neutral-300">{item.recordCount}</td>
            <td className="px-2 py-1"><div className="flex justify-end gap-1">
              <ActionGate action={'labels_allow_edit'}><button type="button" disabled={busy} onClick={() => startEdit(item)} className={`min-h-11 cursor-pointer rounded px-3 py-2 text-sm font-medium text-primary-700 transition-colors hover:bg-primary-50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-primary-300 dark:hover:bg-primary-900/20 ${focusClassName}`}>Edit</button></ActionGate>
              <ActionGate action={'labels_allow_delete'}><button type="button" disabled={busy} onClick={() => { setDeleteError(''); setDeleteTarget(item); }} aria-label={`Delete ${item.label}`} className={`min-h-11 cursor-pointer rounded px-3 py-2 text-sm font-medium text-error-700 transition-colors hover:bg-error-50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-error-400 dark:hover:bg-error-900/20 ${focusClassName}`}>Delete</button></ActionGate>
            </div></td>
          </>
        )}
      </tr>)}
      </tbody>
    </table>
    </div>
    {ready && !visibleLabels.length && <p className="py-6 text-center text-sm text-secondary-500 dark:text-neutral-400">{normalizedLabel ? 'No labels match your search. Add this label if it is new.' : 'No document labels yet. Add one above to get started.'}</p>}
    {ready && pageCount > 1 && <nav aria-label="Document label pages" className="mt-3 flex items-center justify-center gap-3">
      <button type="button" disabled={page === 1} onClick={() => setPage(current => Math.max(1, current - 1))} className="min-h-9 rounded-lg border border-neutral-300 px-3 text-sm font-medium text-secondary-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">Previous</button>
      <span className="text-sm text-secondary-600 dark:text-neutral-300" aria-live="polite">Page {page} of {pageCount}</span>
      <button type="button" disabled={page === pageCount} onClick={() => setPage(current => Math.min(pageCount, current + 1))} className="min-h-9 rounded-lg border border-neutral-300 px-3 text-sm font-medium text-secondary-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">Next</button>
    </nav>}
    </section>
    <dialog data-tutorial-view="management-delete-label" ref={deleteDialog} onCancel={event => { event.preventDefault(); if (!busy) setDeleteTarget(null); }} aria-labelledby="delete-label-title" aria-describedby="delete-label-description" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-neutral-200 bg-white p-0 text-secondary-900 shadow-2xl backdrop:bg-black/60 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white">
      <div className="p-6">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-error-50 text-error-700 dark:bg-error-900/30 dark:text-error-400" aria-hidden="true">
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M10 11v6m4-6v6M5 7l1 13h12l1-13M9 7V4h6v3" /></svg>
        </div>
        <h2 {...tutorialStep("review", "Review label deletion", "Check the label before deleting it. If it is in use, the portal will explain the available options.")} id="delete-label-title" className="text-lg font-semibold">Delete document label?</h2>
        <p id="delete-label-description" className="mt-2 break-words text-sm leading-relaxed text-secondary-600 dark:text-neutral-300">Delete <strong className="text-secondary-900 dark:text-white">{deleteTarget?.label}</strong>? Labels linked to patient documents cannot be deleted.</p>
        {deleteError && <p role="alert" className="mt-4 rounded-lg border border-error-200 bg-error-50 p-3 text-sm text-error-700 dark:border-error-800 dark:bg-error-900/20 dark:text-error-400">{deleteError}</p>}
      </div>
      <div className="flex justify-end gap-3 border-t border-neutral-200 px-6 py-4 dark:border-neutral-700">
        <button type="button" autoFocus disabled={busy} onClick={() => setDeleteTarget(null)} className={`min-h-11 rounded-lg border border-neutral-300 px-4 text-sm font-medium text-secondary-700 hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-700 ${focusClassName}`}>Cancel</button>
        <ActionGate action={'labels_allow_delete'}><button type="button" disabled={busy} onClick={remove} className={`min-h-11 rounded-lg bg-error-600 px-4 text-sm font-semibold text-white hover:bg-error-700 disabled:opacity-50 ${focusClassName}`}>{busy ? 'Deleting…' : 'Delete label'}</button></ActionGate>
      </div>
    </dialog>
  </div>;
}
