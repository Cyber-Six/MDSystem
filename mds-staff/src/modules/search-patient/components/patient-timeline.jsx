import { useEffect, useId, useRef, useState } from 'react';
import { axiosRequest } from '../../../packages-core-adapter';
import { History } from 'lucide-react';
import { getPatientRecords } from '../../appointment/staff-appointment-service';
import { fetchPatientMedicineRequests } from '../../medical-inventory/medicine-request-service';

const pageSize = 20;
const clinicDate = new Intl.DateTimeFormat('en-PH', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila',
});
const labels = {
  medical: 'Medical record', dental: 'Dental record', consultation: 'Consultations',
  activity: 'Visits and communication', documents: 'Documents', appointments: 'Appointments', medicines: 'Medicine requests',
};

function TimelineDrawer({ patientId, record, permissions, consultations, consultationError, moreConsultations, onClose, onNavigate }) {
  const dialog = useRef(null);
  const title = useId();
  const [filter, setFilter] = useState('');
  const [visible, setVisible] = useState(pageSize);
  const [attempt, setAttempt] = useState(0);
  const [sources, setSources] = useState({});
  const appointments = Boolean(permissions.appointment_allow_view_records);
  const medicines = Boolean(permissions.medicine_request_allow_view);
  const canViewConsultation = Boolean(permissions.consultation_allow_view);

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    let mounted = true;
    for (const [key, fetchRows] of [
      ['activity', async () => {
        const { data } = await axiosRequest.get('/operations/timeline', { params: { patient: patientId } });
        return data.events;
      }],
      ['appointments', appointments && (() => getPatientRecords(String(patientId), 0, pageSize))],
      ['medicines', medicines && (() => fetchPatientMedicineRequests(String(patientId), 0, pageSize))],
    ]) {
      if (!fetchRows) continue;
      fetchRows().then((rows) => {
        if (mounted) setSources(current => ({ ...current, [key]: { rows: rows ?? [] } }));
      }).catch(() => {
        if (mounted) setSources(current => ({ ...current, [key]: { error: true } }));
      });
    }
    return () => { mounted = false; };
  }, [patientId, appointments, medicines, attempt]);

  const events = [];
  function add(tab, rows, label, timestampField) {
    for (const [index, row] of (rows ?? []).entries()) {
      const value = row[timestampField];
      const timestamp = value == null || value === '' ? NaN : new Date(value).getTime();
      if (Number.isFinite(timestamp)) {
        events.push({ tab, title: label, timestamp, key: [tab, label, row.id ?? index].join('-') });
      }
    }
  }
  if (permissions.emr_allow_view) add('medical', record?.getUserMedicalHistory, 'Medical history recorded', 'created_at');
  if (permissions.dental_allow_view) add('dental', record?.getUserDentalHistory, 'Dental history recorded', 'created_at');
  if (canViewConsultation) add('consultation', consultations, 'Consultation recorded', 'createdAt');
  if (appointments) {
    add('appointments', sources.appointments?.rows, 'Appointment booked', 'created_at');
    add('appointments', sources.appointments?.rows, 'Patient arrived', 'arrived_at');
  }
  if (medicines) {
    add('medicines', sources.medicines?.rows, 'Medicine requested', 'created_at');
    add('medicines', sources.medicines?.rows, 'Medicine dispensed', 'dispensed_at');
  }
  for (const [index, row] of (sources.activity?.rows ?? []).entries()) {
    const tab = row.label === 'Document issued' && permissions.document_allow_view ? 'documents' : 'activity';
    add(tab, [{ ...row, id: index }], row.label, 'stamp');
  }
  const available = {
    activity: true, documents: permissions.document_allow_view,
    medical: permissions.emr_allow_view, dental: permissions.dental_allow_view,
    consultation: canViewConsultation, appointments, medicines,
  };
  const filtered = events.filter(event => !filter || event.tab === filter)
    .sort((a, b) => b.timestamp - a.timestamp || a.key.localeCompare(b.key));
  const loading = !sources.activity || (appointments && !sources.appointments) || (medicines && !sources.medicines);
  const failed = [sources.activity?.error && 'Additional events', appointments && sources.appointments?.error && 'Appointments',
    medicines && sources.medicines?.error && 'Medicine requests',
    canViewConsultation && consultationError && 'Consultations'].filter(Boolean);
  const hasOlder = (canViewConsultation && moreConsultations)
    || (appointments && sources.appointments?.rows?.length === pageSize)
    || (medicines && sources.medicines?.rows?.length === pageSize);

  return (
    <dialog ref={dialog} aria-labelledby={title}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-xl overflow-y-auto border-0 bg-white p-0 text-secondary-900 shadow-xl backdrop:bg-black/40 dark:bg-neutral-800 dark:text-white">
      <div className="min-h-full">
        <div className="sticky top-0 z-10 border-b border-neutral-200 bg-white px-5 py-4 dark:border-neutral-600 dark:bg-neutral-800">
          <div className="flex items-center justify-between gap-3">
            <h2 id={title} className="m-0 text-lg font-semibold">Patient Timeline</h2>
            <button type="button" onClick={onClose} className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-600">Close</button>
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm">
            Event type
            <select value={filter} onChange={event => { setFilter(event.target.value); setVisible(pageSize); }}
              className="rounded-md border border-neutral-300 bg-white px-2 py-1 dark:border-neutral-600 dark:bg-neutral-900">
              <option value="">All events</option>
              {Object.entries(labels).filter(([key]) => available[key]).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="p-5">
          {loading && <p role="status" className="text-sm">Loading recent events?</p>}
          {failed.length > 0 && (
            <p role="status" className="text-sm text-warning-800 dark:text-warning-200">
              Could not load {failed.join(', ')}.{' '}
              {(sources.activity?.error || sources.appointments?.error || sources.medicines?.error) && (
                <button type="button" className="underline" onClick={() => { setSources({}); setAttempt(value => value + 1); }}>Retry</button>
              )}
            </p>
          )}
          {!loading && !filtered.length && <p className="text-sm text-secondary-500 dark:text-neutral-400">No dated events in this view.</p>}
          {filtered.length > 0 && (
            <ol className="m-0 list-none space-y-4 border-l border-neutral-200 pl-4 dark:border-neutral-600">
              {filtered.slice(0, visible).map(event => (
                <li key={event.key}>
                  <time className="text-xs text-secondary-500 dark:text-neutral-400" dateTime={new Date(event.timestamp).toISOString()}>
                    {clinicDate.format(event.timestamp)}
                  </time>
                  <p className="m-0 text-sm font-medium">{event.title}</p>
                  {event.tab !== 'activity' && <button type="button" className="text-xs underline" onClick={() => { onNavigate(event.tab); onClose(); }}>
                    Open {labels[event.tab]}
                  </button>}
                </li>
              ))}
            </ol>
          )}
          {visible < filtered.length && <button type="button" className="mt-4 text-sm underline" onClick={() => setVisible(value => value + pageSize)}>Show more events</button>}
          {hasOlder && <p className="mt-4 text-xs text-secondary-500 dark:text-neutral-400">Open the source tabs for older records.</p>}
        </div>
      </div>
    </dialog>
  );
}

export default function PatientTimeline(props) {
  const [open, setOpen] = useState(false);
  const { permissions } = props;
  if (!(permissions.emr_allow_view || permissions.dental_allow_view || permissions.consultation_allow_view
    || permissions.document_allow_view || permissions.appointment_allow_view_records || permissions.medicine_request_allow_view)) return null;

  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-md border border-primary-500 px-2.5 py-1.5 text-xs font-medium text-secondary-900 hover:bg-primary-500/10 focus-visible:outline-primary-500 dark:text-primary-300">
        <History size={14} aria-hidden="true" />
        Timeline
      </button>
      {open && <TimelineDrawer key={props.patientId} {...props} onClose={() => setOpen(false)} />}
    </>
  );
}
