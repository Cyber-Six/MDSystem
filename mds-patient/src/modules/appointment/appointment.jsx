import { usePatientRefresh } from '../../components/layout/patient-refresh';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { usePatientNotifications } from '../notification/notification-context';
import { getPatientSettings } from '../../context/settings-context';
import {
  STATUS,
  getAppointmentStatus,
  listOpenAppointments,
  countOpenAppointments,
  listRequirements,
  unstageFile,
  listCustomDates,
  getScheduleAvailability,
  getMonthAvailability,
  submitAppointment,
  cancelAppointment,
  ACTIVE_STATUSES,
} from './patient-appointment-service';

import { CalendarDays, CircleAlert, CircleCheck, CircleX, Clock, Sparkles, Stethoscope, TimerOff, X } from 'lucide-react';
import { Spinner } from './components/shared';
import AppointmentStepper from './components/AppointmentStepper';
import ActiveAppointmentCard from './components/ActiveAppointmentCard';
import SchedulerPicker from './components/SchedulerPicker';
import DateSessionPicker from './components/DateSessionPicker';
import RequirementsUpload from './components/RequirementsUpload';
import ReviewSubmit from './components/ReviewSubmit';
import InfoCard from './components/InfoCard';
import AppointmentHistory from './components/AppointmentHistory';

// ── Main Component ────────────────────────────────────────────────────────────

const PatientAppointment = () => {
  const { subscribe } = usePatientNotifications();

  // Top-level state
  const [currentAppointment, setCurrentAppointment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [socketToast, setSocketToast] = useState(null);
  const toastTimerRef = useRef(null);

  const showToast = useCallback((toast) => {
    setSocketToast(toast);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setSocketToast(null), 6000);
  }, []);

  const schedulerRequest = useRef(0);
  const schedulerPageRequest = useRef(0);
  const monthRequest = useRef(0);
  const dateRequest = useRef(0);

  // Wizard state
  const [step, setStep] = useState(0);
  const [schedulers, setSchedulers] = useState([]);
  const [schedulerPage, setSchedulerPage] = useState(0);
  const [schedulerCount, setSchedulerCount] = useState(null);
  const [schedulerPageLoading, setSchedulerPageLoading] = useState(false);
  const [selectedScheduler, setSelectedScheduler] = useState(null);

  // Step 1 — date/session
  const [customDates, setCustomDates] = useState([]);
  const [selectedDate, setSelectedDate] = useState('');
  const [availability, setAvailability] = useState(null);
  const [selectedSession, setSelectedSession] = useState('');
  const [loadingAvailability, setLoadingAvailability] = useState(false);
  const [monthAvailability, setMonthAvailability] = useState({});

  // Step 2 — requirements
  const [requirements, setRequirements] = useState([]);
  const [uploadedFiles, setUploadedFiles] = useState({});

  // Step 3 — purpose
  const [purpose, setPurpose] = useState('');
  const [showPurposeRequiredError, setShowPurposeRequiredError] = useState(false);

  // Submission
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');

  // Rejection notice
  const [rejectionRecord, setRejectionRecord] = useState(null);
  const [startBooking, setStartBooking] = useState(false);

  // ── Date helpers (local date — avoids UTC off-by-one in non-UTC timezones) ─

  const localDateStr = (d = new Date()) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const today = localDateStr();
  const maxDate = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return localDateStr(d);
  })();

  // ── Initial load ──────────────────────────────────────────────────────────

  const loadStatus = useCallback(async () => {
    ++schedulerPageRequest.current;
    setSchedulerPageLoading(false);
    setLoading(true);
    setError(null);
    try {
      const record = await getAppointmentStatus();
      const status = record?.status ?? null;
      setCurrentAppointment(record);

      if (status === STATUS.REJECTED || status === STATUS.EXPIRED) {
        setSuccessMessage('');
        setRejectionRecord(record);
        // Pre-load schedulers so the wizard is ready for new appointment
        const [list, count] = await Promise.all([listOpenAppointments(0, 5), countOpenAppointments()]);
        setSchedulerCount(count);
        setSchedulerPage(0);
        setSchedulers(list);
      } else {
        setRejectionRecord(null);
        if (!status || !ACTIVE_STATUSES.includes(status)) {
          const [list, count] = await Promise.all([listOpenAppointments(0, 5), countOpenAppointments()]);
          setSchedulerCount(count);
          setSchedulerPage(0);
          setSchedulers(list);
        }
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  usePatientRefresh(loadStatus);

  // Reload appointment status and show toast when staff responds or records attendance
  useEffect(() => {
    const showAppointmentNotice = () => {
      const settings = getPatientSettings();
      return (settings.moduleChannels?.appointments?.web ?? settings.channels?.web) !== false;
    };
    const unsub1 = subscribe('appointment:responded', (data) => {
      setSuccessMessage('');
      loadStatus();
      if (!showAppointmentNotice()) return;
      const status = data?.status ?? 'Updated';
      const isApproved = status === 'Approved' || status === 'Scheduled';
      const isCancelled = status === 'Cancelled' || status === STATUS.CANCELLED_MEDICAL;
      const isRejected = status === 'Rejected';
      const description = isCancelled ? 'cancelled by staff' : isApproved ? 'confirmed' : isRejected ? 'declined' : status.toLowerCase();
      showToast({
        type: isApproved ? 'success' : isRejected || isCancelled ? 'error' : 'info',
        title: isCancelled ? 'Appointment cancelled by staff' : `Appointment ${isApproved ? 'Confirmed' : status === 'Rejected' ? 'Declined' : status}`,
        message: data?.notes
          ? `Your appointment has been ${description}. Note: ${data.notes}`
          : `Your appointment has been ${description}.`,
      });
    });
    const unsub2 = subscribe('appointment:attendance-recorded', () => {
      loadStatus();
      if (!showAppointmentNotice()) return;
      showToast({
        type: 'success',
        title: 'Attendance Recorded',
        message: 'Your visit attendance has been recorded.',
      });
    });
    return () => { unsub1(); unsub2(); };
  }, [subscribe, loadStatus, showToast]);

  useEffect(() => () => clearTimeout(toastTimerRef.current), []);

  // ── Handlers ──────────────────────────────────────────────────────────────

  const changeSchedulerPage = async (page) => {
    if (schedulerPageLoading || page < 0) return;
    const request = ++schedulerPageRequest.current;
    setSchedulerPageLoading(true);
    setError(null);
    try {
      const [list, count] = await Promise.all([listOpenAppointments(page * 4, 5), countOpenAppointments()]);
      if (request !== schedulerPageRequest.current) return;
      setSchedulerCount(count);
      if (list.length === 0 && page > 0) {
        setError('No more appointment types are available. Refresh and try again.');
        return;
      }
      setSchedulers(list);
      setSchedulerPage(page);
    } catch (err) {
      if (request === schedulerPageRequest.current) setError(err.message);
    } finally {
      if (request === schedulerPageRequest.current) setSchedulerPageLoading(false);
    }
  };

  const handleSelectScheduler = async (scheduler) => {
    for (const upload of Object.values(uploadedFiles)) {
      unstageFile(upload.fileId).catch(() => {});
    }
    setUploadedFiles({});
    setRequirements([]);
    const request = ++schedulerRequest.current;
    ++monthRequest.current;
    ++dateRequest.current;
    setSelectedScheduler(scheduler);
    setSelectedDate('');
    setSelectedSession('');
    setAvailability(null);
    setLoadingAvailability(false);
    setMonthAvailability({});
    setCustomDates([]);
    setShowPurposeRequiredError(false);

    if (scheduler.containsCustomDates) {
      try {
        const dates = await listCustomDates(scheduler.id);
        if (request === schedulerRequest.current) setCustomDates(dates);
      } catch (err) {
        if (request === schedulerRequest.current) setError(err.message);
      }
    }

    if (request !== schedulerRequest.current) return;
    setStep(1);
  };

  // Load month availability for the calendar view
  const handleMonthChange = useCallback(async (startDate, endDate) => {
    if (!selectedScheduler?.id) return;
    const request = ++monthRequest.current;
    try {
      const data = await getMonthAvailability(selectedScheduler.id, startDate, endDate);
      const lookup = {};
      for (const entry of (data || [])) {
        let dateStr;
        const s = String(entry.scheduledDate || '');
        if (!s) continue;
        if (!s.includes('T') && !s.endsWith('Z')) {
          dateStr = s;
        } else {
          const d = new Date(s);
          dateStr = isNaN(d.getTime()) ? s.split('T')[0]
            : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        }
        lookup[dateStr] = entry;
      }
      if (request === monthRequest.current) setMonthAvailability(lookup);
    } catch (err) {
      console.error('Failed to load month availability:', err);
    }
  }, [selectedScheduler?.id]);

  const handleDateChange = async (dateStr) => {
    const request = ++dateRequest.current;
    setSelectedDate(dateStr);
    setSelectedSession('');
    setAvailability(null);

    setLoadingAvailability(Boolean(dateStr));
    if (!dateStr) return;
    try {
      const avail = await getScheduleAvailability(selectedScheduler.id, dateStr);
      if (request === dateRequest.current) setAvailability(avail);
    } catch (err) {
      if (request === dateRequest.current) setError(err.message);
    } finally {
      if (request === dateRequest.current) setLoadingAvailability(false);
    }
  };

  const refreshRequirements = async () => {
    const request = dateRequest.current;
    const pageSize = 50;
    const next = [];
    for (let offset = 0; ; offset += pageSize) {
      const page = await listRequirements(selectedScheduler.id, offset, pageSize);
      if (request !== dateRequest.current) return null;
      next.push(...page);
      if (page.length < pageSize) break;
    }
    const digitalIds = new Set(next.filter((req) => req.isDigital).map((req) => String(req.id)));
    const retained = {};
    for (const [id, upload] of Object.entries(uploadedFiles)) {
      if (digitalIds.has(id)) retained[id] = upload;
      else unstageFile(upload.fileId).catch(() => {});
    }
    setRequirements(next);
    setUploadedFiles(retained);
    return { requirements: next, uploads: retained };
  };

  const handleAdvanceToRequirements = async () => {
    try {
      const current = await refreshRequirements();
      if (current) setStep(current.requirements.length === 0 ? 3 : 2);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSubmit = async () => {
    const normalizedPurpose = (purpose || '').trim();

    if (selectedScheduler?.purposeRequired && !normalizedPurpose) {
      setShowPurposeRequiredError(true);
      setError('Purpose / reason for visit is required for this appointment type.');
      return;
    }

    setShowPurposeRequiredError(false);
    setSubmitting(true);
    setError(null);
    try {
      const current = await refreshRequirements();
      if (!current) return;
      const digitalRequirements = current.requirements.filter((r) => r.isDigital);
      if (digitalRequirements.some((r) => !current.uploads[r.id])) {
        setError('The document requirements changed. Upload the missing documents before submitting.');
        setStep(2);
        return;
      }
      const reqPayload = digitalRequirements.map((r) => ({
        scheduleRequirementId: r.id,
        filename: current.uploads[r.id].fileId,
      }));
      await submitAppointment(
        selectedScheduler.id,
        selectedDate,
        selectedSession,
        reqPayload,
        selectedScheduler?.purposeRequired ? normalizedPurpose : '',
        selectedScheduler?.purposeRequired
      );
      setSuccessMessage('Your appointment has been submitted successfully!');
      setUploadedFiles({});
      await loadStatus();
      setStep(0);
      setPurpose('');
      setShowPurposeRequiredError(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    setCancelling(true);
    setError(null);
    try {
      await cancelAppointment();
      setSuccessMessage('Appointment cancelled.');
      await loadStatus();
    } catch (err) {
      setError(err.message);
    } finally {
      setCancelling(false);
    }
  };

  const handleBack = () => {
    if (step === 3) {
      setShowPurposeRequiredError(false);
    }
    if (step === 1) {
      ++dateRequest.current;
      ++monthRequest.current;
    }
    if (step > 0) setStep(step - 1);
  };

  const handlePurposeChange = (nextValue) => {
    setPurpose(nextValue);
    if (showPurposeRequiredError && nextValue.trim()) {
      setShowPurposeRequiredError(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-neutral-500 dark:text-neutral-400">
        <Spinner />
        <span className="ml-3 text-neutral-600 dark:text-neutral-400">Loading appointments...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Socket live notification toast */}
      {socketToast && (
        <div role="status" className={`fixed inset-x-4 bottom-4 z-50 flex items-start gap-3 rounded-2xl border border-solid bg-white p-4 shadow-xl dark:bg-neutral-800 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-96 ${
          socketToast.type === 'success'
            ? 'border-green-200 dark:border-green-700'
            : socketToast.type === 'error'
            ? 'border-red-200 dark:border-red-700'
            : 'border-primary-200 dark:border-primary-700'
        }`}>
          <div className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center mt-0.5 ${
            socketToast.type === 'success'
              ? 'bg-green-100 dark:bg-green-900/40'
              : socketToast.type === 'error'
              ? 'bg-red-100 dark:bg-red-900/40'
              : 'bg-primary-100 dark:bg-primary-900/40'
          }`}>
            {socketToast.type === 'success' ? (
              <svg className="w-4 h-4 text-green-600 dark:text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            ) : socketToast.type === 'error' ? (
              <svg className="w-4 h-4 text-red-600 dark:text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            ) : (
              <svg className="w-4 h-4 text-primary-600 dark:text-primary-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="m-0 text-sm font-bold text-neutral-900 dark:text-white">{socketToast.title}</p>
            <p className="m-0 mt-1 break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-200">{socketToast.message}</p>
          </div>
          <button
            onClick={() => setSocketToast(null)}
            type="button"
            className="-mr-2 -mt-2 grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full text-neutral-500 transition-colors hover:bg-neutral-100 focus-visible:outline focus-visible:outline-2 dark:text-neutral-300 dark:hover:bg-neutral-600"
            aria-label="Dismiss appointment notification"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {/* Header Banner (same style as Record Update) */}
      <header className="relative overflow-hidden rounded-2xl bg-primary-500 dark:bg-neutral-800 dark:ring-1 dark:ring-inset dark:ring-neutral-600 px-5 py-5 sm:px-7 sm:py-6">
        <span aria-hidden="true" className="absolute -right-8 -top-12 h-40 w-40 rounded-full bg-white/25 dark:bg-white/5" />
        <span aria-hidden="true" className="absolute -bottom-16 right-24 h-32 w-32 rounded-full bg-white/20 dark:bg-white/5" />
        <div className="relative flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="m-0 inline-flex items-center gap-1.5 rounded-full bg-white/25 dark:bg-primary-500/15 dark:text-primary-400 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-white">
              <Sparkles aria-hidden="true" className="h-3 w-3" />
              Book a clinic visit
            </p>
            <h1 className="m-0 mt-2 font-heading text-2xl font-bold leading-tight text-white dark:text-white sm:text-3xl">Appointments</h1>
            <p className="m-0 mt-1 text-sm text-white/90 dark:text-neutral-300">Schedule and manage your medical and dental appointments</p>
          </div>
          <div aria-hidden="true" className="mr-2 hidden shrink-0 items-center gap-3 lg:flex">
            <span className="grid h-12 w-12 -rotate-12 place-items-center rounded-2xl bg-white dark:bg-neutral-700 text-blue-500 shadow-md dark:text-blue-400"><Stethoscope className="h-6 w-6" /></span>
            <span className="grid h-16 w-16 place-items-center rounded-2xl bg-white dark:bg-neutral-700 text-primary-600 shadow-md dark:text-primary-400"><CalendarDays className="h-8 w-8" /></span>
            <span className="grid h-12 w-12 rotate-12 place-items-center rounded-2xl bg-white dark:bg-neutral-700 text-green-500 shadow-md dark:text-green-400"><Clock className="h-6 w-6" /></span>
          </div>
        </div>
      </header>

      <InfoCard />

      {/* Messages */}
      {error && (
        <div role="alert" className="flex items-center gap-3 rounded-2xl border border-solid border-red-300 bg-red-50 px-4 py-3 dark:border-red-700/60 dark:bg-red-950/40">
          <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-red-500 text-white"><CircleAlert className="h-4 w-4" /></span>
          <span className="min-w-0 flex-1 text-sm text-red-800 dark:text-red-200">{error}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setError(null)} className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full text-red-500 transition-colors hover:bg-red-100 dark:hover:bg-red-900/40"><X className="h-4 w-4" /></button>
        </div>
      )}
      {successMessage && (
        <div role="status" className="flex items-center gap-3 rounded-2xl border border-solid border-green-300 bg-green-50 px-4 py-3 dark:border-green-700/60 dark:bg-green-950/40">
          <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-green-600 text-white"><CircleCheck className="h-4 w-4" /></span>
          <span className="min-w-0 flex-1 text-sm text-green-800 dark:text-green-200">{successMessage}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setSuccessMessage('')} className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full text-green-600 transition-colors hover:bg-green-100 dark:hover:bg-green-900/40"><X className="h-4 w-4" /></button>
        </div>
      )}

      {/* ── Active Appointment Card ─────────────────────────────────────────── */}
      {currentAppointment && ACTIVE_STATUSES.includes(currentAppointment.status) ? (
        <ActiveAppointmentCard appointment={currentAppointment} onCancel={handleCancel} cancelling={cancelling} />
      ) : rejectionRecord && !startBooking ? (
        /* ── Rejection/Expiration Notice Only ────────────────────────────────── */
        <section className="rounded-2xl border border-solid border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-800 sm:p-6">
          <div className="mb-4 flex items-start gap-3">
            <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-red-500 text-white">
              {rejectionRecord.status === STATUS.EXPIRED ? <TimerOff className="h-5 w-5" /> : <CircleX className="h-5 w-5" />}
            </span>
            <div className="min-w-0">
              <h3 className="m-0 text-lg font-bold text-neutral-800 dark:text-neutral-100">
                Appointment {rejectionRecord.status === STATUS.EXPIRED ? 'Expired' : 'Declined'}
              </h3>
              <p className="m-0 mt-0.5 text-sm text-neutral-600 dark:text-neutral-400">
                {rejectionRecord.status === STATUS.EXPIRED
                  ? 'Your appointment request has expired. Please submit a new request.'
                  : 'Your previous appointment request was not approved.'}
              </p>
            </div>
          </div>

          {rejectionRecord?.notes && (
            <div className="mb-4 rounded-xl border border-solid border-red-200 bg-red-50 p-3 dark:border-red-800/60 dark:bg-red-950/40 sm:p-4">
              <p className="m-0 mb-1 text-xs font-semibold uppercase tracking-wide text-red-700 dark:text-red-400">Reason</p>
              <p className="m-0 whitespace-pre-wrap break-words text-sm text-red-800 dark:text-red-200">{rejectionRecord.notes}</p>
            </div>
          )}

          <div className="flex flex-col gap-3 border-t border-solid border-neutral-100 pt-4 dark:border-neutral-700 sm:flex-row sm:items-center sm:justify-between">
            <p className="m-0 text-sm text-neutral-500 dark:text-neutral-400">
              You may submit a new appointment request below.
            </p>
            <button
              type="button"
              onClick={() => { setStartBooking(true); setSuccessMessage(''); }}
              className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-primary-500 px-5 py-2 text-sm font-semibold text-neutral-800 transition-colors hover:bg-primary-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 sm:w-auto"
            >
              Set an Appointment
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* ── Booking Wizard ─────────────────────────────────────────────── */}
          <AppointmentStepper step={step} />

          {step === 0 && <SchedulerPicker schedulers={schedulers.slice(0, 4)} onSelect={handleSelectScheduler} page={schedulerPage} totalPages={Number.isInteger(schedulerCount) ? Math.ceil(schedulerCount / 4) : null} hasNext={schedulers.length > 4} loading={schedulerPageLoading} onPageChange={changeSchedulerPage} />}

          {step === 1 && selectedScheduler && (
            <DateSessionPicker
              scheduler={selectedScheduler}
              selectedDate={selectedDate}
              selectedSession={selectedSession}
              customDates={customDates}
              availability={availability}
              loadingAvailability={loadingAvailability}
              today={today}
              maxDate={maxDate}
              monthAvailability={monthAvailability}
              onDateChange={handleDateChange}
              onSessionSelect={setSelectedSession}
              onMonthChange={handleMonthChange}
              onNext={handleAdvanceToRequirements}
              onBack={handleBack}
            />
          )}

          {step === 2 && (
            <RequirementsUpload
              requirements={requirements}
              uploadedFiles={uploadedFiles}
              onFileUpload={(reqId, upload) => setUploadedFiles((prev) => {
                if (upload) return { ...prev, [reqId]: upload };
                const next = { ...prev };
                delete next[reqId];
                return next;
              })}
              onNext={() => setStep(3)}
              onBack={handleBack}
            />
          )}

          {step === 3 && (
            <ReviewSubmit
              scheduler={selectedScheduler}
              selectedDate={selectedDate}
              selectedSession={selectedSession}
              requirements={requirements}
              uploadedFiles={uploadedFiles}
              purpose={purpose}
              onPurposeChange={handlePurposeChange}
              showPurposeError={showPurposeRequiredError}
              submitting={submitting}
              onSubmit={handleSubmit}
              onBack={handleBack}
            />
          )}
        </>
      )}

      <AppointmentHistory />
    </div>
  );
};

export default PatientAppointment;
