import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ClipboardPlus, LogOut, MessageSquareText } from 'lucide-react';
import ProgressStepper from './medical/progress-stepper';

// Full-page presentation of the required initial record and revision dialog.
const InitialRecordModal = ({ 
  isOpen, 
  children,
  isRevision = false,
  revisionNote = null,
  onLogout = null
}) => {
  const modalRef = useRef(null);
  const [recordProgress, setRecordProgress] = useState(null);

  const handleProgressChange = useCallback((nextProgress) => {
    setRecordProgress((previous) => {
      const roundedProgress = Math.round(nextProgress.scrollProgress * 100) / 100;
      if (
        previous?.currentStep === nextProgress.currentStep &&
        previous?.scrollProgress === roundedProgress &&
        previous?.steps?.join('|') === nextProgress.steps.join('|')
      ) return previous;
      return { ...nextProgress, scrollProgress: roundedProgress };
    });
  }, []);

  // Prevent body scroll when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [isOpen]);

  // Prevent ESC key from closing the modal
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown, true);
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const modalContent = (
    <div
      className="initial-record fixed inset-0 z-[9999]"
      role="dialog"
      aria-modal="true"
      data-select-menu-host=""
      aria-labelledby="initial-record-modal-title"
    >
      <div
        ref={modalRef}
        className="record-form-ui flex h-full flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="record-form-header shrink-0">
          <div className="mx-auto max-w-5xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-4">
                <span className="initial-record-icon hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary-500 text-neutral-900 sm:flex">
                  <ClipboardPlus size={26} aria-hidden="true" />
                </span>
                <div>
                  <h1 id="initial-record-modal-title">
                    {isRevision ? 'Revise Your Medical Record' : 'Complete Your Medical Record'}
                  </h1>
                  <p className="initial-record-intro">
                    {isRevision
                      ? 'Staff requested corrections \u2014 your previous answers are pre-filled below'
                      : 'Please fill out your initial medical record to access the dashboard'}
                  </p>
                </div>
              </div>
              {typeof onLogout === 'function' && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="initial-record-logout flex shrink-0 items-center gap-2 rounded-lg text-sm font-semibold transition-colors"
                >
                  <LogOut size={17} aria-hidden="true" />
                  Logout
                </button>
              )}
            </div>

            {recordProgress?.steps?.length > 0 && (
              <ProgressStepper
                currentStep={recordProgress.currentStep}
                steps={recordProgress.steps}
                scrollProgress={recordProgress.scrollProgress}
                trackScroll={false}
                compact
                numbered
              />
            )}

            {isRevision && revisionNote && (
              <div className="initial-record-feedback mt-3 flex items-start gap-3 rounded-lg px-3 py-2">
                <MessageSquareText className="mt-1 shrink-0" size={18} aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold">Staff Feedback</p>
                  <p className="max-h-28 overflow-y-auto whitespace-pre-wrap break-words text-sm">{revisionNote}</p>
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Content */}
        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto">
          {React.isValidElement(children)
            ? React.cloneElement(children, { onProgressChange: handleProgressChange })
            : children}
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};

export default InitialRecordModal;
