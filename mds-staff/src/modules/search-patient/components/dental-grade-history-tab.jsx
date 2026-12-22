import { catalogDisplay } from '../../catalog-display';
import React, { useState, useEffect, useMemo } from 'react';
import PatientSectionCard from './section-card';
import HistorySection from './history-section';
import ToothChart from './tooth-chart';
import { axiosRequest } from '../../../packages-core-adapter';
import { ENUM_TO_CODE } from './tooth-chart-constants';

const GQL_DENTAL_RECORD_HISTORY = `
  query GetDentalRecordHistory($userId: ID!, $offset: Int) {
    getUserDentalHistory(userId: $userId, offset: $offset, limit: 50) {
      id seenByDentist lastDentalCleaning purpose lastVisitDate status created_at
    }
    getUserOralApplianceProfile(userId: $userId, offset: $offset, limit: 50) {
      id notes created_at status
      appliances { id tagId status dateIssued arch }
    }
    getUserDentalProcedureProfile(userId: $userId, offset: $offset, limit: 50) {
      id notes created_at status
      procedures { id procedureTypeId procedureDate procedureMonth }
    }
    getUserDentalPhotoRecord(userId: $userId, offset: $offset, limit: 50) {
      id upperTeeth lowerTeeth isValid created_at status
    }
    getUserTicketIds(userId: $userId, offset: $offset, limit: 50) {
      id dentalRecordId created_at
    }
    dentalProcedureCatalogs: getDomainCatalogs(domain: DentalProcedure, limit: 1000) { id canonicalName name }
    oralApplianceCatalogs: getOralApplianceCatalogs(limit: 1000) { id canonicalName name }
  }
`;

const GQL_STAFF_DENTAL_RECORDS = `
  query GetStaffDentalRecords($patientId: ID!, $offset: Int) {
    getPatientDentalRecord(patientId: $patientId, offset: $offset, limit: 50) {
      id notes created_at
      ToothPlacements { id toothIndex legend }
      oralFindings { oralFindingId status }
    }
    getOralFindingCatalogs { id name }
  }
`;

/* ─── AuthenticatedImage ─────────────────────────────────────── */
function AuthenticatedImage({ path, alt, className }) {
  const [src, setSrc] = useState(null);
  const [imgError, setImgError] = useState(false);
  const [imgLoading, setImgLoading] = useState(true);
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    let objectUrl = null;
    let cancelled = false;
    axiosRequest
      .get(path, { responseType: 'blob' })
      .then((res) => {
        if (!cancelled) {
          objectUrl = URL.createObjectURL(res.data);
          setSrc(objectUrl);
        }
      })
      .catch(() => { if (!cancelled) setImgError(true); })
      .finally(() => { if (!cancelled) setImgLoading(false); });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);

  if (imgLoading) {
    return (
      <div className="flex items-center justify-center w-full h-32 rounded-lg bg-neutral-100 dark:bg-neutral-700/50 animate-pulse">
        <svg className="w-6 h-6 text-neutral-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      </div>
    );
  }
  if (imgError || !src) {
    return (
      <div className="flex items-center justify-center w-full h-24 rounded-lg bg-neutral-100 dark:bg-neutral-700/50 border border-dashed border-neutral-300 dark:border-neutral-600">
        <p className="text-xs text-neutral-400 dark:text-neutral-500">Photo unavailable</p>
      </div>
    );
  }
  return (
    <>
      <button type="button" onClick={() => setIsExpanded(true)} className="block w-full text-left" title="Click to enlarge">
        <img src={src} alt={alt} className={`${className} cursor-zoom-in`} />
      </button>
      {isExpanded && (
        <div className="fixed inset-0 z-[1200] bg-black/80 backdrop-blur-sm p-4 flex items-center justify-center" onClick={() => setIsExpanded(false)}>
          <div className="relative max-w-6xl w-full" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setIsExpanded(false)} className="absolute -top-10 right-0 text-white/90 hover:text-white text-sm font-medium">Close</button>
            <img src={src} alt={alt} className="w-full max-h-[85vh] object-contain rounded-lg border border-white/20 shadow-2xl" />
          </div>
        </div>
      )}
    </>
  );
}

/* ─── Shared date formatter ──────────────────────────────────── */
function fmt(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: 'numeric' });
}

/* ─── Read-only Oral Findings Display ─────────────────────────── */
function ReadOnlyOralFindings({ catalogs, oralFindings }) {
  if (!catalogs || catalogs.length === 0) {
    return (
      <p className="text-xs text-neutral-400 dark:text-neutral-500 italic py-2">
        No oral finding catalog available.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto -mx-3 -mb-3">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-neutral-100 dark:bg-neutral-700/50">
            <th className="px-3 py-2 text-left text-[11px] font-semibold text-secondary-600 dark:text-neutral-300 uppercase tracking-wide border-b border-neutral-200 dark:border-neutral-600">Finding</th>
            <th className="px-3 py-2 text-center text-[11px] font-semibold text-secondary-600 dark:text-neutral-300 uppercase tracking-wide border-b border-neutral-200 dark:border-neutral-600 w-20">Yes</th>
            <th className="px-3 py-2 text-center text-[11px] font-semibold text-secondary-600 dark:text-neutral-300 uppercase tracking-wide border-b border-neutral-200 dark:border-neutral-600 w-20">No</th>
          </tr>
        </thead>
        <tbody>
          {catalogs.map((catalog, idx) => {
            const finding = oralFindings.find((f) => String(f.oralFindingId) === String(catalog.id));
            const raw = finding?.status;
            const value = (raw === true || raw === 'true' || raw === 'yes') ? true
              : (raw === false || raw === 'false' || raw === 'no') ? false
              : null;
            return (
              <tr key={catalog.id} className={`${idx % 2 === 0 ? 'bg-white dark:bg-neutral-800' : 'bg-neutral-50 dark:bg-neutral-800/50'}`}>
                <td className="px-3 py-2 text-xs text-secondary-700 dark:text-neutral-300 border-b border-neutral-100 dark:border-neutral-700">{catalog.name}</td>
                <td className="px-3 py-2 text-center border-b border-neutral-100 dark:border-neutral-700">
                  <div className="flex justify-center items-center">
                    <span className={`inline-flex w-4 h-4 rounded-full border-2 items-center justify-center ${value === true ? 'border-green-500 bg-green-500 dark:border-green-400 dark:bg-green-400' : 'border-neutral-300 dark:border-neutral-500 bg-transparent'}`}>
                      {value === true && <span className="w-1.5 h-1.5 rounded-full bg-white block" />}
                    </span>
                  </div>
                </td>
                <td className="px-3 py-2 text-center border-b border-neutral-100 dark:border-neutral-700">
                  <div className="flex justify-center items-center">
                    <span className={`inline-flex w-4 h-4 rounded-full border-2 items-center justify-center ${value === false ? 'border-red-500 bg-red-500 dark:border-red-400 dark:bg-red-400' : 'border-neutral-300 dark:border-neutral-500 bg-transparent'}`}>
                      {value === false && <span className="w-1.5 h-1.5 rounded-full bg-white block" />}
                    </span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ─── Single Record Entry Card ────────────────────────────────── */
function RecordEntry({ index, record, dentalHistoryRecord, procedureProfile, applianceProfile, photoRecord, oralFindingCatalogs, dentalProcedureMap, applianceTagMap, isStandalone = false }) {
  const [expanded, setExpanded] = useState(index === 0);

  const toothStates = useMemo(() => {
    const states = {};
    (record?.ToothPlacements || []).forEach((tp) => {
      states[tp.toothIndex] = ENUM_TO_CODE[tp.legend] ?? tp.legend;
    });
    return states;
  }, [record]);

  const oralFindings   = record?.oralFindings || [];
  const procedures     = procedureProfile?.procedures || [];
  const appliances     = applianceProfile?.appliances || [];
  const conditionCount = Object.values(toothStates).filter((s) => s !== '✓').length;
  const positiveCount  = oralFindings.filter((f) => f.status === true).length;

  // Prefer actual clinical dates (procedure date, appliance issue date) over
  // system creation timestamps so the grading date doesn't override real record dates.
  const clinicalDate = procedures[0]?.procedureDate || appliances[0]?.dateIssued || null;
  const systemTimestamp =
    procedureProfile?.created_at ||
    applianceProfile?.created_at ||
    photoRecord?.created_at ||
    record?.created_at ||
    null;
  const anchorDate = clinicalDate || systemTimestamp;

  const dateLabel = anchorDate
    ? new Date(anchorDate).toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: 'numeric' })
    : 'Unknown date';
  // Only show the time portion for system timestamps – clinical date strings lack a meaningful time component
  const timeLabel = !clinicalDate && systemTimestamp
    ? new Date(systemTimestamp).toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' })
    : '';

  const hasAny = record || dentalHistoryRecord || procedureProfile || applianceProfile || photoRecord;
  if (!hasAny) return null;

  return (
    <div>
      {/* Header row */}
      <button
        type="button"
        onClick={() => setExpanded((p) => !p)}
        className="w-full flex items-center justify-between px-3 py-2.5 bg-neutral-50 dark:bg-neutral-800/60 hover:bg-neutral-100 dark:hover:bg-neutral-700/50 transition-colors text-left"
      >
        {/* One line per entry, matching the Grading history rows */}
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="flex h-5 min-w-[1.25rem] shrink-0 items-center justify-center rounded-full bg-primary-100 dark:bg-primary-900/30 px-1 text-[10px] font-bold text-primary-700 dark:text-primary-400">
            {index + 1}
          </span>
          <span className="text-sm font-semibold text-secondary-800 dark:text-white">{dateLabel}</span>
          {timeLabel && <span className="text-xs text-secondary-400 dark:text-neutral-500">{timeLabel}</span>}
          {isStandalone && (
            <span className="rounded bg-neutral-200/70 px-1.5 py-0.5 text-[10px] font-medium text-secondary-500 dark:bg-neutral-700 dark:text-neutral-400">
              Unlinked dental grade
            </span>
          )}
          {record && (
            conditionCount > 0
              ? <span className="text-[11px] text-warning-600 dark:text-warning-400 font-medium">· {conditionCount} tooth condition{conditionCount !== 1 ? 's' : ''}</span>
              : <span className="text-[11px] text-success-600 dark:text-success-400 font-medium">· No tooth conditions</span>
          )}
          {record && positiveCount > 0 && (
            <span className="text-[11px] text-error-600 dark:text-error-400">· {positiveCount} positive oral finding{positiveCount !== 1 ? 's' : ''}</span>
          )}
          {procedures.length > 0 && (
            <span className="text-[11px] text-secondary-400 dark:text-neutral-500">· {procedures.length} procedure{procedures.length !== 1 ? 's' : ''}</span>
          )}
        </div>
        <svg
          className={`w-4 h-4 text-secondary-400 dark:text-neutral-500 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* Expanded detail */}
      {expanded && (
        <div className="bg-white dark:bg-neutral-800">

          {/* ── Dental Visit History ── */}
          {dentalHistoryRecord && (
            <HistorySection title="Dental Visit History">
              <div className="divide-y divide-neutral-100 dark:divide-neutral-700/60">
                <div className="flex items-start gap-3 py-1.5">
                  <span className="text-xs text-secondary-400 dark:text-neutral-500 min-w-[160px] shrink-0 pt-px">Seen by Dentist</span>
                  <span className="text-sm font-medium text-secondary-800 dark:text-white">
                    {dentalHistoryRecord.seenByDentist === true ? 'Yes' : dentalHistoryRecord.seenByDentist === false ? 'No' : '—'}
                  </span>
                </div>
                <div className="flex items-start gap-3 py-1.5">
                  <span className="text-xs text-secondary-400 dark:text-neutral-500 min-w-[160px] shrink-0 pt-px">Last Dental Cleaning</span>
                  <span className="text-sm font-medium text-secondary-800 dark:text-white">
                    {dentalHistoryRecord.lastDentalCleaning || <span className="text-secondary-300 dark:text-neutral-600 font-normal">—</span>}
                  </span>
                </div>
              </div>
            </HistorySection>
          )}

          {/* ── Dental Procedures ── */}
          {procedureProfile && (
            <HistorySection title="Dental Procedures">
              {procedures.length > 0 ? (
                <div className="overflow-x-auto -mx-3 -mb-3">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-neutral-50 dark:bg-neutral-700/40">
                        <th className="px-3 py-1.5 text-left text-[11px] font-semibold text-secondary-500 dark:text-neutral-400 uppercase tracking-wide border-b border-neutral-100 dark:border-neutral-700">Procedure</th>
                        <th className="px-3 py-1.5 text-left text-[11px] font-semibold text-secondary-500 dark:text-neutral-400 uppercase tracking-wide border-b border-neutral-100 dark:border-neutral-700 w-36">Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {procedures.map((p, i) => (
                        <tr key={i} className="border-b border-neutral-100 dark:border-neutral-700/60 last:border-0 hover:bg-neutral-50/50 dark:hover:bg-neutral-700/20">
                          <td className="px-3 py-2 text-secondary-800 dark:text-white">{dentalProcedureMap[p.procedureTypeId] || `Procedure #${p.procedureTypeId}`}</td>
                          <td className="px-3 py-2 text-secondary-500 dark:text-neutral-400">{p.procedureDate ? fmt(p.procedureDate) : p.procedureMonth || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-secondary-300 dark:text-neutral-600">No dental procedures recorded.</p>
              )}
            </HistorySection>
          )}

          {/* ── Oral Appliances ── */}
          {applianceProfile && (
            <HistorySection title="Oral Appliances">
              {appliances.length > 0 ? (
                <div className="overflow-x-auto -mx-3 -mb-3">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-neutral-50 dark:bg-neutral-700/40">
                        <th className="px-3 py-1.5 text-left text-[11px] font-semibold text-secondary-500 dark:text-neutral-400 uppercase tracking-wide border-b border-neutral-100 dark:border-neutral-700">Tag</th>
                        <th className="px-3 py-1.5 text-left text-[11px] font-semibold text-secondary-500 dark:text-neutral-400 uppercase tracking-wide border-b border-neutral-100 dark:border-neutral-700 w-24">Status</th>
                        <th className="px-3 py-1.5 text-left text-[11px] font-semibold text-secondary-500 dark:text-neutral-400 uppercase tracking-wide border-b border-neutral-100 dark:border-neutral-700 w-32">Date Issued</th>
                        <th className="px-3 py-1.5 text-left text-[11px] font-semibold text-secondary-500 dark:text-neutral-400 uppercase tracking-wide border-b border-neutral-100 dark:border-neutral-700 w-24">Arch</th>
                      </tr>
                    </thead>
                    <tbody>
                      {appliances.map((a, i) => {
                        const isActive = a.status && a.status !== 'Removed' && a.status !== 'removed';
                        return (
                          <tr key={i} className="border-b border-neutral-100 dark:border-neutral-700/60 last:border-0 hover:bg-neutral-50/50 dark:hover:bg-neutral-700/20">
                            <td className="px-3 py-2 text-secondary-800 dark:text-white">{applianceTagMap[a.tagId] || `Appliance #${a.tagId}`}</td>
                            <td className="px-3 py-2">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold ${isActive ? 'bg-success-50 dark:bg-success-900/20 text-success-700 dark:text-success-400' : 'bg-neutral-100 dark:bg-neutral-700 text-secondary-500 dark:text-neutral-400'}`}>
                                {a.status || '—'}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-secondary-500 dark:text-neutral-400">{a.dateIssued ? fmt(a.dateIssued) : '—'}</td>
                            <td className="px-3 py-2 text-secondary-800 dark:text-white">{a.arch || '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-secondary-300 dark:text-neutral-600">No oral appliances recorded.</p>
              )}
            </HistorySection>
          )}

          {/* ── Dental Photos ── */}
          {photoRecord && (photoRecord.upperTeeth || photoRecord.lowerTeeth) && (
            <HistorySection title="Dental Photos">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[11px] font-semibold text-secondary-400 dark:text-neutral-500 uppercase tracking-wider mb-2">Upper Teeth</p>
                  {photoRecord.upperTeeth ? (
                    <AuthenticatedImage
                      path={`/media/record/dentalPhoto/${photoRecord.upperTeeth}`}
                      alt="Upper teeth photo"
                      className="w-full rounded-lg border border-neutral-200 dark:border-neutral-700 object-cover"
                    />
                  ) : (
                    <div className="flex items-center justify-center h-24 rounded-lg border border-dashed border-neutral-300 dark:border-neutral-600">
                      <p className="text-xs text-neutral-400 dark:text-neutral-500">No photo</p>
                    </div>
                  )}
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-secondary-400 dark:text-neutral-500 uppercase tracking-wider mb-2">Lower Teeth</p>
                  {photoRecord.lowerTeeth ? (
                    <AuthenticatedImage
                      path={`/media/record/dentalPhoto/${photoRecord.lowerTeeth}`}
                      alt="Lower teeth photo"
                      className="w-full rounded-lg border border-neutral-200 dark:border-neutral-700 object-cover"
                    />
                  ) : (
                    <div className="flex items-center justify-center h-24 rounded-lg border border-dashed border-neutral-300 dark:border-neutral-600">
                      <p className="text-xs text-neutral-400 dark:text-neutral-500">No photo</p>
                    </div>
                  )}
                </div>
              </div>
            </HistorySection>
          )}

          {/* ── Tooth Chart ── */}
          {record && (
            <HistorySection title="Tooth Chart">
              <ToothChart
                key={`${record.id}-chart`}
                initialStates={toothStates}
                isEditing={false}
                compactStats
              />
            </HistorySection>
          )}

          {/* ── Oral Findings ── */}
          {record && (
            <HistorySection title="Oral Findings">
              <ReadOnlyOralFindings catalogs={oralFindingCatalogs} oralFindings={oralFindings} />
            </HistorySection>
          )}

          {/* ── Notes ── */}
          {record?.notes && (
            <HistorySection title="Notes">
              <p className="m-0 text-sm text-secondary-700 dark:text-neutral-300">{record.notes}</p>
            </HistorySection>
          )}

        </div>
      )}
    </div>
  );
}

/* ─── Main Component ──────────────────────────────────────────── */
export default function PatientDentalGradeHistoryTab({ patient, canViewDentalRecord = true }) {
  const [historyData, setHistoryData] = useState(null);
  const [error, setError] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState('');

  useEffect(() => {
    if (!patient?.id) {
      return;
    }
    const currentPatientId = String(patient.id);
    let cancelled = false;

    Promise.all([
      axiosRequest.post('/emr/medical', {
        query: GQL_DENTAL_RECORD_HISTORY,
        variables: { userId: patient.id, offset: 0 },
      }),
      canViewDentalRecord
        ? axiosRequest.post('/staff/emr', {
          query: GQL_STAFF_DENTAL_RECORDS,
          variables: { patientId: patient.id, offset: 0 },
        })
        : Promise.resolve(null),
    ])
      .then(([emrRes, staffRes]) => {
        if (cancelled) return;
        const staffData = staffRes?.data?.data || {};
        const data = emrRes.data?.data || {};
        const staffDentalRecords = staffData.getPatientDentalRecord || [];
        setHistoryData({
          _patientId: currentPatientId,
          ...data,
          getUserDentalRecord: canViewDentalRecord ? staffDentalRecords : [],
          oralFindingCatalogs: canViewDentalRecord ? (staffData.getOralFindingCatalogs || []) : [],
        });
        setHasMore([...Object.entries(data).filter(([key]) => key.startsWith('getUser') && key !== 'getUserTicketIds').map(([, value]) => value), data.getUserTicketIds, canViewDentalRecord ? staffDentalRecords : []]
          .some((records) => Array.isArray(records) && records.length === 50));
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError({
          patientId: currentPatientId,
          message: err?.response?.data?.errors?.[0]?.message || err?.message || 'Failed to load dental record history.',
        });
      });

    return () => { cancelled = true; };
  }, [patient?.id, canViewDentalRecord]);

  const dentalHistoryKeys = ['getUserDentalHistory', 'getUserOralApplianceProfile', 'getUserDentalProcedureProfile', 'getUserDentalPhotoRecord', 'getUserTicketIds', 'getUserDentalRecord'];
  const handleLoadMore = async () => {
    if (loadingMore || !hasMore || !patient?.id || !activeHistoryData) return;
    const offset = Math.max(...dentalHistoryKeys.map((key) => activeHistoryData[key]?.length || 0));
    setLoadingMore(true);
    setLoadMoreError('');
    try {
      const requests = [axiosRequest.post('/emr/medical', {
        query: GQL_DENTAL_RECORD_HISTORY,
        variables: { userId: patient.id, offset },
      })];
      if (canViewDentalRecord) requests.push(axiosRequest.post('/staff/emr', {
        query: GQL_STAFF_DENTAL_RECORDS,
        variables: { patientId: patient.id, offset },
      }));
      const [emrRes, staffRes] = await Promise.all(requests);
      const page = emrRes.data?.data || {};
      const staffPage = staffRes?.data?.data?.getPatientDentalRecord || [];
      setHistoryData((current) => {
        if (!current || String(current._patientId) !== String(patient.id)) return current;
        const next = { ...current };
        dentalHistoryKeys.forEach((key) => {
          const records = key === 'getUserDentalRecord' ? staffPage : (page[key] || []);
          if (key === 'getUserDentalRecord' && !canViewDentalRecord) return;
          next[key] = [...(current[key] || []), ...records];
        });
        return next;
      });
      setHasMore([...Object.entries(page).filter(([key]) => key.startsWith('getUser') && key !== 'getUserTicketIds').map(([, value]) => value), page.getUserTicketIds, canViewDentalRecord ? staffPage : []]
        .some((records) => Array.isArray(records) && records.length === 50));
    } catch (err) {
      setLoadMoreError(err?.response?.data?.errors?.[0]?.message || err?.message || 'Failed to load older dental records.');
    } finally {
      setLoadingMore(false);
    }
  };

  const activePatientId = patient?.id ? String(patient.id) : null;
  const activeHistoryData = historyData && String(historyData._patientId) === activePatientId ? historyData : null;
  const activeError = error && error.patientId === activePatientId ? error.message : null;
  const loading = Boolean(activePatientId) && !activeHistoryData && !activeError;

  const catalogs = useMemo(() => {
    if (!activeHistoryData) return {};
    const dentalProcedureMap = {};
    (activeHistoryData.dentalProcedureCatalogs || []).forEach((c) => { dentalProcedureMap[c.id] = catalogDisplay(c); });
    const applianceTagMap = {};
    (activeHistoryData.oralApplianceCatalogs || []).forEach((c) => { applianceTagMap[c.id] = catalogDisplay(c); });
    return { dentalProcedureMap, applianceTagMap, oralFindingCatalogs: activeHistoryData.oralFindingCatalogs || [] };
  }, [activeHistoryData]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <svg className="animate-spin w-6 h-6 text-primary-500 mr-2" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
        <span className="text-sm text-secondary-500 dark:text-neutral-400">Loading dental record history…</span>
      </div>
    );
  }

  if (activeError) {
    return (
      <div className="px-3 py-4 rounded-md bg-error-50 dark:bg-error-900/20 border border-error-200 dark:border-error-800 text-sm text-error-700 dark:text-error-400">
        {activeError}
      </div>
    );
  }

  const allDentalRecords  = activeHistoryData?.getUserDentalRecord           ?? [];
  const dentalHistories   = (activeHistoryData?.getUserDentalHistory          ?? []).filter(r => r.status === 'Approved');
  const procedureProfiles = (activeHistoryData?.getUserDentalProcedureProfile ?? []).filter(r => r.status === 'Approved');
  const applianceProfiles = (activeHistoryData?.getUserOralApplianceProfile   ?? []).filter(r => r.status === 'Approved');
  const photoRecords      = (activeHistoryData?.getUserDentalPhotoRecord      ?? []).filter(r => r.status === 'Approved');

  // Each patient history record uses its update-ticket ID as its own ID. Group
  // by that shared ID instead of array position so records from separate visits
  // never appear together on the same card.
  const recordsByTicketId = new Map();
  for (const [field, records] of [
    ['dentalHistoryRecord', dentalHistories],
    ['procedureProfile', procedureProfiles],
    ['applianceProfile', applianceProfiles],
    ['photoRecord', photoRecords],
  ]) {
    for (const record of records) {
      const key = String(record.id);
      const entry = recordsByTicketId.get(key) || { ticketId: key };
      entry[field] = record;
      recordsByTicketId.set(key, entry);
    }
  }
  const recordsById = new Map(allDentalRecords.map((record) => [String(record.id), record]));
  const ticketLinks = new Map((activeHistoryData?.getUserTicketIds || [])
    .filter((ticket) => ticket.dentalRecordId != null)
    .map((ticket) => [String(ticket.id), String(ticket.dentalRecordId)]));
  const linkedGradeIds = new Set();
  for (const [ticketId, entry] of recordsByTicketId) {
    const linkedId = ticketLinks.get(ticketId);
    if (linkedId && recordsById.has(linkedId)) {
      entry.record = recordsById.get(linkedId);
      linkedGradeIds.add(linkedId);
    }
  }
  const visitEntries = [...recordsByTicketId.values()].sort((a, b) => {
    const dateA = a.dentalHistoryRecord?.created_at || a.procedureProfile?.created_at
      || a.applianceProfile?.created_at || a.photoRecord?.created_at || '';
    const dateB = b.dentalHistoryRecord?.created_at || b.procedureProfile?.created_at
      || b.applianceProfile?.created_at || b.photoRecord?.created_at || '';
    return new Date(dateB).getTime() - new Date(dateA).getTime();
  });
  const unlinkedGrades = allDentalRecords.filter((grade) => !linkedGradeIds.has(String(grade.id)));

  if (visitEntries.length === 0 && unlinkedGrades.length === 0 && !hasMore) {
    return (
      <PatientSectionCard title="Dental Record History">
        <p className="text-sm text-secondary-400 dark:text-neutral-500">No dental records found.</p>
      </PatientSectionCard>
    );
  }

  return (
    <PatientSectionCard
      title="Dental Record History"
      right={
        <span className="text-xs text-secondary-400 dark:text-neutral-500">
          {visitEntries.length + unlinkedGrades.length} record{visitEntries.length + unlinkedGrades.length !== 1 ? 's' : ''} recorded
        </span>
      }
    >
      <div className="-m-3 divide-y divide-neutral-200 dark:divide-neutral-700">
        {visitEntries.map((entry, i) => (
          <RecordEntry
            key={entry.ticketId}
            index={i}
            record={entry.record ?? null}
            dentalHistoryRecord={entry.dentalHistoryRecord ?? null}
            procedureProfile={entry.procedureProfile ?? null}
            applianceProfile={entry.applianceProfile ?? null}
            photoRecord={entry.photoRecord ?? null}
            oralFindingCatalogs={catalogs.oralFindingCatalogs ?? []}
            dentalProcedureMap={catalogs.dentalProcedureMap ?? {}}
            applianceTagMap={catalogs.applianceTagMap ?? {}}
          />
        ))}
        {unlinkedGrades.map((record, i) => (
          <RecordEntry
            key={`unlinked-${record.id}`}
            index={visitEntries.length + i}
            record={record}
            dentalHistoryRecord={null}
            procedureProfile={null}
            applianceProfile={null}
            photoRecord={null}
            oralFindingCatalogs={catalogs.oralFindingCatalogs ?? []}
            dentalProcedureMap={catalogs.dentalProcedureMap ?? {}}
            applianceTagMap={catalogs.applianceTagMap ?? {}}
            isStandalone
          />
        ))}
      </div>
      {hasMore && (
        <div className="pt-3 text-center">
          <button type="button" onClick={handleLoadMore} disabled={loadingMore} className="rounded-md border border-neutral-200 px-3 py-1.5 text-xs font-medium text-secondary-700 hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-700">
            {loadingMore ? 'Loading…' : 'Load older dental records'}
          </button>
        </div>
      )}
      {loadMoreError && <p role="alert" className="mt-2 text-center text-xs text-error-600 dark:text-error-400">{loadMoreError}</p>}
    </PatientSectionCard>
  );
}
