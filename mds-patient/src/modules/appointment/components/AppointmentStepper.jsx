import React from 'react';
import { Check } from 'lucide-react';
import { STEP_LABELS } from './shared';

const AppointmentStepper = ({ step }) => (
  <nav aria-label="Booking steps" className="rounded-2xl border border-solid border-neutral-200 bg-white px-4 py-3 dark:border-neutral-700 dark:bg-neutral-900 sm:px-6 sm:py-4">
    <ol className="m-0 flex list-none items-start p-0">
      {STEP_LABELS.map((label, i) => (
        <React.Fragment key={label}>
          <li aria-current={i === step ? 'step' : undefined} className="flex shrink-0 flex-col items-center">
            <span className={`grid h-8 w-8 place-items-center rounded-full text-sm font-bold transition-colors
              ${i < step
                ? 'bg-green-600 text-white'
                : i === step
                  ? 'bg-primary-500 text-white ring-4 ring-primary-200 dark:ring-primary-500/30'
                  : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400'}`}>
              {i < step ? <Check aria-hidden="true" className="h-4 w-4" strokeWidth={3} /> : i + 1}
            </span>
            <span className={`mt-1.5 hidden whitespace-nowrap text-center text-xs sm:block
              ${i === step ? 'font-semibold text-neutral-800 dark:text-neutral-100' : i < step ? 'font-medium text-green-700 dark:text-green-400' : 'text-neutral-500 dark:text-neutral-400'}`}>
              {label}
            </span>
          </li>
          {i < STEP_LABELS.length - 1 && (
            <li aria-hidden="true" className={`mx-2 mt-4 h-1 flex-1 rounded-full ${i < step ? 'bg-green-600' : 'bg-neutral-200 dark:bg-neutral-700'}`} />
          )}
        </React.Fragment>
      ))}
    </ol>
    {/* Phones: the labels are hidden, so name the current step */}
    <p className="m-0 mt-2 text-center text-xs text-neutral-500 dark:text-neutral-400 sm:hidden">
      Step {step + 1} of {STEP_LABELS.length} · <span className="font-semibold text-neutral-800 dark:text-neutral-100">{STEP_LABELS[step]}</span>
    </p>
  </nav>
);

export default AppointmentStepper;
