import React, { memo, useMemo } from 'react';

/**
 * Analytics Summary Cards
 * Top-level KPI cards showing totals from loaded analytics data.
 */
const AnalyticsSummaryCards = memo(({ results }) => {
  const summaries = useMemo(() => {
    if (!results || results.size === 0) return [];

    const items = [];

    // Consultations total
    const consultType = results.get('consultations-by-type');
    if (consultType?.success) {
      items.push({
        label: 'Total Consultations',
        value: consultType.data.total,
      });
    }

    // Appointments total
    const apptStatus = results.get('appointments-by-status');
    if (apptStatus?.success) {
      items.push({
        label: 'Total Appointments',
        value: apptStatus.data.total,
      });
    }

    // Top diagnoses total
    const diag = results.get('top-diagnoses');
    if (diag?.success) {
      items.push({
        label: 'Diagnoses in Top 10',
        value: diag.data.total,
      });
    }

    // Immunizations
    const immun = results.get('immunization-coverage');
    if (immun?.success) {
      items.push({
        label: 'Top 10 Vaccine Patient Counts',
        value: immun.data.total,
      });
    }

    return items;
  }, [results]);

  if (summaries.length === 0) return null;

  // Same tile as the staff dashboard: uppercase label, number, no colored icon boxes.
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {summaries.map((stat) => (
        <div key={stat.label} className="min-w-0 rounded-lg border border-neutral-200 bg-white px-3 py-2.5 dark:border-neutral-700 dark:bg-neutral-800">
          <p className="m-0 truncate text-[11px] font-semibold uppercase tracking-wide text-secondary-500 dark:text-neutral-400">{stat.label}</p>
          <p className="m-0 mt-1 text-xl font-bold leading-tight tabular-nums text-secondary-800 dark:text-white">{(Number(stat.value) || 0).toLocaleString()}</p>
        </div>
      ))}
    </div>
  );
});

AnalyticsSummaryCards.displayName = 'AnalyticsSummaryCards';

export default AnalyticsSummaryCards;
