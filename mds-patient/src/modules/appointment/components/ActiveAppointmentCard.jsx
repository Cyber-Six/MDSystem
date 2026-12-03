import React, { useState } from 'react';
import { CalendarCheck, Clock, Info, Send, Stethoscope, X } from 'lucide-react';
import { Spinner, statusColor, CancelConfirmModal, STEP_CARD, StepTitle } from './shared';
import { SESSION } from '../patient-appointment-service';

const Row = ({ icon: Icon, label, children }) => (
  <div className="flex items-center gap-3 py-2.5">
    <span aria-hidden="true" className="hidden h-8 w-8 shrink-0 place-items-center rounded-lg bg-white text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400 sm:grid">
      <Icon className="h-4 w-4" />
    </span>
    <span className="w-20 shrink-0 text-xs text-neutral-500 dark:text-neutral-400 sm:w-28 sm:text-sm">{label}</span>
    <span className="min-w-0 flex-1 text-right text-sm font-semibold text-neutral-800 dark:text-neutral-100">{children}</span>
  </div>
);

const ActiveAppointmentCard = ({ appointment, onCancel, cancelling }) => {
  const [showModal, setShowModal] = useState(false);

  const handleConfirm = async () => {
    await onCancel();
    setShowModal(false);
  };

  if (!appointment) return null;

  const { status, session, created_at, notes, schedulerLabel, purpose } = appointment;

  return (
    <section className={STEP_CARD}>
      <StepTitle
        icon={CalendarCheck}
        title="Your Current Appointment"
        tone="blue"
        right={<span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${statusColor(status)}`}>{status}</span>}
      />

      <div className="divide-y divide-solid divide-neutral-200 rounded-xl bg-neutral-100/70 px-3 dark:divide-neutral-700 dark:bg-neutral-800/60 sm:px-4">
        {schedulerLabel && <Row icon={Stethoscope} label="Appointment">{schedulerLabel}</Row>}
        {session && (
          <Row icon={Clock} label="Session">
            {session === SESSION.MORNING ? 'Morning (7:30 AM - 11:30 AM)' : 'Afternoon (1:00 PM - 4:00 PM)'}
          </Row>
        )}
        {created_at && (
          <Row icon={Send} label="Submitted">
            {new Date(created_at).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit'
            })}
          </Row>
        )}
      </div>

      {purpose && (
        <div className="mt-3 rounded-xl border border-solid border-neutral-200 px-3 py-2.5 dark:border-neutral-700 sm:px-4">
          <p className="m-0 text-xs font-semibold text-neutral-500 dark:text-neutral-400">Purpose / Reason</p>
          <p className="m-0 mt-0.5 whitespace-pre-wrap break-words text-sm text-neutral-800 dark:text-neutral-100">{purpose}</p>
        </div>
      )}

      {notes && (
        <div className="mt-3 rounded-xl border border-solid border-neutral-200 px-3 py-2.5 dark:border-neutral-700 sm:px-4">
          <p className="m-0 text-xs font-semibold text-neutral-500 dark:text-neutral-400">Notes</p>
          <p className="m-0 mt-0.5 whitespace-pre-wrap break-words text-sm text-neutral-800 dark:text-neutral-100">{notes}</p>
        </div>
      )}

      <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-solid border-blue-200 bg-blue-50 px-3 py-2.5 dark:border-blue-800/60 dark:bg-blue-950/40">
        <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
        <p className="m-0 text-sm text-blue-800 dark:text-blue-200">
          You currently have an active appointment. You cannot book another one until this is completed or cancelled.
        </p>
      </div>

      <div className="mt-4 flex justify-end border-t border-solid border-neutral-100 pt-4 dark:border-neutral-800">
        <button
          type="button"
          onClick={() => setShowModal(true)}
          disabled={cancelling}
          className="flex cursor-pointer items-center gap-1.5 rounded-full border border-solid border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-800 dark:bg-transparent dark:text-red-400 dark:hover:bg-red-950/40"
        >
          {cancelling ? <Spinner className="h-4 w-4" /> : <X aria-hidden="true" className="h-4 w-4" />}
          <span>{cancelling ? 'Cancelling...' : 'Cancel Appointment'}</span>
        </button>
      </div>

      {showModal && (
        <CancelConfirmModal
          onConfirm={handleConfirm}
          onClose={() => setShowModal(false)}
          loading={cancelling}
        />
      )}
    </section>
  );
};

export default ActiveAppointmentCard;
