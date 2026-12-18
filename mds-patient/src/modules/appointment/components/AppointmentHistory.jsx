import React, { useEffect, useState } from 'react';
import { getAppointmentHistory } from '../patient-appointment-service';

const labels = {
  NoShow: 'Missed',
  CancelledByMedical: 'Cancelled by clinic',
  CancelledByPatient: 'Cancelled by you',
};
const pageSize = 10;

function HistoryList() {
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setRows(null);
    setFailed(false);
    getAppointmentHistory(offset).then(result => {
      if (!active) return;
      if (Array.isArray(result)) setRows(result);
      else setFailed(true);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [offset, retry]);

  if (failed) return <p role="alert">Could not load history. <button type="button" className="underline" onClick={() => setRetry(n => n + 1)}>Try again</button></p>;
  if (!rows) return <p role="status">Loading history...</p>;

  return (
    <>
      {rows.length === 0 && <p>No past appointments.</p>}
      <ul className="m-0 list-none divide-y divide-neutral-200 p-0 dark:divide-neutral-700">
        {rows.slice(0, pageSize).map(row => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div>
              <strong>{row.schedulerLabel || 'Clinic appointment'}</strong>
              <div className="text-xs text-neutral-600 dark:text-neutral-300">
                {[row.scheduledDate, row.session, row.location === 'QuezonCity' ? 'Quezon City' : row.location].filter(Boolean).join(' / ')}
              </div>
            </div>
            <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs dark:bg-neutral-700">{labels[row.status] || row.status}</span>
          </li>
        ))}
      </ul>
      {(offset > 0 || rows.length > pageSize) && (
        <div className="flex justify-between font-semibold">
          <button type="button" className="py-2 disabled:opacity-40" disabled={!offset} onClick={() => setOffset(offset - pageSize)}>Newer</button>
          <button type="button" className="py-2 disabled:opacity-40" disabled={rows.length <= pageSize} onClick={() => setOffset(offset + pageSize)}>Older</button>
        </div>
      )}
    </>
  );
}

export default function AppointmentHistory() {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={event => setOpen(event.currentTarget.open)}
      className="patient-panel rounded-2xl border border-solid bg-white px-4 text-sm text-neutral-800 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100">
      <summary className="min-h-11 cursor-pointer py-3 font-semibold">Appointment history</summary>
      {open && <HistoryList />}
    </details>
  );
}
