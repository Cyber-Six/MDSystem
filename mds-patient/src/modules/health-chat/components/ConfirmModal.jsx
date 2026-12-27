import React from 'react';
import { X, AlertTriangle, BellRing } from 'lucide-react';

/**
 * ConfirmModal - A reusable confirmation dialog
 *
 * @param {boolean} isOpen - Whether the modal is visible
 * @param {function} onClose - Called when user cancels
 * @param {function} onConfirm - Called when user confirms
 * @param {string} title - Modal title
 * @param {string} message - Confirmation message
 * @param {string} confirmText - Text for confirm button (default: "Confirm")
 * @param {string} cancelText - Text for cancel button (default: "Cancel")
 * @param {string} variant - "danger", "priority" or "warning" (default: "danger")
 */
const ConfirmModal = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  guidance,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  variant = 'danger'
}) => {
  const dialog = React.useRef(null);
  React.useEffect(() => {
    if (!isOpen) return;
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, [isOpen]);
  if (!isOpen) return null;

  const colors = {
    priority: {
      chip: 'bg-primary-500 text-neutral-900',
      button: 'bg-red-600 hover:bg-red-700 text-white'
    },
    danger: {
      chip: 'bg-red-500',
      button: 'bg-red-600 hover:bg-red-700 text-white'
    },
    warning: {
      chip: 'bg-amber-500',
      button: 'bg-red-600 hover:bg-red-700 text-white'
    }
  };

  const colorScheme = colors[variant];

  return (
    <dialog ref={dialog} aria-label={title} onCancel={onClose}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-2xl border-0 bg-transparent p-0 shadow-xl backdrop:bg-black/60">
      <div
        className="w-full max-w-md rounded-2xl border border-solid border-neutral-200 bg-white p-5 shadow-2xl dark:border-neutral-700 dark:bg-neutral-900 sm:p-6"
      >
        {/* Header */}
        <div className="mb-5 flex items-start gap-3">
          <span aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${variant === 'priority' ? '' : 'text-white'} ${colorScheme.chip}`}>
            {variant === 'priority' ? <BellRing size={20} /> : <AlertTriangle className="h-5 w-5" />}
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            <h2 className="m-0 text-base font-bold text-neutral-800 dark:text-neutral-100 sm:text-lg">
              {title}
            </h2>
            <p className="m-0 mt-1 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
              {message}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 cursor-pointer rounded-full border-0 bg-transparent p-1 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600 dark:text-neutral-500 dark:hover:bg-neutral-600 dark:hover:text-neutral-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {guidance && (
          <p className="mb-4 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium leading-5 text-red-800 dark:bg-red-950/50 dark:text-red-200">
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            {guidance}
          </p>
        )}
        {/* Footer */}
        <div className="flex items-center gap-2">
          <button
            onClick={onClose}
            className="flex-1 cursor-pointer rounded-full border-0 bg-neutral-100 px-4 py-2.5 text-sm font-semibold text-neutral-700 transition-colors hover:bg-neutral-200 dark:bg-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-600"
          >
            {cancelText}
          </button>
          <button
            onClick={onConfirm}
            className={`flex-1 cursor-pointer rounded-full border-0 px-4 py-2.5 text-sm font-semibold transition-colors ${colorScheme.button}`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </dialog>
  );
};

export default ConfirmModal;
