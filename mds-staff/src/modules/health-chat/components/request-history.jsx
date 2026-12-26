import React, { useLayoutEffect, useRef, useState } from 'react';
import TicketStatusBadge from './ticket-status-badge';

function requestDate(ticket) {
  const date = new Date(ticket.session_start || ticket.session_end || ticket.archived_at || NaN);
  return Number.isFinite(date.getTime())
    ? date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : '';
}

export default function RequestHistory({ tickets: newestFirst = [], current, onSelect, onWheel }) {
  // Reverse only the display order. Selection still defaults to the newest request.
  const tickets = [...newestFirst].reverse();
  const rail = useRef(null);
  const [preview, setPreview] = useState(null);
  const index = tickets.findIndex(ticket => String(ticket.id) === String(current));
  const ticket = tickets.find(item => item.id === preview?.id);

  useLayoutEffect(() => {
    const list = rail.current;
    const line = list?.children[index];
    if (line) list.scrollTop = line.offsetTop - (list.clientHeight - line.offsetHeight) / 2;
  }, [current, index, tickets.length]);

  if (!tickets.length) return null;

  function show(line, id) {
    const bounds = line.getBoundingClientRect();
    const pane = rail.current.parentElement.getBoundingClientRect();
    setPreview({ id, top: bounds.top - pane.top + bounds.height / 2 });
  }

  function select(id) {
    setPreview(null);
    onSelect(id);
  }

  return (
    <nav onWheel={onWheel} aria-label="Request history" className="flex w-9 shrink-0 items-center"
      onMouseLeave={() => setPreview(null)}
      onKeyDown={event => { if (event.key === 'Escape') setPreview(null); }}>
      <div ref={rail} className="relative max-h-full w-full overflow-y-auto overscroll-contain [scrollbar-width:none]"
        onScroll={event => {
          const list = event.currentTarget;
          const line = list.querySelector('button:hover') || list.querySelector('button:focus-visible');
          if (line) show(line, tickets[line.dataset.index].id);
          else setPreview(null);
        }}>
        {tickets.map((item, i) => (
          <button key={item.id} type="button" data-index={i}
            aria-label={`${item.purpose?.trim() || 'Consultation request'}, ${requestDate(item)} #${item.id}`}
            aria-current={i === index ? 'true' : undefined}
            onMouseEnter={event => show(event.currentTarget, item.id)}
            onFocus={event => show(event.currentTarget, item.id)}
            onBlur={() => setPreview(null)}
            onClick={() => select(item.id)}
            className="flex h-3.5 w-full items-center pl-2 [@media(pointer:coarse)]:h-7 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500">
            <span className={`chat-request-line h-0.5 rounded-full ${i === index
              ? 'chat-request-selected w-6 bg-primary-600 dark:bg-primary-400'
              : item.id === preview?.id ? 'w-6 bg-neutral-800 dark:bg-neutral-100' : 'w-3 bg-neutral-400 dark:bg-neutral-600'}`} />
          </button>
        ))}
      </div>
      {ticket && (
        <button type="button" tabIndex={-1} onMouseDown={event => event.preventDefault()}
          onClick={() => select(ticket.id)}
          style={{ top: `clamp(min(3rem, 50%), ${preview.top}px, max(50%, 100% - 3rem))` }}
          className="chat-request-preview absolute left-9 z-20 flex max-h-[min(6rem,100%)] w-72 max-w-[calc(100%-2.75rem)] -translate-y-1/2 flex-col gap-1.5 overflow-hidden rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-left shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
          <span className="line-clamp-2 min-h-0 w-full text-sm font-semibold text-neutral-900 [overflow-wrap:anywhere] dark:text-neutral-100">
            {ticket.purpose?.trim() || 'Consultation request'}
          </span>
          <span className="flex w-full shrink-0 flex-wrap items-center justify-between gap-1 text-[11px] text-neutral-500 dark:text-neutral-400">
            <span>{requestDate(ticket)} #{ticket.id}</span>
            <TicketStatusBadge status={ticket.status} />
          </span>
        </button>
      )}
    </nav>
  );
}
