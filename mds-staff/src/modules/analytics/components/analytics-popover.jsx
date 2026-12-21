import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export const control = 'inline-flex h-8 items-center justify-center gap-2 rounded-md border border-neutral-200 bg-neutral-50 px-2.5 text-xs font-medium hover:border-navigation focus-visible:ring-2 focus-visible:ring-navigation dark:border-neutral-600 dark:bg-neutral-700 dark:hover:border-sky-400';
export const primary = 'h-8 rounded-md bg-navigation px-4 text-xs font-semibold text-[#fff] hover:bg-navigation-strong disabled:opacity-50';
export const quiet = 'inline-flex min-h-8 items-center justify-center rounded-md px-3 text-xs font-medium hover:bg-neutral-100 dark:hover:bg-neutral-700';

export default function AnalyticsPopover({ title, trigger, wide, children }) {
  const [open, setOpen] = useState(false);
  const button = useRef(null);
  const panel = useRef(null);
  function close() {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      if (!button.current || !panel.current) return;
      const rect = button.current.getBoundingClientRect();
      const width = Math.min(wide ? 424 : 316, window.innerWidth - 24);
      const left = Math.max(12, Math.min(wide ? rect.left : rect.right - width, window.innerWidth - width - 12));
      const top = Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - 12 - panel.current.offsetHeight));
      Object.assign(panel.current.style, { width: width + 'px', left: left + 'px', top: top + 'px' });
    };
    const outside = event => {
      if (!panel.current.contains(event.target) && !button.current.contains(event.target)
        && !event.target.closest?.('.app-select-menu')) setOpen(false);
    };
    place();
    const observer = typeof ResizeObserver !== 'undefined' && new ResizeObserver(place);
    if (observer) observer.observe(panel.current);
    panel.current.focus({ preventScroll: true });
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      if (observer) observer.disconnect();
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  return <>
    <button ref={button} type="button" aria-expanded={open} aria-haspopup="dialog"
      className={control + ' max-w-full aria-expanded:border-navigation'} onClick={() => setOpen(!open)}>
      {trigger}
    </button>
    {open && createPortal(
      <section ref={panel} role="dialog" tabIndex={-1} aria-label={title}
        onKeyDown={event => { if (event.key === 'Escape') close(); }}
        className="fixed staff-workspace [&_button:focus-visible]:outline-navigation [&_input:focus-visible]:outline-navigation z-[12000] max-h-[calc(100dvh-24px)] overflow-y-auto overscroll-contain rounded-xl border border-neutral-200 bg-white p-2.5 text-xs text-secondary-800 shadow-xl outline-none dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-100">
        <div className="mb-1 flex items-center justify-between border-b border-neutral-200 pb-1 dark:border-neutral-700">
          <h3 className="pl-1 text-sm font-semibold">{title}</h3>
          <button type="button" aria-label="Close" className={quiet} onClick={close}><X size={18} /></button>
        </div>
        {children(close)}
      </section>, document.body)}
  </>;
}
