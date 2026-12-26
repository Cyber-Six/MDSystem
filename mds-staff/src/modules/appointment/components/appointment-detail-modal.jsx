import useManilaDay from './use-manila-day';
import { actionColors } from './appointment-styles';
import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useState, useEffect, useCallback } from 'react';
import { getPatientAppointmentSnapshot, fetchRequirementFile } from '../staff-appointment-service';

/**
 * Appointment Detail Modal
 * Shows real patientSlot record from the backend.
 * Backend shape: { id, patientId, slotEntityId, status, session,
 *   approvedBy, arrived_at, created_at, notes, requirements[] }
 *
 * Actions align to the appointment state machine:
 *   Pending     → Approve (Scheduled), Reject, Cancel
 *   Scheduled   → Record Attendance (InProgress), Cancel (CancelledByMedical)
 *   InProgress  → Complete, Cancel (CancelledByMedical)
 *
 * NoShow is system-only — staff cannot manually mark No-Show.
 */
const STATUS_COLORS = {
  Pending:            'bg-warning-100 dark:bg-warning-900/30 text-warning-700 dark:text-warning-400',
  Scheduled:          'bg-accent-100  dark:bg-accent-900/30  text-accent-700  dark:text-accent-400',
  InProgress:         'bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400',
  Completed:          'bg-success-100 dark:bg-success-900/30 text-success-700 dark:text-success-400',
  Rejected:           'bg-error-100   dark:bg-error-900/30   text-error-700   dark:text-error-400',
  CancelledByPatient: 'bg-error-100   dark:bg-error-900/30   text-error-700   dark:text-error-400',
  CancelledByMedical: 'bg-error-100   dark:bg-error-900/30   text-error-700   dark:text-error-400',
  NoShow:             'bg-warning-100 dark:bg-warning-900/30 text-warning-700 dark:text-warning-400',
  Expired:            'bg-neutral-100 dark:bg-neutral-700     text-neutral-500 dark:text-neutral-400',
};

const AppointmentDetailModal = ({ appointment, onClose, onConfirm, onCancel, onMarkDone, onMarkComplete, onQueue, hideHistory = false }) => {
  const [cancelMode, setCancelMode] = useState(null);
  const [recording, setRecording] = useState(false);
  const today = useManilaDay();
  const [cancelReason, setCancelReason] = useState('');
  const [completionReason, setCompletionReason] = useState('');
  const [history, setHistory] = useState([]);
  const [historyStatus, setHistoryStatus] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [viewingFile, setViewingFile] = useState(null); // { blobUrl, contentType, reqId }
  const [loadingReqId, setLoadingReqId] = useState(null);
  const [fileError, setFileError] = useState(null); // { reqId, message }
  const [actionError, setActionError] = useState('');

  const handleViewFile = useCallback(async (req) => {
    if (!req.filename) return;
    setLoadingReqId(req.id);
    setFileError(null);
    try {
      const { blobUrl, contentType } = await fetchRequirementFile(req.filename);
      setViewingFile({ blobUrl, contentType, reqId: req.id, filename: req.filename });
    } catch {
      setFileError({ reqId: req.id, message: 'File not found or could not be loaded.' });
    } finally {
      setLoadingReqId(null);
    }
  }, []);

  const handleCloseViewer = useCallback(() => {
    if (viewingFile?.blobUrl) URL.revokeObjectURL(viewingFile.blobUrl);
    setViewingFile(null);
  }, [viewingFile]);

  const loadHistory = useCallback(async (pid) => {
    setHistoryLoading(true);
    try {
      const snapshot = await getPatientAppointmentSnapshot(pid, null, 0, 10);
      setHistoryStatus(snapshot.status);
      setHistory(snapshot.records || []);
    } catch {
      // non-critical — history panel stays empty
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!hideHistory && appointment?.patientId) {
      setHistory([]);
      setHistoryStatus(null);
      loadHistory(appointment.patientId);
    }
  }, [appointment?.patientId, loadHistory, hideHistory]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (!appointment) return null;

  const {
    id,
    patientId,
    patientIdentifier,
    patientName,
    scheduledDate,
    schedulerLabel,
    status,
    session,
    approvedBy,
    arrived_at,
    created_at,
    purpose,
    notes,
    requirements = [],
  } = appointment;

  const visitDay = scheduledDate?.slice(0, 10);
  const isToday = visitDay === today;
  const isPast = Boolean(visitDay && visitDay < today);
  const isVisit = status === 'Scheduled' || status === 'InProgress';
  const canConfirm = status === 'Pending' && visitDay >= today && Boolean(onConfirm);
  const canReject = status === 'Pending' && Boolean(onCancel);
  const canRecordAttendance = status === 'Scheduled' && Boolean(onMarkDone);
  const canCancelByMedical = (status === 'Pending' || isVisit) && Boolean(onCancel);
  const canMarkComplete = status === 'InProgress' && Boolean(onMarkComplete);

  const handledByLabel = {
    Scheduled:          'Approved By',
    InProgress:         'Approved By',
    Completed:          'Approved By',
    Rejected:           'Rejected By',
    NoShow:             'Approved By',
    CancelledByPatient: 'Noted By',
    CancelledByMedical: 'Cancelled By',
  }[status] ?? 'Handled By';

  const handleCancel = async () => {
    if (!cancelReason.trim()) return;
    try {
      await onCancel?.(patientId, cancelReason.trim(), cancelMode, id);
      onClose();
    } catch (error) {
      setActionError(error?.message || 'Could not update this appointment. Please try again.');
    }
  };

  const handleConfirm = async () => {
    try {
      await onConfirm?.(patientId, id);
      onClose();
    } catch (error) {
      setActionError(error?.message || 'Could not update this appointment. Please try again.');
    }
  };

  const handleRecordAttendance = async () => {
    try {
      setRecording(true);
      setActionError('');
      await onMarkDone?.(id);
    } catch (error) {
      setActionError(error?.message || 'Could not update this appointment. Please try again.');
    } finally {
      setRecording(false);
    }
  };

  const handleMarkComplete = async () => {
    try {
      setRecording(true);
      setActionError('');
      await onMarkComplete?.(patientId, id, isPast ? completionReason.trim() : undefined);
      onClose();
    } catch (error) {
      setActionError(error?.message || 'Could not update this appointment. Please try again.');
    } finally {
      setRecording(false);
    }
  };

  const statusColors = STATUS_COLORS;

  return (
    <>
    {/* ── File viewer lightbox ───────────────────────────────────────────── */}
    {viewingFile && (
      <div
        className="fixed inset-0 bg-black/80 flex flex-col items-center justify-center z-[60] p-4"
        onClick={(e) => { if (e.target === e.currentTarget) handleCloseViewer(); }}
      >
        <div className="bg-white dark:bg-neutral-900 rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
          {/* Viewer header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-200 dark:border-neutral-700 flex-shrink-0">
            <div>
              <p className="text-sm font-semibold text-secondary-800 dark:text-white">Requirement file</p>
              <p className="text-xs text-secondary-400 dark:text-neutral-500 font-mono truncate max-w-sm">{viewingFile.filename}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleCloseViewer}
                className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-lg transition-colors"
              >
                <svg className="w-4 h-4 text-secondary-600 dark:text-neutral-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
          {/* Viewer body */}
          <div className="flex-1 overflow-auto bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center min-h-0">
            {viewingFile.contentType.startsWith('image/') ? (
              <img
                src={viewingFile.blobUrl}
                alt="Requirement file"
                className="max-w-full max-h-full object-contain p-4"
              />
            ) : viewingFile.contentType === 'application/pdf' ? (
              <iframe
                src={viewingFile.blobUrl}
                title="Requirement PDF"
                className="w-full h-full min-h-[60vh] border-0"
              />
            ) : viewingFile.contentType.startsWith('video/') ? (
              <video
                src={viewingFile.blobUrl}
                controls
                className="max-w-full max-h-full p-4"
              />
            ) : (
              <div className="flex flex-col items-center gap-3 p-8 text-center">
                <svg className="w-12 h-12 text-neutral-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <p className="text-base text-secondary-600 dark:text-neutral-400">Preview not available for this file type.</p>
                <p className="text-sm text-secondary-400 dark:text-neutral-500">{viewingFile.contentType}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    )}
    <div data-tutorial-view="appointment-detail-modal" data-tutorial-dialog="" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }} className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div onMouseDown={(event) => event.stopPropagation()} className="bg-white dark:bg-neutral-800 rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="sticky top-0 bg-white dark:bg-neutral-800 px-4 py-3 border-b border-neutral-200 dark:border-neutral-700 flex items-center justify-between z-10">
          <div>
            <h2 {...tutorialStep("overview", "Appointment details", "Check the patient, visit details, and submitted requirements. The available actions depend on the appointment status.")} className="text-lg font-bold text-secondary-900 dark:text-white" style={{ lineHeight: 1.2, margin: 0 }}>Appointment #{id}</h2>
            <div className="flex items-center gap-2 mt-0.5">
              <p className="text-xs text-secondary-500 dark:text-neutral-400" style={{ lineHeight: 1.2, margin: 0 }}>
                  Patient: {patientName ? `${patientName} ` : ''}
                  {patientIdentifier ? `ID ${patientIdentifier}` : ''}
                </p>
              {!hideHistory && historyStatus && (
                <span className={`px-1.5 py-0.5 text-xs font-medium rounded ${STATUS_COLORS[historyStatus] || 'bg-neutral-100 text-neutral-600'}`}>
                  Latest: {historyStatus}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`px-2 py-0.5 text-xs font-semibold rounded-md ${statusColors[status] || 'bg-neutral-100 text-neutral-600'}`}>
              {status === 'InProgress' ? 'Checked in' : status}
            </span>
            <button
              onClick={onClose}
              className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-lg transition-colors"
            >
              <svg className="w-4 h-4 text-secondary-600 dark:text-neutral-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-4 space-y-4">
          {actionError && <p role="alert" className="rounded-md border border-error-200 dark:border-error-800 bg-error-50 dark:bg-error-900/20 px-3 py-2 text-sm text-error-700 dark:text-error-400">{actionError}</p>}
          {/* Appointment Details */}
          <div className="border border-neutral-200 dark:border-neutral-700 rounded-lg overflow-hidden">
            <div className="bg-neutral-50 dark:bg-neutral-800/50 px-3 py-2 border-b border-neutral-200 dark:border-neutral-700">
              <h3 className="text-sm font-semibold text-secondary-800 dark:text-white uppercase tracking-wide">Appointment Details</h3>
            </div>
            <div className="p-3 grid grid-cols-2 md:grid-cols-3 gap-2.5">
              {[
                { label: 'Patient Name', value: patientName || '—' },
                { label: 'Student / Employee ID', value: patientIdentifier ?? '—' },
                { label: 'Appointment Type', value: schedulerLabel || '—' },
                { label: 'Scheduled Date', value: scheduledDate ? new Date(`${String(scheduledDate).slice(0, 10)}T00:00:00`).toLocaleDateString() : '—' },
                { label: 'Session', value: session },
                { label: 'Status', value: status },
                { label: handledByLabel, value: approvedBy || '—' },
                { label: 'Arrived At', value: arrived_at ? new Date(arrived_at).toLocaleString() : '—' },
                { label: 'Created', value: created_at ? new Date(created_at).toLocaleString() : '—' },
              ].map(({ label, value }) => (
                <div key={label}>
                  <p className="text-[10px] text-secondary-500 dark:text-neutral-400 uppercase tracking-wider mb-0.5" style={{ lineHeight: 1.2 }}>{label}</p>
                  <p className="text-sm font-semibold text-secondary-800 dark:text-white" style={{ lineHeight: 1.2 }}>{value}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Patient Purpose / Reason for Visit */}
          <div className="border border-neutral-200 dark:border-neutral-700 rounded-lg overflow-hidden">
            <div className="bg-neutral-50 dark:bg-neutral-800/50 px-3 py-2 border-b border-neutral-200 dark:border-neutral-700">
              <h3 className="text-sm font-semibold text-secondary-800 dark:text-white uppercase tracking-wide">Patient Purpose / Reason for Visit</h3>
            </div>
            <div className="p-3">
              <p className="text-sm text-secondary-700 dark:text-neutral-300 whitespace-pre-wrap" style={{ lineHeight: 1.35 }}>
                {purpose || <span className="italic text-neutral-400 dark:text-neutral-500">No purpose provided</span>}
              </p>
            </div>
          </div>

          {/* Staff Notes (Rejection/Cancellation Reason) */}
          {notes && (status === 'Rejected' || status.startsWith('Cancelled')) && (
            <div className="border border-neutral-200 dark:border-neutral-700 rounded-lg overflow-hidden">
              <div className="bg-neutral-50 dark:bg-neutral-800/50 px-3 py-2 border-b border-neutral-200 dark:border-neutral-700">
                <h3 className="text-sm font-semibold text-secondary-800 dark:text-white uppercase tracking-wide">
                  {status === 'Rejected' ? 'Rejection Reason' : 'Cancellation Reason'}
                </h3>
              </div>
              <div className="p-3">
                <p className="text-sm text-secondary-700 dark:text-neutral-300 whitespace-pre-wrap" style={{ lineHeight: 1.35 }}>{notes}</p>
              </div>
            </div>
          )}

          {/* Requirements */}
          {requirements.length > 0 && (
            <div className="border border-neutral-200 dark:border-neutral-700 rounded-lg overflow-hidden">
              <div className="bg-neutral-50 dark:bg-neutral-800/50 px-3 py-2 border-b border-neutral-200 dark:border-neutral-700">
                <h3 className="text-sm font-semibold text-secondary-800 dark:text-white uppercase tracking-wide">Submitted Requirements</h3>
              </div>
              <div className="divide-y divide-neutral-100 dark:divide-neutral-700/60">
                {requirements.map((req) => (
                  <div key={req.id} className="px-3 py-2 flex items-center gap-2.5">
                    <svg className="w-4 h-4 text-success-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-secondary-700 dark:text-neutral-300" style={{ lineHeight: 1.2 }}>
                        Requirement #{req.scheduleRequirementId}
                      </p>
                      {req.filename && (
                        <p className="text-[11px] text-secondary-400 dark:text-neutral-500 font-mono truncate" style={{ lineHeight: 1.2 }}>{req.filename}</p>
                      )}
                      {fileError?.reqId === req.id && (
                        <p className="text-xs text-error-500 dark:text-error-400 mt-0.5">{fileError.message}</p>
                      )}
                    </div>
                    {req.filename && (
                      <button
                        onClick={() => handleViewFile(req)}
                        disabled={loadingReqId === req.id}
                        className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-primary-600 dark:text-primary-400 border border-primary-200 dark:border-primary-800 hover:bg-primary-50 dark:hover:bg-primary-900/20 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex-shrink-0"
                      >
                        {loadingReqId === req.id ? (
                          <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                          </svg>
                        ) : (
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                          </svg>
                        )}
                        {loadingReqId === req.id ? 'Loading…' : 'View'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Patient History — only shown when hideHistory is false */}
          {!hideHistory && (
          <div className="border border-neutral-200 dark:border-neutral-700 rounded-lg overflow-hidden">
            <div className="bg-neutral-50 dark:bg-neutral-800/50 px-4 py-2.5 border-b border-neutral-200 dark:border-neutral-700 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-secondary-800 dark:text-white uppercase tracking-wide">Patient Appointment History</h3>
              <span className="text-xs text-secondary-400 dark:text-neutral-500">{history.length} record{history.length !== 1 ? 's' : ''}</span>
            </div>
            <div className="divide-y divide-neutral-100 dark:divide-neutral-700/60">
              {historyLoading ? (
                <div className="px-4 py-3 text-sm text-secondary-400 dark:text-neutral-500">Loading history...</div>
              ) : history.length === 0 ? (
                <div className="px-4 py-3 text-sm text-secondary-400 dark:text-neutral-500">No past appointments found.</div>
              ) : (
                history.map((rec) => (
                  <div key={rec.id} className={`px-4 py-2.5 flex items-center justify-between gap-3 ${rec.id === id ? 'bg-primary-50 dark:bg-primary-900/10' : ''}`}>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-medium text-secondary-700 dark:text-neutral-300">#{rec.id}</span>
                        {rec.id === id && <span className="text-xs text-primary-600 dark:text-primary-400 font-semibold">current</span>}
                        <span className="text-xs text-secondary-400 dark:text-neutral-500">{rec.session}</span>
                      </div>
                      <p className="text-xs text-secondary-400 dark:text-neutral-500 mt-0.5">
                        {rec.created_at ? new Date(rec.created_at).toLocaleDateString() : '—'}
                      </p>
                    </div>
                    <span className={`px-2 py-0.5 text-xs font-medium rounded whitespace-nowrap ${STATUS_COLORS[rec.status] || 'bg-neutral-100 text-neutral-600'}`}>
                      {rec.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
          )}

          {/* Cancel Form */}
          {cancelMode && (
            <div className="border border-error-200 dark:border-error-800 rounded-lg p-3 bg-error-50 dark:bg-error-900/20">
              <label className="text-xs font-semibold text-error-700 dark:text-error-400 mb-1.5 block uppercase tracking-wide">
                {cancelMode === 'Rejected' ? 'Reason for Rejection' : 'Reason for Cancellation'}
              </label>
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                rows={2}
                placeholder="Provide a reason..."
                className="w-full px-2.5 py-1.5 text-sm bg-white dark:bg-neutral-700 border border-error-200 dark:border-error-700 rounded-md text-secondary-800 dark:text-white placeholder-secondary-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-1 focus:ring-error-500 resize-none"
              />
              <div className="flex gap-2 mt-2">
                <button
                  onClick={handleCancel}
                  disabled={!cancelReason.trim()}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-error-500 hover:bg-error-600 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {cancelMode === 'Rejected' ? 'Confirm Reject' : 'Confirm Cancel'}
                </button>
                <button
                  onClick={() => { setCancelMode(null); setCancelReason(''); }}
                  className="px-3 py-1.5 text-xs font-semibold text-secondary-600 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-600 rounded-md transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="sticky bottom-0 bg-white dark:bg-neutral-800 px-4 py-2.5 border-t border-neutral-200 dark:border-neutral-700 flex flex-wrap items-center justify-end gap-2 [&_button:disabled]:cursor-not-allowed [&_button:disabled]:opacity-50">
          {canMarkComplete && isPast && arrived_at && (
            <label className="block text-sm">
              Reason for completing this past visit
              <input className="mt-1 block w-full rounded-md border bg-transparent p-2" value={completionReason}
                onChange={event => setCompletionReason(event.target.value)} maxLength={500} />
            </label>
          )}
          {isVisit && !isToday && !(canMarkComplete && isPast && arrived_at) && (
            <p role="status" className="mr-auto text-xs text-secondary-600 dark:text-neutral-300">
              Visit actions are available only on {visitDay} (Manila time). {canCancelByMedical && 'Cancellation remains available.'}
            </p>
          )}
          {!cancelMode && <div className="flex flex-wrap items-center justify-end gap-2">
            {canReject && (
              <button onClick={() => setCancelMode('Rejected')} className="rounded-md px-3 py-1.5 text-sm font-semibold text-error-600 dark:text-error-400">
                Reject
              </button>
            )}
            {canCancelByMedical && (
              <button disabled={recording} onClick={() => setCancelMode('CancelledByMedical')}
                className="rounded-md border border-error-200 px-3 py-1.5 text-sm font-semibold text-error-600 dark:border-error-700 dark:text-error-400">
                Cancel appointment
              </button>
            )}
            {canConfirm && (
              <button
                onClick={handleConfirm}
                className="px-3 py-1.5 text-sm font-semibold text-white bg-success-500 hover:bg-success-600 rounded-md transition-colors"
              >
                Approve
              </button>
            )}
            {canRecordAttendance && (
              <button
                disabled={!isToday || recording}
                onClick={handleRecordAttendance}
                className={actionColors + ' px-3 py-1.5 text-sm font-semibold rounded-md transition-colors'}
              >
                {recording ? 'Checking in...' : 'Check In'}
              </button>
            )}
            {status === 'InProgress' && onQueue && (
              <button type="button" disabled={!isToday || !arrived_at} onClick={onQueue} className={actionColors + ' rounded-md px-3 py-1.5 text-sm font-semibold'}>
                Add to clinic queue
              </button>
            )}
            {canMarkComplete && (
              <button
                disabled={recording || !arrived_at || (!isToday && !isPast) || (isPast && !completionReason.trim())}
                onClick={handleMarkComplete}
                className="px-3 py-1.5 text-sm font-semibold text-white bg-success-500 hover:bg-success-600 rounded-md transition-colors"
              >
                Complete Visit
              </button>
            )}
          </div>}
        </div>
      </div>
    </div>
    </>
  );
};

export default AppointmentDetailModal;
