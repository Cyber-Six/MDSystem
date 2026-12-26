import { actionColors } from './appointment-styles';
import { useAction } from '../../../context/action-gate';
import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Plus, Minus, ChevronDown, Sun, Clock, Calendar, Check, X, Trash2 } from 'lucide-react';

/**
 * Normalize a date value (string, Date, or number) to YYYY-MM-DD format.
 * Uses LOCAL date getters so UTC-offset ISO timestamps (e.g. "2026-04-07T16:00:00.000Z"
 * from a UTC+8 server) resolve to the correct local calendar date ("2026-04-08").
 */
const normalizeDate = (val) => {
  if (!val) return '';
  if (typeof val === 'string') {
    // Pure date string "YYYY-MM-DD" — return as-is
    if (!val.includes('T') && !val.endsWith('Z')) return val;
    // ISO timestamp — parse and use LOCAL date parts to avoid UTC offset shifting the date
    const d = new Date(val);
    if (isNaN(d.getTime())) return val.split('T')[0];
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  if (val instanceof Date || typeof val === 'number') {
    const d = new Date(val);
    if (isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return '';
};
import AvailabilityCalendar from './availability-calendar';
import EventModal from './event-modal';
import WhitelistManager from './whitelist-manager';
import DateOccupancyModal from './date-occupancy-modal';
import {
  listAllSchedulers,
  createScheduler,
  updateScheduler,
  deleteScheduler,
  countSchedulerBookings,
  cancelSchedulerAppointments,
  updateRequirement,
  deleteRequirement,
  listAllRequirements,
  updateDateIdentity,
  listWhitelist,
  getMonthAvailability,
  listCustomDates,
  setCustomDates as setCustomDatesAPI,
  unsetCustomDates as unsetCustomDatesAPI,
  checkDateOccupancy,
  cancelDateAppointments,
} from '../staff-appointment-service';
import { useStaffProfile } from '../../../hooks/use-staff-profile';
import { getLocationsByBranch } from '../../../utils/branch-utils';

// Include Sunday in the days list - Sunday disabled by default, only enabled via custom dates
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Schedule Management
 * Redesigned for better UX - compact selector, inline editing, side-by-side layout
 * SRS §3.4.2
 */
/* Shared tokens — same compact form style as the other staff modules */
const panelSectionClass = 'm-0 text-[11px] font-semibold uppercase tracking-wide text-secondary-500 dark:text-neutral-400';
const panelLabelClass = 'mb-1 block text-xs font-medium text-secondary-600 dark:text-neutral-300';
const panelMutedClass = 'text-secondary-500 dark:text-neutral-400';
const panelFieldClass = 'w-full rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-1.5 text-sm text-secondary-800 placeholder:text-secondary-400 focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-700 dark:text-white dark:placeholder:text-neutral-500';
const panelStepperClass = 'grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md border border-neutral-200 bg-white text-secondary-600 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700';
const panelPrimaryButtonClass = actionColors + ' inline-flex cursor-pointer items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50';
const panelSecondaryButtonClass = 'inline-flex cursor-pointer items-center gap-1 rounded-md border border-neutral-200 px-3 py-1.5 text-xs font-medium text-secondary-700 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-300 dark:hover:bg-neutral-700';
const SESSION_TINTS = {
  morning: { card: 'border-amber-300 bg-amber-50/80 dark:border-amber-700 dark:bg-amber-900/30', title: 'text-amber-700 dark:text-amber-300', input: 'border-amber-300 dark:border-amber-700' },
  afternoon: { card: 'border-sky-300 bg-sky-50/80 dark:border-sky-700 dark:bg-sky-900/30', title: 'text-sky-700 dark:text-sky-300', input: 'border-sky-300 dark:border-sky-700' },
};
const toolbarControlClass = 'flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-2.5 text-sm transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:border-neutral-700 dark:bg-neutral-800 dark:hover:bg-neutral-700';

// GraphQL Int is a signed 32-bit integer. Reject partial numbers on paste.
const MAX_SLOTS = 2147483647;
const validSlots = value => /^\d+$/.test(value) && Number(value) <= MAX_SLOTS;

const AvailabilityManager = () => {
  const { profile } = useStaffProfile();
  const can = useAction();
  const allowedLocations = useMemo(() => getLocationsByBranch(profile?.branch), [profile?.branch]);

  const editableLocations = allowedLocations.filter(location =>
    can('appointment_allow_view_configuration', location === 'QuezonCity' ? 'QuezonCity' : 'Manila') &&
    can('appointment_allow_edit_configuration', location === 'QuezonCity' ? 'QuezonCity' : 'Manila'));

  const [showEventModal, setShowEventModal] = useState(false);
  const [_eventModalDate, _setEventModalDate] = useState(null); // Reserved for future use
  const [editingEvent, setEditingEvent] = useState(null);
  const [schedulers, setSchedulers] = useState([]);
  const [activeScheduler, setActiveScheduler] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Dropdown state
  const [showDropdown, setShowDropdown] = useState(false);

  // Inline edit form state
  const [editForm, setEditForm] = useState(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);

  const [events, setEvents] = useState([]);

  // Requirements state
  const [requirements, setRequirements] = useState([]);
  const [pendingRequirements, setPendingRequirements] = useState([]); // For new scheduler
  const [requirementForm, setRequirementForm] = useState({ label: '', isActive: true });
  const [requirementSaving, setRequirementSaving] = useState(false);

  // Delete confirmation modal state
  const [deleteModal, setDeleteModal] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteFeedback, setDeleteFeedback] = useState(null);

  // Whitelist state
  const [showWhitelistPanel, setShowWhitelistPanel] = useState(false);
  const [whitelistCount, setWhitelistCount] = useState(0);
  // Right panel tab (UI only): scheduler settings vs custom dates
  const [panelTab, setPanelTab] = useState('settings');

  // Day slot editor state
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(null);

  // Custom dates state
  const [customDates, setCustomDates] = useState([]);
  const [dateDrafts, setDateDrafts] = useState({});
  const pendingDates = dateDrafts[activeScheduler?.id] || {};
  const [customDatesReady, setCustomDatesReady] = useState(false);
  const [showCustomDatePicker, setShowCustomDatePicker] = useState(false);
  const [customDateInput, setCustomDateInput] = useState({
    scheduledDate: '',
    morningAllowed: '',
    afternoonAllowed: '',
  });

  // Date occupancy modal — shown when a date being disabled/removed still has active bookings
  const [occupancyModal, setOccupancyModal] = useState(null);

  // Month availability state (real booking data for calendar)
  const [monthAvailability, setMonthAvailability] = useState({});
  const currentMonthRange = useRef(null);
  const [requiredDocsEnabled, setRequiredDocsEnabled] = useState(false);
  const [requiredDocsSavedEnabled, setRequiredDocsSavedEnabled] = useState(false);
  const [requirementsNotice, setRequirementsNotice] = useState('');
  const [requirementsLoading, setRequirementsLoading] = useState(false);
  const requirementsLoadId = useRef(0);

  // Derive slot defaults from the active scheduler (or editForm for immediate reflection)
  const slotDefaults = editForm
    ? { morning: editForm.morningAllowed ?? 25, afternoon: editForm.afternoonAllowed ?? 25 }
    : { morning: 25, afternoon: 25 };

  // Load schedulers from API
  const loadSchedulers = useCallback(async (preserveId = null) => {
    setLoading(true);
    setError('');
    try {
      const raw = await listAllSchedulers();
      // Filter schedulers to only those in this staff member's allowed locations
      const list = (raw || []).filter(s => allowedLocations.includes(s.location));
      setSchedulers(list);
      if (list?.length > 0) {
        const kept = preserveId ? list.find((s) => String(s.id) === String(preserveId)) : null;
        const selected = kept || list[0];
        setActiveScheduler(selected);
        setEditForm(selected);
        setIsCreatingNew(false);
      } else {
        setActiveScheduler(null);
        setEditForm(null);
      }
    } catch (err) {
      setError(err.message || 'Failed to load schedulers');
      console.error('Error loading schedulers:', err);
    } finally {
      setLoading(false);
    }
  }, [allowedLocations]);

  useEffect(() => {
    if (allowedLocations.length > 0) loadSchedulers();
  }, [loadSchedulers, allowedLocations]);

  // Update edit form and reload data when active scheduler ID changes.
  // Use activeScheduler?.id (not the full object) so optimistic updates
  // (e.g. containsCustomDates toggling) don't trigger a redundant reload.
  useEffect(() => {
    if (activeScheduler && !isCreatingNew) {
      setEditForm({ ...activeScheduler });
      setMonthAvailability({});
      loadRequirements(activeScheduler.id);
      loadWhitelistCount(activeScheduler.id);
      loadCustomDates(activeScheduler.id);
    }
  }, [activeScheduler?.id, isCreatingNew]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ignore slower responses after the user switches schedules or months.
  const customRequest = useRef(0);
  const monthRequest = useRef(0);

  // Load custom dates for a scheduler
  const loadCustomDates = async (schedulerId) => {
    const request = ++customRequest.current;
    try {
      const pageSize = 500;
      const entries = [];
      for (let offset = 0; ; offset += pageSize) {
        const page = await listCustomDates(schedulerId, offset, pageSize) || [];
        if (request !== customRequest.current) return;
        entries.push(...page);
        if (page.length < pageSize) break;
      }
      setCustomDates(entries);
      setCustomDatesReady(true);
    } catch (err) {
      if (request !== customRequest.current) return;
      console.error('Failed to load custom dates:', err);
      setError('Could not load the custom dates for this scheduler.');
    }
  };

  // Load month availability (real booking data) for the calendar
  const loadMonthAvailability = async (schedulerId, startDate, endDate) => {
    if (!schedulerId || !startDate || !endDate) return;
    const request = ++monthRequest.current;
    try {
      const data = await getMonthAvailability(schedulerId, startDate, endDate);
      const lookup = {};
      for (const entry of (data || [])) {
        const dateStr = normalizeDate(entry.scheduledDate);
        if (dateStr) lookup[dateStr] = entry;
      }
      if (request === monthRequest.current) setMonthAvailability(lookup);
    } catch (err) {
      if (request !== monthRequest.current) return;
      setMonthAvailability({});
      setError('Could not load the booking counts for this month.');
      console.error('Failed to load month availability:', err);
    }
  };

  // Handle calendar month change
  const handleMonthChange = useCallback((startDate, endDate) => {
    currentMonthRange.current = { startDate, endDate };
    if (!isCreatingNew && activeScheduler?.id) {
      loadMonthAvailability(activeScheduler.id, startDate, endDate);
    }
  }, [activeScheduler?.id, isCreatingNew]);

  // Load whitelist count for display
  const loadWhitelistCount = async (schedulerId) => {
    try {
      const entries = await listWhitelist(schedulerId, 0, 1000);
      setWhitelistCount(entries?.length || 0);
    } catch {
      setWhitelistCount(0);
    }
  };

  // Keep selected date in sync for calendar highlight state.
  const handleDateSelect = (dateStr) => {
    setSelectedCalendarDate(dateStr || null);
  };

  // Returns true if dateStr is strictly before today (past date)
  const isPastDate = (dateStr) => {
    if (!dateStr) return false;
    const t = new Date();
    const todayStr = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    return normalizeDate(dateStr) < todayStr;
  };

  const stageDate = (date, change) => {
    const schedulerId = activeScheduler.id;
    setDateDrafts(prev => {
      const entries = { ...prev[schedulerId] };
      if (change) entries[date] = change;
      else delete entries[date];
      return { ...prev, [schedulerId]: entries };
    });
  };

  const handleSetCustomDate = (scheduledDate, morningAllowed, afternoonAllowed, type = 'Include') => {
    if (!canEdit || saving || isPastDate(scheduledDate)) return;
    const entry = { scheduledDate, morningAllowed, afternoonAllowed, type };
    if (isCreatingNew) {
      setCustomDates(prev => [...prev.filter(date => date.scheduledDate !== scheduledDate), entry]);
      return;
    }
    const original = customDates.find(date => normalizeDate(date.scheduledDate) === scheduledDate);
    const restoresOriginal = pendingDates[scheduledDate]?.kind === 'unset' && original?.type === type;
    stageDate(scheduledDate, restoresOriginal ? null : {
      kind: 'set', entry, previous: pendingDates[scheduledDate],
    });
  };

  const handleSaveDateSlots = (date, morningAllowed, afternoonAllowed) => {
    if (!canEdit || saving || isPastDate(date)) return;
    if (isCreatingNew || displayedCustomDates.some(entry => normalizeDate(entry.scheduledDate) === date)) {
      handleSetCustomDate(date, morningAllowed, afternoonAllowed);
      return;
    }
    stageDate(date, { kind: 'slots', morningAllowed, afternoonAllowed });
  };

  const handleSelectScheduler = (sched) => {
    setShowDropdown(false);
    if (!isCreatingNew && sched.id === activeScheduler?.id) return;
    customRequest.current += 1;
    monthRequest.current += 1;
    setCustomDatesReady(false);
    requirementsLoadId.current += 1;
    setRequirementsLoading(true);
    setRequirements([]);
    setRequiredDocsSavedEnabled(false);
    setActiveScheduler(sched);
    setEditForm({ ...sched });
    setIsCreatingNew(false);
    // Clear selected calendar state
    setSelectedCalendarDate(null);
    // Immediately clear stale data from previous scheduler so calendar shows clean state
    setMonthAvailability({});
    setCustomDates([]);
    // Clear custom date picker state
    setShowCustomDatePicker(false);
    setCustomDateInput({
      scheduledDate: '',
      morningAllowed: '',
      afternoonAllowed: '',
    });
    setRequiredDocsEnabled(false);
  };

  const handleCreateNew = () => {
    customRequest.current += 1;
    monthRequest.current += 1;
    requirementsLoadId.current += 1;
    setRequirementsLoading(false);
    setRequirementsNotice('');
    setIsCreatingNew(true);
    setPanelTab('settings');
    // Clear selected calendar state
    setSelectedCalendarDate(null);
    // Clear custom dates state
    setCustomDates([]);
    setShowCustomDatePicker(false);
    setCustomDateInput({
      scheduledDate: '',
      morningAllowed: '',
      afternoonAllowed: '',
    });
    setEditForm({
      label: '',
      location: editableLocations[0],
      patientType: null,
      schedulePerWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      morningAllowed: 25,
      afternoonAllowed: 25,
      notes: '',
      isActive: true,
      whitelistOnly: false,
      purposeRequired: true,
    });
    setRequirements([]);
    setPendingRequirements([]);
    setRequirementForm({ label: '', isActive: true });
    setRequiredDocsEnabled(false);
    setShowDropdown(false);
  };

  // Handle adding a custom date
  const handleAddCustomDate = async () => {
    if (!customDateInput.scheduledDate) return;
    if (isPastDate(customDateInput.scheduledDate)) {
      setError('Cannot add, create, or change past dates');
      return;
    }

    await handleSetCustomDate(
      customDateInput.scheduledDate,
      getCustomInputValue('morningAllowed', slotDefaults.morning),
      getCustomInputValue('afternoonAllowed', slotDefaults.afternoon),
      customDateInput.type,
    );

    // Reset input
    setCustomDateInput({
      scheduledDate: '',
      morningAllowed: '',
      afternoonAllowed: '',
    });
    setShowCustomDatePicker(false);
  };

  const getCustomInputValue = (field, fallback = 25) => {
    const raw = customDateInput[field];
    if (raw === '' || raw == null) return fallback;
    const parsed = parseInt(raw, 10);
    if (isNaN(parsed) || parsed < 0) return fallback;
    return parsed;
  };

  const stepCustomInputValue = (field, delta, fallback = 25) => {
    setCustomDateInput((prev) => {
      const raw = prev[field];
      const parsed = raw === '' || raw == null ? fallback : parseInt(raw, 10) || 0;
      return {
        ...prev,
        [field]: Math.min(MAX_SLOTS, Math.max(0, parsed + delta)),
      };
    });
  };

  const toggleCustomDatePicker = () => {
    if (showCustomDatePicker) {
      setShowCustomDatePicker(false);
      setCustomDateInput({
        scheduledDate: '',
        morningAllowed: '',
        afternoonAllowed: '',
      });
      return;
    }

    setShowCustomDatePicker(true);
    setCustomDateInput((prev) => ({
      ...prev,
      morningAllowed: slotDefaults.morning,
      afternoonAllowed: slotDefaults.afternoon,
    }));
  };

  // Handle removing a custom date
  const handleRemoveCustomDate = (dateStr, restoreWeekly = false) => {
    const date = normalizeDate(dateStr);
    if (!canEdit || saving || isPastDate(date)) return;
    if (isCreatingNew) {
      setCustomDates(prev => prev.filter(entry => normalizeDate(entry.scheduledDate) !== date));
      return;
    }
    const original = customDates.find(entry => normalizeDate(entry.scheduledDate) === date);
    const pending = pendingDates[date];
    const restoresOriginal = !restoreWeekly && pending?.kind === 'set' && pending.entry.type !== original?.type;
    stageDate(date, restoresOriginal ? pending.previous : original ? { kind: 'unset', restoreWeekly } : null);
  };

  const handleSaveScheduler = async (confirmed = false) => {
    if (!canEdit || !editForm || saving) return;
    if (!editForm.label?.trim()) {
      setError('Scheduler name is required');
      return;
    }

    setSaving(true);
    setError('');
    try {
      if (editForm.id) {
        const changes = Object.entries(pendingDates);
        if (changes.some(([date]) => isPastDate(date))) {
          setError('A pending calendar change is now in the past. Cancel the pending changes to continue.');
          return;
        }
        if (!confirmed && changes.length) {
          const occupancy = await Promise.all(changes.map(async ([date]) => ({
            date, ...await checkDateOccupancy(editForm.id, date),
          })));
          const bookedDates = occupancy.filter(({ count }) => count > 0);
          if (bookedDates.length) {
            const [date, change] = changes[0];
            const removingAnOpenDate = changes.length === 1 && change.kind === 'unset'
              && customDates.some(entry => normalizeDate(entry.scheduledDate) === date && entry.type !== 'Exclude');
            setOccupancyModal({
              date: bookedDates.length === 1 ? bookedDates[0].date : null,
              count: bookedDates.reduce((total, item) => total + item.count, 0),
              onKeep: () => handleSaveScheduler(true),
              onCancelAll: removingAnOpenDate ? async () => {
                try {
                  await cancelDateAppointments(editForm.id, date);
                  await handleSaveScheduler(true);
                } catch (err) {
                  setError(err.message || 'Failed to cancel appointments for this date');
                }
              } : undefined,
            });
            return;
          }
        }
        // Turning off required documents deactivates every requirement when
        // the user saves. Keep patient submissions attached to their records.
        if (!requiredDocsEnabled && requiredDocsSavedEnabled) {
          const pageSize = 50;
          let offset = 0;
          let allRequirements = [];
          while (true) {
            const page = await listAllRequirements(editForm.id, offset, pageSize);
            const entries = page || [];
            allRequirements = allRequirements.concat(entries);
            if (entries.length < pageSize) break;
            offset += pageSize;
          }

          for (const requirement of allRequirements) {
            if (requirement.isActive) {
              await updateRequirement(editForm.id, {
                label: requirement.label,
                isActive: false,
              });
            }
          }
        }

        // Update existing
        const updated = settingsChanged ? await updateScheduler(editForm.id, {
          label: editForm.label,
          location: editForm.location,
          patientType: editForm.patientType ?? null,
          schedulePerWeek: editForm.schedulePerWeek,
          morningAllowed: editForm.morningAllowed,
          afternoonAllowed: editForm.afternoonAllowed,
          notes: editForm.notes || null,
          isActive: editForm.isActive,
          whitelistOnly: editForm.whitelistOnly,
          purposeRequired: editForm.purposeRequired ?? false,
        }) : null;
        for (const [date, change] of changes) {
          if (change.kind === 'unset') {
            await unsetCustomDatesAPI(editForm.id, [date]);
            setCustomDates(prev => prev.filter(entry => normalizeDate(entry.scheduledDate) !== date));
            const weekday = new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long' });
            const original = customDates.find(entry => normalizeDate(entry.scheduledDate) === date);
            if (change.restoreWeekly && editForm.schedulePerWeek.includes(weekday) && original?.type === 'Exclude'
              && (original.morningAllowed !== slotDefaults.morning || original.afternoonAllowed !== slotDefaults.afternoon)) {
              const slots = { morningAllowed: slotDefaults.morning, afternoonAllowed: slotDefaults.afternoon };
              stageDate(date, { kind: 'slots', ...slots });
              await updateDateIdentity(editForm.id, date, slots);
            }
          } else if (change.kind === 'set') {
            const [saved] = await setCustomDatesAPI(editForm.id, [change.entry]);
            setCustomDates(prev => [...prev.filter(entry => normalizeDate(entry.scheduledDate) !== date), saved]);
          } else {
            await updateDateIdentity(editForm.id, date, {
              morningAllowed: change.morningAllowed,
              afternoonAllowed: change.afternoonAllowed,
            });
          }
          stageDate(date, null);
        }
        await loadCustomDates(editForm.id);
        if (currentMonthRange.current) {
          const { startDate, endDate } = currentMonthRange.current;
          await loadMonthAvailability(editForm.id, startDate, endDate);
        }
        await loadSchedulers(updated?.id ?? editForm.id);
        await loadRequirements(updated?.id ?? editForm.id);
      } else {
        // Create new
        const created = await createScheduler({
          label: editForm.label,
          location: editForm.location,
          patientType: editForm.patientType ?? null,
          schedulePerWeek: editForm.schedulePerWeek,
          morningAllowed: editForm.morningAllowed,
          afternoonAllowed: editForm.afternoonAllowed,
          notes: editForm.notes || null,
          whitelistOnly: editForm.whitelistOnly ?? false,
          purposeRequired: editForm.purposeRequired ?? false,
          slotIncludedDates: [],
          slotExcludedDates: [],
          customDates,
          whiteLists: [],
        });

        // After scheduler created, add any pending requirements
        if (created?.id && requiredDocsEnabled && pendingRequirements.length > 0) {
          for (const req of pendingRequirements) {
            await updateRequirement(created.id, {
              label: req.label,
              isActive: req.isActive
            });
          }
        }
        setPendingRequirements([]);

        await loadSchedulers(created?.id);
        if (created?.id) await loadRequirements(created.id);
        setIsCreatingNew(false);
      }
    } catch (err) {
      setError(err.message || 'Failed to save scheduler');
      console.error('Error saving scheduler:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteScheduler = async () => {
    if (!editForm?.id || saving) return;
    const { id, label } = editForm;
    setSaving(true);
    setError('');
    setDeleteFeedback(null);
    try {
      const activeCount = await countSchedulerBookings(id);
      setDeleteTarget({ type: 'scheduler', id, label, activeCount });
      setDeleteModal(true);
    } catch (err) {
      setError(err.response?.data?.errors?.[0]?.message || err.message || 'Could not check for active appointments.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;

    setSaving(true);
    setError('');
    setDeleteFeedback(null);
    try {
      if (deleteTarget.type === 'scheduler') {
        if (deleteTarget.activeCount > 0) {
          const cancelled = await cancelSchedulerAppointments(deleteTarget.id);
          setDeleteTarget({ ...deleteTarget, activeCount: 0 });
          setDeleteFeedback({ message: `${cancelled} appointment(s) cancelled. The scheduler is closed to new bookings.` });
          await loadSchedulers(deleteTarget.id);
          if (currentMonthRange.current) {
            const { startDate, endDate } = currentMonthRange.current;
            await loadMonthAvailability(deleteTarget.id, startDate, endDate);
          }
          return;
        }
        await deleteScheduler(deleteTarget.id);
        await loadSchedulers();
        setIsCreatingNew(false);
      } else if (deleteTarget.type === 'requirement') {
        await deleteRequirement(activeScheduler.id, deleteTarget.label);
        await loadRequirements(activeScheduler.id);
      }
      setDeleteModal(false);
      setDeleteTarget(null);
    } catch (err) {
      setDeleteFeedback({
        error: true,
        message: err.response?.data?.errors?.[0]?.message || err.message || 'The scheduler action failed.',
      });
      if (deleteTarget.type === 'scheduler') {
        try {
          const activeCount = await countSchedulerBookings(deleteTarget.id);
          setDeleteTarget({ ...deleteTarget, activeCount });
        } catch {
          // Keep the original action error visible.
        }
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCancelEdit = () => {
    if (!isCreatingNew && activeScheduler) {
      setDateDrafts(prev => ({ ...prev, [activeScheduler.id]: {} }));
    }
    setRequiredDocsEnabled(requiredDocsSavedEnabled);
    setRequirementsNotice('');
    if (isCreatingNew) {
      setIsCreatingNew(false);
      setCustomDates([]);
      setCustomDatesReady(false);
      setSelectedCalendarDate(null);
      setPendingRequirements([]);
      setRequirementForm({ label: '', isActive: true });
      if (activeScheduler) {
        setEditForm({ ...activeScheduler });
      } else {
        setEditForm(null);
      }
    } else if (activeScheduler) {
      setEditForm({ ...activeScheduler });
    }
  };

  const toggleDay = (day) => {
    if (!editForm) return;
    const current = editForm.schedulePerWeek || [];
    const updated = current.includes(day)
      ? current.filter((d) => d !== day)
      : [...current, day];
    setEditForm({ ...editForm, schedulePerWeek: updated });
  };

  const handleSaveEvent = (eventData) => {
    setEvents((prev) => {
      const existing = prev.findIndex((e) => e.id === eventData.id);
      if (existing >= 0) {
        const updated = [...prev];
        updated[existing] = eventData;
        return updated;
      }
      return [...prev, eventData];
    });
  };

  // Load requirements for a scheduler
  const loadRequirements = useCallback(async (schedulerId) => {
    const requestId = ++requirementsLoadId.current;
    setRequirementsNotice('');
    if (!schedulerId) {
      setRequirements([]);
      setRequiredDocsEnabled(false);
      setRequiredDocsSavedEnabled(false);
      setRequirementsLoading(false);
      return;
    }
    setRequirementsLoading(true);
    try {
      const pageSize = 50;
      let offset = 0;
      let entries = [];
      while (true) {
        const page = await listAllRequirements(schedulerId, offset, pageSize);
        if (requestId !== requirementsLoadId.current) return;
        const currentPage = page || [];
        entries = entries.concat(currentPage);
        if (currentPage.length < pageSize) break;
        offset += pageSize;
      }
      const activeEntries = entries.filter((entry) => entry.isActive);
      setRequirements(activeEntries);
      setRequiredDocsEnabled(activeEntries.length > 0);
      setRequiredDocsSavedEnabled(activeEntries.length > 0);
    } catch (err) {
      console.error('Failed to load requirements:', err);
      if (requestId === requirementsLoadId.current) {
        setRequirementsNotice('Could not load document requirements. Refresh and try again.');
      }
    } finally {
      if (requestId === requirementsLoadId.current) setRequirementsLoading(false);
    }
  }, []);

  // Save requirement
  const handleSaveRequirement = async () => {
    if (!requirementForm.label?.trim()) {
      setError('Requirement label is required');
      return;
    }

    try {
      setRequirementSaving(true);
      setRequiredDocsEnabled(true);

      if (isCreatingNew) {
        // Add to pending requirements (will be saved when scheduler is created)
        setPendingRequirements([...pendingRequirements, {
          label: requirementForm.label.trim(),
          isActive: requirementForm.isActive
        }]);
      } else if (activeScheduler?.id) {
        // Save immediately for existing scheduler
        await updateRequirement(activeScheduler.id, {
          label: requirementForm.label.trim(),
          isActive: requirementForm.isActive
        });
        await loadRequirements(activeScheduler.id);
      }

      setRequirementForm({ label: '', isActive: true });
    } catch (err) {
      console.error('Failed to save requirement:', err);
      setError(err.message || 'Failed to save requirement');
    } finally {
      setRequirementSaving(false);
    }
  };

  // Delete requirement
  const handleDeleteRequirement = async (label) => {
    if (isCreatingNew) {
      // Remove from pending requirements
      setPendingRequirements(pendingRequirements.filter(r => r.label !== label));
    } else if (activeScheduler?.id) {
      setDeleteTarget({ type: 'requirement', id: activeScheduler.id, label });
      setDeleteModal(true);
    }
  };

  // Show loading state
  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="flex flex-col items-center gap-3">
          <div className="w-12 h-12 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-base text-secondary-500 dark:text-neutral-400">Loading schedulers...</p>
        </div>
      </div>
    );
  }

  // Check if form has unsaved changes
  const requiredDocsChanged = requiredDocsEnabled !== requiredDocsSavedEnabled;
  const settingsChanged = editForm && activeScheduler && (
    JSON.stringify(editForm) !== JSON.stringify(activeScheduler) || requiredDocsChanged
  );
  const pendingEntries = isCreatingNew ? [] : Object.entries(pendingDates);
  const hasChanges = settingsChanged || pendingEntries.length > 0;
  const displayedDates = new Map(customDates.map(entry => [normalizeDate(entry.scheduledDate), entry]));
  const previewAvailability = { ...monthAvailability };
  for (const [date, change] of pendingEntries) {
    if (change.kind === 'unset') {
      const original = displayedDates.get(date);
      displayedDates.delete(date);
      if (change.restoreWeekly || original?.type !== 'Exclude' || (!original.morningAllowed && !original.afternoonAllowed)) {
        previewAvailability[date] = {
          ...previewAvailability[date],
          morningAllowed: slotDefaults.morning,
          afternoonAllowed: slotDefaults.afternoon,
        };
      }
    } else {
      const capacities = change.kind === 'set' ? change.entry : change;
      if (change.kind === 'set') displayedDates.set(date, change.entry);
      previewAvailability[date] = {
        ...previewAvailability[date],
        morningAllowed: capacities.morningAllowed,
        afternoonAllowed: capacities.afternoonAllowed,
      };
    }
  }
  const displayedCustomDates = [...displayedDates.values()];
  const branch = activeScheduler?.location === 'QuezonCity' ? 'QuezonCity' : 'Manila';
  const canEdit = isCreatingNew ? editableLocations.length > 0 : can('appointment_allow_edit_configuration', branch);
  const locationOptions = canEdit ? editableLocations : allowedLocations;
  const canManageEligibility = can('appointment_allow_eligibility', branch);
  const showPanelTabs = !isCreatingNew && Boolean(activeScheduler?.id);
  const activePanelTab = showPanelTabs ? panelTab : 'settings';

  return (
    <div data-tutorial-view="appointment-availability" className="space-y-3">
      {/* Error */}
      {error && (
        <div className="px-3 py-2 bg-error-50 dark:bg-error-900/30 border border-error-200 dark:border-error-800 text-error-700 dark:text-error-400 text-sm rounded-lg flex justify-between items-center">
          <span>{error}</span>
          <button onClick={() => setError('')} className="ml-2 font-bold">&times;</button>
        </div>
      )}

      {/* Top Bar: Compact Scheduler Selector + Create Button */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Compact Scheduler Dropdown */}
        <div className="relative">
          <button
            {...tutorialStep("scheduler", "Choose a scheduler", "Select a scheduler to view its calendar and booking rules. Use the create control to configure a new schedule.")}
            onClick={() => setShowDropdown(!showDropdown)}
            disabled={saving || Boolean(occupancyModal)}
            aria-haspopup="listbox"
            aria-expanded={showDropdown}
            className={`${toolbarControlClass} min-w-[160px] max-w-[260px]`}
          >
            {activeScheduler ? (
              <>
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${activeScheduler.isActive ? 'bg-success-500' : 'bg-neutral-400'}`} />
                <span className="truncate text-sm font-medium text-secondary-700 dark:text-neutral-300">
                  {activeScheduler.label}
                </span>
              </>
            ) : (
              <span className="text-sm text-secondary-700 dark:text-neutral-300">Select scheduler...</span>
            )}
            <ChevronDown className={`ml-auto h-3.5 w-3.5 text-secondary-700 dark:text-neutral-300 transition-transform ${showDropdown ? 'rotate-180' : ''}`} />
          </button>

          {/* Dropdown Menu - Longer to show more schedulers */}
          {showDropdown && (
            <div className="absolute left-0 top-full z-30 mt-1 max-h-[400px] min-w-[280px] overflow-y-auto rounded-lg border border-neutral-200 bg-white p-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-800">
              {schedulers.length > 0 ? (
                schedulers.map((sched) => {
                  const isSelected = activeScheduler?.id === sched.id;
                  return (
                    <button
                      key={sched.id}
                      onClick={() => handleSelectScheduler(sched)}
                      disabled={saving || Boolean(occupancyModal)}
                      className={`flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-700 ${
                        isSelected ? 'bg-primary-50 dark:bg-primary-900/20' : ''
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full flex-shrink-0 ${sched.isActive ? 'bg-success-500' : 'bg-neutral-400'}`} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className={`truncate text-sm font-medium ${isSelected ? 'text-primary-900 dark:text-primary-300' : 'text-secondary-800 dark:text-neutral-200'}`}>
                            {sched.label}
                          </span>
                          {sched.patientType && (
                            <span className="rounded-full bg-neutral-100 px-1.5 py-0.5 text-[10px] font-semibold text-secondary-600 dark:bg-neutral-700 dark:text-neutral-300">
                              {sched.patientType}
                            </span>
                          )}
                        </div>
                        <p className="m-0 mt-0.5 text-xs text-secondary-500 dark:text-neutral-400">
                          {sched.location} • AM {sched.morningAllowed} • PM {sched.afternoonAllowed}
                        </p>
                      </div>
                      {isSelected && <Check className="h-4 w-4 flex-shrink-0 text-primary-600 dark:text-primary-400" />}
                    </button>
                  );
                })
              ) : (
                <div className="px-3 py-4 text-center text-base text-secondary-700 dark:text-neutral-300">
                  No schedulers yet
                </div>
              )}
            </div>
          )}
        </div>

        {/* Create New Scheduler Button - Always visible */}
        {editableLocations.length > 0 && <button
          onClick={handleCreateNew}
          disabled={saving || Boolean(occupancyModal)}
          className={actionColors + ' flex h-8 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 focus-visible:ring-offset-1'}
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">New scheduler</span>
        </button>}
      </div>

      {/* No Scheduler State */}
      {!activeScheduler && schedulers.length === 0 && !isCreatingNew && (
        <div className="rounded-lg border border-neutral-200 bg-white px-6 py-12 text-center dark:border-neutral-700 dark:bg-neutral-800">
          <Calendar className="mx-auto mb-2 h-7 w-7 text-secondary-300 dark:text-neutral-600" />
          <h3 className="m-0 text-sm font-semibold text-secondary-800 dark:text-white">No schedulers yet</h3>
          <p className="m-0 mb-3 mt-1 text-xs text-secondary-500 dark:text-neutral-400">Create a scheduler to start managing appointments.</p>
          {editableLocations.length > 0 && <button
            onClick={handleCreateNew}
            className={panelPrimaryButtonClass}
          >
            Create scheduler
          </button>}
        </div>
      )}

      {/* Main Content: Calendar (Left) + Settings Panel (Right) */}
      {(activeScheduler || isCreatingNew) && (
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-12">
          {/* Calendar + Custom Dates */}
          <div className="flex flex-col gap-3 lg:col-span-8">
            <AvailabilityCalendar
              key={isCreatingNew ? 'draft' : activeScheduler.id}
              canEdit={canEdit && (isCreatingNew || customDatesReady)}
              busy={saving || Boolean(occupancyModal)}
              selectedDate={selectedCalendarDate}
              onSelectDate={handleDateSelect}
              events={events}
              slotDefaults={slotDefaults}
              activeScheduler={isCreatingNew ? null : activeScheduler}
              editForm={editForm}
              customDates={displayedCustomDates}
              monthAvailability={isCreatingNew ? undefined : previewAvailability}
              onMonthChange={handleMonthChange}
              onSaveDateSlots={handleSaveDateSlots}
              onAddCustomDate={handleSetCustomDate}
              onRemoveCustomDate={handleRemoveCustomDate}
            />
          </div>

          {/* Settings Panel — tabs: Settings / Custom dates */}
          <div className="lg:col-span-4 lg:sticky lg:top-3">
            <div className="flex max-h-[calc(100vh-7rem)] flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800">
              <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-3 py-2 dark:border-neutral-700">
                {showPanelTabs ? (
                  <div {...tutorialStep("configuration", "Scheduler settings", "Switch between settings for recurring appointments and exceptions for custom dates.")} role="tablist" aria-label="Scheduler panel" className="flex h-7 items-center gap-0.5 rounded-md bg-neutral-100 p-0.5 dark:bg-neutral-700/50">
                    {[
                      { key: 'settings', label: 'Settings' },
                      { key: 'custom', label: `Custom dates${displayedCustomDates.length ? ` (${displayedCustomDates.length})` : ''}` },
                    ].map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        role="tab"
                        aria-selected={activePanelTab === tab.key}
                        onClick={() => setPanelTab(tab.key)}
                        className={`flex h-6 cursor-pointer items-center whitespace-nowrap rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 ${
                          activePanelTab === tab.key
                            ? 'staff-tab-active shadow-sm'
                            : 'text-secondary-500 hover:text-secondary-700 dark:text-neutral-400 dark:hover:text-neutral-300'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <h3 className="m-0 text-sm font-semibold text-secondary-800 dark:text-white">New scheduler</h3>
                )}
                {hasChanges && !isCreatingNew && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                    Unsaved
                  </span>
                )}
              </div>

              {activePanelTab === 'custom' ? (
                <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className={`m-0 text-xs ${panelMutedClass}`}>
                      Open or disable specific dates outside the weekly rules.
                    </p>
                    {canEdit && <button
                      type="button"
                      onClick={toggleCustomDatePicker}
                      className={`shrink-0 ${showCustomDatePicker ? panelSecondaryButtonClass : panelPrimaryButtonClass}`}
                    >
                      {showCustomDatePicker ? 'Close' : (<><Plus className="h-3.5 w-3.5" /> Add date</>)}
                    </button>}
                  </div>

                  {canEdit && showCustomDatePicker && (
                    <div className="space-y-2.5 rounded-md border border-neutral-200 bg-neutral-50 p-2.5 dark:border-neutral-700 dark:bg-neutral-900/30">
                      <div>
                        <label htmlFor="custom-date-input" className={panelLabelClass}>Date</label>
                        <input
                          id="custom-date-input"
                          type="date"
                          min={(() => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`; })()}
                          value={customDateInput.scheduledDate}
                          onChange={(e) => setCustomDateInput({ ...customDateInput, scheduledDate: e.target.value })}
                          className={panelFieldClass}
                        />
                      </div>

                      <label className="flex items-center gap-2 text-xs font-medium text-secondary-600 dark:text-neutral-300">
                        <input
                          type="checkbox"
                          checked={customDateInput.type === 'Exclude'}
                          onChange={(event) => setCustomDateInput(prev => ({
                            ...prev, type: event.target.checked ? 'Exclude' : 'Include',
                          }))}
                        />
                        Disable this date
                      </label>

                      <fieldset className="grid grid-cols-2 gap-2" disabled={customDateInput.type === 'Exclude'}>
                        {[
                          { key: 'morningAllowed', label: 'Morning', icon: <Sun aria-hidden="true" className="h-3 w-3" />, tint: SESSION_TINTS.morning },
                          { key: 'afternoonAllowed', label: 'Afternoon', icon: <Clock aria-hidden="true" className="h-3 w-3" />, tint: SESSION_TINTS.afternoon },
                        ].map(({ key, label, icon, tint }) => (
                          <div key={key} className={`min-w-0 rounded-md border p-1.5 ${tint.card}`}>
                            <p className={`m-0 mb-1 flex items-center gap-1 text-xs font-semibold ${tint.title}`}>
                              {icon} {label}
                            </p>
                            <div className="flex items-center gap-1">
                              <button type="button" onClick={() => stepCustomInputValue(key, -1, editForm[key])} aria-label={`Fewer ${label.toLowerCase()} slots`} className={panelStepperClass}>
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <input
                                type="text"
                                inputMode="numeric"
                                aria-label={`${label} slots`}
                                value={customDateInput[key]}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val === '') { setCustomDateInput({ ...customDateInput, [key]: '' }); return; }
                                  const num = Number(val);
                                  if (validSlots(val)) setCustomDateInput({ ...customDateInput, [key]: num });
                                }}
                                onBlur={() => {
                                  if (customDateInput[key] === '' || customDateInput[key] == null) {
                                    setCustomDateInput({ ...customDateInput, [key]: editForm[key] });
                                  }
                                }}
                                className={`${panelFieldClass} h-7 bg-white/90 py-0 text-center font-semibold tabular-nums dark:bg-neutral-800 ${tint.input}`}
                              />
                              <button type="button" onClick={() => stepCustomInputValue(key, 1, editForm[key])} aria-label={`More ${label.toLowerCase()} slots`} className={panelStepperClass}>
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </fieldset>

                      {customDateInput.scheduledDate && isPastDate(customDateInput.scheduledDate) && (
                        <p className="m-0 text-xs font-medium text-rose-700 dark:text-rose-300">
                          Cannot add, create, or change past dates
                        </p>
                      )}

                      {canEdit && <button
                        type="button"
                        onClick={handleAddCustomDate}
                        disabled={!customDateInput.scheduledDate || saving || isPastDate(customDateInput.scheduledDate)}
                        className={`w-full justify-center ${panelPrimaryButtonClass}`}
                      >
                        {customDateInput.type === 'Exclude' ? 'Disable date' : 'Add custom date'}
                      </button>}
                    </div>
                  )}

                  {displayedCustomDates.length > 0 ? (
                    <ul className="m-0 list-none divide-y divide-neutral-100 rounded-md border border-neutral-200 p-0 dark:divide-neutral-700/60 dark:border-neutral-700">
                      {displayedCustomDates.map((cd) => {
                        const normalized = normalizeDate(cd.scheduledDate);
                        const dateObj = normalized ? new Date(`${normalized}T00:00:00`) : null;
                        const dateLabel = dateObj && !isNaN(dateObj.getTime())
                          ? dateObj.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
                          : normalized || 'Unknown';
                        const isPast = isPastDate(normalized);
                        const isOpen = !isPast && cd.type !== 'Exclude';
                        const mSlots = cd.morningAllowed ?? 0;
                        const aSlots = cd.afternoonAllowed ?? 0;

                        return (
                          <li key={cd.id || normalized} className={`flex items-center justify-between gap-2 px-2.5 py-1.5 ${isPast ? 'opacity-60' : ''}`}>
                            <span className="flex min-w-0 items-center gap-2">
                              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${isPast ? 'bg-neutral-400' : isOpen ? 'bg-violet-500' : 'bg-rose-500'}`} />
                              <span className="min-w-0">
                                <span className="block truncate text-xs font-medium text-secondary-800 dark:text-white">{dateLabel}</span>
                                <span className={`block text-[11px] tabular-nums ${panelMutedClass}`}>
                                  AM {mSlots} · PM {aSlots} · {isPast ? 'Past' : isOpen ? 'Open' : 'Blocked'}
                                </span>
                              </span>
                            </span>
                            {canEdit && !isPast && <button
                              type="button"
                              disabled={saving || Boolean(occupancyModal)}
                              onClick={() => handleRemoveCustomDate(normalized, cd.type === 'Exclude')}
                              aria-label={`Delete custom date ${dateLabel}`}
                              title="Delete custom date"
                              className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-secondary-400 transition-colors hover:bg-error-50 hover:text-error-600 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:text-neutral-500 dark:hover:bg-error-900/20 dark:hover:text-error-400"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className={`m-0 py-4 text-center text-xs ${panelMutedClass}`}>No custom dates yet</p>
                  )}
                </div>
              ) : editForm && (
                <>
                  <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
                    {!canEdit && <p className="text-xs text-secondary-500 dark:text-neutral-400">Read-only schedule</p>}
                    <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
                    <section className="space-y-2.5">
                      <h4 className={panelSectionClass}>General</h4>
                      <div>
                        <label htmlFor="scheduler-name" className={panelLabelClass}>Name <span className="text-error-500">*</span></label>
                        <input
                          id="scheduler-name"
                          type="text"
                          value={editForm.label || ''}
                          onChange={(e) => setEditForm({ ...editForm, label: e.target.value })}
                          placeholder="e.g., General Consultation"
                          className={panelFieldClass}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label htmlFor="scheduler-location" className={panelLabelClass}>Location</label>
                          <select
                            id="scheduler-location"
                            value={editForm.location || allowedLocations[0] || 'Arlegui'}
                            onChange={(e) => setEditForm({ ...editForm, location: e.target.value })}
                            className={panelFieldClass}
                          >
                            {locationOptions.includes('Arlegui') && <option value="Arlegui">Arlegui</option>}
                            {locationOptions.includes('Casal') && <option value="Casal">Casal</option>}
                            {locationOptions.includes('QuezonCity') && <option value="QuezonCity">Quezon City</option>}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="scheduler-patient-type" className={panelLabelClass}>Patients</label>
                          <select
                            id="scheduler-patient-type"
                            value={editForm.patientType || ''}
                            onChange={(e) => setEditForm({ ...editForm, patientType: e.target.value || null })}
                            className={panelFieldClass}
                          >
                            <option value="">All types</option>
                            <option value="Student">Student</option>
                            <option value="Employee">Employee</option>
                          </select>
                        </div>
                      </div>
                    </section>

                    {/* Capacity */}
                    <section className="space-y-2.5">
                      <h4 className={panelSectionClass}>Slots per session</h4>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          { key: 'morningAllowed', label: 'Morning', icon: <Sun aria-hidden="true" className="h-3 w-3" />, tint: SESSION_TINTS.morning },
                          { key: 'afternoonAllowed', label: 'Afternoon', icon: <Clock aria-hidden="true" className="h-3 w-3" />, tint: SESSION_TINTS.afternoon },
                        ].map(({ key, label, icon, tint }) => (
                          <div key={key} className={`rounded-md border p-1.5 ${tint.card}`}>
                            <label htmlFor={`scheduler-${key}`} className={`mb-1 flex items-center gap-1 text-xs font-semibold ${tint.title}`}>
                              {icon} {label}
                            </label>
                            <input
                              id={`scheduler-${key}`}
                              type="text"
                              inputMode="numeric"
                              value={editForm[key]}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '') { setEditForm({ ...editForm, [key]: '' }); return; }
                                const num = Number(val);
                                if (validSlots(val)) setEditForm({ ...editForm, [key]: num });
                              }}
                              onBlur={() => {
                                if (editForm[key] === '' || editForm[key] == null) {
                                  setEditForm({ ...editForm, [key]: 0 });
                                }
                              }}
                              className={`${panelFieldClass} bg-white/90 text-center font-semibold tabular-nums dark:bg-neutral-800 ${tint.input}`}
                            />
                          </div>
                        ))}
                      </div>
                    </section>

                    {/* Days */}
                    <section className="space-y-2">
                      <h4 className={panelSectionClass}>Available days</h4>
                      <div className="grid grid-cols-7 gap-1">
                        {DAYS.map((day) => {
                          const isActiveDay = editForm.schedulePerWeek?.includes(day);
                          const isSunday = day === 'Sunday';
                          return (
                            <button
                              key={day}
                              type="button"
                              aria-pressed={Boolean(isActiveDay)}
                              onClick={() => toggleDay(day)}
                              title={isSunday && !isActiveDay ? 'Sunday is disabled by default. Enable it or use Custom dates.' : day}
                              className={`h-7 cursor-pointer rounded-md border text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 ${
                                isActiveDay
                                  ? 'border-primary-500 bg-primary-50 text-primary-900 dark:bg-primary-500/15 dark:text-primary-300'
                                  : 'border-neutral-200 text-secondary-500 hover:bg-neutral-100 dark:border-neutral-600 dark:text-neutral-400 dark:hover:bg-neutral-700'
                              }`}
                            >
                              {day.slice(0, 3)}
                            </button>
                          );
                        })}
                      </div>
                      <p className={`m-0 text-[11px] ${panelMutedClass}`}>
                        Sunday is off by default. Use Custom dates for specific Sundays.
                      </p>
                    </section>

                    {/* Access */}
                    <section className="space-y-2">
                      <h4 className={panelSectionClass}>Access</h4>
                      <div className="divide-y divide-neutral-100 rounded-md border border-neutral-200 dark:divide-neutral-700/60 dark:border-neutral-700">
                        {[
                          {
                            id: 'scheduler-active',
                            title: 'Active',
                            hint: 'Open and accepting appointments',
                            checked: editForm.isActive ?? true,
                            onChange: (checked) => setEditForm({ ...editForm, isActive: checked }),
                          },
                          {
                            id: 'scheduler-whitelist',
                            title: 'Whitelist only',
                            hint: 'Only whitelisted patients can see this scheduler',
                            checked: editForm.whitelistOnly ?? false,
                            onChange: (checked) => setEditForm({ ...editForm, whitelistOnly: checked }),
                          },
                          {
                            id: 'scheduler-purpose',
                            title: 'Require reason for visit',
                            hint: 'Patients must provide a reason when booking',
                            checked: editForm.purposeRequired ?? false,
                            onChange: (checked) => setEditForm({ ...editForm, purposeRequired: checked }),
                          },
                          {
                            id: 'scheduler-required-docs',
                            title: 'Required documents',
                            hint: (requirementsLoading ? 'Loading document requirements…' : requirementsNotice) || (requiredDocsEnabled
                              ? 'Patients must upload documents before booking'
                              : requiredDocsSavedEnabled
                                ? 'Listed requirements will be removed when you save changes'
                                : 'Patients must upload documents before booking'),
                            checked: requiredDocsEnabled,
                            disabled: saving || requirementSaving || requirementsLoading || Boolean(requirementsNotice),
                            onChange: (checked) => {
                              setRequirementsNotice('');
                              setRequiredDocsEnabled(checked);
                            },
                          },
                        ].map((row) => (
                          <label key={row.id} htmlFor={row.id} className="flex cursor-pointer items-center justify-between gap-3 px-2.5 py-2">
                            <span className="min-w-0">
                              <span className="block text-xs font-medium text-secondary-800 dark:text-white">{row.title}</span>
                              <span className={`block text-[11px] ${panelMutedClass}`}>{row.hint}</span>
                            </span>
                            <span className="relative inline-flex shrink-0 items-center">
                              <input
                                id={row.id}
                                type="checkbox"
                                checked={row.checked}
                                disabled={row.disabled}
                                onChange={(e) => row.onChange(e.target.checked)}
                                className="peer sr-only"
                              />
                              <span className="h-5 w-9 rounded-full bg-neutral-300 transition-colors after:absolute after:left-[2px] after:top-[2px] after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-all after:content-[''] peer-checked:bg-primary-500 peer-checked:after:translate-x-4 peer-focus-visible:ring-1 peer-focus-visible:ring-primary-500 peer-focus-visible:ring-offset-1 dark:bg-neutral-600" />
                            </span>
                          </label>
                        ))}
                      </div>


                      {requiredDocsEnabled && (
                        <div className="space-y-2 rounded-md border border-neutral-200 p-2.5 dark:border-neutral-700">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              aria-label="Required document name"
                              value={requirementForm.label}
                              onChange={(e) => setRequirementForm({ ...requirementForm, label: e.target.value })}
                              placeholder="e.g., Medical Certificate"
                              className={`${panelFieldClass} flex-1`}
                            />
                            {canEdit && <button
                              type="button"
                              onClick={handleSaveRequirement}
                              disabled={requirementSaving || !requirementForm.label.trim()}
                              className={`shrink-0 ${panelPrimaryButtonClass}`}
                            >
                              <Plus className="h-3.5 w-3.5" /> Add
                            </button>}
                          </div>

                          <div className="max-h-40 space-y-1 overflow-y-auto">
                            {(isCreatingNew ? pendingRequirements : requirements).length === 0 ? (
                              <p className={`m-0 py-2 text-center text-xs ${panelMutedClass}`}>No requirements added yet</p>
                            ) : (
                              (isCreatingNew ? pendingRequirements : requirements).map((req) => (
                                <div key={req.label} className="flex items-center justify-between gap-2 rounded-md bg-neutral-50 px-2 py-1 dark:bg-neutral-900/30">
                                  <span className="truncate text-xs text-secondary-700 dark:text-neutral-300">{req.label}</span>
                                  {canEdit && <button
                                    type="button"
                                    onClick={() => handleDeleteRequirement(req.label)}
                                    disabled={saving}
                                    aria-label={`Remove ${req.label}`}
                                    className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-secondary-400 transition-colors hover:bg-error-50 hover:text-error-600 disabled:opacity-50 dark:text-neutral-500 dark:hover:bg-error-900/20 dark:hover:text-error-400"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>}
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                    </section>

                    {/* Notes */}
                    <section className="space-y-2">
                      <h4 className={panelSectionClass}>Notes <span className="font-normal normal-case tracking-normal">(optional)</span></h4>
                      <textarea
                        aria-label="Notes"
                        value={editForm.notes || ''}
                        onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                        placeholder="Internal notes about this scheduler…"
                        rows={3}
                        className={`${panelFieldClass} block resize-y`}
                      />
                    </section>
                    </fieldset>
                    {canManageEligibility && editForm.whitelistOnly && !isCreatingNew && activeScheduler?.id && (
                      <button type="button" onClick={() => setShowWhitelistPanel(true)} className={panelSecondaryButtonClass}>
                        Manage whitelist ({whitelistCount})
                      </button>
                    )}
                  </div>

                </>
              )}
                  <div className="flex items-center justify-between gap-2 border-t border-neutral-200 bg-neutral-50 px-3 py-2.5 dark:border-neutral-700 dark:bg-neutral-800/50">
                    {canEdit && !isCreatingNew && editForm?.id ? (
                      <button
                        type="button"
                        onClick={handleDeleteScheduler}
                        disabled={saving}
                        className="cursor-pointer rounded-md px-2 py-1.5 text-xs font-medium text-error-600 transition-colors hover:bg-error-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-error-500 disabled:opacity-50 dark:text-error-400 dark:hover:bg-error-900/20"
                      >
                        Delete scheduler
                      </button>
                    ) : (
                      <span />
                    )}

                    <div className="flex items-center gap-1.5">
                      {(hasChanges || isCreatingNew) && (
                        <button type="button" onClick={handleCancelEdit} disabled={saving || Boolean(occupancyModal)} className={panelSecondaryButtonClass}>
                          Cancel
                        </button>
                      )}
                      {canEdit && <button
                        type="button"
                        onClick={() => handleSaveScheduler()}
                        disabled={saving || Boolean(occupancyModal) || (!hasChanges && !isCreatingNew)}
                        className={hasChanges || isCreatingNew ? panelPrimaryButtonClass : panelSecondaryButtonClass}
                      >
                        {saving ? 'Saving…' : isCreatingNew ? 'Create' : 'Save changes'}
                      </button>}
                    </div>
                  </div>

            </div>
          </div>
        </div>
      )}

      {/* Event Modal */}
      <EventModal
        isOpen={canEdit && showEventModal}
        onClose={() => { setShowEventModal(false); setEditingEvent(null); }}
        onSave={handleSaveEvent}
        initialDate={_eventModalDate}
        editingEvent={editingEvent}
      />

      {/* Delete Confirmation Modal */}
      {deleteModal && deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div data-tutorial-dialog="" data-tutorial-view="scheduler-delete" role="alertdialog" aria-modal="true" aria-labelledby="scheduler-delete-title" aria-describedby="scheduler-delete-description" className="w-full max-w-sm rounded-xl border border-neutral-200 bg-white p-4 shadow-2xl dark:border-neutral-700 dark:bg-neutral-800">
            <div className="mb-2 flex items-center gap-3">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-error-100 dark:bg-error-900/30">
                <Trash2 className="h-4 w-4 text-error-600 dark:text-error-400" />
              </div>
              <h3 {...tutorialStep("review", "Review scheduler deletion", "Check the selected entry and its active appointments before confirming.")} id="scheduler-delete-title" className="m-0 text-sm font-semibold text-secondary-800 dark:text-white">
                {deleteTarget.activeCount > 0 ? 'Active appointments block deletion' : 'Confirm deletion'}
              </h3>
            </div>

            <p id="scheduler-delete-description" className="m-0 mb-4 text-xs leading-relaxed text-secondary-600 dark:text-neutral-300">
              {deleteTarget.activeCount > 0
                ? `"${deleteTarget.label}" has ${deleteTarget.activeCount} active appointment(s). Cancelling all will notify affected patients and close the scheduler to new bookings. You can then confirm deletion separately.`
                : `Delete "${deleteTarget.label}"?`}
            </p>
            {deleteFeedback && (
              <p role={deleteFeedback.error ? 'alert' : 'status'} className={`mb-3 text-xs ${deleteFeedback.error ? 'text-error-700 dark:text-error-400' : 'text-secondary-600 dark:text-neutral-300'}`}>
                {deleteFeedback.message}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                onClick={() => {
                  setDeleteModal(false);
                  setDeleteTarget(null);
                  setDeleteFeedback(null);
                }}
                disabled={saving}
                className={panelSecondaryButtonClass}
              >
                Cancel
              </button>
              {canEdit && <button
                onClick={confirmDelete}
                disabled={saving}
                {...(deleteTarget.activeCount > 0 ? tutorialStep("cancel-bookings", "Cancel active appointments", "This action cancels all active appointments and closes the scheduler. Review the count before continuing.") : {})}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-error-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-error-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <div className="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    {deleteTarget.activeCount > 0 ? 'Cancelling…' : 'Deleting…'}
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" />
                    {deleteTarget.activeCount > 0 ? 'Cancel all appointments' : 'Delete'}
                  </>
                )}
              </button>}
            </div>
          </div>
        </div>
      )}

      {/* Whitelist Manager Modal */}
      <WhitelistManager
        schedulerId={activeScheduler?.id}
        isOpen={canManageEligibility && showWhitelistPanel}
        onClose={() => setShowWhitelistPanel(false)}
        onUpdate={() => loadWhitelistCount(activeScheduler?.id)}
      />

      {/* Date occupancy modal — shown when disabling/removing a date that still has active bookings */}
      {canEdit && occupancyModal && (
        <DateOccupancyModal
          isOpen
          onClose={() => setOccupancyModal(null)}
          date={occupancyModal.date}
          count={occupancyModal.count}
          actionLabel="Save these calendar changes"
          onKeep={occupancyModal.onKeep}
          onCancelAll={can('appointment_allow_cancel_bulk', branch) ? occupancyModal.onCancelAll : undefined}
        />
      )}
    </div>
  );
};

export default AvailabilityManager;
