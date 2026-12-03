import React from 'react';
import { Megaphone, X } from 'lucide-react';
import AuthenticatedAnnouncementImage from './authenticated-announcement-image';
import { formatAnnouncementDate, getAnnouncementTimeZone } from '../timezoneUtils';

/**
 * Announcement Modal Component - Patient Version (Read-only)
 * Displays full announcement details
 */
const AnnouncementModal = ({ announcement, onClose }) => {
  if (!announcement) return null;
  const clientTimeZone = getAnnouncementTimeZone();

  const handleBackdropClick = (e) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  // Format date
  const formattedDate = formatAnnouncementDate(announcement.created_at, clientTimeZone) || 'Unknown date';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0,0,0,0.65)' }}
      onClick={handleBackdropClick}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="announcement-modal-title"
        className="flex max-h-[85dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl dark:bg-neutral-900"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center gap-3 border-0 border-b border-solid border-neutral-200 px-4 py-3 dark:border-neutral-700 sm:px-5">
          <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary-500 text-white shadow-sm">
            <Megaphone className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="announcement-modal-title" className="m-0 break-words text-base font-bold leading-tight text-neutral-800 dark:text-neutral-100 sm:text-lg">
              {announcement.label || 'Announcement'}
            </h2>
            <p className="m-0 mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              Posted on {formattedDate}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-neutral-100 p-0 text-neutral-600 transition-colors hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
            aria-label="Close modal"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        {/* Content: only this part scrolls */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Pubmat Image */}
          {announcement.pubmat && (
            <div className="mb-4 overflow-hidden rounded-xl bg-neutral-100 dark:bg-neutral-800">
              <AuthenticatedAnnouncementImage
                path={`/media/record/announcement/${announcement.pubmat}`}
                alt={announcement.label || 'Announcement image'}
                className="block max-h-[50dvh] w-full object-contain"
              />
            </div>
          )}

          {announcement.description ? (
            <p className="m-0 whitespace-pre-wrap break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
              {announcement.description}
            </p>
          ) : (
            <p className="m-0 text-sm italic text-neutral-500 dark:text-neutral-400">
              No description available
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default AnnouncementModal;
