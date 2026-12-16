import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useState, useEffect, useCallback, useMemo, useRef, forwardRef, useImperativeHandle } from 'react';
import { searchByStatus, getStatusCounts, listAllSchedulers, loadInitialQueueData } from '../staff-appointment-service';
import { useStaffProfile } from '../../../hooks/use-staff-profile';
import { getLocationsByBranch } from '../../../utils/branch-utils';

/* ── constants ─────────────────────────────────────── */

const PAGE_SIZE = 15;
const SEARCH_DEBOUNCE_MS = 500;
const QUEUE_GRID_COLS = 'grid-cols-[minmax(260px,_1.4fr)_minmax(220px,_1.1fr)_140px_170px_minmax(180px,_1fr)]';

const STATUS_STYLES = {
  Pending:             'bg-warning-100 dark:bg-warning-900/40 text-warning-800 dark:text-warning-300',
  Scheduled:           'bg-accent-100  dark:bg-accent-900/40  text-accent-800  dark:text-accent-300',
  InProgress:          'bg-primary-100 dark:bg-primary-900/40 text-primary-800 dark:text-primary-300',
  Completed:           'bg-success-100 dark:bg-success-900/40 text-success-800 dark:text-success-300',
  Rejected:            'bg-error-100   dark:bg-error-900/40   text-error-800   dark:text-error-300',
  Expired:             'bg-neutral-100 dark:bg-neutral-700/50 text-neutral-700 dark:text-neutral-300',
  NoShow:              'bg-warning-100 dark:bg-warning-900/40 text-warning-800 dark:text-warning-300',
  CancelledByPatient:  'bg-error-100   dark:bg-error-900/40   text-error-800   dark:text-error-300',
  CancelledByMedical:  'bg-error-100   dark:bg-error-900/40   text-error-800   dark:text-error-300',
};

const SESSION_STYLES = {
  Morning:   'bg-accent-100 dark:bg-accent-900/40 text-accent-800 dark:text-accent-300',
  Afternoon: 'bg-warning-100 dark:bg-warning-900/40 text-warning-800 dark:text-warning-300',
};

/* Each tab maps to a backend SCHEDULING_STATUS for searchAppointmentStatuses */
const TABS = [
  { key: 'Pending',            label: 'Pending',     icon: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z' },
  { key: 'Scheduled',          label: 'Scheduled',   icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z' },
  { key: 'InProgress',         label: 'In Progress', icon: 'M13 10V3L4 14h7v7l9-11h-7z' },
  { key: 'Completed',          label: 'Completed',   icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z' },
  { key: 'NoShow',             label: 'No Show',     icon: 'M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636' },
  { key: 'CancelledByPatient', label: 'Patient Cancel', icon: 'M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z' },
  { key: 'CancelledByMedical', label: 'Staff Cancel',  icon: 'M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z' },
  { key: 'Rejected',           label: 'Rejected',    icon: 'M6 18L18 6M6 6l12 12' },
];

/** Format count for badge display: 99+ if >= 100 */
const formatCount = (count) => {
  if (count >= 100) return '99+';
  return count;
};

/* ── component ─────────────────────────────────────── */
const AppointmentQueue = forwardRef(({ onViewDetails }, ref) => {
  const { profile } = useStaffProfile();
  const allowedLocations = useMemo(() => getLocationsByBranch(profile?.branch), [profile?.branch]);

  const [activeTab,   setActiveTab]   = useState('Pending');
  const [search,      setSearch]      = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [appointments, setAppointments] = useState([]);
  const [loading,      setLoading]      = useState(false);
  const [tabCounts,    setTabCounts]    = useState({});
  const [loadingCounts, setLoadingCounts] = useState(true);

  // Filter state
  const [filterDate,        setFilterDate]        = useState('');
  const [filterSchedulerId, setFilterSchedulerId] = useState('');
  const [filterLocation,    setFilterLocation]    = useState('');
  const [schedulers,        setSchedulers]        = useState([]);

  // Pagination state
  const [offset,      setOffset]      = useState(0);
  const [hasMore,     setHasMore]     = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Refs — sentinel for IntersectionObserver, in-flight lock, stale-request guard
  const sentinelRef     = useRef(null);
  const loadingMoreRef  = useRef(false);  // lock without triggering re-renders
  const fetchGenRef     = useRef(0);      // incremented on every fresh fetch

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = search.trim();
      setDebouncedSearch(trimmed.length >= 2 ? trimmed : '');
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const countsRequest = useRef(0);

  /** Fetch fresh status counts from server, respecting current filters */
  const refreshCounts = useCallback(async (date, schedulerId, location) => {
    const request = ++countsRequest.current;
    try {
      const counts = await getStatusCounts({
        date: date || null,
        schedulerId: schedulerId || null,
        location: location || null,
      });
      const updated = {};
      for (const tab of TABS) {
        updated[tab.key] = counts[tab.key] || 0;
      }
      if (request === countsRequest.current) setTabCounts(updated);
    } catch (err) {
      console.error('Failed to load appointment counts:', err);
    } finally {
      if (request === countsRequest.current) setLoadingCounts(false);
    }
  }, []);

  /* Fetch appointments (first page or fresh load) */
  const fetchAppointments = useCallback(async (status, date, schedulerId, location, searchTerm = '') => {
    // Bump generation — any in-flight fetch from a previous call will see a
    // mismatch and discard its result, preventing stale overwrites.
    const gen = ++fetchGenRef.current;
    setLoading(true);
    setHasMore(false);
    setOffset(0);
    try {
      const data = await searchByStatus(status, 0, PAGE_SIZE, {
        date: date || null,
        schedulerId: schedulerId || null,
        location: location || null,
        searchTerm: searchTerm || null,
      });
      if (gen !== fetchGenRef.current) return; // stale response — discard
      setAppointments(data || []);
      setHasMore((data?.length ?? 0) === PAGE_SIZE);
    } catch (err) {
      if (gen !== fetchGenRef.current) return;
      console.error('Failed to fetch appointments:', err);
      setAppointments([]);
      setHasMore(false);
    } finally {
      if (gen === fetchGenRef.current) setLoading(false);
    }
  }, []);

  
  /* Expose removeAppointment so the parent can optimistically move an item
     out of the current tab after a status-changing action, and update counts.
     Expose refresh so the parent can trigger a full queue reload (e.g., via socket). */
  useImperativeHandle(ref, () => ({
    removeAppointment: (id, newStatus) => {
      setAppointments((prev) => prev.filter((a) => a.id !== id));
      setTabCounts((prev) => {
        const updated = { ...prev };
        // Decrement old status count (current active tab)
        if (updated[activeTab] !== undefined && updated[activeTab] > 0) {
          updated[activeTab] = updated[activeTab] - 1;
        }
        // Increment new status count (always increment, even if was 0/undefined)
        if (newStatus) {
          updated[newStatus] = (updated[newStatus] || 0) + 1;
        }
        return updated;
      });
      // Also re-fetch actual counts from server to stay in sync
      refreshCounts(filterDate, filterSchedulerId, filterLocation);
    },
    refresh: () => {
      fetchAppointments(activeTab, filterDate, filterSchedulerId, filterLocation, debouncedSearch);
      refreshCounts(filterDate, filterSchedulerId, filterLocation);
    },
  }), [activeTab, fetchAppointments, refreshCounts, filterDate, filterSchedulerId, filterLocation, debouncedSearch]);

  /* Load scheduler list once on mount — independent of the batched query so a
     permission hiccup on one doesn't block the other. */
  useEffect(() => {
    if (!allowedLocations.length) return;
    let cancelled = false;
    const load = async () => {
      try {
        const list = await listAllSchedulers(0, 200);
        if (!cancelled) {
          // Filter schedulers to only those in this staff member's allowed locations
          const filtered = (list || []).filter(s => allowedLocations.includes(s.location));
          setSchedulers(filtered);
        }
      } catch (err) {
        console.error('Failed to load schedulers:', err);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [allowedLocations]);

  /* Initial load — combines counts + first-page appointments into a single
     HTTP request to minimise round-trips on a low-power server.
     Subsequent tab/filter changes use the individual fetchers below.

     StrictMode note: React 18 StrictMode double-invokes effects in dev.  The
     `isInitialLoad` / `isInitialTabRender` guards must be reset in the cleanup
     so the second invocation of the filter/tab effects returns early instead of
     racing with the initial load and corrupting `fetchGenRef.current`. */
  const isInitialLoad = useRef(true);
  const isInitialTabRender = useRef(true);
  useEffect(() => {
    let cancelled = false;
    // Reset guards so the filter/tab effects skip on StrictMode's second run
    isInitialLoad.current = true;
    isInitialTabRender.current = true;
    const run = async () => {
      const gen = ++fetchGenRef.current;
      setLoading(true);
      setLoadingCounts(true);
      setHasMore(false);
      setOffset(0);
      try {
        const result = await loadInitialQueueData(
          activeTab,
          PAGE_SIZE,
          {
            date: filterDate || null,
            schedulerId: filterSchedulerId || null,
            location: filterLocation || null,
            searchTerm: debouncedSearch || null,
          }
        );
        if (cancelled) return;
        if (countsRequest.current === 0) setTabCounts(result.counts);
        if (gen !== fetchGenRef.current) return;
        setAppointments(result.appointments);
        setHasMore(result.appointments.length === PAGE_SIZE);
      } catch (err) {
        if (cancelled || gen !== fetchGenRef.current) return;
        console.error('Failed to load initial queue data:', err);
        setAppointments([]);
        setHasMore(false);
      } finally {
        if (!cancelled && gen === fetchGenRef.current) {
          setLoading(false);
        }
        if (!cancelled && countsRequest.current === 0) setLoadingCounts(false);
      }
    };
    run();
    return () => {
      cancelled = true;
      // Reset guards on cleanup so StrictMode's re-invocation of filter/tab
      // effects treats them as initial renders (i.e. returns early).
      isInitialLoad.current = true;
      isInitialTabRender.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Re-fetch everything when filters change (after initial mount) */
  useEffect(() => {
    if (isInitialLoad.current) {
      isInitialLoad.current = false;
      return;
    }
    refreshCounts(filterDate, filterSchedulerId, filterLocation);
  }, [filterDate, filterSchedulerId, filterLocation, refreshCounts]);

  /* Re-fetch appointments when tab changes (after initial mount) */
  useEffect(() => {
    if (isInitialTabRender.current) {
      isInitialTabRender.current = false;
      return;
    }
    fetchAppointments(activeTab, filterDate, filterSchedulerId, filterLocation, debouncedSearch);
  }, [activeTab, filterDate, filterSchedulerId, filterLocation, debouncedSearch, fetchAppointments]);

  /* Load next page — called automatically by IntersectionObserver */
  const handleLoadMore = useCallback(async () => {
    // Guard: skip if a load is already in-flight or there is nothing more
    if (loadingMoreRef.current || !hasMore) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const gen = fetchGenRef.current;
    const nextOffset = offset + PAGE_SIZE;
    try {
      const data = await searchByStatus(activeTab, nextOffset, PAGE_SIZE, {
        date: filterDate || null,
        schedulerId: filterSchedulerId || null,
        location: filterLocation || null,
        searchTerm: debouncedSearch || null,
      });
      if (gen !== fetchGenRef.current) return;
      setAppointments((prev) => [...prev, ...(data || [])]);
      setHasMore((data?.length ?? 0) === PAGE_SIZE);
      setOffset(nextOffset);
    } catch (err) {
      console.error('Failed to load more appointments:', err);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [activeTab, offset, hasMore, filterDate, filterSchedulerId, filterLocation, debouncedSearch]);

  /* IntersectionObserver — auto-trigger next page when sentinel enters viewport */
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) handleLoadMore(); },
      { rootMargin: '120px', threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [handleLoadMore]);

  const rows = appointments;

  /* Allow clicking the active tab to refresh data */
  const handleTabChange = (key) => {
    if (key === activeTab) {
      // Same tab clicked — force refresh
      fetchAppointments(key, filterDate, filterSchedulerId, filterLocation, debouncedSearch);
      refreshCounts(filterDate, filterSchedulerId, filterLocation);
    } else {
      setActiveTab(key);
    }
  };

  return (
    <div data-tutorial-view="appointment-queue" className="bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700">

      {/* ─── Tabs ─── */}
      <div {...tutorialStep("status", "Appointment queue", "Choose a status to see the bookings at that stage. Open a row for its purpose, requirements, and available actions.")} className="flex border-b border-neutral-200 dark:border-neutral-700 overflow-x-auto overflow-y-hidden min-h-[48px]">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => handleTabChange(tab.key)}
            className={`flex items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors border-b-2 -mb-px whitespace-nowrap ${
              activeTab === tab.key
                ? 'border-primary-500 text-primary-600 dark:text-primary-400'
                : 'border-transparent text-secondary-500 dark:text-neutral-400 hover:text-secondary-700 dark:hover:text-neutral-300'
            }`}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={tab.icon} />
            </svg>
            {tab.label}
            {loadingCounts ? (
              <span className={`ml-0.5 px-1.5 py-0.5 text-xs rounded-full font-semibold animate-pulse ${
                activeTab === tab.key
                  ? 'bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400'
                  : 'bg-neutral-100 dark:bg-neutral-700 text-secondary-500 dark:text-neutral-400'
              }`}>
                —
              </span>
            ) : (
              tabCounts[tab.key] !== undefined && (
                <span className={`ml-0.5 px-1.5 py-0.5 text-xs rounded-full font-semibold ${
                  activeTab === tab.key
                    ? 'bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400'
                    : 'bg-neutral-100 dark:bg-neutral-700 text-secondary-500 dark:text-neutral-400'
                }`}>
                  {formatCount(tabCounts[tab.key])}
                </span>
              )
            )}
          </button>
        ))}
      </div>

      {/* ─── Inline Filters ─── */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 px-3 py-2 border-b border-neutral-100 dark:border-neutral-700/60">
        {/* Search */}
        <div className="relative flex-1">
          <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-secondary-400 dark:text-neutral-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="text"
            placeholder="Search by name, ID, or email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1 text-xs bg-neutral-50 dark:bg-neutral-700 border border-neutral-200 dark:border-neutral-600 rounded-md text-secondary-800 dark:text-white placeholder-secondary-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-1 focus:ring-primary-500 focus:border-primary-500"
          />
        </div>

        {/* Date filter */}
        <div className="flex items-center gap-1">
          <div className="relative">
            <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-secondary-400 dark:text-neutral-500 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <input
              type="date"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className="pl-8 pr-3 py-1 text-xs bg-neutral-50 dark:bg-neutral-700 border border-neutral-200 dark:border-neutral-600 rounded-md text-secondary-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-primary-500 focus:border-primary-500"
            />
          </div>
          {filterDate && (
            <button
              onClick={() => setFilterDate('')}
              title="Clear date filter"
              className="p-1 rounded text-secondary-400 dark:text-neutral-500 hover:text-secondary-600 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>

        {/* Scheduler filter */}
        <div className="relative">
          <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-secondary-400 dark:text-neutral-500 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
          </svg>
          <select
            value={filterSchedulerId}
            onChange={(e) => setFilterSchedulerId(e.target.value)}
            className="pl-8 pr-6 py-1 text-xs bg-neutral-50 dark:bg-neutral-700 border border-neutral-200 dark:border-neutral-600 rounded-md text-secondary-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-primary-500 focus:border-primary-500 appearance-none max-w-[180px]"
          >
            <option value="">All Schedulers</option>
            {schedulers.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </div>

        {/* Location filter */}
        <div className="relative">
          <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-secondary-400 dark:text-neutral-500 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
          <select
            {...tutorialStep("location", "Clinic location", "Narrow the queue by clinic location. Choose a scheduler or date to narrow it further.")}
            value={filterLocation}
            onChange={(e) => setFilterLocation(e.target.value)}
            className="pl-8 pr-6 py-1 text-xs bg-neutral-50 dark:bg-neutral-700 border border-neutral-200 dark:border-neutral-600 rounded-md text-secondary-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-primary-500 focus:border-primary-500 appearance-none"
          >
            {allowedLocations.length > 1 && <option value="">All Locations</option>}
            {allowedLocations.includes('Arlegui') && <option value="Arlegui">Arlegui</option>}
            {allowedLocations.includes('Casal') && <option value="Casal">Casal</option>}
            {allowedLocations.includes('QuezonCity') && <option value="QuezonCity">Quezon City</option>}
          </select>
        </div>

        {/* Clear filters button — only when any filter active */}
        {(filterDate || filterSchedulerId || filterLocation) && (
          <button
            onClick={() => { setFilterDate(''); setFilterSchedulerId(''); setFilterLocation(''); }}
            className="px-2 py-1 text-xs bg-error-50 dark:bg-error-900/20 border border-error-200 dark:border-error-800 rounded-md text-error-600 dark:text-error-400 hover:bg-error-100 dark:hover:bg-error-900/40 transition-colors whitespace-nowrap"
          >
            Clear Filters
          </button>
        )}

        {/* Result count + refresh */}
        <button
          onClick={() => { fetchAppointments(activeTab, filterDate, filterSchedulerId, filterLocation); refreshCounts(filterDate, filterSchedulerId, filterLocation); }}
          className="px-2 py-1 text-xs bg-neutral-50 dark:bg-neutral-700 border border-neutral-200 dark:border-neutral-600 rounded-md text-secondary-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-600 transition-colors"
        >
          Refresh
        </button>
        <span className="text-xs text-secondary-400 dark:text-neutral-500 whitespace-nowrap">
          {rows.length} result{rows.length !== 1 ? 's' : ''}
        </span>
      </div>

      {/* ─── Table ─── */}
      <div className="overflow-x-auto">
        {loading ? (
          <div className="px-4 py-12 text-center">
            <div className="animate-spin mx-auto w-6 h-6 rounded-full border-2 border-current/20 border-t-current text-primary-500 mb-2" />
            <p className="text-xs text-secondary-400 dark:text-neutral-500">Loading appointments...</p>
          </div>
        ) : (
          <>
          <div className="space-y-px">
            {/* Headers */}
            {/* Column alignment: Patient (text-left) | Scheduled (text-left) | Session (text-center) | Status (text-center) | Purpose (text-right) */}
            {/* To change positions: edit className text-left/text-center/text-right in each header div */}
            <div className={`sticky top-0 z-10 bg-neutral-50/60 dark:bg-neutral-700/30 grid ${QUEUE_GRID_COLS} gap-4 px-4 py-2.5 border-b border-neutral-200 dark:border-neutral-700`}>
              <div className="text-left text-xs font-bold text-secondary-700 dark:text-neutral-200 uppercase tracking-wider">Patient</div>
              <div className="text-left text-xs font-bold text-secondary-700 dark:text-neutral-200 uppercase tracking-wider">Scheduled</div>
              <div className="text-left text-xs font-bold text-secondary-700 dark:text-neutral-200 uppercase tracking-wider">Session</div>
              <div className="text-left text-xs font-bold text-secondary-700 dark:text-neutral-200 uppercase tracking-wider">Status</div>
              <div className="text-left text-xs font-bold text-secondary-700 dark:text-neutral-200 uppercase tracking-wider">Purpose</div>
            </div>

            {/* Rows */}
            {rows.length > 0 ? rows.map((apt) => {
              const initials = (apt.patientName || '')
                .split(' ')
                .map((n) => n[0])
                .join('')
                .toUpperCase()
                .slice(0, 2) || '—';
              
              return (
                <div
                  key={apt.id}
                  onClick={() => onViewDetails?.(apt)}
                  className={`hover:bg-primary-50/40 dark:hover:bg-neutral-700/30 cursor-pointer transition-colors grid ${QUEUE_GRID_COLS} gap-4 items-center px-4 py-2 border-b border-neutral-100 dark:border-neutral-700/40`}
                >
                  {/* Avatar + Patient Info */}
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-primary-500 dark:bg-primary-600 flex-shrink-0 flex items-center justify-center">
                      <span className="text-xs font-bold text-white">{initials}</span>
                    </div>
                    <div className="flex-1 min-w-0" style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                      <p style={{ margin: 0, lineHeight: 1.2 }} className="text-xs font-semibold text-secondary-900 dark:text-neutral-100 font-mono">
                        {apt.patientIdentifier ?? apt.patientId}
                      </p>
                      {apt.patientName && (
                        <p style={{ margin: 0, lineHeight: 1.2 }} className="text-xs text-secondary-700 dark:text-neutral-300">
                          {apt.patientName}
                        </p>
                      )}
                          {apt.patientProfileType && (
                            <span className={`mt-0.5 inline-flex w-fit px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              apt.patientProfileType === 'Student'
                                ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                                : apt.patientProfileType === 'Employee'
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                                  : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                            }`}>
                              {apt.patientProfileType}
                            </span>
                          )}
                    </div>
                  </div>

                  {/* Scheduled */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                    {apt.scheduledDate ? (
                      <>
                        <p style={{ margin: 0, lineHeight: 1.2 }} className="text-xs font-semibold text-secondary-900 dark:text-neutral-100">
                          {new Date(apt.scheduledDate).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })}
                        </p>
                        {apt.schedulerLabel && (
                          <p style={{ margin: 0, lineHeight: 1.2 }} className="text-xs text-secondary-700 dark:text-neutral-300">{apt.schedulerLabel}</p>
                        )}
                      </>
                    ) : (
                      <span style={{ margin: 0, lineHeight: 1.2 }} className="text-xs text-secondary-600 dark:text-neutral-400">—</span>
                    )}
                  </div>

                  {/* Session - Change position: flex justify-start (left) / justify-center (center) / justify-end (right) */}
                  <div className="flex justify-start">
                    <span className={`inline-block px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${SESSION_STYLES[apt.session] || 'bg-neutral-100 dark:bg-neutral-700 text-secondary-700 dark:text-neutral-200'}`}>
                      {apt.session}
                    </span>
                  </div>

                  {/* Status - Change position: flex justify-start (left) / justify-center (center) / justify-end (right) */}
                  <div className="flex justify-start">
                    <span className={`inline-block px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${STATUS_STYLES[apt.status] || 'bg-neutral-100 text-neutral-700'}`}>
                      {apt.status}
                      {apt.status === 'Scheduled' && !apt.arrived_at && apt.scheduledDate &&
                        new Date(apt.scheduledDate).toLocaleDateString('sv-SE', { timeZone: 'Asia/Manila' }) <
                        new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Manila' }) && ' - Potential no-show'}
                    </span>
                  </div>

                  {/* Purpose - Change position: text-center (center) → text-left (left) / text-right (right) */}
                  <div className="text-xs text-secondary-800 dark:text-neutral-200 truncate text-left">
                    {apt.purpose ? (
                      <span title={apt.purpose}>{apt.purpose.length > 40 ? apt.purpose.slice(0, 40) + '…' : apt.purpose}</span>
                    ) : '—'}
                  </div>
                </div>
              );
            }) : (
              <div className="px-4 py-12 text-center">
                <svg className="mx-auto w-8 h-8 text-secondary-300 dark:text-neutral-600 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
                <p className="text-sm font-medium text-secondary-500 dark:text-neutral-400">No appointments found</p>
                <p className="text-xs text-secondary-400 dark:text-neutral-500 mt-0.5">
                  {filterDate || filterSchedulerId || filterLocation
                    ? 'Try adjusting or clearing the active filters'
                    : `No ${activeTab} appointments at the moment`}
                </p>
              </div>
            )}
          </div>

          </>
        )}
      </div>

      {/* ─── Infinite scroll sentinel ─── */}
      {/* Sits outside overflow-x-auto so the vertical IntersectionObserver fires correctly */}
      {hasMore && <div ref={sentinelRef} className="h-px" aria-hidden />}
      {loadingMore && (
        <div className="py-3 flex justify-center border-t border-neutral-100 dark:border-neutral-700/60">
          <div className="animate-spin w-4 h-4 rounded-full border-2 border-current/20 border-t-current text-primary-500" />
        </div>
      )}
    </div>
  );
});

export default AppointmentQueue;
