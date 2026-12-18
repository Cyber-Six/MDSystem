import React, { useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight, Megaphone } from 'lucide-react';
import { fetchActiveAnnouncements } from '../announcement-service';
import AnnouncementModal from './announcement-modal';
import AuthenticatedAnnouncementImage from './authenticated-announcement-image';
import { formatAnnouncementDate, getAnnouncementTimeZone } from '../timezoneUtils';

// Compact dashboard preview. The detail modal shows the full announcement.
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
      <div className="h-40 w-full animate-pulse rounded-2xl bg-neutral-200 dark:bg-neutral-700 md:h-52" />
    );
  }

  if (error || announcements.length === 0) {
    return (
      <div className="flex dashboard-card h-36 w-full flex-col items-center justify-center gap-2">
        <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl bg-[#e6f3fa] text-[var(--dashboard-accent)] dark:bg-primary-500/15 dark:text-primary-300">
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
  const arrowCls = 'grid h-9 w-9 place-items-center rounded-full text-[var(--dashboard-accent)] hover:bg-[#e6f3fa] dark:hover:bg-neutral-700';
  const fade = `transition-opacity duration-200 ${isTransitioning ? 'opacity-0' : 'opacity-100'}`;

  return (
    <>
      <div
        className="dashboard-card group w-full cursor-pointer select-none overflow-hidden"
        onClick={() => setSelectedAnnouncement(currentAnnouncement)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && setSelectedAnnouncement(currentAnnouncement)}
        aria-label={`View announcement: ${currentAnnouncement.label || 'Announcement'}`}
      >
        <div className="dashboard-card-heading">
          <div className="flex min-w-0 items-center gap-2.5">
            <span aria-hidden="true" className="dashboard-card-icon bg-primary-500 text-white">
              <Megaphone className="h-[18px] w-[18px]" />
            </span>
            <h2>Announcements</h2>
          </div>
          {hasMultiple && (
            <div className="flex shrink-0 items-center">
              <button type="button" onClick={handlePrevious} className={arrowCls} aria-label="Previous announcement">
                <ChevronLeft aria-hidden="true" className="h-5 w-5" />
              </button>
              <button type="button" onClick={handleNext} className={arrowCls} aria-label="Next announcement">
                <ChevronRight aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 px-[13px] py-3 md:gap-[19px] md:px-[18px] md:py-4">
          <div className="w-[33%] max-w-[107px] shrink-0 md:max-w-[172px]">
            <div className="relative aspect-[3/2] overflow-hidden rounded-lg bg-[#eaf3f7] dark:bg-neutral-700">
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
                <div className="absolute inset-0 grid place-items-center text-[var(--dashboard-accent)]">
                  <Megaphone aria-hidden="true" className="h-8 w-8" />
                </div>
              )}
            </div>
            {hasMultiple && (
              <div className="mt-1 flex flex-wrap justify-center">
                {announcements.map((_, index) => (
                  <button
                    key={index}
                    type="button"
                    onClick={(e) => handleDotClick(e, index)}
                    className="grid h-6 w-6 place-items-center rounded-full"
                    aria-label={`Go to announcement ${index + 1}`}
                  >
                    <span className={`h-1.5 rounded-full transition-all ${
                      index === currentIndex ? 'w-5 bg-[var(--dashboard-accent)]' : 'w-1.5 bg-neutral-300 dark:bg-neutral-600'
                    }`} />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className={`flex min-w-0 flex-col items-start gap-1 md:gap-[7px] ${fade}`}>
            <span className="text-[0.6875rem] font-medium text-[var(--dashboard-muted)] md:text-xs">{formattedDate}</span>
            <h3 className="m-0 line-clamp-2 break-words text-[0.9375rem] font-bold leading-tight tracking-[-0.015em] text-[var(--dashboard-title)] md:text-[1.1875rem]">
              {currentAnnouncement.label || 'Announcement'}
            </h3>
            <span className="mt-1 inline-flex min-h-7 items-center rounded-full bg-primary-500 px-4 text-[0.6875rem] font-semibold text-[#132638] transition-colors group-hover:bg-primary-600 md:min-h-8 md:text-xs">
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
