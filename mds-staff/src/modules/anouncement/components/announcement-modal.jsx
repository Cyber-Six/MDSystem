import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import AuthenticatedAnnouncementImage from './authenticated-announcement-image';
import { formatAnnouncementDate, formatAnnouncementDateTime, getAnnouncementTimeZone } from '../timezoneUtils';

const locationLabels = { Manila: 'Manila', QuezonCity: 'Quezon City' };

/**
 * Announcement Modal Component
 * Compact read-only view of one announcement: image first, then the text.
 * Same shell as the other staff modals (max-w-lg, small header, rounded-xl).
 */
const AnnouncementModal = ({ announcement, onClose }) => {
  const isOpen = Boolean(announcement);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!announcement) return null;
  const clientTimeZone = getAnnouncementTimeZone();
  const formattedDate = formatAnnouncementDate(announcement.created_at, clientTimeZone) || 'Unknown date';
  const viewableUntil = announcement.viewableUntil
    ? formatAnnouncementDateTime(announcement.viewableUntil, clientTimeZone)
    : null;
  const locationLabel = locationLabels[announcement.location] ?? 'All branches';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="announcement-view-title"
        className="relative flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-700 dark:bg-neutral-800"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-neutral-200 px-4 py-2.5 dark:border-neutral-700">
          <div className="min-w-0">
            <h2 id="announcement-view-title" className="m-0 break-words text-sm font-semibold text-secondary-800 dark:text-white">
              {announcement.label || 'Announcement'}
            </h2>
            <p className="m-0 mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-secondary-500 dark:text-neutral-400">
              <span>Posted {formattedDate}</span>
              <span aria-hidden="true">·</span>
              <span>{locationLabel}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md text-secondary-500 transition-colors hover:bg-neutral-100 hover:text-secondary-800 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-white"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        {/* Content: image first, text below */}
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {announcement.pubmat && (
            <div className="flex justify-center overflow-hidden rounded-md bg-neutral-100 dark:bg-neutral-900/40 [&:not(:has(img))]:hidden">
              <AuthenticatedAnnouncementImage
                path={`/media/record/announcement/${announcement.pubmat}`}
                alt={announcement.label || 'Announcement image'}
                className="max-h-[50vh] w-auto max-w-full object-contain"
              />
            </div>
          )}

          {announcement.description ? (
            <p className="m-0 whitespace-pre-wrap break-words text-sm leading-relaxed text-secondary-700 dark:text-neutral-300">
              {announcement.description}
            </p>
          ) : (
            <p className="m-0 text-sm italic text-secondary-500 dark:text-neutral-400">No description available.</p>
          )}

          {viewableUntil && (
            <p className="m-0 border-t border-neutral-100 pt-2 text-xs text-secondary-500 dark:border-neutral-700 dark:text-neutral-400">
              Visible until {viewableUntil}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default AnnouncementModal;
