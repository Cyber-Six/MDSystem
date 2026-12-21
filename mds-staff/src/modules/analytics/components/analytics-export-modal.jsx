import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useState, useCallback, useEffect, useMemo, useRef, memo } from 'react';
import { exportAnalytics, EXPORT_PRESETS, QUERY_CATEGORIES, CHART_TYPE_MAP } from '../analytics-service';

const FORMAT_OPTIONS = [
  {
    value: 'pdf',
    label: 'PDF',
    description: 'PDF report with tables, charts, and a summary — presentation-ready.',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
      </svg>
    ),
  },
  {
    value: 'excel',
    label: 'Excel',
    description: 'Excel workbook (.xlsx) with formatted tables and a summary sheet.',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
      </svg>
    ),
  },
  {
    value: 'csv',
    label: 'CSV',
    // The backend returns a ZIP of flat + wide CSV files per category, not one .csv.
    description: 'ZIP of CSV files — import anywhere.',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
    ),
  },
];

const fieldLabelClass = 'mb-1 block text-xs font-medium uppercase tracking-wider text-secondary-500 dark:text-neutral-400';

const SCOPE_OPTIONS = [
  { value: 'full-report', label: 'Full Report', description: `All ${Object.keys(CHART_TYPE_MAP).length} metrics` },
  ...Object.entries(QUERY_CATEGORIES).map(([key, cat]) => ({
    value: key,
    label: cat.label,
    description: `${cat.queries.length} metrics`,
  })),
  { value: 'custom', label: 'Select Specific Metrics', description: 'Choose individual metrics' },
];

/** Friendly labels for individual metric selection */
const METRIC_LABELS = {
  'consultations-by-type': 'Consultations by Service Type (Medical vs Dental)',
  'consultations-by-mode': 'Consultations by Mode of Delivery (Onsite vs Virtual)',
  'consultations-by-weekday': 'Consultations by Weekday',
  'consultation-trends': 'Consultation Trends Over Time',
  'top-diagnoses': 'Most Frequent Diagnoses Recorded',
  'diagnoses-by-type': 'Diagnoses by Type',
  'bmi-trends': 'BMI Trends',
  'blood-pressure-trends': 'Blood Pressure Trends',
  'immunization-coverage': 'Patients by Vaccine (Top 10)',
  'dental-procedures': 'Top Dental Procedures',
  'lifestyle-risks': 'Lifestyle Risk Factors',
  'allergy-by-type': 'Allergies by Type',
  'allergy-by-severity': 'Allergies by Severity',
  'appointments-by-category': 'Appointments by Category',
  'appointments-by-status': 'Appointments by Status',
  'appointments-by-session': 'Appointments by Session',
  'appointments-accommodated-trends': 'Appointments Accommodated Trends',
  'female-reproductive-health': 'Female Reproductive Health',
  'lifestyle-statistics': 'Lifestyle Statistics (Mean / Median / Mode)',
  'oral-findings-percentages': 'Oral Findings Prevalence',
  'vital-signs-box-plot': 'Vital Signs Box Plot',
  'patient-credential-status': 'Patient Credential Status',
  'patient-population-by-branch': 'Patient Population by Branch',
  'most-consumed-medicine': 'Most Consumed Medicine',
  'most-consumed-supply': 'Most Consumed Supply',
  'inventory-consumption-trends': 'Inventory Consumption Trends',
  'inventory-report-summary': 'Stock and Units Issued',
  'patients-by-sex': 'Patients by Sex',
  'students-by-type': 'Total Students by Student Type',
  'consultations-by-sex': 'Consultations by Sex',
  'top-diagnoses-by-sex': 'Top Diagnoses by Sex (Top 10)',
  'patients-by-age-group': 'Patients by Age Group',
  'consultations-by-age-group': 'Consultations by Age Group',
  'bmi-by-age-group': 'BMI Distribution by Age Group (Box Plot)',
  'consultations-by-department': 'Consultations by Department (Employee)',
  'consultations-by-program': 'Consultations by Program (Student)',
  'lifestyle-risks-by-department': 'Lifestyle Risks by Department',
  'diagnoses-by-age-group': 'Diagnoses by Age Group',
  'sex-age-group-matrix': 'Sex x Age Group Matrix',
  'diagnoses-sex-age': 'Diagnoses by Sex and Age',
};

const ALL_METRIC_KEYS = Object.keys(CHART_TYPE_MAP);

async function getExportErrorMessage(err) {
  const fallback = 'Export failed. Please try again.';
  const responseData = err?.response?.data;

  if (responseData instanceof Blob) {
    try {
      const text = await responseData.text();
      if (!text) return fallback;

      try {
        const parsed = JSON.parse(text);
        return parsed?.message || parsed?.error || fallback;
      } catch {
        if (text.toLowerCase().includes('<!doctype html')) {
          return 'Export request was routed to an HTML page instead of the analytics API. Please restart the dev server and try again.';
        }
      }
    } catch {
      return fallback;
    }
  }

  return err?.response?.data?.message || err?.response?.data?.error || fallback;
}

/**
 * Analytics Export Modal
 * Allows the user to pick format, scope (preset), and trigger download.
 */
const AnalyticsExportModal = memo(({ open, onClose, branch, startDate, endDate, groupBy, department, sex, filters }) => {
  const [format, setFormat] = useState('pdf');
  const [scope, setScope] = useState('full-report');
  const [selectedMetrics, setSelectedMetrics] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const dialogRef = useRef(null);

  const groupByLabel = groupBy
    ? `${groupBy.charAt(0).toUpperCase()}${groupBy.slice(1)}`
    : 'Default';
  const departmentLabel = department || 'All Departments';
  const sexLabel = sex || 'All Sex';

  const scopeMetrics = useMemo(() => {
    if (scope === 'custom') return selectedMetrics;
    if (scope === 'full-report') return ALL_METRIC_KEYS;
    return QUERY_CATEGORIES[scope]?.queries || [];
  }, [scope, selectedMetrics]);

  const includesOralFindings = scopeMetrics.includes('oral-findings-percentages');

  // Clear a stale error from a previous attempt whenever the modal is reopened.
  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  // Don't let the user dismiss the modal mid-export (the download would still
  // arrive later with no context); otherwise allow Escape to close.
  const requestClose = useCallback(() => {
    if (!loading) onClose();
  }, [loading, onClose]);

  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement;
    const firstControl = dialogRef.current?.querySelector('button, select, input, [tabindex="0"]');
    firstControl?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') requestClose();
      if (event.key === 'Tab' && dialogRef.current) {
        const controls = [...dialogRef.current.querySelectorAll('button:not(:disabled), select:not(:disabled), input:not(:disabled), [tabindex="0"]')];
        if (controls.length === 0) return;
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus?.();
    };
  }, [open, requestClose]);

  const toggleMetric = useCallback((metric) => {
    setSelectedMetrics(prev =>
      prev.includes(metric) ? prev.filter(m => m !== metric) : [...prev, metric]
    );
  }, []);

  const handleExport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const opts = {
        branch,
        startDate,
        endDate,
        groupBy,
      };
      Object.assign(opts, filters);
      if (department) opts.department = department;
      if (sex) opts.sex = sex;

      if (scope === 'custom') {
        if (selectedMetrics.length === 0) {
          setError('Please select at least one metric.');
          setLoading(false);
          return;
        }
        opts.dataTypes = selectedMetrics;
      } else {
        opts.preset = scope;
      }

      await exportAnalytics(format, opts);
      onClose();
    } catch (err) {
      const message = await getExportErrorMessage(err);
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [format, scope, selectedMetrics, branch, startDate, endDate, groupBy, department, sex, filters, onClose]);

  if (!open) return null;

  const branchLabel = branch === 'Both' ? 'All branches' : branch === 'QuezonCity' ? 'Quezon City' : branch;
  const formatOption = FORMAT_OPTIONS.find((f) => f.value === format);
  const summaryRows = [
    ['Branch', branchLabel],
    ['Period', `${startDate} to ${endDate}`],
    ['Grouping', groupByLabel],
    ['Population', filters?.population === 'Student' ? 'Students' : filters?.population === 'Employee' ? 'Employees' : 'Students and employees'],
    ...(department ? [['Department', departmentLabel]] : []),
    ['Sex', sexLabel],
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/50" onClick={requestClose} />

      {/* Modal — same shell as the Inventory / Announcements modals */}
      <div
        ref={dialogRef}
        data-tutorial-view="analytics-export"
        role="dialog"
        aria-modal="true"
        aria-labelledby="analytics-export-title"
        className="relative flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-700 dark:bg-neutral-800"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-4 py-2.5 dark:border-neutral-700">
          <h3 {...tutorialStep("options", "Report export", "Select the report types and check the export filters, then choose the file format you need.")} id="analytics-export-title" className="m-0 text-sm font-semibold text-secondary-800 dark:text-white">Export analytics</h3>
          <button
            type="button"
            onClick={requestClose}
            disabled={loading}
            aria-label="Close export dialog"
            className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-secondary-500 transition-colors hover:bg-neutral-100 hover:text-secondary-800 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 disabled:opacity-50 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-white"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {/* Format — compact segmented choice instead of three large cards */}
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className={fieldLabelClass}>Format</legend>
            <div className="grid grid-cols-3 gap-0.5 rounded-md bg-neutral-100 p-0.5 dark:bg-neutral-700/50">
              {FORMAT_OPTIONS.map((opt) => (
                <label key={opt.value} className="min-w-0 cursor-pointer">
                  <input
                    type="radio"
                    name="analytics-export-format"
                    value={opt.value}
                    checked={format === opt.value}
                    onChange={() => setFormat(opt.value)}
                    className="peer sr-only"
                  />
                  <span className="flex h-7 items-center justify-center gap-1.5 truncate rounded px-2 text-xs font-medium text-secondary-500 transition-colors hover:text-secondary-700 peer-checked:bg-white peer-checked:text-secondary-800 peer-checked:shadow-sm peer-focus-visible:ring-1 peer-focus-visible:ring-primary-500 dark:text-neutral-400 dark:hover:text-neutral-300 dark:peer-checked:bg-neutral-600 dark:peer-checked:text-white [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0">
                    {opt.icon}
                    {opt.label}
                  </span>
                </label>
              ))}
            </div>
            <p className="m-0 mt-1 text-[11px] text-secondary-400 dark:text-neutral-500">{formatOption?.description}</p>
          </fieldset>

          {/* Scope */}
          <div>
            <label htmlFor="analytics-export-scope" className={fieldLabelClass}>Report scope</label>
            <select
              id="analytics-export-scope"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              className="w-full rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-1.5 text-sm text-secondary-800 focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-700 dark:text-white"
            >
              {SCOPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label} — {opt.description}
                </option>
              ))}
            </select>
          </div>

          {/* Custom Metric Selection */}
          {scope === 'custom' && (
            <div>
              <p className={fieldLabelClass}>Metrics ({selectedMetrics.length} selected)</p>
              <div className="max-h-40 space-y-0.5 overflow-y-auto rounded-md border border-neutral-200 p-1 dark:border-neutral-600">
                {ALL_METRIC_KEYS.map((key) => (
                  <label
                    key={key}
                    className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-700/50"
                  >
                    <input
                      type="checkbox"
                      checked={selectedMetrics.includes(key)}
                      onChange={() => toggleMetric(key)}
                      className="h-3.5 w-3.5 rounded border-neutral-300 text-primary-500 focus:ring-primary-500 dark:border-neutral-500"
                    />
                    <span className="text-xs text-secondary-700 dark:text-neutral-300">
                      {METRIC_LABELS[key] || key}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Summary of the filters that will be applied */}
          <div className="border-t border-neutral-100 pt-3 dark:border-neutral-700">
            <p className={fieldLabelClass}>Uses current filters</p>
            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-xs">
              {summaryRows.map(([label, value]) => (
                <React.Fragment key={label}>
                  <dt className="text-secondary-500 dark:text-neutral-400">{label}</dt>
                  <dd className="m-0 truncate text-right font-medium text-secondary-800 dark:text-neutral-200">{value}</dd>
                </React.Fragment>
              ))}
            </dl>
            {includesOralFindings && (
              <p className="m-0 mt-1.5 text-[11px] text-secondary-400 dark:text-neutral-500">
                Oral findings prevalence is reported as boolean-based percentages.
              </p>
            )}
          </div>

          {/* Error */}
          {error && (
            <p role="alert" className="m-0 rounded-md border border-error-200 bg-error-50 px-2.5 py-1.5 text-xs text-error-700 dark:border-error-800 dark:bg-error-900/20 dark:text-error-400">
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-neutral-200 bg-neutral-50 px-4 py-2.5 dark:border-neutral-700 dark:bg-neutral-800/50">
          <button
            type="button"
            onClick={requestClose}
            disabled={loading}
            className="cursor-pointer rounded-md border border-neutral-200 px-3 py-1.5 text-xs font-medium text-secondary-700 transition-colors hover:bg-neutral-100 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:border-neutral-600 dark:text-neutral-300 dark:hover:bg-neutral-700"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-primary-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-primary-600 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 focus-visible:ring-offset-1"
          >
            {loading ? (
              <>
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-white border-t-transparent" />
                Exporting…
              </>
            ) : (
              <>
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                Export {formatOption?.label ?? ''}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
});

AnalyticsExportModal.displayName = 'AnalyticsExportModal';

export default AnalyticsExportModal;
