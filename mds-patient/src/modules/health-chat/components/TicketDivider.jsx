import React from 'react';

/**
 * TicketDivider — patient side
 * A soft, warm visual break between closed and new conversations
 */
const TicketDivider = ({ closedAt, closedBy, ticketStatus }) => {
  const formatDate = (dateStr) => {
    if (!dateStr) return 'Unknown date';
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getClosedByText = () => {
    if (closedBy === 'System' || ticketStatus === 'Expired') {
      // Distinguish between a session that timed out vs a request that was never answered
      // If closedAt exists and there was no session_start (Open → Expired), it's an unanswered request.
      // We use a single generic label since both cases are "System" from the DB.
      return 'Auto-closed by System · 3 days inactivity';
    }
    if (closedBy === 'Patient') return 'Ticket Closed by: Patient';
    if (closedBy === 'Staff')   return 'Ticket Closed by: Staff';
    return 'Ticket Closed';
  };

  return (
    <div className="flex items-center gap-2 py-2 my-3 sm:gap-3">
      <div className="flex-1 h-px bg-neutral-200 dark:bg-neutral-700" />
      <div className="flex min-w-0 items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-medium text-center bg-white dark:bg-neutral-900 border border-solid border-neutral-200 dark:border-neutral-700 text-neutral-500 dark:text-neutral-400">
        <span className="w-1.5 h-1.5 rounded-full flex-shrink-0 bg-neutral-400 dark:bg-neutral-500" />
        {getClosedByText()} · {formatDate(closedAt)}
      </div>
      <div className="flex-1 h-px bg-neutral-200 dark:bg-neutral-700" />
    </div>
  );
};

export default TicketDivider;
