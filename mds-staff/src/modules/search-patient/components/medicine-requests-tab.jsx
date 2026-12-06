import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import PatientSectionCard from './section-card';

const REQ_STATUS_STYLES = {
  Dispensed: 'bg-success-100 dark:bg-success-900/30 text-success-700 dark:text-success-400',
  Pending:   'bg-warning-100 dark:bg-warning-900/30 text-warning-700 dark:text-warning-400',
  InProgress: 'bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400',
  Revision: 'bg-warning-100 dark:bg-warning-900/30 text-warning-700 dark:text-warning-400',
  RevisionSubmitted: 'bg-accent-100 dark:bg-accent-900/30 text-accent-700 dark:text-accent-400',
  Expired: 'bg-neutral-100 dark:bg-neutral-700 text-neutral-500 dark:text-neutral-400',
  Cancelled: 'bg-neutral-100 dark:bg-neutral-700 text-neutral-500 dark:text-neutral-400',
  Rejected:  'bg-error-100 dark:bg-error-900/30 text-error-700 dark:text-error-400',
  Approved:  'bg-accent-100 dark:bg-accent-900/30 text-accent-700 dark:text-accent-400',
};

const REQ_STATUS_DOT = {
  Dispensed: 'bg-success-500',
  Pending:   'bg-warning-500',
  InProgress: 'bg-primary-500',
  Revision: 'bg-warning-500',
  RevisionSubmitted: 'bg-accent-500',
  Expired: 'bg-neutral-400',
  Cancelled: 'bg-neutral-400',
  Rejected:  'bg-error-500',
  Approved:  'bg-accent-500',
};

const normalizeRequestStatus = (status) => {
  if (status === 'Completed' || status === 'Dispensed') return 'Dispensed';
  if (['Rejected', 'Cancelled', 'Expired', 'Approved', 'Pending'].includes(status)) return status;
  return status || 'Unknown';
};

function StatusBadge({ status }) {
  const style = REQ_STATUS_STYLES[status] || REQ_STATUS_STYLES.Cancelled;
  const dot   = REQ_STATUS_DOT[status]   || REQ_STATUS_DOT.Cancelled;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-medium leading-none ${style}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} />
      {status}
    </span>
  );
}

export default function PatientMedicineRequestsTab({ patient, requests = [], isLoading = false, error = '', onRefresh, hasMore = false, onLoadMore }) {
  const fallbackRequests = patient?.history?.medicineRequests || [];
  const sourceRequests = requests.length > 0 ? requests : fallbackRequests;
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [selectedRequest, setSelectedRequest] = useState(null);
  const loadMoreRef = useRef(null);

  useEffect(() => {
    if (!selectedRequest) return undefined;
    const onKeyDown = (event) => { if (event.key === 'Escape') setSelectedRequest(null); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedRequest]);

  const statuses = ['All', 'Pending', 'InProgress', 'Revision', 'RevisionSubmitted', 'Approved', 'Dispensed', 'Cancelled', 'Rejected', 'Expired'];
  const normalizedRequests = useMemo(() => {
    return sourceRequests.map((request) => {
      const normalizedStatus = normalizeRequestStatus(request?.status || request?.backendStatus);
      return {
        ...request,
        normalizedStatus,
      };
    });
  }, [sourceRequests]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return normalizedRequests.filter((request) => {
      if (filter !== 'All' && request.normalizedStatus !== filter) return false;
      if (!query) return true;
      const searchable = [request.requestId, request.id, request.date, request.dispensedDate,
        ...(request.items || []).flatMap((item) => [item.name, item.medicineId])];
      return searchable.some((value) => String(value ?? '').toLowerCase().includes(query));
    });
  }, [filter, normalizedRequests, search]);

  useEffect(() => {
    if (search.trim() && hasMore && !isLoading) onLoadMore?.();
  }, [search, hasMore, isLoading, onLoadMore]);

  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target || !hasMore || isLoading || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) onLoadMore?.(); }, { rootMargin: '120px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, isLoading, onLoadMore]);

  return (
    <div className="space-y-3">
    <div className="flex flex-wrap gap-2">
      <label className="min-w-[220px] flex-1 text-xs font-medium text-secondary-700 dark:text-neutral-200">
        <span className="sr-only">Search medicine requests by medicine, medicine number, or dispense date</span>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search medicine, medicine number, or dispense date" className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-secondary-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-800 dark:text-white dark:placeholder:text-neutral-400" />
      </label>
      <label className="text-xs font-medium text-secondary-700 dark:text-neutral-200">
        <span className="sr-only">Filter medicine requests by status</span>
        <select value={filter} onChange={(event) => setFilter(event.target.value)} className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-secondary-900 focus:outline-none focus:ring-2 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-800 dark:text-white">
          {statuses.map((status) => <option key={status} value={status}>{status === 'All' ? 'All statuses' : status}</option>)}
        </select>
      </label>
    </div>
    {search.trim() && hasMore && <p className="m-0 text-xs text-secondary-600 dark:text-neutral-300">Searching older medicine requests…</p>}
    <PatientSectionCard
      title="Medicine Requests"
      right={
        <div className="flex items-center gap-2">
          <span className="whitespace-nowrap text-xs text-secondary-400 dark:text-neutral-500">
            {filtered.length} shown{hasMore ? ' so far' : ''}
          </span>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              aria-label="Refresh medicine requests"
              title="Refresh medicine requests"
              className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-secondary-400 transition-colors hover:bg-neutral-100 hover:text-secondary-700 disabled:opacity-50 dark:text-neutral-500 dark:hover:bg-neutral-700 dark:hover:text-neutral-200"
            >
              <RefreshCw aria-hidden="true" className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      }
    >
      {isLoading && sourceRequests.length === 0 && (
        <div className="flex items-center gap-2 py-3 text-xs text-secondary-500 dark:text-neutral-400">
          <span aria-hidden="true" className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
          Loading medicine requests...
        </div>
      )}

      {!isLoading && error && (
        <div className="flex items-center justify-between gap-3 py-3">
          <p className="m-0 text-xs text-error-600 dark:text-error-400">{error}</p>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="cursor-pointer rounded-md bg-error-100 px-2.5 py-1 text-xs font-medium text-error-700 hover:bg-error-200 dark:bg-error-900/30 dark:text-error-400 dark:hover:bg-error-900/50"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {!isLoading && !error && filtered.length === 0 ? (
        <p className="m-0 py-4 text-center text-xs text-secondary-400 dark:text-neutral-500">
          {search || filter !== 'All' ? 'No matching medicine requests.' : 'No medicine requests yet.'}
        </p>
      ) : filtered.length > 0 ? (
        <>
          {/* One bordered list, one compact row per request */}
          <ul className="m-0 list-none divide-y divide-neutral-100 overflow-hidden rounded-md border border-neutral-200 p-0 dark:divide-neutral-700/60 dark:border-neutral-700">
            {filtered.map((req, idx) => {
              const shownStatus = req.normalizedStatus || normalizeRequestStatus(req.status || req.backendStatus);
              return (
                <li key={req.requestId || req.id || idx}>
                  <button type="button" onClick={() => setSelectedRequest(req)} className="group flex w-full min-h-0 items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-neutral-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:bg-neutral-700/40">
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                      {req.items?.length > 0 ? req.items.map((item, itemIndex) => (
                        <span key={`${item.name}-${itemIndex}`} className="inline-flex flex-wrap items-baseline gap-x-1 break-words text-sm font-semibold text-secondary-800 dark:text-white">
                          <span>{item.name}</span>
                          <span className="tabular-nums"><span className="sr-only">Quantity </span>× {item.quantity}</span>
                          {itemIndex < req.items.length - 1 && <span aria-hidden="true" className="font-normal text-secondary-400">·</span>}
                        </span>
                      )) : (
                        <>
                          <span className="break-words text-sm font-semibold text-secondary-800 dark:text-white">{req.medicine}</span>
                          <span className="text-sm font-semibold tabular-nums text-secondary-800 dark:text-white">
                            <span className="sr-only">Quantity </span>× {req.quantity ?? 0}
                          </span>
                        </>
                      )}
                      {req.id && <span className="font-mono text-[11px] text-secondary-400 dark:text-neutral-500">{req.id}</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {req.date && <span className="whitespace-nowrap text-xs text-secondary-400 dark:text-neutral-500">{req.date}</span>}
                      <StatusBadge status={shownStatus} />
                      <span aria-hidden="true" className="text-neutral-400 transition-transform group-hover:translate-x-0.5">›</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {hasMore && onLoadMore && (
            <div className="pt-2 text-center">
              <div ref={loadMoreRef} aria-hidden="true" />
              <button
                type="button"
                onClick={onLoadMore}
                disabled={isLoading}
                className="cursor-pointer rounded-md border border-neutral-200 px-3 py-1.5 text-xs font-medium text-secondary-700 hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-700"
              >
                {isLoading ? 'Loading…' : 'Load more requests'}
              </button>
            </div>
          )}
        </>
      ) : null}

      {selectedRequest && (
        <div role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedRequest(null); }} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="medicine-request-modal-title" onMouseDown={(event) => event.stopPropagation()} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-600 dark:bg-neutral-800">
            <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-neutral-200 bg-white px-4 py-3 dark:border-neutral-600 dark:bg-neutral-800">
              <div>
                <h2 id="medicine-request-modal-title" className="m-0 text-lg font-bold text-secondary-900 dark:text-white">Medicine Request {selectedRequest.id}</h2>
                <p className="m-0 mt-1 text-xs text-secondary-500 dark:text-neutral-400">{selectedRequest.date || 'Date unavailable'}</p>
              </div>
              <div className="flex items-center gap-2"><StatusBadge status={normalizeRequestStatus(selectedRequest.status || selectedRequest.backendStatus)} /><button type="button" onClick={() => setSelectedRequest(null)} aria-label="Close medicine request details" className="rounded-md px-2 py-1 text-xl text-secondary-500 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-700">×</button></div>
            </header>
            <div className="space-y-3 p-4">
              <section className="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-600">
                <h3 className="m-0 border-b border-neutral-200 bg-neutral-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-secondary-800 dark:border-neutral-600 dark:bg-neutral-700/40 dark:text-neutral-100">Requested medicines</h3>
                <ul className="m-0 list-none divide-y divide-neutral-100 p-0 dark:divide-neutral-700">
                  {(selectedRequest.items?.length ? selectedRequest.items : [{ name: selectedRequest.medicine, quantity: selectedRequest.quantity }]).map((item, index) => <li key={`${item.name}-${index}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm text-secondary-800 dark:text-white"><span>{item.name}</span><span className="text-secondary-600 dark:text-neutral-300">Quantity: {item.quantity ?? 0}{item.dispensedQuantity != null ? ` · ${item.dispensedQuantity} dispensed` : ''}</span></li>)}
                </ul>
              </section>
              <section className="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-600">
                <h3 className="m-0 border-b border-neutral-200 bg-neutral-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-secondary-800 dark:border-neutral-600 dark:bg-neutral-700/40 dark:text-neutral-100">Request details</h3>
                <dl className="m-0 grid grid-cols-1 gap-3 p-3 sm:grid-cols-2">
                  {[['Purpose / reason', selectedRequest.reason], ['Location', selectedRequest.location === 'QuezonCity' ? 'Quezon City' : selectedRequest.location], ['Reviewed by', selectedRequest.prescribedBy], ['Dispensed date', selectedRequest.dispensedDate]].map(([label, value]) => <div key={label}><dt className="text-[10px] font-medium uppercase tracking-wide text-secondary-500 dark:text-neutral-400">{label}</dt><dd className="m-0 mt-1 break-words text-sm text-secondary-900 dark:text-white">{value || '—'}</dd></div>)}
                </dl>
                {selectedRequest.notes && <p className="m-0 border-t border-neutral-200 p-3 text-sm text-secondary-800 dark:border-neutral-600 dark:text-neutral-200">{selectedRequest.notes}</p>}
              </section>
            </div>
          </section>
        </div>
      )}
    </PatientSectionCard>
    </div>
  );
}
