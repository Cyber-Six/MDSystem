import { overlapsUpdateScope, updateScopes } from './record-update-scopes';
import React from 'react';
import { ArrowRight, Ban, CircleAlert, CircleCheck, CircleX, ClipboardPlus, Clock3, HeartPulse, Layers, LoaderCircle, Lock, PencilLine, Sparkles, TimerOff } from 'lucide-react';
import RecordChoiceInfoSection from './record-choice-info-section';
import ToothIcon from './tooth-icon';

// Strip colours per status tone
const tones = {
  primary: { box: 'border-primary-300 bg-primary-50 dark:border-primary-700/60 dark:bg-primary-500/10', chip: 'bg-primary-500 text-neutral-900' },
  amber: { box: 'border-amber-300 bg-amber-50 dark:border-amber-700/60 dark:bg-amber-950/40', chip: 'bg-amber-500 text-white' },
  green: { box: 'border-green-300 bg-green-50 dark:border-green-700/60 dark:bg-green-950/40', chip: 'bg-green-500 text-white' },
  red: { box: 'border-red-300 bg-red-50 dark:border-red-700/60 dark:bg-red-950/40', chip: 'bg-red-500 text-white' },
  neutral: { box: 'border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800', chip: 'bg-neutral-400 text-white' },
};

const statusDetails = {
  InProgress: { title: 'Update in progress', message: 'Your request is still being prepared. A new update cannot be started yet.', tone: 'primary', Icon: Clock3 },
  Pending: { title: 'Awaiting staff review', message: 'Your update was submitted successfully. Staff will review it before another update can begin.', tone: 'primary', Icon: Clock3 },
  Revision: { title: 'Corrections requested', message: 'Staff requested changes to this update. Continue the existing revision.', tone: 'amber', Icon: PencilLine },
  RevisionSubmitted: { title: 'Revision awaiting review', message: 'Your corrections were submitted successfully and are awaiting staff review.', tone: 'primary', Icon: Clock3 },
  Approved: { title: 'Update approved', message: 'Your latest update was approved. You can start another update if needed.', tone: 'green', Icon: CircleCheck },
  Rejected: { title: 'Update rejected', message: 'Your latest update was rejected. You can start a new update.', tone: 'red', Icon: CircleX },
  Cancelled: { title: 'Update cancelled', message: 'Your latest update was cancelled. You can start a new update.', tone: 'neutral', Icon: Ban },
  Expired: { title: 'Update expired', message: 'Your unfinished update expired. You can start a new update.', tone: 'neutral', Icon: TimerOff },
};

// Full class names are written out so Tailwind can find them.
// Solid colours on purpose: Tailwind gradients fade out when another stylesheet
// (such as a browser extension) redefines their CSS variables.
const choices = [
  {
    id: 'medical',
    title: 'Medical Update',
    description: 'Your medical history and health information',
    bestFor: 'Medical appointments and check-ups (OJT, sports events, outside activities)',
    Icon: HeartPulse,
    card: 'border-blue-300 bg-blue-100 hover:border-blue-500 focus-visible:ring-blue-500 dark:border-neutral-600 dark:bg-neutral-800 dark:hover:border-primary-400',
    iconBox: 'bg-blue-600',
    note: 'bg-blue-50 dark:bg-neutral-700/60',
    blob: 'bg-blue-200 dark:bg-neutral-700',
    cta: 'bg-blue-600 dark:bg-primary-500 dark:text-neutral-900',
  },
  {
    id: 'dental',
    title: 'Dental Update',
    description: 'Your dental history and teeth records',
    bestFor: 'Dental appointments and routine dental check-ups',
    Icon: ToothIcon,
    card: 'border-green-300 bg-green-100 hover:border-green-500 focus-visible:ring-green-500 dark:border-neutral-600 dark:bg-neutral-800 dark:hover:border-primary-400',
    iconBox: 'bg-green-600',
    note: 'bg-green-50 dark:bg-neutral-700/60',
    blob: 'bg-green-200 dark:bg-neutral-700',
    cta: 'bg-green-700 dark:bg-primary-500 dark:text-neutral-900',
  },
  {
    id: 'both',
    title: 'Both Update',
    description: 'Medical and dental information in one request',
    bestFor: 'Every semestral enrollment and student ID validation',
    tag: 'Each semester',
    Icon: Layers,
    card: 'border-purple-300 bg-purple-100 hover:border-purple-500 focus-visible:ring-purple-500 dark:border-neutral-600 dark:bg-neutral-800 dark:hover:border-primary-400',
    iconBox: 'bg-purple-600',
    note: 'bg-purple-50 dark:bg-neutral-700/60',
    blob: 'bg-purple-200 dark:bg-neutral-700',
    cta: 'bg-purple-600 dark:bg-primary-500 dark:text-neutral-900',
  },
];

const btnPrimary = 'inline-flex shrink-0 cursor-pointer items-center rounded-full bg-primary-500 px-4 py-2 text-xs font-bold text-neutral-900 transition-colors hover:bg-primary-600 disabled:cursor-wait disabled:opacity-60';
const revisionLabels = { Dental: 'Start Dental Revision', Medical: 'Start Medical Revision', Both: 'Start Revision' };

function TicketStatus({ ticket, revisionLoading, onStartRevision, onCancelRevision }) {
  const status = statusDetails[ticket.status];
  const tone = tones[status?.tone || 'primary'];
  const StatusIcon = status?.Icon || CircleAlert;

  return (
    <div role="status" className={`flex flex-wrap items-center gap-3 rounded-2xl border border-solid px-4 py-3 ${tone.box}`}>
      <span aria-hidden="true" className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${tone.chip}`}>
        <StatusIcon className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-[1_1_9rem]">
        <p className="m-0 text-sm font-bold text-neutral-900 dark:text-white">{status?.title || 'Update status'} · {ticket.scope || 'Record'} record</p>
        <p className="m-0 text-xs text-neutral-600 dark:text-neutral-300">{status?.message || 'Please check your update status again before starting another request.'}</p>
      </div>
      {['Pending', 'Revision', 'RevisionSubmitted'].includes(ticket.status) && (
        <div className="flex w-full flex-wrap justify-end gap-2 sm:ml-auto sm:w-auto">
          <button type="button" onClick={() => onCancelRevision(ticket)} aria-label={`Cancel request for ${ticket.scope} record`} className="cursor-pointer rounded-full px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 dark:text-red-300 dark:hover:bg-red-950/40">
            Cancel request
          </button>
          {ticket.status === 'Revision' && <button type="button" onClick={() => onStartRevision(ticket)} disabled={revisionLoading} aria-busy={revisionLoading} className={btnPrimary}>
            {revisionLoading ? 'Preparing Revision…' : revisionLabels[ticket.scope] || revisionLabels.Both}
          </button>}
        </div>
      )}
    </div>
  );
}

const RecordChoicePage = ({ onSelect, disabledChoiceIds = [], activeTicket = null, activeTickets = [], statusLoading = false, statusError = false, onRetryStatus, onStartRevision, onCancelRevision, cancelledScope, revisionLoading = false }) => {
  const tone = statusLoading ? tones.neutral : tones.red;
  const StatusIcon = statusLoading ? LoaderCircle : CircleAlert;

  // Why a card is locked (shown on the card itself)
  const lockReason = (choiceId) => {
    if (statusLoading) return 'Checking your update status…';
    if (statusError) return 'Check your update status first';
    const conflict = activeTickets.find(ticket => overlapsUpdateScope(ticket, updateScopes[choiceId]));
    if (conflict) return conflict.status === 'Revision' ? 'Finish your current revision first' : 'Available after your current request is reviewed';
    if (disabledChoiceIds.includes(choiceId)) return 'Not available in this mode';
    return null;
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Hero */}
      <header className="relative overflow-hidden rounded-2xl bg-primary-500 dark:bg-neutral-800 dark:ring-1 dark:ring-inset dark:ring-neutral-600 px-5 py-5 sm:px-7 sm:py-6">
        <span aria-hidden="true" className="absolute -right-8 -top-12 h-40 w-40 rounded-full bg-white/25 dark:bg-white/5" />
        <span aria-hidden="true" className="absolute -bottom-16 right-24 h-32 w-32 rounded-full bg-white/20 dark:bg-white/5" />
        <div className="relative flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="m-0 inline-flex items-center gap-1.5 rounded-full bg-white/25 dark:bg-primary-500/15 dark:text-primary-400 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-white">
              <Sparkles aria-hidden="true" className="h-3 w-3" />
              Keep your records fresh
            </p>
            <h1 className="m-0 mt-2 font-heading text-2xl font-bold leading-tight text-white dark:text-white sm:text-3xl">Choose what to update</h1>
            <p className="m-0 mt-1 text-sm text-white/90 dark:text-neutral-300">Pick the record you want to update. Staff review every update before it&apos;s saved.</p>
          </div>
          {/* Decoration */}
          <div aria-hidden="true" className="mr-2 hidden shrink-0 items-center gap-3 lg:flex">
            <span className="grid h-12 w-12 -rotate-12 place-items-center rounded-2xl bg-white dark:bg-neutral-700 text-blue-500 shadow-md dark:text-blue-400"><HeartPulse className="h-6 w-6" /></span>
            <span className="grid h-16 w-16 place-items-center rounded-2xl bg-white dark:bg-neutral-700 text-primary-600 shadow-md dark:text-primary-400"><ClipboardPlus className="h-8 w-8" /></span>
            <span className="grid h-12 w-12 rotate-12 place-items-center rounded-2xl bg-white dark:bg-neutral-700 text-green-500 shadow-md dark:text-green-400"><ToothIcon className="h-6 w-6" /></span>
          </div>
        </div>
      </header>

      <RecordChoiceInfoSection />

      {/* Status strip */}
      {cancelledScope && <p role="status" className="m-0 rounded-xl bg-green-50 px-4 py-3 text-sm font-semibold text-green-800 dark:bg-green-950/40 dark:text-green-200">
        {cancelledScope === 'Both' ? 'Medical and dental' : cancelledScope} update request cancelled.
      </p>}
      {(statusLoading || statusError) ? (
        <div role="status" className={`flex flex-wrap items-center gap-3 rounded-2xl border border-solid px-4 py-3 ${tone.box}`}>
          <span aria-hidden="true" className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${tone.chip}`}>
            <StatusIcon className={`h-5 w-5 ${statusLoading ? 'animate-spin' : ''}`} />
          </span>
          {statusLoading ? (
            <p className="m-0 text-sm font-medium text-neutral-700 dark:text-neutral-200">Checking your update request status…</p>
          ) : (
            <>
              <p className="m-0 min-w-0 flex-1 text-sm text-neutral-800 dark:text-neutral-100">We could not check your update request status. Try again before starting another update.</p>
              <button type="button" onClick={onRetryStatus} className={btnPrimary}>Retry</button>
            </>
          )}
        </div>
      ) : [
        ...(activeTicket ? [activeTicket] : []),
        ...activeTickets.filter(ticket => String(ticket.id) !== String(activeTicket?.id)),
      ].map(ticket => (
        <TicketStatus
          key={ticket.id}
          ticket={ticket}
          revisionLoading={revisionLoading}
          onStartRevision={onStartRevision}
          onCancelRevision={onCancelRevision}
        />
      ))}

      {/* Choices */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3 lg:gap-4">
        {choices.map((choice) => {
          const reason = lockReason(choice.id);
          const content = (
            <>
              <span aria-hidden="true" className={`absolute -right-6 -top-6 h-16 w-16 rounded-full transition-transform duration-300 motion-reduce:transition-none ${choice.blob} ${reason ? '' : 'group-hover:scale-150'}`} />
              <div className="relative flex w-full items-center gap-3">
                <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white shadow-md ${choice.iconBox} ${reason ? 'opacity-60' : 'transition-transform duration-300 group-hover:-rotate-6 motion-reduce:transition-none motion-reduce:group-hover:rotate-0'}`}>
                  <choice.Icon className="h-6 w-6" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 className="m-0 text-base font-bold leading-tight text-neutral-800 dark:text-white">{choice.title}</h3>
                    {choice.tag && (
                      <span className="rounded-full bg-primary-500 px-2 py-0.5 text-[10px] font-bold text-neutral-900">★ {choice.tag}</span>
                    )}
                  </div>
                  <p className="m-0 mt-0.5 hidden text-xs text-neutral-700 dark:text-neutral-200 lg:block">{choice.description}</p>
                  {/* Small screens: the "best for" hint replaces the description */}
                  <p className="m-0 mt-0.5 text-xs text-neutral-700 dark:text-neutral-200 lg:hidden">Best for: {choice.bestFor}</p>
                </div>
                <span className="shrink-0 lg:hidden">
                  {reason
                    ? <Lock aria-hidden="true" className="h-4 w-4 text-neutral-500" />
                    : <span className={`grid h-8 w-8 place-items-center rounded-full text-white ${choice.cta}`}><ArrowRight aria-hidden="true" className="h-4 w-4" /></span>}
                </span>
              </div>
              <p className={`relative m-0 mt-3 hidden rounded-xl px-3 py-2 text-xs text-neutral-700 dark:text-neutral-200 lg:block ${reason ? 'bg-neutral-100 dark:bg-neutral-700' : choice.note}`}>
                <span className="font-bold text-neutral-900 dark:text-white">Best for:</span> {choice.bestFor}
              </p>
              <div className="relative mt-auto hidden pt-3 lg:block">
                {reason ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-200 px-3 py-1.5 text-xs font-bold text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300">
                    <Lock aria-hidden="true" className="h-3.5 w-3.5" /> Locked
                  </span>
                ) : (
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold text-white ${choice.cta}`}>
                    Start update
                    <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </span>
                )}
              </div>
              {reason && <p className="relative m-0 mt-2 pl-[3.75rem] text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 lg:pl-0">{reason}</p>}
            </>
          );

          const base = 'relative flex flex-col overflow-hidden rounded-2xl border-2 border-solid p-4 text-left';

          return reason ? (
            <div key={choice.id} aria-disabled="true" className={`${base} cursor-not-allowed select-none border-neutral-200 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900/60`}>
              {content}
            </div>
          ) : (
            <button
              key={choice.id}
              type="button"
              onClick={() => onSelect(choice.id)}
              className={`group cursor-pointer transition-all duration-200 hover:-translate-y-1 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${base} ${choice.card}`}
            >
              {content}
            </button>
          );
        })}
      </div>

    </div>
  );
};

export default RecordChoicePage;
