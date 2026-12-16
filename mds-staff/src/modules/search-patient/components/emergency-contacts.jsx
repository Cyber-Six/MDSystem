import React from 'react';

export default function EmergencyContacts({ contacts }) {
  return (
    <div className="grid divide-y divide-neutral-200 md:grid-cols-2 md:divide-x md:divide-y-0 dark:divide-neutral-700">
      {Object.entries(contacts).map(([key, contact]) => (
        <div key={key} className="min-w-0 px-1 py-4 md:px-5">
          <h5 className="m-0 mb-3 text-lg leading-snug font-semibold text-secondary-900 [overflow-wrap:anywhere] dark:text-white">
            {contact.name || 'N/A'}
          </h5>
          <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2
                         [&_dt]:text-sm [&_dt]:font-medium [&_dt]:text-secondary-600 dark:[&_dt]:text-neutral-300
                         [&_dd]:m-0 [&_dd]:text-base [&_dd]:leading-snug [&_dd]:text-secondary-900
                         [&_dd]:[overflow-wrap:anywhere] dark:[&_dd]:text-neutral-100">
            <dt>Relationship</dt>
            <dd>{contact.relationship || 'N/A'}</dd>
            <dt>Contact Number</dt>
            <dd className="font-semibold tabular-nums">{contact.contact || 'N/A'}</dd>
            <dt>Address</dt>
            <dd>{contact.address || 'N/A'}</dd>
          </dl>
        </div>
      ))}
    </div>
  );
}
