import React, { useState } from 'react';
import { Clock, CheckCircle, XCircle, AlertCircle, X, Loader2, AlertTriangle } from 'lucide-react';

const TicketStatusBanner = ({ status, onCancel, isLoading }) => {
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  const getStatusConfig = () => {
    switch (status) {
      case 'Open':
        return {
          icon: Clock,
          text: 'Waiting for Staff Approval',
          description: 'Your request has been submitted and is pending review. A medical staff member will review and approve it shortly. You will be notified when the chat is ready.',
          bgColor: 'bg-amber-50 dark:bg-amber-950/30',
          borderColor: 'border-amber-200 dark:border-amber-800/60',
          chipColor: 'bg-amber-500',
          textColor: 'text-amber-800 dark:text-amber-200',
          descColor: 'text-amber-700 dark:text-amber-300/90',
          showCancel: true
        };
      case 'Ongoing':
        return {
          icon: CheckCircle,
          text: 'Chat Active',
          description: 'You are now connected with medical staff.',
          bgColor: 'bg-green-50 dark:bg-green-950/30',
          borderColor: 'border-green-200 dark:border-green-800/60',
          chipColor: 'bg-green-600',
          textColor: 'text-green-800 dark:text-green-200',
          descColor: 'text-green-700 dark:text-green-300/90',
          showCancel: false
        };
      case 'Closed':
        return {
          icon: XCircle,
          text: 'Chat Closed',
          description: 'This conversation has been closed.',
          bgColor: 'bg-white dark:bg-neutral-900',
          borderColor: 'border-neutral-200 dark:border-neutral-700',
          chipColor: 'bg-neutral-500',
          textColor: 'text-neutral-800 dark:text-neutral-100',
          descColor: 'text-neutral-600 dark:text-neutral-400',
          showCancel: false
        };
      case 'Expired':
        return {
          icon: AlertCircle,
          text: 'Chat Expired',
          description: 'This conversation has expired due to inactivity.',
          bgColor: 'bg-white dark:bg-neutral-900',
          borderColor: 'border-neutral-200 dark:border-neutral-700',
          chipColor: 'bg-neutral-500',
          textColor: 'text-neutral-800 dark:text-neutral-100',
          descColor: 'text-neutral-600 dark:text-neutral-400',
          showCancel: false
        };
      default:
        return null;
    }
  };

  const config = getStatusConfig();
  if (!config) return null;

  const Icon = config.icon;

  const handleConfirmCancel = async () => {
    setIsCancelling(true);
    try {
      await onCancel();
    } finally {
      setIsCancelling(false);
      setShowConfirmModal(false);
    }
  };

  return (
    <>
      <div className={`flex items-start gap-3 rounded-2xl border border-solid p-4 ${config.bgColor} ${config.borderColor}`}>
        <span aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white shadow-sm ${config.chipColor}`}>
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="mb-0.5 flex flex-wrap items-center justify-between gap-2">
            <h4 className={`m-0 text-sm font-bold sm:text-base ${config.textColor}`}>
              {config.text}
            </h4>
            {config.showCancel && (
              <button
                onClick={() => setShowConfirmModal(true)}
                disabled={isLoading || isCancelling}
                className="flex cursor-pointer items-center gap-1.5 rounded-full border border-solid border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-red-800/60 dark:bg-neutral-900 dark:text-red-400 dark:hover:bg-red-950/40"
                title="Cancel this request"
              >
                <X className="h-3 w-3" />
                <span>Cancel Request</span>
              </button>
            )}
          </div>
          <p className={`m-0 text-sm leading-relaxed ${config.descColor}`}>
            {config.description}
          </p>
        </div>
      </div>

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          onClick={(e) => { if (e.target === e.currentTarget) setShowConfirmModal(false); }}
        >
          <div className="w-full max-w-sm animate-[fadeInScale_180ms_ease-out] rounded-2xl border border-solid border-neutral-200 bg-white p-5 shadow-2xl dark:border-neutral-700 dark:bg-neutral-900 sm:p-6">
            <style>{`
              @keyframes fadeInScale {
                from { opacity: 0; transform: scale(0.95); }
                to   { opacity: 1; transform: scale(1); }
              }
            `}</style>

            {/* Header */}
            <div className="mb-5 flex items-start gap-3">
              <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-red-500 text-white">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div className="flex-1 pt-0.5">
                <h3 className="m-0 text-base font-bold text-neutral-800 dark:text-neutral-100">
                  Cancel Request?
                </h3>
                <p className="m-0 mt-1 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                  This will withdraw your pending consultation request. You can submit a new one any time.
                </p>
              </div>
              <button
                onClick={() => setShowConfirmModal(false)}
                disabled={isCancelling}
                aria-label="Close"
                className="shrink-0 cursor-pointer rounded-full border-0 bg-transparent p-1 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600 disabled:cursor-not-allowed disabled:opacity-40 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-neutral-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowConfirmModal(false)}
                disabled={isCancelling}
                className="flex-1 cursor-pointer rounded-full border-0 bg-neutral-100 px-4 py-2.5 text-sm font-semibold text-neutral-700 transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
              >
                Keep Request
              </button>
              <button
                onClick={handleConfirmCancel}
                disabled={isCancelling}
                className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border-0 bg-red-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isCancelling ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Cancelling…
                  </>
                ) : (
                  'Yes, Cancel'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default TicketStatusBanner;
