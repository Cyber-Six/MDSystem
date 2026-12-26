import React from 'react';

export default function ScheduleSwitch({ label, enabled, disabled, onToggle }) {
  return <button type="button" role="switch" aria-label={label} aria-checked={enabled} disabled={disabled}
    onClick={onToggle} className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-md px-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-primary-500 disabled:opacity-60">
    {enabled ? 'Enabled' : 'Paused'}
    <span aria-hidden="true" className={`relative h-5 w-9 rounded-full ${enabled ? 'bg-primary-600' : 'bg-neutral-400 dark:bg-neutral-600'}`}>
      <span className={`absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow ${enabled ? 'translate-x-4' : ''}`} />
    </span>
  </button>;
}
