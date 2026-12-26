import ActionGate from '../../../context/action-gate';
import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { Sun, Clock, X, ChevronLeft, ChevronRight, Minus, Plus, AlertTriangle } from 'lucide-react';

/**
 * Availability Calendar Component
 * Month-view calendar grid showing slot utilization for each day
 * Color-coded: Green (open) / Amber (>70% booked) / Red (full/suspended) / Blue (event override)
 * SRS §3.4.2
 */
// Module-level so it is the same array every render. Created inside the component it made
// `daySlots` recompute every render, which re-ran the popover reposition effect in a loop
// ("Maximum update depth exceeded").
const DAY_INDEX_TO_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const EMPTY_AVAILABILITY = {};

const AvailabilityCalendar = ({
  canEdit = false,
  busy = false,
  selectedDate,
  onSelectDate,
  events,
  slotDefaults,
  activeScheduler,
  editForm,
  customDates = [],
  monthAvailability = EMPTY_AVAILABILITY,
  onMonthChange,
  onSaveDateSlots,
  onAddCustomDate,
  onRemoveCustomDate,
  onEditSessionLimit,
}) => {
  const [saving, setSaving] = useState(false);
  const [inlineEditor, setInlineEditor] = useState(null);
  const [editorDraft, setEditorDraft] = useState({ morningAllowed: 0, afternoonAllowed: 0 });
  const [dropdownPos, setDropdownPos] = useState({ top: 0, left: 0 });
  const popupRef = useRef(null);
  const clickTimer = useRef(null);
  const cellRefs = useRef({});
  const morningInputRef = useRef(null);
  const afternoonInputRef = useRef(null);
  const [currentMonth, setCurrentMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth()); // Current month
  });

  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDay = new Date(year, month, 1).getDay(); // 0=Sun
  const prevMonthDays = new Date(year, month, 0).getDate();

  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // Map day of week index to day name for schedulePerWeek lookup
  const dayIndexToName = DAY_INDEX_TO_NAME;

  const navigateMonth = (delta) => {
    clearTimeout(clickTimer.current);
    const newMonth = new Date(year, month + delta);
    setCurrentMonth(newMonth);
  };

  const goToToday = () => {
    clearTimeout(clickTimer.current);
    const now = new Date();
    setCurrentMonth(new Date(now.getFullYear(), now.getMonth()));
  };

  // Today's date string for highlighting
  const todayStr = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }, []);

  const isCurrentMonth = useMemo(() => {
    const now = new Date();
    return year === now.getFullYear() && month === now.getMonth();
  }, [year, month]);

  // Notify parent of month changes for data fetching
  useEffect(() => {
    if (onMonthChange) {
      const startDate = `${year}-${String(month + 1).padStart(2, '0')}-01`;
      const endDate = `${year}-${String(month + 1).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
      onMonthChange(startDate, endDate);
    }
  }, [year, month, daysInMonth, onMonthChange]);

  // Use editForm.schedulePerWeek for immediate reflection of changes, fallback to activeScheduler
  const currentSchedulePerWeek = useMemo(() => editForm?.schedulePerWeek || activeScheduler?.schedulePerWeek || [],
    [editForm?.schedulePerWeek, activeScheduler?.schedulePerWeek]);

  // Normalize an API date value to local "YYYY-MM-DD" (handles UTC ISO timestamps from pg)
  const toLocalDateKey = (val) => {
    if (!val) return '';
    const s = String(val);
    if (!s.includes('T') && !s.endsWith('Z')) return s; // pure date string
    const d = new Date(s);
    if (isNaN(d.getTime())) return s.split('T')[0];
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  // Create a map of custom dates for quick lookup (date -> custom date info)
  const customDateMap = useMemo(() => {
    const map = {};
    customDates.forEach(cd => {
      const dateStr = toLocalDateKey(cd.scheduledDate);
      if (dateStr) map[dateStr] = cd;
    });
    return map;
  }, [customDates]);

  const customDateSet = useMemo(() => new Set(Object.keys(customDateMap)), [customDateMap]);

  // Build slot data per day using real availability from API.
  const daySlots = useMemo(() => {
    const checkDayAvailable = (dayOfWeek, dateStr) => {
      const dayName = dayIndexToName[dayOfWeek];
      const customDate = customDateMap[dateStr];

      // Exclude custom dates block the day (even if in weekly schedule)
      if (customDate?.type === 'Exclude') return false;

      // Weekly schedule match
      if (currentSchedulePerWeek.includes(dayName)) return true;

      // Include custom dates explicitly open
      if (customDate?.type === 'Include') return true;

      // Legacy: custom dates without a type default to Include
      if (customDate && !customDate.type) return true;

      return false;
    };

    const checkIsCustomDate = (dayOfWeek, dateStr) => {
      // Any date in SlotCustomDate table = custom (regardless of whether the day is also in schedule)
      if (customDateSet.has(dateStr)) return true;
      // Any date whose ScheduleDateEntity slot counts differ from the scheduler defaults = modified
      const apiData = monthAvailability[dateStr];
      if (apiData) {
        const defaultMorning = slotDefaults?.morning ?? 0;
        const defaultAfternoon = slotDefaults?.afternoon ?? 0;
        if (apiData.morningAllowed !== defaultMorning || apiData.afternoonAllowed !== defaultAfternoon) {
          return true;
        }
      }
      return false;
    };

    const checkIsExcluded = (dateStr) => {
      const customDate = customDateMap[dateStr];
      return customDate?.type === 'Exclude';
    };

    const data = {};
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dayOfWeek = new Date(year, month, d).getDay();

      const isAvailable = checkDayAvailable(dayOfWeek, dateStr);
      const isExcluded = checkIsExcluded(dateStr);
      const customEntry = customDateMap[dateStr];

      const isCustom = checkIsCustomDate(dayOfWeek, dateStr);
      const dayEvent = events.find((e) => dateStr >= e.startDate && dateStr <= e.endDate);

      const apiData = monthAvailability[dateStr];

      // Priority: API data (has real DB values) > custom date entry > scheduler defaults.
      const fallbackMorning = slotDefaults?.morning ?? 0;
      const fallbackAfternoon = slotDefaults?.afternoon ?? 0;
      const morningAllowed = apiData?.morningAllowed ?? customEntry?.morningAllowed ?? (isAvailable ? fallbackMorning : 0);
      const afternoonAllowed = apiData?.afternoonAllowed ?? customEntry?.afternoonAllowed ?? (isAvailable ? fallbackAfternoon : 0);
      const morningRegistered = apiData?.morningRegistered ?? 0;
      const morningPending = apiData?.morningPending ?? 0;
      const afternoonRegistered = apiData?.afternoonRegistered ?? 0;
      const afternoonPending = apiData?.afternoonPending ?? 0;

      data[dateStr] = {
        isRecurringDay: currentSchedulePerWeek.includes(dayIndexToName[dayOfWeek]),
        isUnscheduled: !isAvailable && !customDateSet.has(dateStr),
        isExcluded,
        isSuspended: dayEvent?.effect === 'Suspend',
        morningAllowed,
        afternoonAllowed,
        morningBooked: morningRegistered + morningPending,
        afternoonBooked: afternoonRegistered + afternoonPending,
        morningRegistered,
        morningPending,
        afternoonRegistered,
        afternoonPending,
        event: dayEvent || null,
        isCustomDate: isCustom,
        // Distinguish between a SlotCustomDate entry vs a modified-slot scheduled day.
        isSlotCustomDate: customDateSet.has(dateStr),
      };
    }
    return data;
  }, [year, month, daysInMonth, events, currentSchedulePerWeek, customDateSet, customDateMap, dayIndexToName, monthAvailability, slotDefaults]);

  const formatDateLabel = useCallback((dateStr) => {
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }, []);

  const getSubtitle = useCallback((info) => {
    if (!info) return 'Not scheduled';
    if (info.isUnscheduled) return 'Not scheduled';
    if (info.isExcluded) return 'Disabled custom date';
    if (info.isSlotCustomDate) return 'Custom date';
    return 'Regular slot';
  }, []);

  const getDayUtilization = (info) => {
    if (!info) return { capacity: 0, booked: 0, ratio: 0 };
    const capacity = Math.max(0, (info.morningAllowed || 0) + (info.afternoonAllowed || 0));
    const booked = Math.max(0, (info.morningBooked || 0) + (info.afternoonBooked || 0));
    const ratio = capacity > 0 ? Math.min(booked / capacity, 1) : 0;
    return { capacity, booked, ratio };
  };

  const getDayStatus = (info) => {
    if (!info || info.isUnscheduled) return 'none';
    if (info.isExcluded) return 'disabled';
    if (info.isSuspended) return 'full';
    if (info.event) return 'event';

    const { capacity, ratio } = getDayUtilization(info);
    if (capacity <= 0) return 'disabled';
    if (info.isSlotCustomDate || info.isCustomDate) return 'custom';
    if (ratio >= 1) return 'full';
    if (ratio >= 0.7) return 'filling';
    return 'open';
  };

  const estimateDropdownHeight = useCallback((info, mode = 'actions') => {
    if (mode === 'slots') {
      return info?.isUnscheduled ? 236 : 214;
    }

    if (info?.isUnscheduled) return 126;
    if (info?.isSlotCustomDate) return 154;
    return 126;
  }, []);

  const updateDropdownPosition = useCallback((dateStr, info, mode = 'actions') => {
    const anchor = cellRefs.current[dateStr];
    if (!anchor) return;

    const rect = anchor.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const menuWidth = mode === 'slots'
      ? Math.min(320, viewportWidth - 24)
      : Math.min(300, viewportWidth - 24);
    const menuHeight = estimateDropdownHeight(info, mode);
    const gap = 8;
    const edgePadding = 12;

    let left = rect.left + (rect.width / 2) - (menuWidth / 2);
    left = Math.max(edgePadding, Math.min(left, viewportWidth - menuWidth - edgePadding));

    const showAbove = rect.bottom + gap + menuHeight > viewportHeight - edgePadding;
    let top = showAbove ? rect.top - menuHeight - gap : rect.bottom + gap;
    top = Math.max(edgePadding, Math.min(top, viewportHeight - menuHeight - edgePadding));

    setDropdownPos((prev) => (prev.top === top && prev.left === left ? prev : { top, left }));
  }, [estimateDropdownHeight]);

  const closeInlineEditor = useCallback(() => {
    setInlineEditor(null);
    onSelectDate?.(null, false);
  }, [onSelectDate]);

  useEffect(() => () => clearTimeout(clickTimer.current), []);

  // Close popup when clicking outside.
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (popupRef.current && popupRef.current.contains(e.target)) return;
      closeInlineEditor();
    };

    if (inlineEditor) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }

    return undefined;
  }, [inlineEditor, closeInlineEditor]);

  // Reposition on viewport changes.
  useEffect(() => {
    if (!inlineEditor) return undefined;

    const info = daySlots[inlineEditor.dateStr];
    const syncPos = () => {
      updateDropdownPosition(inlineEditor.dateStr, info, inlineEditor.mode || 'actions');
    };

    syncPos();
    window.addEventListener('resize', syncPos);
    window.addEventListener('scroll', syncPos, true);
    return () => {
      window.removeEventListener('resize', syncPos);
      window.removeEventListener('scroll', syncPos, true);
    };
  }, [inlineEditor, daySlots, updateDropdownPosition]);

  // Auto-focus target slot when opening from a badge click.
  useEffect(() => {
    if (!inlineEditor || inlineEditor.mode !== 'slots') return;
    const focusSlot = inlineEditor.focusSlot;
    const targetRef = focusSlot === 'afternoon' ? afternoonInputRef : morningInputRef;
    const timer = setTimeout(() => {
      targetRef.current?.focus();
      targetRef.current?.select();
    }, 10);
    return () => clearTimeout(timer);
  }, [inlineEditor]);

  // Build calendar grid
  const calendarCells = [];

  // Previous month buffer
  for (let i = firstDay - 1; i >= 0; i--) {
    calendarCells.push({ day: prevMonthDays - i, isOtherMonth: true });
  }

  // Current month
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    calendarCells.push({ day: d, isOtherMonth: false, dateStr });
  }

  // Next month buffer
  const remaining = 42 - calendarCells.length;
  for (let i = 1; i <= remaining; i++) {
    calendarCells.push({ day: i, isOtherMonth: true });
  }

  const openActionMenu = (dateStr) => {
    const info = daySlots[dateStr];
    if (!info) return;
    if (dateStr < todayStr) return;

    setInlineEditor({ dateStr, mode: 'actions', focusSlot: null });
    onSelectDate?.(dateStr, true);
    updateDropdownPosition(dateStr, info, 'actions');
  };

  const openSlotEditor = (dateStr, focusSlot = null) => {
    const info = daySlots[dateStr];
    if (!info) return;
    if (dateStr < todayStr) return;

    setEditorDraft({
      morningAllowed: info.morningAllowed ?? 0,
      afternoonAllowed: info.afternoonAllowed ?? 0,
    });
    setInlineEditor({ dateStr, mode: 'slots', focusSlot });
    onSelectDate?.(dateStr, true);
    updateDropdownPosition(dateStr, info, 'slots');
  };

  const handleDateClick = (event, date, session) => {
    event.stopPropagation();
    if (!canEdit || busy || saving || date < todayStr) return;
    clearTimeout(clickTimer.current);
    const openEditor = () => session ? openSlotEditor(date, session) : openActionMenu(date);
    if (event.detail === 0) openEditor();
    else if (event.detail === 1) clickTimer.current = setTimeout(openEditor, 300);
  };

  const handleDateDoubleClick = async (event, date, info) => {
    clearTimeout(clickTimer.current);
    if (!canEdit || busy || saving || date < todayStr) return;
    event.preventDefault();
    closeInlineEditor();
    if (info.isExcluded) {
      await onRemoveCustomDate(date, true);
    } else if (!info.isRecurringDay && !info.isUnscheduled && !info.isExcluded) {
      await onRemoveCustomDate(date);
    } else if (info.isRecurringDay && !info.isSlotCustomDate
      && info.morningAllowed === 0 && info.afternoonAllowed === 0
      && (slotDefaults.morning > 0 || slotDefaults.afternoon > 0)) {
      await onSaveDateSlots(date, slotDefaults.morning, slotDefaults.afternoon);
    } else if (info.isRecurringDay) {
      await onAddCustomDate(date, info.morningAllowed, info.afternoonAllowed, 'Exclude');
    } else {
      await onAddCustomDate(date, slotDefaults.morning, slotDefaults.afternoon, 'Include');
    }
  };

  const updateDraftValue = (field, value) => {
    if (value === '') {
      setEditorDraft((prev) => ({ ...prev, [field]: '' }));
      return;
    }
    const parsed = Number.parseInt(value, 10);
    if (Number.isNaN(parsed) || parsed < 0) return;
    setEditorDraft((prev) => ({ ...prev, [field]: parsed }));
  };

  const stepDraftValue = (field, delta) => {
    setEditorDraft((prev) => {
      const current = Number.parseInt(prev[field], 10);
      const safeCurrent = Number.isNaN(current) ? 0 : current;
      return {
        ...prev,
        [field]: Math.max(0, safeCurrent + delta),
      };
    });
  };

  const normalizedDraft = {
    morningAllowed: editorDraft.morningAllowed === '' || editorDraft.morningAllowed == null ? 0 : Number(editorDraft.morningAllowed),
    afternoonAllowed: editorDraft.afternoonAllowed === '' || editorDraft.afternoonAllowed == null ? 0 : Number(editorDraft.afternoonAllowed),
  };

  const persistDateSlots = async (targetDate, morningAllowed, afternoonAllowed) => {
    const original = daySlots[targetDate] || {};

    if (onSaveDateSlots) {
      await onSaveDateSlots(targetDate, morningAllowed, afternoonAllowed);
      return;
    }

    if (!onEditSessionLimit) return;

    if ((original.morningAllowed ?? 0) !== morningAllowed) {
      await onEditSessionLimit(targetDate, 'morning', morningAllowed);
    }
    if ((original.afternoonAllowed ?? 0) !== afternoonAllowed) {
      await onEditSessionLimit(targetDate, 'afternoon', afternoonAllowed);
    }
  };

  const handleSaveExistingDate = async () => {
    if (!inlineEditor) return;
    const targetDate = inlineEditor.dateStr;

    setSaving(true);
    try {
      await persistDateSlots(targetDate, normalizedDraft.morningAllowed, normalizedDraft.afternoonAllowed);
      closeInlineEditor();
    } catch (err) {
      console.error('Failed to save date slots:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveNewCustomDate = async () => {
    if (!inlineEditor || !onAddCustomDate) return;
    setSaving(true);
    try {
      await onAddCustomDate(
        inlineEditor.dateStr,
        normalizedDraft.morningAllowed,
        normalizedDraft.afternoonAllowed,
      );
      closeInlineEditor();
    } catch (err) {
      console.error('Failed to add custom date slots:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDisableCurrentDate = async () => {
    if (!inlineEditor) return;
    setSaving(true);
    try {
      const info = daySlots[inlineEditor.dateStr];
      await onAddCustomDate(inlineEditor.dateStr, info.morningAllowed, info.afternoonAllowed, 'Exclude');
      closeInlineEditor();
    } catch (err) {
      console.error('Failed to disable date:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleReEnableRegularDate = async () => {
    if (!inlineEditor) return;
    setSaving(true);
    try {
      const morningDefault = slotDefaults?.morning ?? 0;
      const afternoonDefault = slotDefaults?.afternoon ?? 0;
      await persistDateSlots(inlineEditor.dateStr, morningDefault, afternoonDefault);
      closeInlineEditor();
    } catch (err) {
      console.error('Failed to re-enable date:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCustomDate = async () => {
    if (!inlineEditor || !onRemoveCustomDate) return;
    setSaving(true);
    try {
      await onRemoveCustomDate(inlineEditor.dateStr, daySlots[inlineEditor.dateStr]?.isExcluded);
      closeInlineEditor();
    } catch (err) {
      console.error('Failed to delete custom date:', err);
    } finally {
      setSaving(false);
    }
  };

  const renderSlotEditor = () => {
    const sessions = [
      {
        key: 'morningAllowed', label: 'Morning', icon: <Sun aria-hidden="true" className="h-3 w-3" />, ref: morningInputRef,
        card: 'border-amber-300 bg-amber-50/80 dark:border-amber-700 dark:bg-amber-900/30', title: 'text-amber-700 dark:text-amber-300', input: 'border-amber-300 dark:border-amber-700',
      },
      {
        key: 'afternoonAllowed', label: 'Afternoon', icon: <Clock aria-hidden="true" className="h-3 w-3" />, ref: afternoonInputRef,
        card: 'border-sky-300 bg-sky-50/80 dark:border-sky-700 dark:bg-sky-900/30', title: 'text-sky-700 dark:text-sky-300', input: 'border-sky-300 dark:border-sky-700',
      },
    ];
    const stepperButtonClass = 'grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md border border-neutral-200 bg-neutral-50 text-secondary-600 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-600';

    return (
      <div className="grid grid-cols-2 gap-2">
        {sessions.map(({ key, label, icon, ref, card, title, input }) => (
          <div key={key} className={`min-w-0 rounded-md border p-1.5 ${card}`}>
            <p className={`m-0 mb-1 flex items-center gap-1 text-xs font-semibold ${title}`}>
              {icon}
              {label}
            </p>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => stepDraftValue(key, -1)} aria-label={`Fewer ${label.toLowerCase()} slots`} className={stepperButtonClass}>
                <Minus className="h-3.5 w-3.5" />
              </button>
              <input
                ref={ref}
                type="text"
                inputMode="numeric"
                aria-label={`${label} slots`}
                value={editorDraft[key]}
                onChange={(e) => updateDraftValue(key, e.target.value)}
                onBlur={() => {
                  if (editorDraft[key] === '' || editorDraft[key] == null) {
                    setEditorDraft((prev) => ({ ...prev, [key]: 0 }));
                  }
                }}
                className={`h-7 w-full min-w-0 rounded-md border bg-white/90 px-1.5 text-center text-sm font-semibold tabular-nums text-secondary-800 outline-none focus:border-primary-500 focus:ring-1 focus:ring-primary-500 dark:bg-neutral-800 dark:text-white ${input}`}
              />
              <button type="button" onClick={() => stepDraftValue(key, 1)} aria-label={`More ${label.toLowerCase()} slots`} className={stepperButtonClass}>
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    );
  };

  // Shared button styles for the day popover
  const popoverPrimaryClass = 'w-full cursor-pointer rounded-md bg-primary-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-primary-600 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50';
  const popoverSecondaryClass = 'w-full cursor-pointer rounded-md border border-neutral-200 px-3 py-1.5 text-xs font-medium text-secondary-700 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-300 dark:hover:bg-neutral-700';
  const popoverDeleteClass = 'w-full cursor-pointer rounded-md bg-error-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-error-700 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-error-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50';
  const popoverDangerClass = 'w-full cursor-pointer rounded-md border border-error-300 bg-error-50 px-3 py-1.5 text-xs font-semibold text-error-700 transition-colors hover:bg-error-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-error-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-error-800 dark:bg-error-900/20 dark:text-error-300 dark:hover:bg-error-900/30';

  // Every status keeps its own color (background, day number, dot), as before the redesign.
  const STATUS_STYLES = {
    open: { cell: 'bg-emerald-50/90 dark:bg-emerald-900/25', hover: 'hover:bg-emerald-100 dark:hover:bg-emerald-900/40', dot: 'bg-emerald-400', number: 'text-emerald-600 dark:text-emerald-300', label: 'Open' },
    filling: { cell: 'bg-amber-50/90 dark:bg-amber-900/30', hover: 'hover:bg-amber-100 dark:hover:bg-amber-900/40', dot: 'bg-amber-400', number: 'text-amber-600 dark:text-amber-300', label: 'Filling' },
    full: { cell: 'bg-rose-50/90 dark:bg-rose-900/30', hover: 'hover:bg-rose-100 dark:hover:bg-rose-900/40', dot: 'bg-rose-400', number: 'text-rose-600 dark:text-rose-300', label: 'Full' },
    disabled: { cell: 'bg-orange-50/90 dark:bg-orange-900/25', hover: 'hover:bg-orange-100 dark:hover:bg-orange-900/40', dot: 'bg-orange-400', number: 'text-orange-600 dark:text-orange-300', label: 'Disabled' },
    event: { cell: 'bg-sky-50/90 dark:bg-sky-900/30', hover: 'hover:bg-sky-100 dark:hover:bg-sky-900/40', dot: 'bg-sky-400', number: 'text-sky-600 dark:text-sky-300', label: 'Event' },
    custom: { cell: 'bg-violet-50/90 dark:bg-violet-900/40', hover: 'hover:bg-violet-100 dark:hover:bg-violet-900/50', dot: 'bg-violet-400', number: 'text-violet-600 dark:text-violet-300', label: 'Custom' },
    none: { cell: 'bg-neutral-100/90 dark:bg-neutral-700/50', hover: 'hover:bg-neutral-200 dark:hover:bg-neutral-700/70', dot: '', number: 'text-secondary-700 dark:text-neutral-300', label: '' },
  };

  const LEGEND = [
    { key: 'open', label: 'Open' },
    { key: 'filling', label: 'Filling (>70%)' },
    { key: 'full', label: 'Full' },
    { key: 'disabled', label: 'Disabled' },
    { key: 'custom', label: 'Custom date' },
    { key: 'event', label: 'Event' },
  ];

  return (
    <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800">
      {/* Toolbar: month navigation */}
      <div className="flex items-center gap-2 border-b border-neutral-200 px-3 py-2 dark:border-neutral-700">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => navigateMonth(-1)}
            aria-label="Previous month"
            className="grid h-7 w-7 cursor-pointer place-items-center rounded-md border border-neutral-200 bg-neutral-50 text-secondary-600 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-600"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => navigateMonth(1)}
            aria-label="Next month"
            className="grid h-7 w-7 cursor-pointer place-items-center rounded-md border border-neutral-200 bg-neutral-50 text-secondary-600 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-600"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <h3 className="m-0 text-sm font-semibold text-secondary-800 dark:text-white">
          {monthNames[month]} {year}
        </h3>
        <button
          type="button"
          onClick={goToToday}
          disabled={isCurrentMonth}
          className="ml-auto h-7 cursor-pointer rounded-md border border-neutral-200 bg-neutral-50 px-2.5 text-xs font-medium text-secondary-700 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 disabled:cursor-default disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-600"
        >
          Today
        </button>
      </div>

      {/* Day labels */}
      <div className="grid grid-cols-7 border-b border-neutral-200 dark:border-neutral-700">
        {dayLabels.map((label) => (
          <div key={label} className="py-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-secondary-500 dark:text-neutral-400">
            <span className="sm:hidden">{label.charAt(0)}</span>
            <span className="hidden sm:inline">{label}</span>
          </div>
        ))}
      </div>

      {/* Calendar grid — fixed row height so a whole month fits on screen */}
      <div className="relative grid grid-cols-7">
        {calendarCells.map((cell, idx) => {
          if (cell.isOtherMonth) {
            return (
              <div key={`other-${idx}`} className="min-h-[72px] overflow-hidden border-b border-r border-neutral-100 p-1.5 dark:border-neutral-700/60 md:h-24">
                <span className="text-xs text-secondary-300 dark:text-neutral-600">{cell.day}</span>
              </div>
            );
          }

          const slotInfo = daySlots[cell.dateStr] || {
            isUnscheduled: true,
            morningAllowed: 0,
            afternoonAllowed: 0,
            morningBooked: 0,
            afternoonBooked: 0,
          };

          const isPastDate = cell.dateStr < todayStr;
          const isSelected = cell.dateStr === selectedDate || inlineEditor?.dateStr === cell.dateStr;
          const isToday = cell.dateStr === todayStr;
          const showBadgeCounts = !slotInfo.isUnscheduled && !slotInfo.isExcluded;
          const canOpen = canEdit && !busy && !isPastDate;
          const utilization = getDayUtilization(slotInfo);
          const dayStatus = getDayStatus(slotInfo);
          const status = STATUS_STYLES[dayStatus] || STATUS_STYLES.none;

          const barFillPercent = utilization.booked > 0
            ? Math.max(Math.round(utilization.ratio * 100), 4)
            : 0;
          const barColorClass = utilization.ratio >= 1
            ? 'bg-rose-500'
            : utilization.ratio >= 0.7
              ? 'bg-amber-500'
              : dayStatus === 'disabled'
                ? 'bg-orange-500'
                : dayStatus === 'custom'
                  ? 'bg-violet-500'
                  : dayStatus === 'event'
                    ? 'bg-sky-500'
                    : 'bg-emerald-500';

          // Amber = morning, blue = afternoon (same session colors as before)
          const sessionButtonClass = 'flex w-full cursor-pointer items-center justify-center gap-1 rounded-md border px-1 py-0.5 text-[11px] font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500';
          const morningSessionClass = 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300 dark:hover:bg-amber-900/30';
          const afternoonSessionClass = 'border-sky-300 bg-sky-50 text-sky-700 hover:bg-sky-100 dark:border-sky-700 dark:bg-sky-900/20 dark:text-sky-300 dark:hover:bg-sky-900/30';

          return (
            <div
              key={cell.dateStr}
              ref={(node) => {
                if (node) {
                  cellRefs.current[cell.dateStr] = node;
                } else {
                  delete cellRefs.current[cell.dateStr];
                }
              }}
              onClick={(event) => handleDateClick(event, cell.dateStr)}
              onDoubleClick={(event) => handleDateDoubleClick(event, cell.dateStr, slotInfo)}
              title={status.label || undefined}
              className={`group relative min-h-[72px] select-none overflow-hidden border-b border-r border-neutral-100 px-1.5 pb-2 pt-1.5 transition-colors dark:border-neutral-700/60 md:h-24 ${
                canOpen ? `cursor-pointer ${status.hover}` : 'cursor-not-allowed'
              } ${status.cell} ${isSelected ? 'ring-2 ring-inset ring-primary-500' : ''} ${isPastDate ? 'opacity-50' : ''}`}
            >
              <div className="mb-0.5 flex items-center justify-between gap-1">
                <button
                  type="button"
                  aria-label={`${formatDateLabel(cell.dateStr)}${status.label ? `, ${status.label}` : ''}`}
                  disabled={!canOpen}
                  className={`grid h-6 min-w-6 place-items-center rounded-full border-0 bg-transparent px-1 text-xs font-semibold tabular-nums focus-visible:outline-2 focus-visible:outline-primary-500 ${
                    isToday
                      ? 'bg-primary-500 text-neutral-950'
                      : status.number
                  }`}
                >
                  {cell.day}
                </button>
                {status.dot && (
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${status.dot}`} />
                )}
              </div>

              {showBadgeCounts && (
                <div className="flex flex-col gap-0.5">
                  <button
                    type="button"
                    disabled={!canOpen}
                    onClick={(event) => handleDateClick(event, cell.dateStr, 'morning')}
                    className={`${sessionButtonClass} ${morningSessionClass}`}
                    title="Edit morning slots"
                  >
                    <Sun aria-hidden="true" className="h-3 w-3 shrink-0" />
                    <span>{`${slotInfo.morningBooked}/${slotInfo.morningAllowed}`}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canOpen}
                    onClick={(event) => handleDateClick(event, cell.dateStr, 'afternoon')}
                    className={`${sessionButtonClass} ${afternoonSessionClass}`}
                    title="Edit afternoon slots"
                  >
                    <Clock aria-hidden="true" className="h-3 w-3 shrink-0" />
                    <span>{`${slotInfo.afternoonBooked}/${slotInfo.afternoonAllowed}`}</span>
                  </button>
                </div>
              )}

              {slotInfo.isExcluded && <p className="m-0 text-[11px] font-medium text-orange-700 dark:text-orange-300">Disabled</p>}

              {slotInfo.isSuspended && (
                <p className="m-0 mt-0.5 flex items-center gap-1 truncate text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  Suspended
                </p>
              )}

              {slotInfo?.event && !slotInfo?.isSuspended && (
                <p className="m-0 mt-0.5 truncate text-[10px] font-medium text-sky-700 dark:text-sky-300">
                  {slotInfo.event.name}
                </p>
              )}

              {!slotInfo.isUnscheduled && utilization.capacity > 0 && (
                <div className="absolute bottom-1 left-1.5 right-1.5 h-1 overflow-hidden rounded-full bg-neutral-200/80 dark:bg-neutral-700">
                  <div
                    className={`h-full rounded-full transition-all ${barColorClass}`}
                    style={{ width: `${barFillPercent}%` }}
                  />
                </div>
              )}
            </div>
          );
        })}

        {canEdit && inlineEditor && (
          <div
            ref={popupRef}
            role="dialog"
            aria-label="Edit date"
            className={`fixed z-50 max-w-[calc(100vw-24px)] rounded-lg border border-neutral-200 bg-white p-3 shadow-xl dark:border-neutral-700 dark:bg-neutral-800 ${inlineEditor.mode === 'slots' ? 'w-[304px]' : 'w-[286px]'}`}
            style={{
              left: `${dropdownPos.left}px`,
              top: `${dropdownPos.top}px`,
            }}
          >
            {(() => {
              const info = daySlots[inlineEditor.dateStr] || { isUnscheduled: true };
              const subtitle = getSubtitle(info);
              const isCustom = info.isSlotCustomDate;
              const isDisabled = !info.isUnscheduled && (info.morningAllowed ?? 0) === 0 && (info.afternoonAllowed ?? 0) === 0;
              const isDisabledRegular = isDisabled && !isCustom;
              const isSlotMode = inlineEditor.mode === 'slots';

              return (
                <>
                  <div className="mb-2.5 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="m-0 text-sm font-semibold text-secondary-800 dark:text-white">{formatDateLabel(inlineEditor.dateStr)}</p>
                      <p className="m-0 mt-0.5 text-xs text-secondary-500 dark:text-neutral-400">{subtitle}</p>
                    </div>
                    <button
                      type="button"
                      onClick={closeInlineEditor}
                      aria-label="Close"
                      className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-secondary-500 transition-colors hover:bg-neutral-100 hover:text-secondary-800 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {isSlotMode ? (
                    <>
                      {renderSlotEditor()}

                      {info.isUnscheduled ? (
                        <div className="mt-3 grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setInlineEditor((prev) => prev ? { ...prev, mode: 'actions', focusSlot: null } : prev);
                              updateDropdownPosition(inlineEditor.dateStr, info, 'actions');
                            }}
                            disabled={saving}
                            className={popoverSecondaryClass}
                          >
                            Back
                          </button>
                          <ActionGate action={'appointment_allow_edit_configuration'}><button type="button" onClick={handleSaveNewCustomDate} disabled={saving} className={popoverPrimaryClass}>
                            {saving ? 'Saving…' : 'Save'}
                          </button></ActionGate>
                        </div>
                      ) : (
                        <div className="mt-3 grid grid-cols-2 gap-1.5">
                          <button type="button" onClick={closeInlineEditor} disabled={saving} className={popoverSecondaryClass}>
                            Cancel
                          </button>
                          <ActionGate action={'appointment_allow_edit_configuration'}><button type="button" onClick={handleSaveExistingDate} disabled={saving} className={popoverPrimaryClass}>
                            {saving ? 'Saving…' : 'Save'}
                          </button></ActionGate>
                        </div>
                      )}
                    </>
                  ) : info.isUnscheduled ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEditorDraft({
                          morningAllowed: slotDefaults?.morning ?? 25,
                          afternoonAllowed: slotDefaults?.afternoon ?? 25,
                        });
                        setInlineEditor((prev) => prev ? { ...prev, mode: 'slots', focusSlot: null } : prev);
                        updateDropdownPosition(inlineEditor.dateStr, info, 'slots');
                      }}
                      className="flex w-full cursor-pointer items-center justify-center gap-1 rounded-md border border-dashed border-neutral-300 px-3 py-2 text-xs font-medium text-secondary-700 transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:border-neutral-600 dark:text-neutral-300 dark:hover:bg-neutral-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add custom date
                    </button>
                  ) : info.isExcluded ? (
                    <button type="button" onClick={handleDeleteCustomDate} disabled={saving} className={popoverPrimaryClass}>
                      {info.isRecurringDay ? 'Restore weekly schedule' : 'Remove disabled date'}
                    </button>
                  ) : isCustom ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      <button type="button" onClick={handleDisableCurrentDate} disabled={saving || isDisabled} className={popoverDangerClass}>
                        {isDisabled ? 'Disabled' : 'Disable'}
                      </button>
                      <ActionGate action={'appointment_allow_edit_configuration'}><button type="button" onClick={handleDeleteCustomDate} disabled={saving} className={popoverDeleteClass}>
                        {saving ? 'Deleting…' : 'Delete custom date'}
                      </button></ActionGate>
                    </div>
                  ) : isDisabledRegular ? (
                    <button type="button" onClick={handleReEnableRegularDate} disabled={saving} className={popoverPrimaryClass}>
                      {saving ? 'Applying…' : 'Re-enable date'}
                    </button>
                  ) : (
                    <button type="button" onClick={handleDisableCurrentDate} disabled={saving} className={popoverDangerClass}>
                      {saving ? 'Applying…' : 'Disable this date'}
                    </button>
                  )}
                </>
              );
            })()}
          </div>
        )}
      </div>

      {/* Legend — open days are the default and carry no color */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-neutral-200 px-3 py-2 dark:border-neutral-700">
        {LEGEND.map(({ key, label }) => (
          <span key={key} className="flex items-center gap-1.5 text-[11px] text-secondary-500 dark:text-neutral-400">
            <span className={`h-1.5 w-1.5 rounded-full ${STATUS_STYLES[key].dot}`} />
            {label}
          </span>
        ))}
        <span className="flex items-center gap-1.5 text-[11px] text-secondary-500 dark:text-neutral-400">
          <span className="h-2 w-2 rounded-full bg-primary-500" />
          Today
        </span>
        {canEdit && <span className="ml-auto text-[11px] text-secondary-500 dark:text-neutral-400">Double-click a date to open or disable it. Click once to edit.</span>}
      </div>
    </div>
  );
};

export default AvailabilityCalendar;
