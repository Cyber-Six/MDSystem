import PatientActivity from './patient-activity';
import PatientTypeBadge from '../../pending-requests/components/patient-type-badge';
import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React from 'react';
import { formatPatientName, getProfileLabel } from '../../../services/patient-search-service';
import PatientInitialBadge from './patient-initial-badge';

const dateLabel = (iso) => {
  if (!iso) return null;
  try { return new Date(iso).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }); }
  catch { return null; }
};

// ── Component ────────────────────────────────────────────────────────────────────
const SearchResultsList = ({ patients, hasFired, isLoading, error, searchTerm, focusedIdx, selectedPatientId, onSelectPatient, listRef }) => {
  if (error) {
    return (
      <div className="bg-error-50 dark:bg-error-900/20 border border-error-200 dark:border-error-800 rounded-lg p-3 text-sm text-error-700 dark:text-error-400">
        {error}
      </div>
    );
  }

  if (!hasFired || isLoading) return null;

  if (patients.length === 0) {
    return (
      <div className="bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700 p-10 text-center">
        <svg className="w-10 h-10 mx-auto text-secondary-300 dark:text-neutral-600 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
        <p className="text-sm text-secondary-500 dark:text-neutral-400">No patients found for "{searchTerm}"</p>
        <p className="text-xs text-secondary-400 dark:text-neutral-500 mt-1">Try a different name, ID number, or email</p>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700 overflow-hidden">
      {/* Table header */}
      <div {...tutorialStep("results", "Search results", "Check the identifying details and record status before opening a result.")} className="grid grid-cols-[auto_minmax(0,1fr)_auto] sm:grid-cols-[auto_minmax(0,1fr)_7rem_12rem] gap-x-4 px-4 py-2 bg-neutral-50 dark:bg-neutral-800/80 border-b border-neutral-200 dark:border-neutral-700 text-xs font-semibold text-secondary-500 dark:text-neutral-400 uppercase tracking-wider">
        <span className="w-9"/>
        <span>Patient</span>
        <span className="text-right">Branch</span>
        <span className="hidden text-right sm:block">Record activity</span>
      </div>

      <ul ref={listRef} className="divide-y divide-neutral-100 dark:divide-neutral-700">
        {patients.map((p, idx) => {
          const isSelected = selectedPatientId === p.id;
          const isFocused = focusedIdx === idx;
          return (
            <li key={p.id}>
              <button
                onClick={() => onSelectPatient(p)}
                className={`w-full grid grid-cols-[auto_1fr_auto_auto] gap-x-4 items-center px-4 py-3 text-left transition-colors
                  ${isSelected
                    ? 'bg-primary-100 dark:bg-primary-900/30 border-l-2 border-primary-500'
                    : isFocused
                      ? 'bg-primary-50 dark:bg-primary-900/20'
                      : 'hover:bg-neutral-50 dark:hover:bg-neutral-700/50'}`}
              >
                {/* Avatar */}
                <PatientInitialBadge userId={p.id} />

                {/* Name + meta */}
                <div className="min-w-0 flex flex-col" style={{ gap: '2px' }}>
                  <p style={{ lineHeight: 1.2, margin: 0 }} className="text-sm font-semibold text-secondary-900 dark:text-white truncate">{formatPatientName(p)}</p>
                  <div className="flex items-center gap-2 flex-wrap">
                    {p.identifier && (
                      <span className="text-xs font-mono text-secondary-500 dark:text-neutral-400">{p.identifier}</span>
                    )}
                    <PatientTypeBadge profileType={p.profile_type} />
                    {p.access_denied && (
                      <span className="text-xs px-1.5 py-0.5 rounded font-medium bg-warning-100 text-warning-700 dark:bg-warning-900/30 dark:text-warning-300">
                        Restricted details
                      </span>
                    )}
                    <span className="text-xs text-secondary-400 dark:text-neutral-500 truncate">{p.profile_type === 'Student' ? (p.program || p.year ? getProfileLabel(p) : '') : p.department}</span>
                  </div>
                </div>

                {/* Branch */}
                <div className="text-xs text-secondary-500 dark:text-neutral-400 text-right whitespace-nowrap">
                  {p.branch || '—'}
                </div>

                {/* Status */}
                <div className="col-span-2 col-start-2 text-left sm:col-auto sm:text-right">
                  <PatientActivity items={p.activity || []} />
                  {p.latest_updated_at && (
                    <span className="block text-xs text-secondary-400 dark:text-neutral-500">Filed {dateLabel(p.latest_updated_at)}</span>
                  )}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default SearchResultsList;
