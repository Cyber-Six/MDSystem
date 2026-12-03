import React from 'react';

/**
 * A labelled block inside an expanded history entry. A divider and small label
 * replace a nested card. Keeps card-body padding (p-3), so flush tables that use
 * -mx-3 -mb-3 still line up.
 */
export default function HistorySection({ title, right, children }) {
  return (
    <section className="border-t border-neutral-200 p-3 dark:border-neutral-700">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h5 className="m-0 text-[11px] font-semibold uppercase tracking-wide text-secondary-500 dark:text-neutral-400">{title}</h5>
        {right}
      </div>
      {children}
    </section>
  );
}
