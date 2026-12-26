import React from 'react';

export default function PatientPageHeader({ page, title, children }) {
  return (
    <header className="patient-page-header" data-page={page}>
      <h1 className="m-0 text-[max(20px,1.25rem)] font-bold leading-tight tracking-tight text-[#122c43] dark:text-white md:text-3xl">
        {title}
      </h1>
      <p className="m-0 mt-1.5 text-xs text-[#415d73] dark:text-neutral-300 md:text-sm">{children}</p>
    </header>
  );
}
