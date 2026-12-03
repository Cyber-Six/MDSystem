import React, { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import FilterDropdown from '../../../components/ui/FilterDropdown';
import PatientSectionCard from './section-card';

const REQ_STATUS_STYLES = {
  Dispensed: 'bg-success-100 dark:bg-success-900/30 text-success-700 dark:text-success-400',
  Pending:   'bg-warning-100 dark:bg-warning-900/30 text-warning-700 dark:text-warning-400',
  Cancelled: 'bg-neutral-100 dark:bg-neutral-700 text-neutral-500 dark:text-neutral-400',
  Rejected:  'bg-error-100 dark:bg-error-900/30 text-error-700 dark:text-error-400',
  Approved:  'bg-accent-100 dark:bg-accent-900/30 text-accent-700 dark:text-accent-400',
};

const REQ_STATUS_DOT = {
  Dispensed: 'bg-success-500',
  Pending:   'bg-warning-500',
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

  const statuses = ['All', 'Pending', 'Approved', 'Dispensed', 'Cancelled', 'Rejected'];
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
    if (filter === 'All') return normalizedRequests;
    return normalizedRequests.filter((request) => request.normalizedStatus === filter);
  }, [filter, normalizedRequests]);

  return (
    <PatientSectionCard
      title="Medicine Requests"
      right={
        <div className="flex items-center gap-2">
          <FilterDropdown
            label="Status"
            value={filter}
            onChange={setFilter}
            options={statuses.map((status) => ({ value: status, label: status }))}
          />
          <span className="whitespace-nowrap text-xs text-secondary-400 dark:text-neutral-500">
            {filtered.length} {filtered.length === 1 ? 'request' : 'requests'}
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
          {filter === 'All' ? 'No medicine requests yet.' : `No ${filter.toLowerCase()} requests.`}
        </p>
      ) : filtered.length > 0 ? (
        <>
          {/* One bordered list, one compact row per request */}
          <ul className="m-0 list-none divide-y divide-neutral-100 overflow-hidden rounded-md border border-neutral-200 p-0 dark:divide-neutral-700/60 dark:border-neutral-700">
            {filtered.map((req, idx) => {
              const shownStatus = req.normalizedStatus || normalizeRequestStatus(req.status || req.backendStatus);
              const location = req.location === 'QuezonCity' ? 'Quezon City' : req.location;
              const meta = [
                req.reason && `Reason: ${req.reason}`,
                location,
                req.prescribedBy && `By ${req.prescribedBy}`,
              ].filter(Boolean).join(' · ');

              return (
                <li key={req.requestId || req.id || idx} className="px-3 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <p className="m-0 flex min-w-0 flex-wrap items-baseline gap-x-2">
                      <span className="break-words text-sm font-semibold text-secondary-800 dark:text-white">{req.medicine}</span>
                      <span className="text-sm font-semibold tabular-nums text-secondary-800 dark:text-white">
                        <span className="sr-only">Quantity </span>× {req.quantity ?? 0}
                      </span>
                      {req.id && <span className="font-mono text-[11px] text-secondary-400 dark:text-neutral-500">{req.id}</span>}
                    </p>
                    <div className="flex shrink-0 items-center gap-2">
                      {req.date && <span className="whitespace-nowrap text-xs text-secondary-400 dark:text-neutral-500">{req.date}</span>}
                      <StatusBadge status={shownStatus} />
                    </div>
                  </div>
                  {meta && <p className="m-0 mt-0.5 break-words text-xs text-secondary-500 dark:text-neutral-400">{meta}</p>}
                  {req.notes && (
                    <p className="m-0 mt-0.5 break-words text-xs text-secondary-500 dark:text-neutral-400">
                      <span className="font-medium">Notes:</span> {req.notes}
                    </p>
                  )}
                  {req.dispensedDate && (
                    <p className="m-0 mt-0.5 text-xs font-medium text-success-600 dark:text-success-400">✓ Dispensed {req.dispensedDate}</p>
                  )}
                </li>
              );
            })}
          </ul>
          {hasMore && onLoadMore && (
            <div className="pt-2 text-center">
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
    </PatientSectionCard>
  );
}
