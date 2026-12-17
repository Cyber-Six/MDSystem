import { tutorialStep } from '../../tutorial/tutorial-steps';
import React, { useState, useEffect, useRef, useCallback, lazy, Suspense, useMemo } from 'react';
import { searchPatients } from '../../services/patient-search-service';
import { usePatientTabs } from '../../context/patient-tabs-context';
import { usePermissions } from '../../context/permissions-context';
import { useBanner } from '../../context/use-banner';
import SearchBar from './components/search-bar';
import SearchResultsList from './components/search-results-list';
import PatientInitialBadge from './components/patient-initial-badge';
import { canExpandPatientDetails, SUPERIOR_DETAILS_DENIED_CUE } from './superior-access';

const PatientRecordView = lazy(() => import('./patient-record-view.jsx'));

// ── Change this value to adjust the search debounce delay ───────────────────
const SEARCH_DEBOUNCE_MS = 500;

const TabLoader = () => (
  <div className="flex items-center justify-center py-24">
    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600"></div>
  </div>
);

export default function SearchPatientView() {
  const { tabs, activeTabId, openTab, closeTab, setActiveTabId, switchToSearch, reorderTabs } = usePatientTabs();
  const {
    branch: roleBranch,
    isLoading: permissionsLoading,
    hasPermission,
    isAdmin,
    searchPatientPermissionFlags,
  } = usePermissions();
  const { showBanner } = useBanner();

  // ── Search state ────────────────────────────────────────────────────────────
  const [searchTerm, setSearchTerm] = useState('');
  const [results, setResults]       = useState([]);
  const [isLoading, setIsLoading]   = useState(false);
  const [error, setError]           = useState(null);
  const [authError, setAuthError]   = useState(null);
  const [enforcedBranch, setEnforcedBranch] = useState(null);
  const [hasFired, setHasFired]     = useState(false);
  const [focusedIdx, setFocusedIdx] = useState(-1);
  const inputRef = useRef(null);
  const listRef  = useRef(null);
  const searchRequestIdRef = useRef(0);

  const selectedIdentities = null;

  // Resolve authoritative branch from authenticated RoleManagement context.
  useEffect(() => {
    if (permissionsLoading) return;

    if (!roleBranch) {
      setEnforcedBranch(null);
      setAuthError('Unauthorized: your staff branch/designation is missing. Please contact an administrator.');
      return;
    }

    setEnforcedBranch(roleBranch);
    setAuthError(null);
  }, [roleBranch, permissionsLoading]);

  // ── Drag-to-reorder state ─────────────────────────────────────────────────
  const [draggedTabId, setDraggedTabId] = useState(null);
  const [dragOverTabId, setDragOverTabId] = useState(null);

  // ── Open patient record directly in a tab ─────────────────────────────────
  const canViewSuperiorDetails = isAdmin || hasPermission('superiorAccess');

  const patientTabPermissions = searchPatientPermissionFlags;

  const defaultPatientRecordSection = useMemo(() => {
    if (patientTabPermissions.profile_allow_view) return 'personal';
    if (patientTabPermissions.dental_allow_view && !patientTabPermissions.emr_allow_view) return 'dental';
    if (patientTabPermissions.emr_allow_view) return 'medical';
    if (patientTabPermissions.consultation_allow_view) return 'consultation';
    if (patientTabPermissions.appointment_allow_view_records) return 'appointments';
    if (patientTabPermissions.medicine_request_allow_view) return 'medicines';
    if (patientTabPermissions.document_allow_view) return 'documents';
    return null;
  }, [patientTabPermissions]);

  const handleSelectPatient = useCallback((patient) => {
    if (!canExpandPatientDetails(patient, canViewSuperiorDetails)) {
      showBanner({
        type: 'error',
        message: SUPERIOR_DETAILS_DENIED_CUE,
        duration: 5000,
      });
      return;
    }

    if (!defaultPatientRecordSection) {
      showBanner({
        type: 'error',
        message: 'No patient record tabs are enabled for your account. Contact an administrator.',
        duration: 5000,
      });
      return;
    }

    openTab(patient, defaultPatientRecordSection);
  }, [openTab, showBanner, canViewSuperiorDetails, defaultPatientRecordSection]);

  // ── Debounced search (shows loader immediately, waits before API call) ────
  useEffect(() => {
    const trimmed = searchTerm.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setHasFired(false);
      setFocusedIdx(-1);
      setIsLoading(false);
      return;
    }

    // Never allow branch to be supplied by user input in this component.
    if (permissionsLoading) {
      setIsLoading(false);
      return;
    }

    if (authError || !enforcedBranch) {
      setResults([]);
      setHasFired(true);
      setFocusedIdx(-1);
      setIsLoading(false);
      return;
    }

    // Show loader immediately while waiting for debounce
    const requestId = ++searchRequestIdRef.current;
    setIsLoading(true);
    setHasFired(true);
    setError(null);
    setFocusedIdx(-1);

    const timer = setTimeout(async () => {
      try {
        const data = await searchPatients(trimmed, 15, enforcedBranch, selectedIdentities, true);
        if (requestId !== searchRequestIdRef.current) return;
        setResults(data);
      } catch (err) {
        if (requestId !== searchRequestIdRef.current) return;
        setError(err.message || 'Search failed');
        setResults([]);
      } finally {
        if (requestId === searchRequestIdRef.current) setIsLoading(false);
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      searchRequestIdRef.current += 1;
    };
  }, [searchTerm, selectedIdentities, permissionsLoading, authError, enforcedBranch]);

  // Backend now receives identity filters directly; keep result set as-is.
  const filtered = results;

  // ── Keyboard nav ──────────────────────────────────────────────────────────
  const handleKeyDown = useCallback(
    (e) => {
      if (!filtered.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIdx((i) => Math.min(i + 1, filtered.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIdx((i) => Math.max(i - 1, 0));
      } else if (e.key === 'Enter' && focusedIdx >= 0) {
        e.preventDefault();
        handleSelectPatient(filtered[focusedIdx]);
      } else if (e.key === 'Escape') {
        setSearchTerm('');
      }
    },
    [filtered, focusedIdx, handleSelectPatient]
  );

  // Scroll focused row into view
  useEffect(() => {
    if (focusedIdx < 0 || !listRef.current) return;
    const row = listRef.current.children[focusedIdx];
    row?.scrollIntoView({ block: 'nearest' });
  }, [focusedIdx]);

  // Check if we're showing search view (no active patient tab)
  const isSearchActive = activeTabId === null;

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div data-tutorial-page="search" data-tutorial-view="search" className="space-y-0">
      {/* ── Chrome-like Tab Bar ─────────────────────────────────────────────── */}
      <div {...tutorialStep("tabs", "Search and open records", "Return to Search from this bar. Any patient records you open as tabs stay available here while you work.")} className="bg-neutral-100 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-700 flex items-end overflow-x-auto">
        {/* Search tab (always first, not closable) */}
        <button
          onClick={switchToSearch}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap border-r border-neutral-200 dark:border-neutral-700 transition-colors rounded-t-lg ${
            isSearchActive
              ? 'bg-white dark:bg-neutral-800 text-navigation-ink dark:text-white shadow-[inset_0_2px] shadow-navigation dark:shadow-primary-500'
              : 'text-secondary-500 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-800/50'
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          Search
        </button>

        {/* Patient tabs */}
        {tabs.map((tab) => (
          <div
            key={tab.id}
            draggable
            onDragStart={(e) => {
              setDraggedTabId(tab.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (tab.id !== draggedTabId) setDragOverTabId(tab.id);
            }}
            onDragLeave={() => setDragOverTabId(null)}
            onDrop={(e) => {
              e.preventDefault();
              if (draggedTabId && draggedTabId !== tab.id) {
                reorderTabs(draggedTabId, tab.id);
              }
              setDraggedTabId(null);
              setDragOverTabId(null);
            }}
            onDragEnd={() => {
              setDraggedTabId(null);
              setDragOverTabId(null);
            }}
            className={`flex items-center gap-1 pl-3 pr-1 py-2.5 text-sm whitespace-nowrap border-r border-neutral-200 dark:border-neutral-700 transition-colors rounded-t-lg group max-w-[220px] cursor-grab active:cursor-grabbing select-none ${
              activeTabId === tab.id
                ? 'bg-white dark:bg-neutral-800 text-navigation-ink dark:text-white shadow-[inset_0_2px] shadow-navigation dark:shadow-primary-500'
                : 'text-secondary-500 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-800/50'
            } ${draggedTabId === tab.id ? 'opacity-40' : ''} ${
              dragOverTabId === tab.id ? 'border-l-2 border-l-primary-400' : ''
            }`}
          >
            <button
              onClick={() => setActiveTabId(tab.id)}
              className="flex items-center gap-1.5 min-w-0 flex-1"
              title={`${tab.patientName} - ${tab.label}`}
            >
              <PatientInitialBadge initials={tab.patientName.charAt(0)} size="sm" />
              <span className="truncate font-medium text-xs">
                {tab.patientName}
              </span>
              <span className="text-[10px] text-secondary-400 dark:text-neutral-500 flex-shrink-0">
                {tab.label}
              </span>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                closeTab(tab.id);
              }}
              className="p-0.5 rounded hover:bg-neutral-200 dark:hover:bg-neutral-600 text-secondary-400 hover:text-secondary-700 dark:text-neutral-500 dark:hover:text-neutral-200 opacity-0 group-hover:opacity-100 transition-all flex-shrink-0"
              title="Close tab"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        ))}
      </div>

      {/* ── Tab Content ────────────────────────────────────────────────────── */}
      <div className="pt-3">
        {/* Search view */}
        {isSearchActive && (
          <div data-tutorial-view="patient-search-results" className="space-y-3">
            <SearchBar
              searchTerm={searchTerm}
              onSearchTermChange={setSearchTerm}
              isLoading={isLoading}
              resultCount={filtered.length}
              onKeyDown={handleKeyDown}
              inputRef={inputRef}
            />

            {/* Error message */}
            {(authError || error) && (
              <div className="bg-error-50 dark:bg-error-900/20 border border-error-200 dark:border-error-800 rounded-lg p-3 text-sm text-error-700 dark:text-error-400">
                {authError || error}
              </div>
            )}

            {/* Results */}
            <SearchResultsList
              patients={filtered}
              hasFired={hasFired}
              isLoading={isLoading}
              error={null}
              searchTerm={searchTerm}
              focusedIdx={focusedIdx}
              selectedPatientId={null}
              onSelectPatient={handleSelectPatient}
              listRef={listRef}
            />

            {/* Empty state before any search */}
            {!hasFired && !isLoading && (
              <div className="bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700 p-12 text-center">
                <svg className="w-12 h-12 mx-auto rounded-2xl bg-[#e8f2f6] p-2.5 text-[#225b7e] dark:bg-transparent dark:p-0 dark:text-neutral-700 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <p className="text-sm font-semibold text-secondary-800 dark:font-medium dark:text-neutral-400">Search for a patient</p>
                <p className="text-xs text-secondary-400 dark:text-neutral-500 mt-1">Enter a name, student/employee ID, or email</p>
              </div>
            )}
          </div>
        )}

        {/* Patient record tabs (render all, show only active for state retention) */}
        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={activeTabId === tab.id ? '' : 'hidden'}
          >
            <Suspense fallback={<TabLoader />}>
              <PatientRecordView
                patientId={tab.patientId}
                initialTab={tab.section}
                embedded
                permissions={patientTabPermissions}
              />
            </Suspense>
          </div>
        ))}
      </div>
    </div>
  );
}
