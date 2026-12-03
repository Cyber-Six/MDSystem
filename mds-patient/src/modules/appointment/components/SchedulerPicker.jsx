import React from 'react';
import { ArrowRight, CalendarDays, HeartPulse, MapPin, Moon, Stethoscope, Sun } from 'lucide-react';
import ToothIcon from '../../record-forms/update-record/tooth-icon';
import { STEP_CARD, StepTitle } from './shared';

// Card colour follows the kind of appointment (same solid style as the Record Update cards)
const toneFor = (label = '') => {
  if (/dental|tooth|teeth/i.test(label)) {
    return { Icon: ToothIcon, card: 'border-green-300 bg-green-100 hover:border-green-500 focus-visible:ring-green-500 dark:border-green-700 dark:bg-green-950 dark:hover:border-green-400', iconBox: 'bg-green-600', chip: 'bg-white text-green-800 dark:bg-green-900/70 dark:text-green-200', cta: 'bg-green-700' };
  }
  if (/medical|consult|check/i.test(label)) {
    return { Icon: HeartPulse, card: 'border-blue-300 bg-blue-100 hover:border-blue-500 focus-visible:ring-blue-500 dark:border-blue-700 dark:bg-blue-950 dark:hover:border-blue-400', iconBox: 'bg-blue-600', chip: 'bg-white text-blue-800 dark:bg-blue-900/70 dark:text-blue-200', cta: 'bg-blue-600' };
  }
  return { Icon: Stethoscope, card: 'border-purple-300 bg-purple-100 hover:border-purple-500 focus-visible:ring-purple-500 dark:border-purple-700 dark:bg-purple-950 dark:hover:border-purple-400', iconBox: 'bg-purple-600', chip: 'bg-white text-purple-800 dark:bg-purple-900/70 dark:text-purple-200', cta: 'bg-purple-600' };
};

const SchedulerPicker = ({ schedulers, onSelect }) => (
  <section className={STEP_CARD}>
    <StepTitle icon={CalendarDays} title="Select Appointment Type" subtitle="Choose the service and campus you want to visit" />
    {schedulers.length === 0 ? (
      <div className="py-8 text-center">
        <span aria-hidden="true" className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-neutral-100 text-neutral-400 dark:bg-neutral-800 dark:text-neutral-500">
          <CalendarDays className="h-7 w-7" />
        </span>
        <p className="m-0 text-sm text-neutral-500 dark:text-neutral-400">No appointment schedulers are currently available.</p>
      </div>
    ) : (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4">
        {schedulers.map((s) => {
          const t = toneFor(s.label);
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelect(s)}
              className={`group flex cursor-pointer flex-col rounded-2xl border border-solid p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 ${t.card}`}
            >
              <span className="flex w-full items-center gap-3">
                <span aria-hidden="true" className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white shadow-md transition-transform duration-300 group-hover:-rotate-6 motion-reduce:transition-none ${t.iconBox}`}>
                  <t.Icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-base font-bold leading-tight text-neutral-800 dark:text-white">{s.label}</span>
                    {s.patientType && (
                      <span className="rounded-full bg-primary-500 px-2 py-0.5 text-[10px] font-bold text-neutral-800">
                        {s.patientType === 'Employee' ? 'Employees' : 'Students'}
                      </span>
                    )}
                  </span>
                  {s.location && (
                    <span className="mt-0.5 flex items-center gap-1 text-xs text-neutral-700 dark:text-neutral-300">
                      <MapPin aria-hidden="true" className="h-3.5 w-3.5" /> {s.location}
                    </span>
                  )}
                </span>
                <span aria-hidden="true" className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-white transition-transform group-hover:translate-x-0.5 ${t.cta}`}>
                  <ArrowRight className="h-4 w-4" />
                </span>
              </span>

              {s.schedulePerWeek?.length > 0 && (
                <span className="mt-3 flex flex-wrap gap-1">
                  {s.schedulePerWeek.map((day) => (
                    <span key={day} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${t.chip}`}>{day.slice(0, 3)}</span>
                  ))}
                </span>
              )}

              <span className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-700 dark:text-neutral-300">
                <span className="inline-flex items-center gap-1"><Sun aria-hidden="true" className="h-3.5 w-3.5 text-amber-500" /> AM: {s.morningAllowed} slots</span>
                <span className="inline-flex items-center gap-1"><Moon aria-hidden="true" className="h-3.5 w-3.5 text-blue-500" /> PM: {s.afternoonAllowed} slots</span>
              </span>
              {s.notes && <span className="mt-2 block text-xs italic text-neutral-600 dark:text-neutral-400">{s.notes}</span>}
            </button>
          );
        })}
      </div>
    )}
  </section>
);

export default SchedulerPicker;
