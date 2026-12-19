import React from 'react';
import { ChevronLeft, ChevronRight, TriangleAlert, X } from 'lucide-react';

export const Spinner = ({ className = 'h-5 w-5' }) => (
  <svg className={`animate-spin ${className}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
  </svg>
);

export const STEP_LABELS = ['Select Type', 'Date & Session', 'Requirements', 'Review & Submit'];

export const statusColor = (status) => {
  const map = {
    Pending: 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300',
    Scheduled: 'bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-300',
    InProgress: 'bg-indigo-100 dark:bg-indigo-900/40 text-indigo-800 dark:text-indigo-300',
    Completed: 'bg-green-100 dark:bg-green-900/40 text-green-800 dark:text-green-300',
    Rejected: 'bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-300',
    CancelledByPatient: 'bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-300',
    CancelledByMedical: 'bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-300',
    NoShow: 'bg-orange-100 dark:bg-orange-900/40 text-orange-800 dark:text-orange-300',
    Expired: 'bg-neutral-100 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-300',
  };
  return map[status] || 'bg-neutral-100 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-300';
};

// Shared look for every step (same as the record update forms)
export const STEP_CARD = 'patient-panel rounded-2xl border border-solid bg-white p-4 sm:p-6 dark:border-neutral-700 dark:bg-neutral-800';

const titleTones = {
  primary: 'bg-primary-500 text-white',
  blue: 'bg-blue-600 text-white',
  green: 'bg-green-600 text-white',
  purple: 'bg-purple-600 text-white',
  red: 'bg-red-500 text-white',
};

export const StepTitle = ({ icon: Icon, title, subtitle, tone = 'primary', right }) => (
  <div className="mb-4 flex items-center gap-3 sm:mb-5">
    <span aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl shadow-sm ${titleTones[tone]}`}>
      <Icon className="h-5 w-5" />
    </span>
    <div className="min-w-0 flex-1">
      <h2 className="m-0 text-lg font-bold leading-tight text-neutral-800 dark:text-neutral-100 sm:text-xl">{title}</h2>
      {subtitle && <p className="m-0 mt-0.5 text-xs text-neutral-500 dark:text-neutral-400 sm:text-sm">{subtitle}</p>}
    </div>
    {right}
  </div>
);

// Bottom navigation of a step
export const StepNav = ({ children }) => (
  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-solid border-neutral-100 pt-4 dark:border-neutral-700">
    {children}
  </div>
);

export const BackButton = ({ onClick, disabled }) => (
  <button type="button" onClick={onClick} disabled={disabled} className="flex min-h-11 max-w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-700 transition-colors hover:bg-neutral-200 disabled:opacity-50 dark:bg-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-600">
    <ChevronLeft aria-hidden="true" className="h-4 w-4" />
    Back
  </button>
);

export const NextButton = ({ onClick, disabled, loading, children = 'Next', showArrow = true }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className="flex min-h-11 max-w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-primary-500 px-5 py-2 text-sm font-semibold text-neutral-800 transition-colors hover:bg-primary-600 disabled:cursor-not-allowed disabled:opacity-50"
  >
    {loading && <Spinner className="h-4 w-4" />}
    <span>{children}</span>
    {showArrow && !loading && <ChevronRight aria-hidden="true" className="h-4 w-4" />}
  </button>
);

export const CancelConfirmModal = ({ onConfirm, onClose, loading }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
    <div role="dialog" aria-modal="true" aria-labelledby="cancel-appointment-title" className="w-full max-w-sm patient-panel rounded-2xl border border-solid bg-white p-5 shadow-2xl dark:border-neutral-700 dark:bg-neutral-800 sm:p-6">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-red-500 text-white">
            <TriangleAlert className="h-5 w-5" />
          </span>
          <h3 id="cancel-appointment-title" className="m-0 text-lg font-bold text-neutral-800 dark:text-neutral-100">Cancel Appointment</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          aria-label="Close"
          className="grid h-8 w-8 cursor-pointer place-items-center rounded-full text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600 disabled:opacity-50 dark:hover:bg-neutral-600 dark:hover:text-neutral-200"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      <p className="m-0 mb-5 text-sm text-neutral-600 dark:text-neutral-300">
        Are you sure you want to cancel your appointment? This action cannot be undone.
      </p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          className="cursor-pointer rounded-full bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-700 transition-colors hover:bg-neutral-200 disabled:opacity-50 dark:bg-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-600"
        >
          Keep Appointment
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={loading}
          className="flex cursor-pointer items-center justify-center gap-2 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading && <Spinner className="h-4 w-4" />}
          <span>{loading ? 'Cancelling...' : 'Yes, Cancel'}</span>
        </button>
      </div>
    </div>
  </div>
);
