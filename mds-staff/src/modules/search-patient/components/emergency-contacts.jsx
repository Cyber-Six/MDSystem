import React from 'react';

/** Emergency contacts as columns split by a line, without a box around each one. */
export default function EmergencyContacts({ contacts }) {
  return (
    <div className="grid gap-y-3 divide-neutral-200 md:grid-cols-2 md:divide-x dark:divide-neutral-700">
      {Object.entries(contacts).map(([key, contact]) => (
        <div key={key} className="min-w-0 md:px-4 md:first:pl-0 md:last:pr-0">
          <p className="m-0 mb-1 text-sm font-semibold text-secondary-800 dark:text-white">{contact.name || 'N/A'}</p>
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
            {[
              ['Relationship', contact.relationship],
              ['Contact', contact.contact],
              ['Address', contact.address],
            ].map(([label, value]) => (
              <React.Fragment key={label}>
                <dt className="text-secondary-500 dark:text-neutral-400">{label}</dt>
                <dd className="m-0 break-words text-secondary-700 dark:text-neutral-200">{value || 'N/A'}</dd>
              </React.Fragment>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}
