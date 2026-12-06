import React from 'react';

export default function PatientSectionCard({ title, right, children }) {
  return (
    <section className="bg-white dark:bg-neutral-800 rounded-xl border border-neutral-200 dark:border-neutral-600 overflow-hidden shadow-sm">
      <header className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-600 bg-neutral-50 dark:bg-neutral-700/50 flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-secondary-700 dark:text-neutral-100">{title}</h4>
        {right}
      </header>
      <div className="p-3">{children}</div>
    </section>
  );
}
