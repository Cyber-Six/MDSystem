import React, { useCallback, useEffect, useState } from 'react';
import { axiosRequest } from '../../../packages-core-adapter';

export default function ServiceManagement() {
  const [labels, setLabels] = useState([]);
  const [label, setLabel] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const load = useCallback(async () => {
    try {
      const response = await axiosRequest.get('/documents/service-labels');
      if (!response.data?.success || !Array.isArray(response.data.labels)) {
        setReady(false);
        setError('Document label service is unavailable. Check that the staff server is running the latest version.');
        return;
      }
      setLabels(response.data.labels);
      setReady(true);
      setError('');
    } catch (err) { setReady(false); setError(err.response?.data?.message || 'Unable to load document labels.'); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const create = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try { await axiosRequest.post('/documents/service-labels', { label }); setLabel(''); await load(); }
    catch (err) { setError(err.response?.data?.message || 'Unable to add the label.'); }
    finally { setBusy(false); }
  };
  const remove = async (item) => {
    if (!window.confirm(`Delete the document label "${item.label}"?`)) return;
    setBusy(true); setError('');
    try { await axiosRequest.delete(`/documents/service-labels/${item.id}`); await load(); }
    catch (err) { setError(err.response?.data?.message || 'Unable to delete the label.'); }
    finally { setBusy(false); }
  };
  return <div className="space-y-3">
    <div><h3 className="text-sm font-semibold text-secondary-900 dark:text-white leading-none m-0">Document labels</h3><p className="text-xs text-secondary-500 dark:text-neutral-400 mt-1 mb-0">Manage reusable labels staff can request from patients. Labels already used by patient documents cannot be deleted.</p></div>
    <form onSubmit={create} className="flex flex-wrap items-end gap-2">
      <div className="flex-1 min-w-48"><label htmlFor="service-label" className="block text-xs font-medium text-secondary-500 dark:text-neutral-400 mb-1">New document label</label><input id="service-label" value={label} onChange={e => setLabel(e.target.value)} maxLength={250} required className="w-full px-2.5 py-1 text-xs bg-neutral-50 dark:bg-neutral-700 border border-neutral-200 dark:border-neutral-600 rounded-md text-secondary-800 dark:text-white placeholder:text-secondary-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-primary-500 focus:border-primary-500" placeholder="e.g. CBC" /></div>
      <button disabled={busy || !ready || !label.trim()} className="rounded-md bg-primary-500 hover:bg-primary-600 px-2.5 py-1 text-xs font-medium text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed">Add label</button>
    </form>
    {error && <p role="alert" className="text-xs text-error-700 dark:text-error-400 m-0">{error}</p>}
    <ul className="divide-y divide-neutral-200 dark:divide-neutral-700">{labels.map(item => <li key={item.id} className="flex items-center justify-between gap-3 py-2"><span className="text-sm text-secondary-800 dark:text-white">{item.label}</span><button type="button" disabled={busy} onClick={() => remove(item)} className="rounded-md px-2.5 py-1 text-xs font-medium text-error-700 dark:text-error-400 hover:bg-error-50 dark:hover:bg-error-900/20 transition-colors disabled:opacity-50" aria-label={`Delete ${item.label}`}>Delete</button></li>)}</ul>
    {!labels.length && !error && <p className="text-xs text-secondary-500 dark:text-neutral-400 m-0">No document labels found.</p>}
  </div>;
}
