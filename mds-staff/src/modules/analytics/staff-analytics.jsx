import { tutorialStep } from '../../tutorial/tutorial-steps';
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { usePermissions } from '../../context/permissions-context';
import { useSettings } from '../../context/settings-context';
import AnalyticsFilterBar from './components/analytics-filter-bar';
import { Download } from 'lucide-react';
import ModuleHeader from '../../components/ui/ModuleHeader';
import AnalyticsChartCard from './components/analytics-chart-card';
import { hasMetricData } from './components/metric-data';
import AnalyticsSummaryCards from './components/analytics-summary-cards';
import AnalyticsExportModal from './components/analytics-export-modal';
import { readPersistedViewState, writePersistedViewState } from '../../utils/persistent-view-state';
import {
  fetchAvailableQueries,
  canExportAnalytics,
  fetchMultipleQueries,
  fetchFilterOptions,
  QUERY_CATEGORIES,
  CHART_TYPE_MAP,
  getDateRangeForPeriod,
} from './analytics-service';       

// ── All query keys ───────────────────────────────────────────────────────────

const ALL_QUERY_KEYS = Object.keys(CHART_TYPE_MAP);

// Demographics dimension sub-filter. 'all' stays as a query bucket (used by the Overview
// fetch and the export presets) but is no longer offered as its own sub-section.
const DEMOGRAPHIC_DIMENSIONS = [
  { key: 'all',        label: 'All' },
  { key: 'population', label: 'Population' },
  { key: 'sex',        label: 'Sex' },
  { key: 'age',        label: 'Age groups' },
  { key: 'studentType', label: 'Student type' },
  { key: 'department', label: 'Department' },
  { key: 'program',    label: 'Program' },
  { key: 'matrix',     label: 'Cross-dimensional' },
];
const DIMENSION_TABS = DEMOGRAPHIC_DIMENSIONS.filter((dimension) => dimension.key !== 'all');
const DEFAULT_DIMENSION = 'population';

const DEMOGRAPHIC_DIMENSION_QUERIES = {
  all:        QUERY_CATEGORIES.demographics?.queries || [],
  sex:        ['patients-by-sex', 'consultations-by-sex', 'top-diagnoses-by-sex'],
  age:        ['patients-by-age-group', 'consultations-by-age-group', 'bmi-by-age-group', 'diagnoses-by-age-group'],
  studentType: ['students-by-type'],
  population: ['patients-by-population', 'patient-population-by-branch'],
  department: ['patients-by-department', 'patients-by-position', 'patients-by-employment-category', 'consultations-by-department', 'lifestyle-risks-by-department'],
  program:    ['patients-by-program', 'consultations-by-program'],
  matrix:     ['sex-age-group-matrix', 'diagnoses-sex-age'],
};

// Five top-level sections instead of eleven category tabs. Each section maps onto the
// existing categories, so fetching and caching are unchanged.
const SECTIONS = [
  { key: 'overview', label: 'Overview', categories: ['all'] },
  { key: 'clinical', label: 'Clinical', categories: ['consultations', 'diagnoses', 'vitals', 'clinical', 'lifestyle', 'emr'] },
  { key: 'appointments', label: 'Appointments', categories: ['appointments'] },
  { key: 'inventory', label: 'Inventory', categories: ['inventory'] },
  { key: 'patients', label: 'Patients', categories: ['general', 'demographics'] },
];
const SUB_SECTION_LABELS = {
  vitals: 'Vital signs',
  clinical: 'Clinical data',
  lifestyle: 'Lifestyle & allergies',
  general: 'Population',
};
const getSectionForCategory = (category) => (
  SECTIONS.find((section) => section.categories.includes(category))?.key ?? 'clinical'
);

const ANALYTICS_CATEGORY_STORAGE_KEY = 'mds_staff_analytics_active_category';
const ANALYTICS_DIMENSION_STORAGE_KEY = 'mds_staff_analytics_demographic_dimension';
const ANALYTICS_CATEGORY_KEYS = ['all', ...Object.keys(QUERY_CATEGORIES)];
const ANALYTICS_DIMENSION_KEYS = DIMENSION_TABS.map((dimension) => dimension.key);
const isAnalyticsCategory = (value) => ANALYTICS_CATEGORY_KEYS.includes(value);
const isAnalyticsDimension = (value) => ANALYTICS_DIMENSION_KEYS.includes(value);

/* Neutral segmented switcher for sub-sections (same style as the Notifications recipient toggle). */
function SubSectionSwitch({ options, activeKey, onChange, ariaLabel }) {
  return (
    <div className="max-w-full overflow-x-auto">
      <div role="group" aria-label={ariaLabel} className="flex h-7 w-fit min-w-max items-center gap-0.5 rounded-md bg-neutral-100 p-0.5 dark:bg-neutral-700/50">
        {options.map((option) => {
          const active = option.key === activeKey;
          return (
            <button
              key={option.key}
              type="button"
              aria-pressed={active}
              disabled={option.disabled}
              title={option.disabled ? 'Unavailable on the current backend' : undefined}
              onClick={() => onChange(option.key)}
              className={`flex h-6 cursor-pointer items-center whitespace-nowrap rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-40 ${
                active
                  ? 'bg-white text-secondary-800 shadow-sm dark:bg-neutral-600 dark:text-white'
                  : 'text-secondary-500 hover:text-secondary-700 dark:text-neutral-400 dark:hover:text-neutral-300'
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── Default tab (lightest load for RPi) ──────────────────────────────────────

const DEFAULT_CATEGORY = 'consultations';

/**
 * Returns the query keys that need to be fetched for a given category + dimension.
 */
function getQueriesForCategory(category, demoDimension = 'all') {
  if (category === 'all') return ALL_QUERY_KEYS;
  if (category === 'demographics') {
    return DEMOGRAPHIC_DIMENSION_QUERIES[demoDimension] || QUERY_CATEGORIES.demographics?.queries || [];
  }
  return QUERY_CATEGORIES[category]?.queries || [];
}

function toReadableChartTitle(queryKey = '') {
  return String(queryKey || '')
    .split('-')
    .filter(Boolean)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ')
    .trim();
}

function resolveMetadataChartTitle(metricResult, fallbackQueryKey = '') {
  const metadataTitle = metricResult?.data?.chartContext?.title;
  if (typeof metadataTitle === 'string' && metadataTitle.trim()) {
    return metadataTitle.trim();
  }

  const fallbackKey =
    metricResult?.dataType ||
    metricResult?.canonicalDataType ||
    metricResult?.data?.chartContext?.key ||
    fallbackQueryKey;

  return toReadableChartTitle(fallbackKey) || 'Analytics';
}

/**
 * Staff Analytics View
 * Lazy-loads analytics data per category tab to reduce server load.
 * Results are cached — switching tabs does not re-fetch unless filters change.
 */
const StaffAnalytics = () => {
  const defaults = getDateRangeForPeriod('monthly');
  const { branch: permBranch, allowedBranches, isAdmin } = usePermissions();
  const { isDarkMode } = useSettings();
  const [branch, setBranch] = useState(() => permBranch || 'Both');
  const [startDate, setStartDate] = useState(defaults.startDate);
  const [endDate, setEndDate] = useState(defaults.endDate);
  const [groupBy, setGroupBy] = useState('monthly');
  const [activeCategory, setActiveCategory] = useState(() => (
    readPersistedViewState(ANALYTICS_CATEGORY_STORAGE_KEY, DEFAULT_CATEGORY, isAnalyticsCategory)
  ));
  const [demographicDimension, setDemographicDimension] = useState(() => (
    readPersistedViewState(ANALYTICS_DIMENSION_STORAGE_KEY, DEFAULT_DIMENSION, isAnalyticsDimension)
  ));

  // Department / sex filter (global across analytics categories)
  const [population, setPopulation] = useState('All');
  const [programId, setProgramId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [positionId, setPositionId] = useState('');
  const [ageGroup, setAgeGroup] = useState('');
  const [selectedSex, setSelectedSex] = useState('');
  const [filterOptions, setFilterOptions] = useState({ departments: [], sexes: [] });
  const [supportedQueryKeys, setSupportedQueryKeys] = useState(() => new Set(ALL_QUERY_KEYS));
  const [queryCatalogReady, setQueryCatalogReady] = useState(false);

  // Cache: Map<queryKey, result> — persists across tab switches, cleared on filter change
  const [cache, setCache] = useState(new Map());
  // Track which categories have been fetched for the current filter combo
  const [fetchedCategories, setFetchedCategories] = useState(new Set());
  const [loading, setLoading] = useState(false);
  const [initialLoad, setInitialLoad] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  const [canExport, setCanExport] = useState(isAdmin);
  const abortRef = useRef(0);

  useEffect(() => {
    if (!isAnalyticsCategory(activeCategory)) return;
    writePersistedViewState(ANALYTICS_CATEGORY_STORAGE_KEY, activeCategory);
  }, [activeCategory]);

  useEffect(() => {
    if (!isAnalyticsDimension(demographicDimension)) return;
    writePersistedViewState(ANALYTICS_DIMENSION_STORAGE_KEY, demographicDimension);
  }, [demographicDimension]);

  // Sync branch when permissions finish loading
  useEffect(() => {
    if (permBranch && !isAdmin && branch === 'Both' && permBranch !== 'Both') {
      changeBranch(permBranch);
    }
  }, [permBranch]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let active = true;
    if (isAdmin) {
      setCanExport(true);
      return () => { active = false; };
    }
    canExportAnalytics().then((allowed) => {
      if (active) setCanExport(allowed);
    });
    return () => { active = false; };
  }, [isAdmin]);

  // Load backend-supported analytics query keys so the UI does not request unknown metrics.
  useEffect(() => {
    const loadSupportedQueries = async () => {
      try {
        const queries = await fetchAvailableQueries();
        const supported = new Set(
          (Array.isArray(queries) ? queries : [])
            .map((entry) => {
              if (typeof entry === 'string') return entry;
              if (entry && typeof entry === 'object') return entry.name;
              return '';
            })
            .map((value) => String(value || '').trim())
            .filter(Boolean)
        );

        if (supported.size > 0) {
          setSupportedQueryKeys(supported);
        }
      } catch (error) {
        console.error('Failed to load available analytics queries:', error);
      } finally {
        setQueryCatalogReady(true);
      }
    };

    loadSupportedQueries();
  }, []);

  useEffect(() => {
    let current = true;
    setFilterOptions({});
    fetchFilterOptions(branch).then(options => {
      if (current) setFilterOptions(options);
    }).catch(() => {
      if (current) setFilterOptions({ error: true });
    });
    return () => { current = false; };
  }, [branch]);

  const activeFilters = useMemo(() => ({
    population, programId, departmentId, positionId, ageGroup, sex: selectedSex,
  }), [population, programId, departmentId, positionId, ageGroup, selectedSex]);

  function changeBranch(nextBranch) {
    setProgramId('');
    setDepartmentId('');
    setPositionId('');
    setFilterOptions({});
    setBranch(nextBranch);
  }

  function changePopulation(nextPopulation) {
    if (nextPopulation === 'Student') {
      setDepartmentId('');
      setPositionId('');
    }
    if (nextPopulation === 'Employee') setProgramId('');
    setPopulation(nextPopulation);
  }

  const getSupportedQueriesForCategory = useCallback((category, demoDimension = 'all') => {
    const categoryQueries = getQueriesForCategory(category, demoDimension);
    if (!supportedQueryKeys || supportedQueryKeys.size === 0) return categoryQueries;
    return categoryQueries.filter((queryKey) => supportedQueryKeys.has(queryKey));
  }, [supportedQueryKeys]);

  // Current visible queries based on active tab + dimension
  const visibleQueries = useMemo(() => {
    if (!queryCatalogReady) return [];
    return getSupportedQueriesForCategory(activeCategory, demographicDimension);
  }, [activeCategory, demographicDimension, getSupportedQueriesForCategory, queryCatalogReady]);

  const supportedDemographicDimensions = useMemo(() => {
    if (!queryCatalogReady) return DIMENSION_TABS;
    return DIMENSION_TABS.filter(
      (dimension) => getSupportedQueriesForCategory('demographics', dimension.key).length > 0
    );
  }, [getSupportedQueriesForCategory, queryCatalogReady]);

  /**
   * Fetch only the missing queries for a given list of query keys.
   * Merges results into the cache. Skips already-cached keys.
   */
  const fetchQueries = useCallback(async (queryKeys, opts = {}) => {
    const missing = opts.force
      ? queryKeys
      : queryKeys.filter(k => !cache.has(k));

    if (missing.length === 0) return; // all cached

    const reqId = ++abortRef.current;
    setLoading(true);
    try {
      const data = await fetchMultipleQueries(missing, branch, startDate, endDate, groupBy, opts.filters);
      if (reqId !== abortRef.current) return; // stale

      setCache(prev => {
        const next = new Map(prev);
        for (const [key, value] of data.entries()) {
          next.set(key, value);
        }
        return next;
      });
      setInitialLoad(false);
    } catch {
      // Individual errors handled in fetchMultipleQueries
    } finally {
      if (reqId === abortRef.current) setLoading(false);
    }
  }, [branch, startDate, endDate, groupBy, cache]);

  /**
   * Fetch the active category's queries (lazy load on tab switch).
   * Uses a category-level flag so we don't re-fetch when switching back.
   */
  const loadActiveCategory = useCallback(async (force = false) => {
    if (!queryCatalogReady) return;

    const filterKey = JSON.stringify(activeFilters);
    const catKey = activeCategory === 'demographics'
      ? `demographics:${demographicDimension}${filterKey}`
      : `${activeCategory}${filterKey}`;

    if (!force && fetchedCategories.has(catKey)) return;

    const queries = getSupportedQueriesForCategory(activeCategory, demographicDimension);
    if (queries.length === 0) {
      setInitialLoad(false);
      setFetchedCategories(prev => new Set(prev).add(catKey));
      return;
    }
    const filters = activeFilters;
    await fetchQueries(queries, { force, filters });

    setFetchedCategories(prev => new Set(prev).add(catKey));
  }, [queryCatalogReady, activeCategory, demographicDimension, getSupportedQueriesForCategory, activeFilters, fetchedCategories, fetchQueries]);

  // If a persisted demographics dimension is no longer supported by the backend, switch to the first available.
  useEffect(() => {
    if (!queryCatalogReady || activeCategory !== 'demographics') return;
    if (getSupportedQueriesForCategory('demographics', demographicDimension).length > 0) return;

    const fallbackDimension = supportedDemographicDimensions[0]?.key || DEFAULT_DIMENSION;
    if (fallbackDimension !== demographicDimension) {
      setDemographicDimension(fallbackDimension);
    }
  }, [queryCatalogReady, activeCategory, demographicDimension, getSupportedQueriesForCategory, supportedDemographicDimensions]);

  // Fetch on tab switch or initial mount
  useEffect(() => {
    loadActiveCategory();
  }, [queryCatalogReady, activeCategory, demographicDimension]); // eslint-disable-line react-hooks/exhaustive-deps

  // A filter change invalidates any request using the previous scope and loads
  // the active category even when the first request has not completed yet.
  useEffect(() => {
    abortRef.current += 1;
    setLoading(false);
    setCache(new Map());
    setFetchedCategories(new Set());
    loadActiveCategory(true);
  }, [branch, startDate, endDate, groupBy, activeFilters]); // eslint-disable-line react-hooks/exhaustive-deps

  // Manual refresh — force re-fetch active tab
  const handleRefresh = useCallback(() => {
    const queries = getSupportedQueriesForCategory(activeCategory, demographicDimension);
    if (queries.length === 0) return;
    const filters = activeFilters;
    fetchQueries(queries, { force: true, filters });
  }, [activeCategory, demographicDimension, getSupportedQueriesForCategory, activeFilters, fetchQueries]);

  // ── Section / sub-section navigation (view layer over activeCategory + dimension) ──
  const activeSection = getSectionForCategory(activeCategory);
  const lastCategoryBySectionRef = useRef({});
  useEffect(() => {
    lastCategoryBySectionRef.current[getSectionForCategory(activeCategory)] = activeCategory;
  }, [activeCategory]);

  const handleSectionChange = useCallback((sectionKey) => {
    if (sectionKey === activeSection) return;
    const section = SECTIONS.find((entry) => entry.key === sectionKey);
    if (!section) return;
    setActiveCategory(lastCategoryBySectionRef.current[sectionKey] ?? section.categories[0]);
  }, [activeSection]);

  const isSubSectionSupported = (category, dimension) => (
    !queryCatalogReady || getSupportedQueriesForCategory(category, dimension).length > 0
  );

  const subSectionOptions = (() => {
    if (activeSection === 'clinical') {
      return SECTIONS[1].categories.map((category) => ({
        key: category,
        label: SUB_SECTION_LABELS[category] ?? QUERY_CATEGORIES[category]?.label ?? category,
        disabled: !isSubSectionSupported(category),
      }));
    }
    if (activeSection === 'patients') {
      return [
        { key: 'general', label: SUB_SECTION_LABELS.general, disabled: !isSubSectionSupported('general') },
        ...DIMENSION_TABS.map((dimension) => ({
          key: `dim:${dimension.key}`,
          label: dimension.label,
          disabled: !isSubSectionSupported('demographics', dimension.key),
        })),
      ];
    }
    return [];
  })();

  const activeSubSection = activeCategory === 'demographics' ? `dim:${demographicDimension}` : activeCategory;
  const handleSubSectionChange = (key) => {
    if (key.startsWith('dim:')) {
      setDemographicDimension(key.slice(4));
      setActiveCategory('demographics');
    } else {
      setActiveCategory(key);
    }
  };

  // Charts with nothing to draw are collected into one compact row instead of 280px blank cards.
  const chartQueries = visibleQueries.filter((queryKey) => hasMetricData(queryKey, cache.get(queryKey)));
  const emptyQueries = visibleQueries.filter((queryKey) => !hasMetricData(queryKey, cache.get(queryKey)));

  return (
    <div data-tutorial-page="analytics" data-tutorial-view="analytics" className="flex w-full flex-col gap-3">
      <ModuleHeader
        tabsTutorial={tutorialStep("category", "Analytics categories", "Choose a category to focus on the reports relevant to your work.")}
        title="Analytics"
        description="Clinic metrics and health insights"
        tabs={SECTIONS.map(({ key, label }) => ({ key, label }))}
        activeKey={activeSection}
        onChange={handleSectionChange}
        ariaLabel="Analytics sections"
        actions={canExport && (
          <button
            type="button"
            {...tutorialStep("export", "Export reports", "Open Export to choose which reports to download and check the active filters.")} onClick={() => setExportOpen(true)}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3 text-sm font-medium text-secondary-800 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-700 dark:text-white dark:hover:bg-neutral-600"
          >
            <Download aria-hidden="true" className="h-4 w-4" />
            Export
          </button>
        )}
      />

      {/* Toolbar card: filters, then the sub-section switcher where the section has one */}
      <div className="min-w-0 rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800">
        <div className="px-3 py-2">
          <AnalyticsFilterBar
            branch={branch}
            startDate={startDate}
            endDate={endDate}
            groupBy={groupBy}
            sex={selectedSex}
            filters={activeFilters}
            filterOptions={filterOptions}
            sexOptions={filterOptions.sexes}
            onPopulationChange={changePopulation}
            onProgramChange={setProgramId}
            onDepartmentChange={setDepartmentId}
            onPositionChange={setPositionId}
            onAgeGroupChange={setAgeGroup}
            allowedBranches={allowedBranches()}
            onBranchChange={changeBranch}
            onStartDateChange={setStartDate}
            onEndDateChange={setEndDate}
            onGroupByChange={(g) => {
              setGroupBy(g);
              if (g !== 'custom') {
                const range = getDateRangeForPeriod(g);
                setStartDate(range.startDate);
                setEndDate(range.endDate);
              }
            }}
            onSexChange={setSelectedSex}
            onRefresh={handleRefresh}
            loading={loading}
          />
        </div>
        {subSectionOptions.length > 0 && (
          <div data-tutorial-view={activeCategory === 'demographics' ? 'analytics-demographics' : `analytics-${activeSection}`} {...(activeCategory === 'demographics' ? tutorialStep("dimensions", "Demographics dimensions", "Select a dimension to change how the report groups patients.") : tutorialStep("subsections", "Report groups", "Choose a report group to see the metrics available within this section."))} className="border-t border-neutral-200 px-3 py-2 dark:border-neutral-700">
            <SubSectionSwitch
              options={subSectionOptions}
              activeKey={activeSubSection}
              onChange={handleSubSectionChange}
              ariaLabel={`${SECTIONS.find((section) => section.key === activeSection)?.label} sub-sections`}
            />
          </div>
        )}
      </div>

      {/* Summary KPI tiles (Overview only, once data is loaded) */}
      {activeCategory === 'all' && cache.size > 0 && (
        <AnalyticsSummaryCards results={cache} />
      )}

      {initialLoad && loading ? (
        <div className="flex items-center justify-center rounded-lg border border-neutral-200 bg-white py-16 dark:border-neutral-700 dark:bg-neutral-800">
          <div className="text-center">
            <div className="mx-auto mb-2 h-7 w-7 animate-spin rounded-full border-b-2 border-primary-500" />
            <p className="m-0 text-xs text-secondary-500 dark:text-neutral-400">Loading analytics…</p>
          </div>
        </div>
      ) : (
        <>
          {chartQueries.length > 0 && (
            <div data-tutorial-view={`analytics-${activeCategory}-results`} className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {chartQueries.map((queryKey, index) => (
                <AnalyticsChartCard
                  tutorial={index === 0 && !loading ? tutorialStep("results", "Analytics results", "Review the chart for this report and check the active filters when interpreting the results.") : undefined}
                  key={queryKey}
                  dataType={queryKey}
                  title={resolveMetadataChartTitle(cache.get(queryKey), queryKey)}
                  data={cache.get(queryKey)}
                  loading={loading && !cache.has(queryKey)}
                  error={cache.get(queryKey)?.error}
                  dark={isDarkMode}
                  branch={branch}
                  startDate={startDate}
                  endDate={endDate}
                  groupBy={groupBy}
                  filters={activeFilters}
                  sex={selectedSex}
                  canExport={canExport}
                />
              ))}
            </div>
          )}

          {emptyQueries.length > 0 && (
            <section aria-label="Metrics without data" className="flex flex-wrap items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 py-2.5 dark:border-neutral-700 dark:bg-neutral-800">
              <span className="mr-0.5 text-xs text-secondary-500 dark:text-neutral-400">
                No data for this period:
              </span>
              {emptyQueries.map((queryKey) => (
                <span key={queryKey} className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-secondary-600 dark:bg-neutral-700 dark:text-neutral-300">
                  {resolveMetadataChartTitle(cache.get(queryKey), queryKey)}
                </span>
              ))}
            </section>
          )}
        </>
      )}

      {/* Empty state if no queries match */}
      {!loading && visibleQueries.length === 0 && (
        <div className="rounded-lg border border-neutral-200 bg-white px-6 py-12 text-center dark:border-neutral-700 dark:bg-neutral-800">
          <p className="m-0 text-sm text-secondary-500 dark:text-neutral-400">No analytics queries available for this section.</p>
        </div>
      )}

      {/* Export Modal */}
      {canExport && <AnalyticsExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        branch={branch}
        startDate={startDate}
        endDate={endDate}
        groupBy={groupBy}
        filters={activeFilters}
        sex={selectedSex}
      />}
    </div>
  );
};

export default StaffAnalytics;
