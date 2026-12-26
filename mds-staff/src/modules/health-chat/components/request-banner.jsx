import React from 'react';
import { ClipboardList, History } from 'lucide-react';

export default function RequestBanner({ ticketId, purpose, previous, onLatest }) {
  if (!ticketId) return null;

  return (
    <section aria-live="polite" aria-label={previous ? 'Previous request' : 'Consultation request'}
      className={`chat-request-banner flex max-h-[35%] shrink-0 items-start gap-3 overflow-y-auto overscroll-contain border-b px-4 py-3 ${previous
        ? 'border-sky-500/25 bg-sky-500/10'
        : 'border-primary-500/25 bg-primary-500/10 dark:bg-primary-500/5'}`}>
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${previous
        ? 'bg-sky-500/15 text-sky-800 dark:text-sky-300'
        : 'bg-primary-500/20 text-primary-800 dark:text-primary-400'}`}>
        {previous ? <History aria-hidden="true" size={18} /> : <ClipboardList aria-hidden="true" size={18} />}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="!mb-0 flex flex-wrap items-baseline gap-x-2 text-xs font-semibold text-neutral-700 dark:text-neutral-100">
          {previous ? 'Previous request' : 'Consultation request'}
          <span className="font-normal text-neutral-600 dark:text-neutral-400">Ticket #{ticketId}</span>
          {previous && (
            <button type="button" onClick={onLatest} className="ml-auto text-sky-800 underline underline-offset-2 dark:text-sky-300">
              Back to latest
            </button>
          )}
        </h3>
        <p className="!mb-0 mt-1 whitespace-pre-wrap text-sm font-medium leading-5 text-neutral-900 [overflow-wrap:anywhere] dark:text-neutral-100">
          {purpose?.trim() || 'No request details provided.'}
        </p>
      </div>
    </section>
  );
}
