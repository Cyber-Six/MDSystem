import { CalendarDays, ClipboardList, ListOrdered, MessagesSquare, Search, CalendarCheck } from 'lucide-react';
import PatientEngagement from './components/patient-engagement';
import ClinicQueue from './components/clinic-queue';
import { useAction } from '../../context/action-gate';
import { tutorialStep } from '../../tutorial/tutorial-steps';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import AppointmentQueue from './components/appointment-queue';
import AvailabilityManager from './components/availability-manager';
import AppointmentDetailModal from './components/appointment-detail-modal';
import PatientLookup from './components/patient-lookup';
import { useStaffNotifications } from '../notification/notification-context';
import { getStaffSettings } from '../../context/settings-context';
import { readPersistedViewState, writePersistedViewState } from '../../utils/persistent-view-state';
import ModuleHeader from '../../components/ui/ModuleHeader';
import { STATUS, respondToAppointment, recordAttendance } from './staff-appointment-service';

const workflows = [
  { key: 'queue', label: 'Appointment Queue', description: 'Review booking requests, track attendance and check visit outcomes.', icon: <ClipboardList size={16} aria-hidden /> },
  { key: 'clinic', label: 'Clinic Queue', description: 'Issue tickets for arrivals and walk-ins, call patients and track their progress through the clinic.', icon: <ListOrdered size={16} aria-hidden /> },
  { key: 'engagement', label: 'Patient Engagement', description: 'Manage follow-ups, recalls and contact requests. Review missed visits and patient ratings.', icon: <MessagesSquare size={16} aria-hidden /> },
  { key: 'lookup', label: 'Patient Lookup', description: 'Find one patient to review their current bookings and appointment history.', icon: <Search size={16} aria-hidden /> },
];
const sections = [
  { key: 'management', label: 'Appointment Management', icon: <CalendarCheck size={16} aria-hidden /> },
  { key: 'availability', label: 'Schedule Management', icon: <CalendarDays size={16} aria-hidden /> },
];

const APPOINTMENT_SECTION_STORAGE_KEY = 'mds_staff_appointment_active_section';
const APPOINTMENT_SECTION_KEYS = ['queue', 'clinic', 'engagement', 'availability', 'lookup'];
const isAppointmentSection = (value) => APPOINTMENT_SECTION_KEYS.includes(value);

/**
 * Staff Appointment Page (v2 — clean UI)
 *
 * Uses the real backend service at /appointment/medical (GraphQL).
 *
 * Backend statuses: Pending, Scheduled, Rejected, Expired, Completed,
 *                   NoShow, CancelledByPatient, CancelledByMedical
 * Sessions: Morning, Afternoon
 * Locations: Arlegui, Casal, QuezonCity
 */
const StaffAppointment = () => {
  const { state, key } = useLocation();
  return <AppointmentWorkspace key={key} routeState={state} />;
};

const AppointmentWorkspace = ({ routeState }) => {
  const { subscribe } = useStaffNotifications();
  const can = useAction();
  const [arrival, setArrival] = useState(null);
  const records = can('appointment_allow_view_records');
  const scheduling = can('appointment_allow_view_configuration');
  const attendance = records && ['Manila', 'QuezonCity'].some(branch =>
    can('appointment_allow_view_records', branch) && can('appointment_allow_attendance', branch));
  const access = { management: records, queue: records, clinic: attendance, engagement: attendance,
    availability: scheduling, lookup: records };
  const visibleWorkflows = workflows.filter(item => access[item.key]);
  const [requestedSection, setActiveSection] = useState(() => (
    isAppointmentSection(routeState?.section)
      ? routeState.section
      : readPersistedViewState(APPOINTMENT_SECTION_STORAGE_KEY, 'queue', isAppointmentSection)
  ));
  const activeSection = access[requestedSection] ? requestedSection : ['queue', 'availability'].find(key => access[key]);
  const activeWorkflow = visibleWorkflows.find(item => item.key === activeSection);
  const [selectedAppointment, setSelectedAppointment] = useState(null);
  const [successMsg, setSuccessMsg] = useState('');
  const [socketToast, setSocketToast] = useState(null);
  const queueRef = useRef(null);
  const toastTimerRef = useRef(null);

  useEffect(() => {
    if (!isAppointmentSection(activeSection)) return;
    writePersistedViewState(APPOINTMENT_SECTION_STORAGE_KEY, activeSection);
  }, [activeSection]);

  const showToast = useCallback((toast) => {
    setSocketToast(toast);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setSocketToast(null), 5000);
  }, []);

  // Auto-dismiss feedback messages
  useEffect(() => {
    if (successMsg) {
      const timer = setTimeout(() => { setSuccessMsg(''); }, 4000);
      return () => clearTimeout(timer);
    }
  }, [successMsg]);

  // Refresh the queue and show a toast when a patient submits a new appointment
  useEffect(() => {
    if (!records) return;
    const unsub = subscribe('appointment:submitted', (data) => {
      queueRef.current?.refresh();
      const settings = getStaffSettings();
      if ((settings.moduleChannels?.appointments?.web ?? settings.channels?.web) === false) return;
      showToast({
        type: 'info',
        title: 'New Appointment Request',
        message: `A patient submitted an appointment request${data?.date ? ` for ${data.date}` : ''}.`,
      });
    });
    return unsub;
  }, [records, subscribe, showToast]);

  /* ── Handlers mapped to real service ─────────────────────────────────── */

  const handleViewDetails = (appointment) => {
    setSelectedAppointment(appointment);
  };

  const handleCloseModal = () => {
    setSelectedAppointment(null);
  };

  const handleConfirm = async (userId, slotId) => {
    await respondToAppointment(userId, STATUS.SCHEDULED, undefined, slotId);
    setSuccessMsg('Appointment confirmed.');
    handleCloseModal();
    queueRef.current?.refresh();
  };

  const handleCancel = async (userId, reason, cancelStatus, slotId) => {
    const status = cancelStatus || STATUS.REJECTED;
    await respondToAppointment(userId, status, reason, slotId);
    setSuccessMsg(status === STATUS.REJECTED ? 'Appointment rejected.' : 'Appointment cancelled.');
    handleCloseModal();
    queueRef.current?.refresh();
  };

  const handleMarkDone = async id => {
    const visit = await recordAttendance(id, new Date().toISOString());
    setSelectedAppointment(current => current?.id === id ? { ...current, ...visit } : current);
    queueRef.current?.refresh();
  };

  const openClinicQueue = appointment => {
    setArrival(appointment);
    setActiveSection('clinic');
    handleCloseModal();
  };

  const handleMarkComplete = async (userId, slotId) => {
    await respondToAppointment(userId, STATUS.COMPLETED, undefined, slotId);
    setSuccessMsg('Appointment marked as completed.');
    handleCloseModal();
    queueRef.current?.refresh();
  };

  const selectedBranch = selectedAppointment?.location === 'QuezonCity' ? 'QuezonCity' : 'Manila';
  const canDecide = can('appointment_allow_approval', selectedBranch);
  const canAttend = can('appointment_allow_attendance', selectedBranch);

  const selectSection = key => {
    if (key === activeSection || (key === 'management' && activeWorkflow)) return;
    setArrival(null);
    setSelectedAppointment(null);
    setActiveSection(key === 'management' ? 'queue' : key);
  };

  return (
    <div data-tutorial-page="appointments" data-tutorial-view="appointments" className="space-y-3 dark:[&_.staff-tab-active]:text-neutral-900">
      {/* Feedback banners */}
      {successMsg && (
        <div className="px-3 py-2 bg-success-50 dark:bg-success-900/30 border border-success-200 dark:border-success-800 text-success-700 dark:text-success-400 text-sm rounded-lg">
          {successMsg}
        </div>
      )}

      {/* Socket live notification toast */}
      {socketToast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-start gap-3 px-4 py-3 rounded-xl shadow-lg border bg-white dark:bg-neutral-800 border-primary-200 dark:border-primary-700 max-w-sm animate-fade-in">
          <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center mt-0.5">
            <svg className="w-4 h-4 text-primary-600 dark:text-primary-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-neutral-900 dark:text-white">{socketToast.title}</p>
            <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5 leading-snug">{socketToast.message}</p>
          </div>
          <button
            onClick={() => setSocketToast(null)}
            className="flex-shrink-0 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 transition-colors"
            aria-label="Dismiss"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {/* Page Header + Section Switcher */}
      <ModuleHeader
        tabsTutorial={tutorialStep("sections", "Appointment workspaces", "Open Appointment Management for bookings, clinic visits, follow-ups and Patient Lookup. Use Schedule Management for slots and booking rules.")}
        title="Appointments"
        description={activeWorkflow?.description || (scheduling ? 'Manage clinic schedules, session capacity and booking requirements.' : '')}
        tabs={sections.filter(section => access[section.key])}
        activeKey={activeWorkflow ? 'management' : activeSection}
        onChange={selectSection}
        ariaLabel="Appointment sections"
      />

      {!activeSection && <p role="status" className="text-sm">No appointment views are available for your role.</p>}
      {activeWorkflow && (
        <nav aria-label="Appointment Management" className="flex flex-wrap gap-x-1 border-b border-neutral-200 dark:border-neutral-700">
          {visibleWorkflows.map(({ key, label, icon }) => (
            <button key={key} type="button" aria-pressed={activeSection === key} onClick={() => selectSection(key)}
              className={'inline-flex items-center gap-2 px-3 py-2.5 text-sm font-semibold transition-colors ' +
                (activeSection === key ? 'staff-subtab-active bg-navigation-soft/50 dark:bg-primary-500/10'
                  : 'text-secondary-500 hover:text-navigation-ink dark:text-neutral-400 dark:hover:text-white')}>
              {icon}{label}
            </button>
          ))}
        </nav>
      )}
      {activeSection === 'queue' && (
        <AppointmentQueue canViewSchedules={scheduling} ref={queueRef} onViewDetails={handleViewDetails} />
      )}

      {activeSection === 'engagement' && <PatientEngagement />}
      {activeSection === 'clinic' && <ClinicQueue arrival={arrival} subscribe={subscribe} />}

      {activeSection === 'availability' && (
        <AvailabilityManager />
      )}

      {activeSection === 'lookup' && (
        <PatientLookup onQueue={attendance ? openClinicQueue : undefined} />
      )}

      {/* Appointment Detail Modal */}
      {activeSection === 'queue' && selectedAppointment && (
        <AppointmentDetailModal
          appointment={selectedAppointment}
          onClose={handleCloseModal}
          onQueue={attendance && canAttend ? () => openClinicQueue(selectedAppointment) : undefined}
          onConfirm={canDecide ? handleConfirm : undefined}
          onCancel={canDecide ? handleCancel : undefined}
          onMarkDone={canAttend ? handleMarkDone : undefined}
          onMarkComplete={canAttend ? handleMarkComplete : undefined}
          hideHistory
        />
      )}
    </div>
  );
};

export default StaffAppointment;
