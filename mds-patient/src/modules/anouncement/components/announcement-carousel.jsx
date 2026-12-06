import React, { useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight, Megaphone } from 'lucide-react';
import { fetchActiveAnnouncements } from '../announcement-service';
import AnnouncementModal from './announcement-modal';
import AuthenticatedAnnouncementImage from './authenticated-announcement-image';
import { formatAnnouncementDate, getAnnouncementTimeZone } from '../timezoneUtils';

/**
 * Announcement Carousel Component - Patient Version (Read-only)
 * Full-width hero image carousel with text overlay — fixed container height,
 * image always fills the frame via object-cover regardless of original dimensions.
 */

const AnnouncementCarousel = () => {
  const [announcements, setAnnouncements] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const clientTimeZone = getAnnouncementTimeZone();

  useEffect(() => {
    const loadAnnouncements = async () => {
      try {
        setIsLoading(true);
        const data = await fetchActiveAnnouncements();
        setAnnouncements(data);
        setError(null);
      } catch (err) {
        setError('Failed to load announcements');
        console.error(err);
      } finally {
        setIsLoading(false);
      }
    };
    loadAnnouncements();
  }, []);

  const goTo = (indexOrFn) => {
    setIsTransitioning(true);
    setTimeout(() => {
      setCurrentIndex(indexOrFn);
      setIsTransitioning(false);
    }, 200);
  };

  useEffect(() => {
    if (announcements.length < 2) return;
    const timer = setInterval(() => {
      goTo((prev) => (prev + 1) % announcements.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [announcements.length]);

  const handlePrevious = (e) => {
    e.stopPropagation();
    goTo((prev) => (prev === 0 ? announcements.length - 1 : prev - 1));
  };

  const handleNext = (e) => {
    e.stopPropagation();
    goTo((prev) => (prev + 1) % announcements.length);
  };

  const handleDotClick = (e, index) => {
    e.stopPropagation();
    goTo(index);
  };

  if (isLoading) {
    return (
      <div className="h-80 w-full animate-pulse rounded-2xl bg-neutral-200 dark:bg-neutral-800 sm:h-96" />
    );
  }

  if (error || announcements.length === 0) {
    return (
      <div className="flex h-36 w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-neutral-200 dark:border-neutral-700">
        <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl bg-primary-100 text-primary-700 dark:bg-primary-500/15 dark:text-primary-300">
          <Megaphone className="h-5 w-5" />
        </span>
        <p className="m-0 text-xs text-neutral-500 dark:text-neutral-400">{error || 'No announcements at this time'}</p>
      </div>
    );
  }

  const currentAnnouncement = announcements[currentIndex];
  const hasMultiple = announcements.length > 1;
  const formattedDate = formatAnnouncementDate(currentAnnouncement.created_at, clientTimeZone, {
    month: 'short', day: 'numeric', year: 'numeric',
  }) || 'Unknown date';
  const arrowCls = 'absolute top-1/2 z-10 grid h-9 w-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border-0 bg-white/90 p-0 text-neutral-800 shadow-md transition-opacity duration-200 hover:bg-white focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0';
  const fade = `transition-opacity duration-200 ${isTransitioning ? 'opacity-0' : 'opacity-100'}`;

  return (
    <>
      <div
        className="group w-full cursor-pointer select-none overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900"
        onClick={() => setSelectedAnnouncement(currentAnnouncement)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && setSelectedAnnouncement(currentAnnouncement)}
        aria-label={`View announcement: ${currentAnnouncement.label || 'Announcement'}`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-0 border-b border-solid border-neutral-200 px-4 py-3 dark:border-neutral-700">
          <div className="flex min-w-0 items-center gap-2.5">
            <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary-500 text-white shadow-sm">
              <Megaphone className="h-[18px] w-[18px]" />
            </span>
            <h2 className="m-0 text-base font-bold leading-tight text-neutral-800 dark:text-neutral-100">Announcements</h2>
          </div>
          <span className="shrink-0 rounded-full bg-neutral-100 px-2.5 py-1 text-[11px] font-semibold text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
            {formattedDate}
          </span>
        </div>

        {/* Image — shown whole, so posters are never cropped */}
        <div className="relative h-52 bg-neutral-100 dark:bg-neutral-800 sm:h-64 lg:h-72">
          <div className={`absolute inset-0 ${fade}`}>
            {announcements.map((announcement, index) => announcement.pubmat && (
              <AuthenticatedAnnouncementImage
                key={announcement.id}
                path={`/media/record/announcement/${announcement.pubmat}`}
                alt={announcement.label || 'Announcement image'}
                className="h-full w-full object-contain"
                hidden={index !== currentIndex}
              />
            ))}
          </div>
          {!currentAnnouncement.pubmat && (
            <div className="absolute inset-0 grid place-items-center bg-primary-100 text-primary-600 dark:bg-primary-500/10">
              <Megaphone aria-hidden="true" className="h-12 w-12" />
            </div>
          )}

          {/* Touch screens: always visible. Mouse: shown on hover or keyboard focus. */}
          {hasMultiple && (
            <>
              <button type="button" onClick={handlePrevious} className={`${arrowCls} left-2`} aria-label="Previous announcement">
                <ChevronLeft aria-hidden="true" className="h-5 w-5" />
              </button>
              <button type="button" onClick={handleNext} className={`${arrowCls} right-2`} aria-label="Next announcement">
                <ChevronRight aria-hidden="true" className="h-5 w-5" />
              </button>
            </>
          )}

          {/* Dots sit on the picture; the dark pill keeps them visible on any image */}
          {hasMultiple && (
            <div className="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1.5">
              {announcements.map((_, index) => (
                <button
                  key={index}
                  type="button"
                  onClick={(e) => handleDotClick(e, index)}
                  className={`h-1.5 cursor-pointer rounded-full border-0 p-0 transition-all duration-300 ${
                    index === currentIndex ? 'w-5 bg-primary-500' : 'w-1.5 bg-white/70 hover:bg-white'
                  }`}
                  aria-label={`Go to announcement ${index + 1}`}
                />
              ))}
            </div>
          )}
        </div>

        {/* Text sits below the image so it is always readable */}
        <div className="border-0 border-t border-solid border-neutral-200 px-4 py-2.5 dark:border-neutral-700">
          <div className="flex items-center justify-between gap-3">
            <div className={`min-w-0 flex-1 ${fade}`}>
              <h3 className="m-0 line-clamp-1 text-base font-bold leading-tight text-neutral-800 dark:text-neutral-100">
                {currentAnnouncement.label || 'Announcement'}
              </h3>
            </div>
            <span className="inline-flex min-h-[28px] shrink-0 items-center rounded-full bg-primary-500 px-3 text-[11px] font-semibold text-white transition-colors group-hover:bg-primary-600">
              Read more
            </span>
          </div>
        </div>
      </div>

      {/* Announcement Detail Modal */}
      {selectedAnnouncement && (
        <AnnouncementModal
          announcement={selectedAnnouncement}
          onClose={() => setSelectedAnnouncement(null)}
        />
      )}
    </>
  );
};

export default AnnouncementCarousel;
