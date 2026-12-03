import React, { useId, useState } from 'react';
import { Check, ChevronDown, Lightbulb } from 'lucide-react';

const guidelines = [
  'You can request a maximum of 2 different medicines per request',
  'Requests must be approved by medical staff before dispensing',
  'You can only have one pending request at a time',
  'Bring your ID when claiming approved medicines',
  'Processing time is typically 1-2 business days',
];

// Open on desktop, folded on phones (same as the other patient pages)
const startsOpen = () => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(min-width: 768px)').matches;

const RequestGuidelines = () => {
  const [open, setOpen] = useState(startsOpen);
  const panelId = useId();

  return (
    <section className="rounded-2xl border border-solid border-primary-200 bg-primary-50 dark:border-neutral-700 dark:bg-neutral-900">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className="flex w-full cursor-pointer items-center gap-3 rounded-2xl bg-transparent px-4 py-3 text-left"
      >
        <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary-500 text-white">
          <Lightbulb className="h-5 w-5" />
        </span>
        <h3 className="m-0 flex-1 text-sm font-bold text-neutral-800 dark:text-neutral-100">Request Guidelines</h3>
        <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">{open ? 'Hide' : 'Show'}</span>
        <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 text-neutral-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul id={panelId} className="m-0 grid list-none grid-cols-1 gap-2 px-4 pb-4 pt-1 md:grid-cols-2 lg:grid-cols-1">
          {guidelines.map((text) => (
            <li key={text} className="flex items-start gap-2.5 rounded-xl bg-white px-3 py-2.5 text-sm text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
              <span aria-hidden="true" className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400">
                <Check className="h-3 w-3" strokeWidth={3} />
              </span>
              <span className="min-w-0">{text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default RequestGuidelines;
