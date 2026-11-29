import React, { useEffect, useRef, useState } from 'react';
import { axiosRequest } from '../../../packages-core-adapter';

const catalogs = [
  ['programs', 'School programs'], ['allergens', 'Other allergens'],
  ['vaccines', 'Vaccines'], ['hospitalizations', 'Hospitalization conditions'],
  ['operations', 'Operations'], ['medications', 'Medications'], ['appliances', 'Oral appliances'],
];
const field = 'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-secondary-900 focus:outline-none focus:ring-2 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-white';

export default function RecordCatalogManagement({ catalogType = 'catalogs' }) {
  const choices = catalogType === 'programs' ? catalogs.slice(0, 1) : catalogs.slice(1);
  const [kind, setKind] = useState(() => catalogType === 'programs' ? 'programs' : catalogs[1][0]);
  const [items, setItems] = useState([]);
  const [name, setName] = useState('');
  const [archable, setArchable] = useState(false);
  const [editing, setEditing] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const dialog = useRef(null);

  useEffect(() => {
    let current = true;
    setLoading(true); setError(''); setItems([]); setName(''); setEditing(null); setArchable(false);
    axiosRequest.get(`/documents/service-catalogs/${kind}`).then(response => {
      if (current) setItems(response.data.items || []);
    }).catch(err => { if (current) setError(err.response?.data?.message || 'Unable to load catalog.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [kind]);

  useEffect(() => { setKind(choices[0][0]); }, [catalogType]);

  useEffect(() => {
    if (pendingDelete && !dialog.current.open) dialog.current.showModal();
    if (!pendingDelete && dialog.current?.open) dialog.current.close();
  }, [pendingDelete]);

  const reload = async () => {
    const response = await axiosRequest.get(`/documents/service-catalogs/${kind}`);
    setItems(response.data.items || []);
  };
  const save = async event => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      if (editing) await axiosRequest.put(`/documents/service-catalogs/${kind}/${editing.id}`, { name });
      else await axiosRequest.post(`/documents/service-catalogs/${kind}`, { name, archable });
      setName(''); setEditing(null); setArchable(false); await reload();
    } catch (err) { setError(err.response?.data?.message || 'Unable to save the entry.'); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true); setError('');
    try { await axiosRequest.delete(`/documents/service-catalogs/${kind}/${pendingDelete.id}`); setPendingDelete(null); await reload(); }
    catch (err) { setError(err.response?.data?.message || 'Unable to delete the entry.'); setPendingDelete(null); }
    finally { setBusy(false); }
  };

  return <section className="max-w-6xl">
    <h3 className="text-base font-semibold text-secondary-900 dark:text-white">{catalogType === 'programs' ? 'School programs' : 'Record catalogs'}</h3>
    <p className="mt-1 text-sm text-secondary-500 dark:text-neutral-400">{catalogType === 'programs' ? 'Manage the programs patients can select in their school information.' : 'Manage the other choices available in patient medical and dental records.'} Entries linked to records cannot be deleted.</p>
    {choices.length > 1 && <div className="mt-4 max-w-sm"><label htmlFor="record-catalog" className="mb-1 block text-sm font-medium text-secondary-700 dark:text-neutral-200">Catalog</label><select id="record-catalog" value={kind} disabled={busy} onChange={e => setKind(e.target.value)} className={field}>{choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>}
    <form onSubmit={save} className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-700 dark:bg-neutral-900/40">
      <div className="min-w-48 flex-1"><label htmlFor="catalog-name" className="mb-1 block text-sm font-medium text-secondary-700 dark:text-neutral-200">{editing ? 'Edit name' : 'New name'}</label><input id="catalog-name" value={name} onChange={e => setName(e.target.value)} maxLength={kind === 'appliances' ? 50 : 100} required className={field} /></div>
      {kind === 'appliances' && !editing && <label className="flex min-h-10 items-center gap-2 text-sm text-secondary-700 dark:text-neutral-200"><input type="checkbox" checked={archable} onChange={e => setArchable(e.target.checked)} /> Specify upper or lower arch</label>}
      <button disabled={busy || loading || !name.trim()} className="min-h-10 rounded-lg bg-primary-500 px-4 text-sm font-medium text-white disabled:opacity-50">{editing ? 'Save' : 'Add'}</button>
      {editing && <button type="button" disabled={busy} onClick={() => { setEditing(null); setName(''); }} className="min-h-10 px-3 text-sm text-secondary-700 dark:text-neutral-200">Cancel</button>}
    </form>
    {error && <p role="alert" className="mt-3 text-sm text-error-700 dark:text-error-400">{error}</p>}
    {loading ? <p className="mt-4 text-sm text-secondary-500 dark:text-neutral-400">Loading catalog…</p> : <ul className="mt-4 divide-y divide-neutral-200 rounded-xl border border-neutral-200 dark:divide-neutral-700 dark:border-neutral-700">{items.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 p-4"><div><p className="font-medium text-secondary-900 dark:text-white">{item.name}</p>{item.active === false && <span className="text-xs text-secondary-500 dark:text-neutral-400">Inactive</span>}</div><div className="flex gap-2"><button type="button" disabled={busy} onClick={() => { setEditing(item); setName(item.name); setError(''); }} className="min-h-10 px-3 text-sm text-primary-700 dark:text-primary-300">Edit</button><button type="button" disabled={busy} onClick={() => setPendingDelete(item)} className="min-h-10 px-3 text-sm text-error-700 dark:text-error-400">Delete</button></div></li>)}</ul>}
    {!loading && !items.length && !error && <p className="mt-4 text-sm text-secondary-500 dark:text-neutral-400">No entries found.</p>}
    <dialog ref={dialog} onCancel={e => { e.preventDefault(); if (!busy) setPendingDelete(null); }} aria-labelledby="catalog-delete-title" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-neutral-200 bg-white p-6 text-secondary-900 shadow-xl backdrop:bg-black/60 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"><h3 id="catalog-delete-title" className="text-lg font-semibold">Delete entry?</h3><p className="mt-2 break-words text-sm text-secondary-600 dark:text-neutral-300">Delete {pendingDelete?.name}? Entries linked to records cannot be deleted.</p><div className="mt-5 flex justify-end gap-3"><button type="button" autoFocus disabled={busy} onClick={() => setPendingDelete(null)} className="min-h-10 px-4 text-sm">Cancel</button><button type="button" disabled={busy} onClick={remove} className="min-h-10 rounded-lg bg-error-600 px-4 text-sm text-white">{busy ? 'Deleting…' : 'Delete'}</button></div></dialog>
  </section>;
}
