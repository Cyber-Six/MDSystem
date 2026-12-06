import React, { useState, useEffect } from 'react';
import { Clock, RefreshCw, X } from 'lucide-react';

/**
 * ExpiryWarningBanner
 *
 * Shown inside the chat when the session is expiring within 48 hours.
 * Provides a countdown and an extension action.
 *
 * @param {Date|string} expiresAt     - Session expiry timestamp
 * @param {boolean}     isExtending   - True while the extension request is in-flight
 * @param {Function}    onExtend      - Called when user confirms extension
 */
export const InactivityCountdown = ({ expiresAt }) => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  const remaining = Date.parse(expiresAt) - now;
  if (!Number.isFinite(remaining)) return null;
  const minutes = Math.max(0, Math.ceil(remaining / 60000));
  const value = [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60), minutes % 60].map(part => String(part).padStart(2, '0')).join(':');
  return <span role="timer" aria-label={`Inactivity time remaining ${value}, days hours minutes`} className="text-[10px] tabular-nums text-neutral-500 dark:text-neutral-400">{value}</span>;
};

const ExpiryWarningBanner = ({ expiresAt, isExtending, onExtend }) => {
  const [dismissedExpiry, setDismissedExpiry] = useState(null);
  const [timeLeft, setTimeLeft] = useState('');
  const [msLeft, setMsLeft] = useState(null);
  const [showModal, setShowModal] = useState(false);

  // Countdown ticker
  useEffect(() => {
    setShowModal(false);
    if (!expiresAt) return;
    function update() {
      const ms = new Date(expiresAt).getTime() - Date.now();
      if (!Number.isFinite(ms)) { setMsLeft(null); return; }
      setMsLeft(ms);
      if (ms <= 0) { setTimeLeft('expired'); return; }
      const minutes = Math.ceil(ms / 60_000);
      const days = Math.floor(minutes / 1440);
      const hours = Math.floor((minutes % 1440) / 60);
      setTimeLeft(`${days}d ${hours}h ${minutes % 60}m`);
    }
    update();
    const id = setInterval(update, 30_000);
    return () => clearInterval(id);
  }, [expiresAt]);

  if (!expiresAt || msLeft === null) return null;
  const showWarning = msLeft > 0 && msLeft <= 48 * 3_600_000 && dismissedExpiry !== expiresAt;

  const handleConfirm = () => {
    setShowModal(false);
    onExtend();
  };

  return (
    <>
      {/* Inline amber banner */}
      {showWarning && (
      <div className="mx-3 mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-solid border-amber-200 bg-amber-50 px-3 py-2.5 dark:border-amber-800/60 dark:bg-amber-950/30 sm:mx-5 sm:flex-nowrap sm:px-4">
        <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-amber-500 text-white">
          <Clock className="h-4 w-4" />
        </span>
        <p className="m-0 min-w-0 flex-1 text-xs leading-snug text-amber-800 dark:text-amber-200">
          <span className="font-semibold">Session expires in {timeLeft}.</span>{' '}
          Send a response or extend to keep this conversation active.
        </p>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <button
            onClick={() => setShowModal(true)}
            disabled={isExtending}
            className="flex cursor-pointer items-center gap-1 rounded-full border-0 bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isExtending
              ? <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              : <RefreshCw className="w-3.5 h-3.5" />
            }
            {isExtending ? 'Extending…' : 'Extend'}
          </button>
          <button
            onClick={() => setDismissedExpiry(expiresAt)}
            className="grid h-7 w-7 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-amber-600 transition-colors hover:bg-amber-100 hover:text-amber-800 dark:text-amber-400 dark:hover:bg-amber-900/40 dark:hover:text-amber-200"
            title="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      )}

      {/* Confirm modal */}
      {showModal && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-2xl border border-solid border-neutral-200 bg-white p-5 shadow-2xl dark:border-neutral-700 dark:bg-neutral-900 sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start gap-3">
              <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-500 text-white">
                <Clock className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <h2 className="m-0 text-base font-bold text-neutral-800 dark:text-neutral-100">
                  Extend session?
                </h2>
                <p className="m-0 mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                  Your chat session expires in {timeLeft}.
                </p>
              </div>
              <button
                onClick={() => setShowModal(false)}
                aria-label="Close"
                className="shrink-0 cursor-pointer rounded-full border-0 bg-transparent p-1 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-neutral-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="m-0 mb-5 rounded-xl bg-neutral-100/70 p-3 text-sm leading-relaxed text-neutral-600 dark:bg-neutral-800/60 dark:text-neutral-300">
              Extending the session resets the inactivity timer. The session will remain
              active for <strong>3 more days</strong> from now, or until there is no activity
              from either side for 3 days.
            </p>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowModal(false)}
                className="flex-1 cursor-pointer rounded-full border-0 bg-neutral-100 px-4 py-2.5 text-sm font-semibold text-neutral-700 transition-colors hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
              >
                Not now
              </button>
              <button
                onClick={handleConfirm}
                className="flex-1 cursor-pointer rounded-full border-0 bg-primary-500 px-4 py-2.5 text-sm font-semibold text-neutral-800 transition-colors hover:bg-primary-600"
              >
                Extend session
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default ExpiryWarningBanner;
