import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  getPatientAppointmentSnapshot,
  getPatientRecords,
  respondToAppointment,
  recordAttendance,
  STATUS,
} from '../../appointment/staff-appointment-service';
import AppointmentDetailModal from '../../appointment/components/appointment-detail-modal';

const PAGE_SIZE = 20;

const STATUS_COLORS = {
  Pending:            'bg-warning-100 dark:bg-warning-900/30 text-warning-700 dark:text-warning-400',
  Scheduled:          'bg-accent-100  dark:bg-accent-900/30  text-accent-700  dark:text-accent-400',
  InProgress:         'bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400',
  Completed:          'bg-success-100 dark:bg-success-900/30 text-success-700 dark:text-success-400',
  Rejected:           'bg-error-100   dark:bg-error-900/30   text-error-700   dark:text-error-400',
  CancelledByPatient: 'bg-error-100   dark:bg-error-900/30   text-error-700   dark:text-error-400',
  CancelledByMedical: 'bg-error-100   dark:bg-error-900/30   text-error-700   dark:text-error-400',
  NoShow:             'bg-warning-100 dark:bg-warning-900/30 text-warning-700 dark:text-warning-400',
  Expired:            'bg-neutral-100 dark:bg-neutral-700     text-neutral-500 dark:text-neutral-400',
};

const getAppointmentPeriod = (status) => status === 'InProgress'
  ? 'Ongoing'
  : ['Pending', 'Scheduled'].includes(status) ? 'Upcoming' : 'Past';
const PERIOD_STYLES = {
  Ongoing: 'bg-primary-100 text-primary-800 dark:bg-primary-900/40 dark:text-primary-200',
  Upcoming: 'bg-warning-100 text-warning-800 dark:bg-warning-900/40 dark:text-warning-200',
  Past: 'bg-neutral-100 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200',
};

function RecordRow({ rec, index, onClick }) {
  const scheduledDate = rec.scheduledDate
    ? new Date(`${String(rec.scheduledDate).slice(0, 10)}T00:00:00`).toLocaleDateString()
    : null;
  return (
    <button
      onClick={() => onClick(rec)}
      className="w-full min-h-0 px-3 py-2 flex items-center gap-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-700/40 transition-colors group"
    >
      <div className="w-5 h-5 flex-shrink-0 flex items-center justify-center rounded-full bg-neutral-100 dark:bg-neutral-700 group-hover:bg-primary-100 dark:group-hover:bg-primary-900/30 text-xs font-bold text-secondary-500 dark:text-neutral-400 group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors">
        {index + 1}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-medium text-secondary-800 dark:text-white">
            Appointment #{rec.id}
          </span>
          {rec.session && (
            <span className="text-xs text-secondary-400 dark:text-neutral-500">{rec.session} session</span>
          )}
          {rec.schedulerLabel && <span className="text-xs text-secondary-500 dark:text-neutral-400">{rec.schedulerLabel}</span>}
          {scheduledDate && <span className="text-xs text-secondary-400 dark:text-neutral-500">Scheduled {scheduledDate}</span>}
          {rec.created_at && <span className="text-xs text-secondary-400 dark:text-neutral-500">Booked {new Date(rec.created_at).toLocaleDateString()}</span>}
          {rec.requirements?.length > 0 && <span className="text-xs text-secondary-400 dark:text-neutral-500">{rec.requirements.length} requirement{rec.requirements.length !== 1 ? 's' : ''}</span>}
        </div>
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        <span className={`px-2 py-0.5 text-xs font-medium rounded whitespace-nowrap ${STATUS_COLORS[rec.status] || 'bg-neutral-100 text-neutral-600'}`}>
          {rec.status}
        </span>
        <span className={`px-2 py-0.5 text-[10px] font-medium rounded whitespace-nowrap ${PERIOD_STYLES[getAppointmentPeriod(rec.status)]}`}>
          {getAppointmentPeriod(rec.status)}
        </span>
        <svg className="w-3.5 h-3.5 text-neutral-300 dark:text-neutral-600 group-hover:text-primary-400 transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
        </svg>
      </div>
    </button>
  );
}

function RecordList({ records, startIndex, onSelect, emptyMessage }) {
  if (records.length === 0) {
    return <p className="text-xs text-secondary-300 dark:text-neutral-600">{emptyMessage}</p>;
  }
  return (
    <div className="divide-y divide-neutral-100 dark:divide-neutral-700/60 -mx-3 -mb-3">
      {records.map((rec, i) => (
        <RecordRow key={rec.id} rec={rec} index={startIndex + i} onClick={onSelect} />
      ))}
    </div>
  );
}

export default function PatientAppointmentsTab({ patient, canManageAppointments = false, canRecordAttendance = false }) {
  const patientId = patient?.id !== undefined && patient?.id !== null ? String(patient.id) : null;
  const patientIdentifier = patient?.identifier ? String(patient.identifier) : null;

  const [records,        setRecords]        = useState([]);
  const [loading,        setLoading]        = useState(false);
  const [loadingMore,    setLoadingMore]    = useState(false);
  const [error,          setError]          = useState('');
  const [hasMore,        setHasMore]        = useState(false);
  const [offset,         setOffset]         = useState(0);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [search, setSearch] = useState('');
  const [periodFilter, setPeriodFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [pageError, setPageError] = useState('');
  const sentinelRef = useRef(null);
  const requestPending = useRef(false);
  const generation = useRef(0);

  useEffect(() => {
    if (!patientId && !patientIdentifier) return;
    let cancelled = false;
    generation.current += 1;
    requestPending.current = false;
    setLoadingMore(false);
    setPageError('');
    setLoading(true);
    setError('');
    setRecords([]);
    setOffset(0);
    const lookupUserId = patientId || null;
    getPatientAppointmentSnapshot(lookupUserId, patientIdentifier, 0, PAGE_SIZE).then((snapshot) => {
      if (cancelled) return;
      setRecords(snapshot.records);
      setHasMore(snapshot.records.length === PAGE_SIZE);
    }).catch((err) => {
      if (!cancelled) setError(err.message || 'Failed to load appointments.');
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [patientId, patientIdentifier]);

  const refreshRecords = useCallback(async () => {
    if (!patientId && !patientIdentifier) return;
    generation.current += 1;
    requestPending.current = false;
    setLoadingMore(false);
    setPageError('');
    const lookupUserId = patientId || null;
    const snapshot = await getPatientAppointmentSnapshot(lookupUserId, patientIdentifier, 0, PAGE_SIZE);
    setRecords(snapshot.records);
    setOffset(0);
    setHasMore(snapshot.records.length === PAGE_SIZE);
  }, [patientId, patientIdentifier]);

  const handleModalConfirm = async (pid, slotId) => {
    await respondToAppointment(pid, STATUS.SCHEDULED, undefined, slotId);
    setSelectedRecord(null);
    await refreshRecords();
  };

  const handleModalCancel = async (pid, reason, cancelStatus, slotId) => {
    await respondToAppointment(pid, cancelStatus || STATUS.REJECTED, reason, slotId);
    setSelectedRecord(null);
    await refreshRecords();
  };

  const handleModalMarkDone = async (id) => {
    await recordAttendance(id, new Date().toISOString());
    setSelectedRecord(null);
    await refreshRecords();
  };

  const handleModalMarkComplete = async (pid, slotId) => {
    await respondToAppointment(pid, STATUS.COMPLETED, undefined, slotId);
    setSelectedRecord(null);
    await refreshRecords();
  };

  const handleLoadMore = useCallback(async () => {
    if (requestPending.current || !hasMore) return;
    requestPending.current = true;
    const requestGeneration = generation.current;
    const nextOffset = offset + PAGE_SIZE;
    setLoadingMore(true);
    setPageError('');
    try {
      const page = await getPatientRecords(patientId || null, nextOffset, PAGE_SIZE, patientIdentifier);
      if (generation.current !== requestGeneration) return;
      setRecords((current) => [...current, ...(page || [])]);
      setHasMore((page?.length ?? 0) === PAGE_SIZE);
      setOffset(nextOffset);
    } catch (err) {
      if (generation.current === requestGeneration) setPageError(err.message || 'Could not load more appointments.');
    } finally {
      if (generation.current === requestGeneration) {
        requestPending.current = false;
        setLoadingMore(false);
      }
    }
  }, [hasMore, offset, patientId, patientIdentifier]);

  useEffect(() => {
    if ((search.trim() || periodFilter !== 'All' || statusFilter !== 'All') && hasMore && !loadingMore && !pageError) handleLoadMore();
  }, [search, periodFilter, statusFilter, hasMore, loadingMore, pageError, handleLoadMore]);

  useEffect(() => {
    const target = sentinelRef.current;
    if (!target || !hasMore || pageError || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) handleLoadMore(); }, { rootMargin: '120px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, pageError, handleLoadMore]);

  const query = search.trim().toLowerCase();
  const filtered = records.filter((r) => {
    const dates = [r.scheduledDate, r.created_at].flatMap((date) => date ? [String(date).slice(0, 10), new Date(date).toLocaleDateString(), new Date(date).toLocaleDateString('en-PH')] : []);
    return (statusFilter === 'All' || r.status === statusFilter) && (periodFilter === 'All' || getAppointmentPeriod(r.status) === periodFilter) && (!query || [String(r.id), `#${r.id}`, r.schedulerLabel, ...dates].some((value) => String(value || '').toLowerCase().includes(query)));
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <span className="animate-spin w-7 h-7 rounded-full border-2 border-neutral-200 dark:border-neutral-700 border-t-primary-500 inline-block" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 rounded-lg border border-error-200 dark:border-error-800 bg-error-50 dark:bg-error-900/20 text-sm text-error-700 dark:text-error-400">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <label className="min-w-[220px] flex-1 text-xs font-medium text-secondary-700 dark:text-neutral-200">
          <span className="sr-only">Search appointments</span>
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search consultation, date, or appointment ID" className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-secondary-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-800 dark:text-white dark:placeholder:text-neutral-400" />
        </label>
        <label className="text-xs font-medium text-secondary-700 dark:text-neutral-200">
          <span className="sr-only">Filter by appointment period</span>
          <select value={periodFilter} onChange={(event) => setPeriodFilter(event.target.value)} className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-secondary-900 focus:outline-none focus:ring-2 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-800 dark:text-white">
            <option value="All">All appointments</option>
            <option value="Ongoing">Ongoing</option>
            <option value="Upcoming">Upcoming</option>
            <option value="Past">Past</option>
          </select>
        </label>
        <label className="text-xs font-medium text-secondary-700 dark:text-neutral-200">
          <span className="sr-only">Filter by appointment status</span>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-secondary-900 focus:outline-none focus:ring-2 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-800 dark:text-white">
            <option value="All">All statuses</option>
            {Object.keys(STATUS_COLORS).map((status) => <option key={status} value={status}>{status.replace(/([a-z])([A-Z])/g, '$1 $2')}</option>)}
          </select>
        </label>
      </div>
      {(search.trim() || periodFilter !== 'All' || statusFilter !== 'All') && hasMore && <p className="text-xs text-secondary-600 dark:text-neutral-300">Searching older appointments…</p>}

      <section className="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-600 bg-white dark:bg-neutral-800">
        <header className="flex items-center justify-between gap-3 border-b border-neutral-200 bg-neutral-50 px-3 py-2.5 dark:border-neutral-600 dark:bg-neutral-700/40">
          <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-secondary-800 dark:text-neutral-100">Appointments</h3>
          <span className="text-xs text-secondary-600 dark:text-neutral-300">{filtered.length} shown{hasMore ? ' so far' : ''}</span>
        </header>
        <div className="p-3">
        <RecordList
          records={filtered}
          startIndex={0}
          onSelect={setSelectedRecord}
          emptyMessage="No matching appointments."
        />

        {pageError && <p role="alert" className="mt-3 text-xs text-error-600 dark:text-error-400">{pageError}</p>}
        {hasMore && (
          <div className="mt-3 text-center">
            <div ref={sentinelRef} aria-hidden="true" />
            <button
              onClick={handleLoadMore}
              disabled={loadingMore}
              className="px-4 py-1.5 text-sm font-medium text-primary-600 dark:text-primary-400 border border-primary-200 dark:border-primary-800 hover:bg-primary-50 dark:hover:bg-primary-900/20 rounded-md transition-colors disabled:opacity-50"
            >
              {loadingMore ? 'Loading…' : pageError ? 'Retry loading appointments' : 'Load more'}
            </button>
          </div>
        )}
        </div>
      </section>

      {/* Detail modal */}
      {selectedRecord && (
        <AppointmentDetailModal
          appointment={selectedRecord}
          onClose={() => setSelectedRecord(null)}
          onConfirm={canManageAppointments ? handleModalConfirm : undefined}
          onCancel={canManageAppointments ? handleModalCancel : undefined}
          onMarkDone={canRecordAttendance ? handleModalMarkDone : undefined}
          onMarkComplete={canRecordAttendance ? handleModalMarkComplete : undefined}
          readOnly={!canManageAppointments && !canRecordAttendance}
          hideHistory
        />
      )}
    </div>
  );
}
