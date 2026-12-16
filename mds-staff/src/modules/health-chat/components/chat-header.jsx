import ActionGate from '../../../context/action-gate';
import React, { useState, useEffect } from 'react';
import { X, Check, Clock, User, AlertCircle, ArrowRightLeft, ChevronLeft, RefreshCw } from 'lucide-react';
import { useHealthChat } from '../context/health-chat-store';
import { useStaffProfile } from '../../../hooks/use-staff-profile';
import { formatPatientName, getPatientInitials } from '../health-chat-service';
import { formatBranchLabel } from '../../../utils/branch-utils';
import TicketStatusBadge from './ticket-status-badge';
import ConfirmModal from './confirm-modal';
import TransferModal from './transfer-modal';

export const ChatHeader = ({ onBack, connectionStatus }) => {
  const { selectedTicket, activeTicketId, approveTicket, rejectTicket, closeTicket, transferTicket, refreshMessages } = useHealthChat();
  const { profile } = useStaffProfile();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const [actionLoading, setActionLoading] = useState(null);
  const [showPatientInfo, setShowPatientInfo] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [confirmModal, setConfirmModal] = useState({ isOpen: false, type: null, reason: '' });

  if (!selectedTicket) return null;

  const patient = selectedTicket.patient;
  const isPending  = selectedTicket.status === 'Open';
  const isActive   = selectedTicket.status === 'Ongoing';
  const isArchived = ['Closed', 'Expired'].includes(selectedTicket.status);
  const remaining = Date.parse(selectedTicket.expiresAt) - now;
  const minutes = Math.max(0, Math.ceil(remaining / 60000));
  const countdown = Number.isFinite(remaining) ? [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60), minutes % 60].map(part => String(part).padStart(2, '0')).join(':') : null;

  const getIdLabel = () => {
    if (!patient?.branch) return 'ID';
    return patient.branch === 'Student' ? 'Student ID' : 'Employee No.';
  };

  const handleApprove = async () => {
    if (!activeTicketId) return;
    try {
      setActionLoading('approve');
      setActionError(null);
      await approveTicket(activeTicketId);
    } catch (err) {
      setActionError(err.message || 'Failed to approve');
      setTimeout(() => setActionError(null), 4000);
    } finally {
      setActionLoading(null);
    }
  };

  const handleReject = async (reason = null) => {
    if (!activeTicketId) return;
    try {
      setActionLoading('reject');
      setConfirmModal({ isOpen: false, type: null, reason: '' });
      await rejectTicket(activeTicketId, reason || null);
    } catch (err) {
      setActionError(err.message || 'Failed to reject');
      setTimeout(() => setActionError(null), 4000);
    } finally {
      setActionLoading(null);
    }
  };

  const handleClose = async () => {
    if (!activeTicketId) return;
    try {
      setActionLoading('close');
      setConfirmModal({ isOpen: false, type: null, reason: '' });
      await closeTicket(activeTicketId);
    } catch (err) {
      setActionError(err.message || 'Failed to close');
      setTimeout(() => setActionError(null), 4000);
    } finally {
      setActionLoading(null);
    }
  };

  return (
    <>
      {/* Error strip */}
      {actionError && (
        <div className="flex items-center gap-2 px-4 py-2 text-xs flex-shrink-0 bg-red-50 dark:bg-red-900/20 border-b border-red-200 dark:border-red-800 text-red-600 dark:text-red-400">
          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
          {actionError}
        </div>
      )}

      {/* Main header bar */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2 flex-shrink-0 bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-700">
        {/* Left — patient identity block */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to conversations"
            className="health-chat-mobile-back hidden flex-shrink-0 items-center justify-center w-10 h-10 rounded-xl text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          {/* Initials avatar — centered against the two-line text block */}
          <div className="relative flex-shrink-0 w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold self-center bg-primary-500 text-secondary-900">
            {getPatientInitials(patient)}
            <span aria-hidden="true" className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white dark:border-neutral-900 ${isActive && connectionStatus === 'Connected' ? 'bg-green-500' : 'bg-neutral-400'}`} />
          </div>

          {/* Name + meta — two-line block */}
          <div className="min-w-0 flex flex-col justify-center gap-0.5">
            {/* Row 1: name + status + info button */}
            <div className="flex items-center gap-1.5 flex-wrap leading-none">
              <span className="font-semibold text-sm leading-none text-secondary-900 dark:text-white font-heading">
                {formatPatientName(patient)}
              </span>

              <TicketStatusBadge status={selectedTicket.status} />

              <button
                onClick={() => setShowPatientInfo(true)}
                className="flex items-center gap-1 text-[11px] rounded-md px-1.5 py-1 leading-none transition-colors
                           text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700
                           hover:text-neutral-600 dark:hover:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
              >
                <User className="w-3.5 h-3.5" />
                Info
              </button>
            </div>

            {/* Row 2: Student ID or Employee No. */}
            {patient?.identifier && (
              <span className="text-xs font-mono leading-none text-neutral-500 dark:text-neutral-400">
                {getIdLabel()}: {patient.identifier}
              </span>
            )}
            {isActive && <span className="text-[10px] leading-tight text-neutral-600 dark:text-neutral-400"><span className="font-semibold text-green-700 dark:text-green-400">Chat open</span> · {connectionStatus}{countdown && <> · <span role="timer" aria-label={`Inactivity time remaining ${countdown}, days hours minutes`}>{countdown}</span></>}</span>}
          </div>
        </div>

        {/* Right — action buttons */}
        <div className="health-chat-header-actions flex items-center gap-2 flex-shrink-0">
          {isPending && (
            <>
              <ActionGate action={'health_chat_allow_triage'}><button
                onClick={handleApprove}
                disabled={!!actionLoading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold
                           transition-all duration-150 disabled:opacity-50
                           bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400
                           hover:bg-emerald-200 dark:hover:bg-emerald-900/50"
              >
                <Check className="w-3.5 h-3.5" />
                Approve
              </button></ActionGate>
              <ActionGate action={'health_chat_allow_triage'}><button
                onClick={() => setConfirmModal({ isOpen: true, type: 'reject', reason: '' })}
                disabled={!!actionLoading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium
                           transition-all duration-150 disabled:opacity-50
                           text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800
                           hover:bg-red-50 dark:hover:bg-red-900/20"
              >
                <X className="w-3.5 h-3.5" />
                Reject
              </button></ActionGate>
            </>
          )}

          {isActive && (
            <>
              <button type="button" onClick={refreshMessages} aria-label="Refresh messages" title="Refresh messages" className="grid h-8 w-8 place-items-center rounded-full bg-neutral-100 text-neutral-500 hover:text-neutral-700 dark:bg-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"><RefreshCw className="w-4 h-4" /></button>
              <ActionGate action={'health_chat_allow_transfer'}><button
                onClick={() => setShowTransferModal(true)}
                disabled={!!actionLoading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium
                           transition-all duration-150 disabled:opacity-50
                           text-neutral-500 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-700
                           hover:text-primary-600 dark:hover:text-primary-400 hover:border-primary-200 dark:hover:border-primary-800 hover:bg-primary-50 dark:hover:bg-primary-900/20"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                Transfer
              </button></ActionGate>
              <ActionGate action={'health_chat_allow_reply'}><button
                onClick={() => setConfirmModal({ isOpen: true, type: 'close', reason: '' })}
                disabled={!!actionLoading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium
                           transition-all duration-150 disabled:opacity-50
                           text-neutral-500 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-700
                           hover:text-red-600 dark:hover:text-red-400 hover:border-red-200 dark:hover:border-red-800 hover:bg-red-50 dark:hover:bg-red-900/20"
              >
                <X className="w-3.5 h-3.5" />
                Close Ticket
              </button></ActionGate>
            </>
          )}

          {isArchived && (
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1.5 text-xs text-neutral-400 dark:text-neutral-500">
                <Clock className="w-3.5 h-3.5" />
                Ticket ended
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Patient Info Modal */}
      {showPatientInfo && (
        <div
          className="fixed inset-0 flex items-center justify-center z-50 bg-black/50"
          onClick={() => setShowPatientInfo(false)}
        >
          <div
            className="w-full max-w-sm mx-4 rounded-2xl overflow-hidden bg-white dark:bg-neutral-900 shadow-2xl border border-neutral-200 dark:border-neutral-700"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-700">
              <span className="font-semibold text-sm text-secondary-900 dark:text-white font-heading">
                Patient Information
              </span>
              <button
                onClick={() => setShowPatientInfo(false)}
                className="p-1 rounded-lg transition-colors text-neutral-400 dark:text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal body */}
            <div className="px-5 py-4 space-y-4">
              {[
                { label: 'Full Name',    value: formatPatientName(patient) },
                patient?.identifier && { label: getIdLabel(), value: patient.identifier, mono: true },
                patient?.branch && { label: 'Branch',   value: formatBranchLabel(patient.branch) },
                patient?.email  && { label: 'Email',  value: patient.email },
              ].filter(Boolean).map((row) => (
                <div key={row.label}>
                  <p className="text-[10px] font-semibold uppercase tracking-wider mb-1 text-neutral-400 dark:text-neutral-500">
                    {row.label}
                  </p>
                  <p
                    className="text-sm text-secondary-900 dark:text-white"
                    style={{ fontFamily: row.mono ? 'Fira Code, monospace' : 'inherit' }}
                  >
                    {row.value}
                  </p>
                </div>
              ))}
            </div>

            {/* Modal footer */}
            <div className="px-5 py-4 flex justify-end border-t border-neutral-200 dark:border-neutral-700">
              <button
                onClick={() => setShowPatientInfo(false)}
                className="px-4 py-2 rounded-lg text-xs font-semibold transition-all bg-primary-500 hover:bg-primary-600 text-secondary-900"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modals */}
      {confirmModal.type === 'reject' && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/50">
          <div
            className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl max-w-md w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between p-6 border-b border-neutral-200 dark:border-neutral-700">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-red-100 dark:bg-red-900/30">
                  <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-secondary-900 dark:text-white">
                    Reject Ticket
                  </h2>
                </div>
              </div>
              <button
                onClick={() => setConfirmModal({ isOpen: false, type: null, reason: '' })}
                className="p-1 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-neutral-500 dark:text-neutral-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6">
              <p className="text-sm text-neutral-600 dark:text-neutral-300 mb-4">
                Are you sure you want to reject this ticket? You can optionally provide a reason below.
              </p>
              <textarea
                value={confirmModal.reason}
                onChange={(e) => setConfirmModal({ ...confirmModal, reason: e.target.value })}
                placeholder="Reason for rejection (optional)"
                className="w-full px-3 py-2 rounded-lg text-sm resize-none
                           bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700
                           text-secondary-900 dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500
                           focus:outline-none focus:border-primary-500 dark:focus:border-primary-400 focus:ring-2 focus:ring-primary-500/20"
                rows={3}
              />
            </div>
            <div className="flex items-center justify-end gap-3 p-6 border-t border-neutral-200 dark:border-neutral-700">
              <button
                onClick={() => setConfirmModal({ isOpen: false, type: null, reason: '' })}
                className="px-4 py-2 text-sm font-medium rounded-lg transition-colors
                           text-neutral-700 dark:text-neutral-300
                           border border-neutral-300 dark:border-neutral-600
                           hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                Cancel
              </button>
              <ActionGate action={'health_chat_allow_triage'}><button
                onClick={() => handleReject(confirmModal.reason)}
                className="px-4 py-2 text-sm font-semibold rounded-lg transition-colors
                           bg-red-600 hover:bg-red-700 dark:bg-red-700 dark:hover:bg-red-600 text-white"
              >
                Reject Ticket
              </button></ActionGate>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={confirmModal.isOpen && confirmModal.type === 'close'}
        onClose={() => setConfirmModal({ isOpen: false, type: null, reason: '' })}
        onConfirm={handleClose}
        title="Close Ticket"
        message="Are you sure you want to close this ticket? The patient will no longer be able to send messages."
        confirmText="Close Ticket"
        variant="warning"
      />

      <TransferModal
        isOpen={showTransferModal}
        onClose={() => setShowTransferModal(false)}
        onTransfer={(toMedicalId) => transferTicket(activeTicketId, toMedicalId)}
        currentMedicalEmail={profile?.email}
        chatId={activeTicketId}
      />
    </>
  );
};

export default ChatHeader;
