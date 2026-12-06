import React from 'react';
import { CalendarDays, Check, ClipboardCheck, Clock, MapPin, Stethoscope } from 'lucide-react';
import { BackButton, NextButton, STEP_CARD, StepNav, StepTitle } from './shared';
import { SESSION } from '../patient-appointment-service';

const SummaryRow = ({ icon: Icon, label, value }) => (
  <div className="flex items-center gap-3 py-2.5">
    <span aria-hidden="true" className="hidden h-8 w-8 shrink-0 place-items-center rounded-lg bg-white text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400 sm:grid">
      <Icon className="h-4 w-4" />
    </span>
    <span className="w-24 shrink-0 text-xs text-neutral-500 dark:text-neutral-400 sm:w-32 sm:text-sm">{label}</span>
    <span className="min-w-0 flex-1 text-right text-sm font-semibold text-neutral-800 dark:text-neutral-100">{value}</span>
  </div>
);

const ReviewSubmit = ({ scheduler, selectedDate, selectedSession, requirements, uploadedFiles, purpose, onPurposeChange, showPurposeError, submitting, onSubmit, onBack }) => {
  const purposeMissing = !(purpose || '').trim();
  const purposeInvalid = showPurposeError && purposeMissing;
  return (
    <section className={STEP_CARD}>
      <StepTitle icon={ClipboardCheck} title="Review & Submit" subtitle={scheduler?.purposeRequired ? "Check your details, then tell us why you are visiting." : "Check your appointment details."} tone="green" />

      <div className="divide-y divide-solid divide-neutral-200 rounded-xl bg-neutral-100/70 px-3 dark:divide-neutral-700 dark:bg-neutral-800/60 sm:px-4">
        <SummaryRow icon={Stethoscope} label="Appointment Type" value={scheduler?.label} />
        <SummaryRow icon={MapPin} label="Location" value={scheduler?.location} />
        <SummaryRow icon={CalendarDays} label="Date" value={selectedDate} />
        <SummaryRow
          icon={Clock}
          label="Session"
          value={selectedSession === SESSION.MORNING ? 'Morning (7:30 AM — 11:30 AM)' : 'Afternoon (1:00 PM — 4:00 PM)'}
        />
      </div>

      {requirements.length > 0 && (
        <div className="mt-4">
          <p className="m-0 mb-2 text-sm font-semibold text-neutral-700 dark:text-neutral-300">Documents</p>
          <ul className="m-0 list-none space-y-1.5 p-0">
            {requirements.map((r) => (
              <li key={r.id} className="flex items-center gap-2 text-sm text-neutral-700 dark:text-neutral-300">
                <span aria-hidden="true" className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400">
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
                <span className="min-w-0 truncate">{r.label}: {r.isDigital ? uploadedFiles[r.id]?.fileName : 'Bring to appointment'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Purpose / Reason for Visit */}
      {scheduler?.purposeRequired && <div className="mt-5">
        <label htmlFor="appointment-purpose" className="mb-1.5 flex flex-wrap items-baseline gap-x-1.5 text-sm font-semibold text-neutral-700 dark:text-neutral-300">
          <span>Purpose / Reason for Visit<span className="ml-0.5 text-red-500">*</span></span>
          <span className="text-xs font-normal text-neutral-400">(Required · {(purpose || '').length}/250)</span>
        </label>
        <textarea
          id="appointment-purpose"
          maxLength={250}
          rows={3}
          required
          aria-invalid={purposeInvalid || undefined}
          value={purpose || ''}
          onChange={(e) => onPurposeChange(e.target.value.slice(0, 250))}
          placeholder="Briefly describe the reason for your appointment (Required)"
          className={`w-full resize-none rounded-xl border border-solid bg-white px-3 py-2.5 text-sm text-neutral-800 placeholder-neutral-400 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/40 dark:bg-neutral-800 dark:text-white dark:placeholder-neutral-500 ${
            purposeInvalid ? 'border-red-400 dark:border-red-600' : 'border-neutral-300 dark:border-neutral-600'
          }`}
        />
      </div>}

      <StepNav>
        <BackButton onClick={onBack} disabled={submitting} />
        <NextButton onClick={onSubmit} disabled={submitting} loading={submitting} showArrow={false}>
          {submitting ? 'Submitting...' : 'Submit Appointment'}
        </NextButton>
      </StepNav>
    </section>
  );
};

export default ReviewSubmit;
