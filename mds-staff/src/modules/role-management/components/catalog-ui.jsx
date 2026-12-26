import React from 'react';

export const field = 'min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-secondary-900 focus:outline-none focus:ring-2 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-white';
export const caption = 'mb-1 block text-xs font-medium text-secondary-700 dark:text-neutral-200';
export const toolbar = 'flex flex-wrap items-end gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-700 dark:bg-neutral-900/40';
export const primary = 'min-h-11 rounded-lg bg-primary-500 px-4 text-sm font-semibold text-neutral-950 hover:bg-primary-400 disabled:cursor-not-allowed disabled:opacity-50';
export const list = 'divide-y divide-neutral-200 rounded-xl border border-neutral-200 dark:divide-neutral-700 dark:border-neutral-700';

export function CatalogRow({ summary, expanded, onToggle, busy, children, manageable = true }) {
  return <li>
    <button type="button" disabled={busy || !manageable} aria-expanded={manageable ? expanded : undefined}
      onClick={onToggle} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-secondary-900 enabled:hover:bg-neutral-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:text-white dark:enabled:hover:bg-neutral-800">
      {summary}
      {manageable && <span className="shrink-0 text-xs font-semibold text-primary-800 dark:text-primary-300">{expanded ? 'Close' : 'Manage'}</span>}
    </button>
    {expanded && <div className="space-y-3 border-t border-neutral-200 bg-neutral-50 p-3 sm:p-4 dark:border-neutral-700 dark:bg-neutral-900/40">
      {children}
    </div>}
  </li>;
}
