import React from 'react';

const typeStyles = {
  Student: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  Employee: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
};

export default function PatientTypeBadge({ profileType }) {
  const knownType = Object.hasOwn(typeStyles, profileType);
  const label = knownType ? profileType : 'Type unavailable';
  const style = knownType
    ? typeStyles[profileType]
    : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300';

  return (
    <span
      aria-label={`Patient type: ${label}`}
      className={`inline-flex w-fit shrink-0 items-center whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold ${style}`}
    >
      {label}
    </span>
  );
}
