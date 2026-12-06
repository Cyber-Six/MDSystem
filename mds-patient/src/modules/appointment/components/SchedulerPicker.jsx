import React from 'react';
import { ArrowLeft, ArrowRight, CalendarDays, MapPin, Moon, Sun } from 'lucide-react';
import { STEP_CARD, StepTitle } from './shared';

const SchedulerPagination = ({ page, totalPages, hasNext, loading, onPageChange }) => (
  <nav aria-label="Appointment types pagination" className="my-4 rounded-xl border border-solid border-primary-200 bg-primary-50 p-3 dark:border-primary-700/60 dark:bg-neutral-800">
    <p role="status" className="m-0 mb-2 text-sm font-semibold text-neutral-800 dark:text-neutral-100">
      {loading ? 'Loading appointment types…' : `Appointment types · Page ${page + 1}${totalPages ? ` of ${totalPages}` : ''}`}
    </p>
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={loading || page === 0} onClick={() => onPageChange(page - 1)} className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full bg-neutral-200 px-4 text-sm font-semibold text-neutral-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-neutral-700 dark:text-white"><ArrowLeft aria-hidden="true" className="h-4 w-4" /> Previous types</button>
      <button type="button" disabled={loading || !hasNext} onClick={() => onPageChange(page + 1)} className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full bg-primary-500 px-4 text-sm font-semibold text-neutral-900 disabled:cursor-not-allowed disabled:opacity-50">Next types <ArrowRight aria-hidden="true" className="h-4 w-4" /></button>
    </div>
  </nav>
);

const SchedulerPicker = ({ schedulers, onSelect, page = 0, totalPages = null, hasNext = false, loading = false, onPageChange }) => (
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
      <>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4">
        {schedulers.map((s) => {
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelect(s)}
              className="group flex cursor-pointer flex-col rounded-2xl border border-solid border-neutral-200 bg-neutral-50 p-4 text-left transition-colors hover:border-primary-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:border-primary-400"
            >
              <span className="flex w-full items-center gap-3">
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
                <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary-500 text-neutral-900 transition-transform group-hover:translate-x-0.5">
                  <ArrowRight className="h-4 w-4" />
                </span>
              </span>

              {s.schedulePerWeek?.length > 0 && (
                <span className="mt-3 flex flex-wrap gap-1">
                  {s.schedulePerWeek.map((day) => (
                    <span key={day} className="rounded-full bg-neutral-200 px-2 py-0.5 text-[11px] font-semibold text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200">{day.slice(0, 3)}</span>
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
      {(page > 0 || hasNext) && <SchedulerPagination page={page} totalPages={totalPages} hasNext={hasNext} loading={loading} onPageChange={onPageChange} />}
      </>
    )}
  </section>
);

export default SchedulerPicker;
