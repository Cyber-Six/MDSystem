import React, { useMemo, useState, useEffect } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Moon, Sun } from 'lucide-react';
import { Spinner, BackButton, NextButton, STEP_CARD, StepNav, StepTitle } from './shared';
import { SESSION } from '../patient-appointment-service';

const MS_PER_DAY = 86400000;
const CALENDAR_CELLS = 42;

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const fmtDate = (y, m, d) =>
  `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

const DateSessionPicker = ({
  scheduler,
  selectedDate,
  selectedSession,
  customDates,
  availability,
  loadingAvailability,
  today,
  maxDate,
  monthAvailability = {},
  onDateChange,
  onSessionSelect,
  onMonthChange,
  onNext,
  onBack,
}) => {
  const now = new Date();
  const todayStr = fmtDate(now.getFullYear(), now.getMonth(), now.getDate());

  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const maxDateObj = new Date(maxDate + 'T00:00:00');
  const maxMonth = maxDateObj.getMonth();
  const maxYear = maxDateObj.getFullYear();
  const spansNextMonth = maxYear > currentYear || maxMonth > currentMonth;

  const [viewYear, setViewYear] = useState(currentYear);
  const [viewMonth, setViewMonth] = useState(currentMonth);

  const canGoPrev = viewYear > currentYear || viewMonth > currentMonth;
  const canGoNext = spansNextMonth && (viewYear < maxYear || viewMonth < maxMonth);

  const handlePrevMonth = () => {
    if (!canGoPrev) return;
    if (viewMonth === 0) { setViewYear(viewYear - 1); setViewMonth(11); }
    else setViewMonth(viewMonth - 1);
  };
  const handleNextMonth = () => {
    if (!canGoNext) return;
    if (viewMonth === 11) { setViewYear(viewYear + 1); setViewMonth(0); }
    else setViewMonth(viewMonth + 1);
  };

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
  const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();

  // Notify parent of month changes for data fetching
  useEffect(() => {
    if (onMonthChange) {
      const startDate = fmtDate(viewYear, viewMonth, 1);
      const endDate = fmtDate(viewYear, viewMonth, daysInMonth);
      onMonthChange(startDate, endDate);
    }
  }, [viewYear, viewMonth, daysInMonth]);

  const schedulingDays = useMemo(() =>
    Math.round((maxDateObj - new Date(today + 'T00:00:00')) / MS_PER_DAY),
    [maxDateObj, today]
  );

  // Build custom date map for quick lookup (handles both string and object formats)
  // Map: dateStr → { type, morningAllowed, afternoonAllowed }
  const customDateMap = useMemo(() => {
    const map = new Map();
    const toLocal = (s) => {
      if (!s) return '';
      if (!s.includes('T') && !s.endsWith('Z')) return s;
      const d = new Date(s);
      if (isNaN(d.getTime())) return s.split('T')[0];
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    (customDates || []).forEach(cd => {
      if (typeof cd === 'string') {
        const key = toLocal(cd);
        if (key) map.set(key, { type: 'Include' });
      } else if (cd?.scheduledDate) {
        const key = toLocal(String(cd.scheduledDate));
        if (key) map.set(key, {
          type: cd.type || 'Include',
          morningAllowed: cd.morningAllowed,
          afternoonAllowed: cd.afternoonAllowed,
        });
      }
    });
    return map;
  }, [customDates]);

  const isScheduleMatch = (dateStr) => {
    if (!scheduler) return false;

    // Check for Exclude custom date first — blocks even regular schedule days
    const customEntry = customDateMap.get(dateStr);
    if (customEntry?.type === 'Exclude') return false;

    const d = new Date(dateStr + 'T00:00:00');
    const dayName = d.toLocaleDateString('en-US', { weekday: 'long' });
    if (scheduler.schedulePerWeek?.includes(dayName)) return true;

    // Include custom date opens the day
    if (customEntry?.type === 'Include') return true;

    return false;
  };

  const isDateAllowed = (dateStr) => {
    if (dateStr < today || dateStr > maxDate) return false;
    return isScheduleMatch(dateStr);
  };

  // Determine day status using real month availability data
  const getDayStatus = (dateStr) => {
    if (!isDateAllowed(dateStr)) return 'unavailable';

    const apiData = monthAvailability[dateStr];
    if (!apiData) return 'available'; // No booking data yet = open

    const totalAllowed = (apiData.morningAllowed || 0) + (apiData.afternoonAllowed || 0);

    // Staff disabled this date (both sessions explicitly set to 0) — treat as unavailable, not full
    if (totalAllowed === 0) return 'unavailable';

    const totalBooked = (apiData.morningRegistered || 0) + (apiData.morningPending || 0) +
                        (apiData.afternoonRegistered || 0) + (apiData.afternoonPending || 0);

    if (totalBooked >= totalAllowed) return 'full';
    if (totalBooked / totalAllowed >= 0.7) return 'partial';
    return 'available';
  };

  const calendarCells = useMemo(() => {
    const cells = [];
    for (let i = firstDayOfWeek - 1; i >= 0; i--)
      cells.push({ day: prevMonthDays - i, isOtherMonth: true });
    for (let d = 1; d <= daysInMonth; d++)
      cells.push({ day: d, isOtherMonth: false, dateStr: fmtDate(viewYear, viewMonth, d) });
    const remaining = CALENDAR_CELLS - cells.length;
    for (let i = 1; i <= remaining; i++)
      cells.push({ day: i, isOtherMonth: true });
    return cells;
  }, [viewYear, viewMonth, daysInMonth, firstDayOfWeek, prevMonthDays]);

  const morningRemaining = availability
    ? availability.morningAllowed - availability.morningRegistered - availability.morningPending
    : 0;
  const afternoonRemaining = availability
    ? availability.afternoonAllowed - availability.afternoonRegistered - availability.afternoonPending
    : 0;

  const handleDayClick = (dateStr) => {
    if (getDayStatus(dateStr) === 'unavailable') return;
    onDateChange(dateStr);
  };

  const cellStyle = {
    available:   'bg-green-50 text-green-800 hover:bg-green-100 dark:bg-green-900/25 dark:text-green-300 dark:hover:bg-green-900/40',
    partial:     'bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-900/25 dark:text-amber-300 dark:hover:bg-amber-900/40',
    full:        'bg-red-50 text-red-400 dark:bg-red-900/20 dark:text-red-400',
    unavailable: 'text-neutral-300 dark:text-neutral-600',
  };

  const dotColor = {
    available: 'bg-green-500',
    partial: 'bg-amber-500',
    full: 'bg-red-500',
  };

  const sessions = [
    { id: SESSION.MORNING, label: 'Morning', time: '7:30 AM — 11:30 AM', remaining: morningRemaining, Icon: Sun, iconBox: 'bg-amber-500' },
    { id: SESSION.AFTERNOON, label: 'Afternoon', time: '1:00 PM — 4:00 PM', remaining: afternoonRemaining, Icon: Moon, iconBox: 'bg-blue-600' },
  ];

  return (
    <section className={STEP_CARD}>
      <StepTitle
        icon={CalendarDays}
        title="Select Date & Session"
        subtitle={`${scheduler.label} — ${scheduler.location}`}
      />
      <p className="m-0 mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-neutral-100 px-3 py-2 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
        <span><span className="font-semibold text-neutral-800 dark:text-neutral-100">Available days:</span> {scheduler.schedulePerWeek?.join(', ')}</span>
        <span aria-hidden="true" className="hidden sm:inline">·</span>
        <span>Bookings up to {schedulingDays} day{schedulingDays !== 1 ? 's' : ''} ahead</span>
      </p>

      {/* Calendar */}
      <div className="mb-5 overflow-hidden rounded-xl border border-solid border-neutral-200 dark:border-neutral-700">
        <div className="flex items-center justify-between bg-neutral-50 px-3 py-2.5 dark:bg-neutral-800/60">
          {spansNextMonth ? (
            <button type="button" aria-label="Previous month" onClick={handlePrevMonth} disabled={!canGoPrev} className="grid h-9 w-9 cursor-pointer place-items-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-30 dark:text-neutral-300 dark:hover:bg-neutral-700">
              <ChevronLeft className="h-5 w-5" />
            </button>
          ) : <span className="h-9 w-9" />}
          <h3 className="m-0 text-base font-bold text-neutral-800 dark:text-neutral-100">
            {MONTH_NAMES[viewMonth]} {viewYear}
          </h3>
          {spansNextMonth ? (
            <button type="button" aria-label="Next month" onClick={handleNextMonth} disabled={!canGoNext} className="grid h-9 w-9 cursor-pointer place-items-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-30 dark:text-neutral-300 dark:hover:bg-neutral-700">
              <ChevronRight className="h-5 w-5" />
            </button>
          ) : <span className="h-9 w-9" />}
        </div>
        <div className="grid grid-cols-7 border-y border-solid border-neutral-200 dark:border-neutral-700">
          {DAY_LABELS.map((label) => (
            <div key={label} className="py-2 text-center text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">{label}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1 p-1 sm:gap-1.5 sm:p-2">
          {calendarCells.map((cell, idx) => {
            if (cell.isOtherMonth) {
              return (
                <div key={`buf-${idx}`} className="flex min-h-[44px] items-center justify-center sm:min-h-[60px]">
                  <span className="text-xs text-neutral-300 dark:text-neutral-700">{cell.day}</span>
                </div>
              );
            }
            const status = getDayStatus(cell.dateStr);
            const isSelected = cell.dateStr === selectedDate;
            const isToday = cell.dateStr === todayStr;
            const isClickable = status === 'available' || status === 'partial';
            return (
              <div
                key={cell.dateStr}
                role={isClickable ? 'button' : undefined}
                tabIndex={isClickable ? 0 : undefined}
                aria-pressed={isClickable ? isSelected : undefined}
                aria-label={isClickable ? `${MONTH_NAMES[viewMonth]} ${cell.day}, ${status === 'partial' ? 'filling up' : 'open'}` : undefined}
                onClick={() => isClickable && handleDayClick(cell.dateStr)}
                onKeyDown={(e) => { if (isClickable && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); handleDayClick(cell.dateStr); } }}
                className={`relative flex min-h-[44px] flex-col items-center justify-center rounded-lg transition-colors sm:min-h-[60px]
                  ${status === 'full' ? 'cursor-not-allowed' : isClickable ? 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500' : ''}
                  ${isSelected ? 'bg-primary-500 text-white shadow-sm' : cellStyle[status] || cellStyle.unavailable}`}
              >
                <span className={`text-sm font-semibold ${isToday && !isSelected ? 'underline decoration-primary-500 decoration-2 underline-offset-4' : ''}`}>
                  {cell.day}
                </span>
                {!isSelected && status === 'available' && (
                  <span className="mt-0.5 hidden text-[9px] font-medium leading-tight text-green-700 dark:text-green-400 sm:block">Open</span>
                )}
                {!isSelected && status === 'partial' && (
                  <span className="mt-0.5 hidden text-[9px] font-medium leading-tight text-amber-700 dark:text-amber-400 sm:block">Filling up</span>
                )}
                {status === 'full' && (
                  <span className="mt-0.5 hidden text-[9px] font-semibold leading-tight text-red-500 dark:text-red-400 sm:block">Full</span>
                )}
                {isSelected && <span className="mt-0.5 hidden text-[9px] font-semibold leading-tight sm:block">Selected</span>}
                {!isSelected && dotColor[status] && (
                  <span aria-hidden="true" className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${dotColor[status]}`} />
                )}
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 border-t border-solid border-neutral-200 px-3 py-2.5 dark:border-neutral-700">
          {[
            { color: 'bg-green-500', label: 'Available' },
            { color: 'bg-amber-500', label: 'Filling up' },
            { color: 'bg-red-500', label: 'Full' },
            { color: 'bg-primary-500', label: 'Selected' },
            { color: 'bg-neutral-300 dark:bg-neutral-600', label: 'Unavailable' },
          ].map(({ color, label }) => (
            <span key={label} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${color}`} />
              <span className="text-xs text-neutral-600 dark:text-neutral-400">{label}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Loading */}
      {loadingAvailability && (
        <div className="mb-4 flex items-center gap-2 text-neutral-500 dark:text-neutral-400">
          <Spinner className="h-4 w-4" />
          <span className="text-sm">Checking availability...</span>
        </div>
      )}

      {/* Sessions */}
      {availability && selectedDate && isDateAllowed(selectedDate) && getDayStatus(selectedDate) !== 'unavailable' && (
        <div>
          <p className="m-0 mb-2.5 text-sm font-medium text-neutral-700 dark:text-neutral-300">
            Select session for <span className="font-bold text-neutral-800 dark:text-neutral-100">{selectedDate}</span>
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {sessions.map(({ id, label, time, remaining, Icon, iconBox }) => {
              const full = remaining <= 0;
              const selected = selectedSession === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => !full && onSessionSelect(id)}
                  disabled={full}
                  aria-pressed={selected}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border border-solid p-3.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50
                    ${selected
                      ? 'border-primary-400 bg-primary-50 dark:border-primary-500/60 dark:bg-primary-500/10'
                      : 'border-neutral-200 bg-white hover:border-primary-300 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:border-primary-500/50'}`}
                >
                  <span aria-hidden="true" className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white shadow-sm ${iconBox}`}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-bold leading-tight text-neutral-800 dark:text-neutral-100">{label}</span>
                    <span className="block text-xs text-neutral-500 dark:text-neutral-400">{time}</span>
                    <span className={`mt-1 block text-xs font-semibold ${full ? 'text-red-500' : 'text-green-700 dark:text-green-400'}`}>
                      {full ? 'Full' : `${remaining} slot${remaining !== 1 ? 's' : ''} remaining`}
                    </span>
                  </span>
                  <span aria-hidden="true" className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 border-solid ${selected ? 'border-primary-500 bg-primary-500' : 'border-neutral-300 dark:border-neutral-600'}`}>
                    {selected && <span className="h-2 w-2 rounded-full bg-white" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <StepNav>
        <BackButton onClick={onBack} />
        <NextButton disabled={!selectedDate || !selectedSession || !isDateAllowed(selectedDate)} onClick={onNext} />
      </StepNav>
    </section>
  );
};

export default DateSessionPicker;
