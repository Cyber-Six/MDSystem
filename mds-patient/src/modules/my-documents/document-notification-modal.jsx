import React from 'react';
import { Check, FileText, Info, X } from 'lucide-react';

/**
 * Document Notification Modal
 * Shows patient notifications when their document request is approved or rejected
 * Similar pattern to medicine request notification modal
 */
const DocumentNotificationModal = ({ document, onDismiss }) => {
  if (!document) return null;

  const isApproved = document.status?.toLowerCase() === 'recorded'; // Recorded = Approved
  const isRejected = document.status?.toLowerCase() === 'rejected';

  if (!isApproved && !isRejected) return null;

  const documentType = document.type || 'document';
  const documentLabel = document.label || documentType;
  const notes = document.notes || '';
  const submittedAt = document.submittedAt || document.created_at;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="document-notification-title" className="w-full max-w-lg rounded-2xl border border-solid border-neutral-200 bg-white p-5 shadow-2xl dark:border-neutral-700 dark:bg-neutral-900 sm:p-6">
        {/* Header */}
        <div className="mb-4 flex items-center gap-3">
          <span aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white ${isApproved ? 'bg-green-600' : 'bg-red-500'}`}>
            {isApproved ? <Check className="h-5 w-5" strokeWidth={3} /> : <X className="h-5 w-5" strokeWidth={3} />}
          </span>
          <h2 id="document-notification-title" className="m-0 text-lg font-bold text-neutral-800 dark:text-neutral-100">
            {isApproved ? 'Document Approved' : 'Document Rejected'}
          </h2>
        </div>

        {/* Content */}
        <div className="mb-5 space-y-3">
          {/* Status Message */}
          <p className="m-0 text-sm text-neutral-700 dark:text-neutral-300">
            {isApproved
              ? `Your ${documentLabel} has been approved and recorded in the system.`
              : `Your ${documentLabel} has been rejected.`}
          </p>

          {/* Document Details */}
          <div className="space-y-2 rounded-xl bg-neutral-100/70 p-3 dark:bg-neutral-800/60">
            <div className="flex justify-between gap-3">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Document Type</span>
              <span className="inline-flex items-center gap-1.5 text-right text-xs font-medium text-neutral-800 dark:text-neutral-100">
                <FileText aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-blue-500" />
                {documentLabel}
              </span>
            </div>
            {document.id && (
              <div className="flex justify-between gap-3">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Document ID</span>
                <span className="font-mono text-xs text-neutral-700 dark:text-neutral-300">#{document.id}</span>
              </div>
            )}
            {submittedAt && (
              <div className="flex justify-between gap-3">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Submitted</span>
                <span className="text-xs text-neutral-700 dark:text-neutral-300">
                  {new Date(submittedAt).toLocaleDateString('en-PH', {
                    year: 'numeric',
                    month: 'short',
                    day: '2-digit',
                  })}
                </span>
              </div>
            )}
          </div>

          {/* Notes */}
          {notes && (
            <div className={`rounded-xl border border-solid p-3 ${
              isApproved
                ? 'border-primary-200 bg-primary-50 dark:border-primary-500/30 dark:bg-primary-500/10'
                : 'border-red-200 bg-red-50 dark:border-red-800/60 dark:bg-red-950/40'
            }`}>
              <p className={`m-0 mb-1 text-[10px] font-semibold uppercase tracking-wider ${
                isApproved ? 'text-primary-700 dark:text-primary-400' : 'text-red-600 dark:text-red-400'
              }`}>
                {isApproved ? 'Staff Notes' : 'Rejection Reason'}
              </p>
              <p className={`m-0 whitespace-pre-wrap break-words text-sm ${
                isApproved ? 'text-neutral-800 dark:text-neutral-100' : 'text-red-800 dark:text-red-200'
              }`}>
                {notes}
              </p>
            </div>
          )}

          {/* Additional Instructions */}
          {isApproved && (
            <div className="flex items-start gap-2.5 rounded-xl border border-solid border-green-200 bg-green-50 p-3 dark:border-green-800/60 dark:bg-green-950/40">
              <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400" />
              <p className="m-0 text-xs text-green-800 dark:text-green-200">
                Your document has been successfully recorded. You can view it anytime in your documents list.
              </p>
            </div>
          )}

          {isRejected && (
            <div className="flex items-start gap-2.5 rounded-xl border border-solid border-red-200 bg-red-50 p-3 dark:border-red-800/60 dark:bg-red-950/40">
              <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
              <p className="m-0 text-xs text-red-800 dark:text-red-200">
                Please review the rejection reason above and submit a corrected version if needed.
              </p>
            </div>
          )}
        </div>

        {/* Action Button */}
        <button
          type="button"
          onClick={onDismiss}
          className="w-full cursor-pointer rounded-full border-0 bg-primary-500 px-4 py-2.5 text-sm font-semibold text-neutral-800 transition-colors hover:bg-primary-600"
        >
          Got it
        </button>
      </div>
    </div>
  );
};

export default DocumentNotificationModal;
