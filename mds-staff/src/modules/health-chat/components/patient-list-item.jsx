import PatientTypeBadge from '../../pending-requests/components/patient-type-badge';
import AccountAvatar from '../../../components/profile/account-avatar';
import React from 'react';
import { Lock } from 'lucide-react';
import TicketStatusBadge from './ticket-status-badge';
import { formatPatientName, formatRelativeTime } from '../health-chat-service';

/**
 * Patient List Item - Messenger Style
 * Shows: Name, Last message preview, Time ago, Status badge
 * Selected chat gets prominent styling; unread shows bold preview + badge count
 */
const PatientListItem = ({ ticket, isSelected, isTyping, needsReply, hideStatus = false, onClick }) => {
  const patient = ticket.patient;
  const hasUnread = ticket.unreadCount > 0;
  const isLocked = ticket.canOpenChat === false;
  const handlerName = [ticket.medical?.firstName, ticket.medical?.lastName].filter(Boolean).join(' ');
  const handlerLabel = handlerName ? `Handled by ${handlerName}` : ticket.medicalId ? 'Handled by staff' : 'Unassigned';

  // If expiresAt has passed but DB status hasn't been flipped yet, treat as Expired
  const effectiveStatus =
    ticket.status === 'Ongoing' && ticket.expiresAt && new Date(ticket.expiresAt) < new Date()
      ? 'Expired'
      : ticket.status;

  // Get last message preview text
  const getLastMessagePreview = () => {
    if (isTyping) {
      return (
        <span className="flex items-center gap-1 text-primary-600 dark:text-primary-400">
          <span className="flex gap-0.5">
            {[0, 150, 300].map((d, i) => (
              <span
                key={i}
                className="inline-block w-1 h-1 rounded-full bg-primary-500 animate-bounce"
                style={{ animationDelay: `${d}ms`, animationDuration: '700ms' }}
              />
            ))}
          </span>
          typing…
        </span>
      );
    }

    if (ticket.lastMessage) {
      const prefix = ticket.lastMessage.userType === 'Medical' ? 'You: ' : '';
      const text = ticket.lastMessage.promptType === 'file'
        ? '📎 Sent a file'
        : ticket.lastMessage.text || '';
      return prefix + text;
    }

    return ticket.purpose || 'No messages yet';
  };

  return (
    <button
      type="button"
      onClick={isLocked ? undefined : onClick}
      aria-disabled={isLocked}
      title={isLocked ? `${handlerLabel}. Chat access is restricted.` : undefined}
      className={`
        flex w-full items-center gap-2.5 px-3 py-2.5 text-left
        ${isLocked ? 'cursor-default' : 'cursor-pointer'}
        transition-all duration-200 ease-in-out
        border-l-[3px] border-b
        ${isSelected
          ? 'bg-primary-50 dark:bg-primary-900/20 border-l-primary-500 border-b-neutral-100 dark:border-b-neutral-800'
          : 'bg-transparent border-l-transparent border-b-neutral-100 dark:border-b-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/50'
        }
      `}
    >
      {/* Avatar */}
      <div className="relative flex-shrink-0">
        <div
          className={`
            w-10 h-10 rounded-full flex items-center justify-center
            text-xs font-bold
            ${isSelected
              ? 'bg-primary-500 text-secondary-900'
              : 'bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-300'
            }
          `}
        >
          <AccountAvatar userId={ticket.patientId ?? patient?.id} />
        </div>
      </div>

      {/* Text block */}
      <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5">
        {/* Name + Time row */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="min-w-0 flex items-center gap-1.5">
            <span className={`text-xs overflow-hidden text-ellipsis whitespace-nowrap ${
              isSelected
                ? 'font-bold text-primary-700 dark:text-primary-300'
                : 'font-semibold text-secondary-900 dark:text-white'
            }`}>
              {formatPatientName(patient)}
            </span>
            {patient?.profileType && <PatientTypeBadge profileType={patient.profileType} />}
          </div>
          <span className={`text-xs flex-shrink-0 ${
            isSelected
              ? 'text-primary-600 dark:text-primary-400 font-medium'
              : 'text-neutral-400 dark:text-neutral-500'
          }`}>
            {/* Pending: creation time; Active: last message time; Archive: close time */}
            {ticket.status === 'Open'
              ? formatRelativeTime(ticket.lastMessageAt || ticket.archived_at)
              : ['Closed', 'Expired'].includes(effectiveStatus)
                ? formatRelativeTime(ticket.session_end || ticket.archived_at || ticket.lastMessageAt || ticket.session_start)
                : formatRelativeTime(ticket.lastMessageAt || ticket.session_start)}
          </span>
        </div>

        {/* Last message + Status row */}
        <div className="flex items-center justify-between gap-1.5">
          <p className={`text-xs overflow-hidden text-ellipsis whitespace-nowrap m-0 flex-1 ${
            hasUnread && !isSelected
              ? 'font-semibold text-secondary-800 dark:text-neutral-200'
              : 'text-neutral-400 dark:text-neutral-500'
          }`}>
            {isLocked ? handlerLabel : getLastMessagePreview()}
          </p>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            {isLocked && <Lock className="h-3 w-3 text-neutral-500 dark:text-neutral-400" aria-label="Restricted chat" />}
            {!isLocked && hasUnread && !isSelected && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold bg-primary-500 text-secondary-900">
                {ticket.unreadCount > 99 ? '99+' : ticket.unreadCount}
              </span>
            )}
            {!isLocked && needsReply && !hasUnread && !isSelected && !['Closed', 'Expired'].includes(effectiveStatus) && (
              <span className="text-[12px] text-neutral-400 dark:text-neutral-500 italic">
                respond?
              </span>
            )}
            {ticket.urgent && ['Open', 'Ongoing'].includes(effectiveStatus) && (
              <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
                {!ticket.urgencyRequested || ticket.urgencyAcknowledgedAt ? 'Urgent' : ticket.urgencyRemindedAt ? 'Urgent review overdue' : 'Urgent action needed'}
              </span>
            )}
            {!hideStatus && <TicketStatusBadge status={effectiveStatus} />}
          </div>
        </div>
        {!isLocked && ticket.medicalId && (
          <span className="truncate text-[11px] text-neutral-600 dark:text-neutral-400" title={handlerLabel}>{handlerLabel}</span>
        )}
      </div>
    </button>
  );
};

export default PatientListItem;
