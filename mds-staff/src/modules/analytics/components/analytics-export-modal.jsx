import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useState, useCallback, useEffect, useMemo, useRef, memo } from 'react';
import { exportAnalytics, EXPORT_PRESETS, QUERY_CATEGORIES, CHART_TYPE_MAP } from '../analytics-service';

const FORMAT_OPTIONS = [
  {
    value: 'pdf',
    label: 'PDF Report',
    description: 'Tables, charts, and summary — presentation-ready',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
      </svg>
    ),
  },
  {
    value: 'excel',
    label: 'Excel (.xlsx)',
    description: 'Formatted tables with summary sheet',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
      </svg>
    ),
  },
  {
    value: 'csv',
    label: 'CSV (.zip)',
    // The backend returns a ZIP of flat + wide CSV files per category, not one .csv.
    description: 'ZIP of CSV files — import anywhere',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
    ),
  },
];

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
  'consultation-trends': 'Consultation Trends Over Time',
  'top-diagnoses': 'Most Frequent Diagnoses Recorded',
  'diagnoses-by-type': 'Diagnoses by Type',
  'bmi-trends': 'BMI Trends',
  'blood-pressure-trends': 'Blood Pressure Trends',
  'immunization-coverage': 'Immunization Coverage',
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
  'inventory-report-summary': 'Inventory Report Summary (Medicine vs MedicalSupply)',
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
const AnalyticsExportModal = memo(({ open, onClose, branch, startDate, endDate, groupBy, department, sex }) => {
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
  }, [format, scope, selectedMetrics, branch, startDate, endDate, groupBy, department, sex, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/40" onClick={requestClose} />

      {/* Modal */}
      <div
        ref={dialogRef}
        data-tutorial-view="analytics-export"
        role="dialog"
        aria-modal="true"
        aria-labelledby="analytics-export-title"
        className="relative bg-white dark:bg-neutral-800 rounded-xl shadow-xl w-full max-w-md max-h-[calc(100vh-2rem)] overflow-y-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-700">
          <h3 {...tutorialStep("options", "Report export", "Select the report types and check the export filters, then choose the file format you need.")} id="analytics-export-title" className="text-sm font-semibold text-secondary-800 dark:text-white">Export Analytics</h3>
          <button
            onClick={requestClose}
            disabled={loading}
            aria-label="Close export dialog"
            className="p-1 text-secondary-400 hover:text-secondary-600 dark:text-neutral-400 dark:hover:text-neutral-200 rounded-md transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4">
          {/* Format Selection */}
          <div>
            <label className="block text-[11px] font-medium text-secondary-500 dark:text-neutral-400 mb-1.5">Format</label>
            <div className="grid grid-cols-3 gap-2">
              {FORMAT_OPTIONS.map((opt) => {
                const active = format === opt.value;
                return (
                  <button
                    key={opt.value}
                    onClick={() => setFormat(opt.value)}
                    className={`flex flex-col items-center gap-1 p-2.5 rounded-lg border text-center transition-colors ${
                      active
                        ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400'
                        : 'border-neutral-200 dark:border-neutral-600 hover:border-neutral-300 dark:hover:border-neutral-500 text-secondary-600 dark:text-neutral-300'
                    }`}
                  >
                    {opt.icon}
                    <span className="text-xs font-medium">{opt.label}</span>
                    <span className="text-[10px] text-secondary-400 dark:text-neutral-500 leading-tight">{opt.description}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scope Selection */}
          <div>
            <label className="block text-[11px] font-medium text-secondary-500 dark:text-neutral-400 mb-1.5">Report Scope</label>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 dark:border-neutral-600 bg-white dark:bg-neutral-700 text-secondary-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-primary-500"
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
              <label className="block text-[11px] font-medium text-secondary-500 dark:text-neutral-400 mb-1.5">
                Select Metrics ({selectedMetrics.length} selected)
              </label>
              <div className="max-h-40 overflow-y-auto border border-neutral-200 dark:border-neutral-600 rounded-lg p-2 space-y-1">
                {ALL_METRIC_KEYS.map((key) => (
                  <label
                    key={key}
                    className="flex items-center gap-2 px-2 py-1 rounded cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-700/50 transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={selectedMetrics.includes(key)}
                      onChange={() => toggleMetric(key)}
                      className="rounded border-neutral-300 dark:border-neutral-500 text-primary-500 focus:ring-primary-500 h-3.5 w-3.5"
                    />
                    <span className="text-xs text-secondary-700 dark:text-neutral-300">
                      {METRIC_LABELS[key] || key}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Summary */}
          <div className="bg-neutral-50 dark:bg-neutral-700/30 rounded-lg px-3 py-2.5 text-[11px] text-secondary-500 dark:text-neutral-400 space-y-0.5">
            <div className="flex justify-between">
              <span>Branch</span>
              <span className="font-medium text-secondary-700 dark:text-neutral-200">
                {branch === 'Both' ? 'All Branches' : branch === 'QuezonCity' ? 'Quezon City' : branch}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Period</span>
              <span className="font-medium text-secondary-700 dark:text-neutral-200">{startDate} to {endDate}</span>
            </div>
            <div className="flex justify-between">
              <span>Format</span>
              <span className="font-medium text-secondary-700 dark:text-neutral-200">
                {FORMAT_OPTIONS.find(f => f.value === format)?.label}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Grouping</span>
              <span className="font-medium text-secondary-700 dark:text-neutral-200">{groupByLabel}</span>
            </div>
            <div className="flex justify-between">
              <span>Department</span>
              <span className="font-medium text-secondary-700 dark:text-neutral-200">{departmentLabel}</span>
            </div>
            <div className="flex justify-between">
              <span>Sex</span>
              <span className="font-medium text-secondary-700 dark:text-neutral-200">{sexLabel}</span>
            </div>
            {includesOralFindings && (
              <div className="pt-1 text-[10px] text-secondary-600 dark:text-neutral-300">
                Oral Findings Prevalence (Boolean-based percentages).
              </div>
            )}
          </div>

          {/* Error */}
          {error && (
            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-neutral-200 dark:border-neutral-700">
          <button
            onClick={requestClose}
            disabled={loading}
            className="px-3 py-1.5 text-xs font-medium rounded-md disabled:opacity-50 text-secondary-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleExport}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-primary-500 hover:bg-primary-600 disabled:opacity-50 text-white text-xs font-medium rounded-md transition-colors"
          >
            {loading ? (
              <>
                <span className="animate-spin h-3 w-3 border-2 border-white border-t-transparent rounded-full" />
                Exporting…
              </>
            ) : (
              <>
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                Export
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
