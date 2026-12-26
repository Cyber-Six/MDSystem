import React from 'react';
import { ClipboardList } from 'lucide-react';

export function QueueSummary({ items }) {
  return (
    <dl className="m-0 grid grid-cols-2 gap-px border-b border-neutral-200 bg-neutral-200 sm:grid-cols-4 dark:border-neutral-700 dark:bg-neutral-700">
      {items.map(([label, value]) => (
        <div key={label} className="bg-white px-4 py-3 dark:bg-neutral-800">
          <dt className="text-xs font-medium text-secondary-500 dark:text-neutral-400">{label}</dt>
          <dd className="m-0 mt-1 text-xl font-semibold tabular-nums">{value ?? '\u2014'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function QueueEmpty({ title, children }) {
  return (
    <div className="px-4 py-12 text-center" role="status">
      <ClipboardList aria-hidden size={30} className="mx-auto mb-2 text-secondary-300 dark:text-neutral-500" />
      <p className="m-0 text-sm font-medium text-secondary-600 dark:text-neutral-300">{title}</p>
      {children && <p className="mb-0 mt-1 text-xs text-secondary-500 dark:text-neutral-400">{children}</p>}
    </div>
  );
}
