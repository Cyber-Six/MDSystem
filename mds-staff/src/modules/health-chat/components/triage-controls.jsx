import { useRef, useState } from 'react';
import { tutorialStep } from '../../../tutorial/tutorial-steps';
import { getChatRestrictions, setChatRestriction, updateChatPriority } from '../health-chat-service';

const fieldClass = 'w-full rounded border border-neutral-400 bg-transparent px-2 py-1.5';
const buttonClass = 'rounded border border-neutral-400 px-2 py-1 font-medium disabled:opacity-50';
const scopes = { URGENT: 'Urgent requests only', ALL: 'All new requests' };

export default function TriageControls({ ticket, chatId, patientId, onPriorityChanged }) {
  const dialog = useRef(null);
  const [mode, setMode] = useState('restriction');
  const [restrictions, setRestrictions] = useState([]);
  const [scope, setScope] = useState('URGENT');
  const [duration, setDuration] = useState('1');
  const [customEnd, setCustomEnd] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const active = ['Open', 'Ongoing'].includes(ticket.status);
  const restriction = restrictions.find(row => row.scope === scope);

  async function openDialog(nextMode) {
    setMode(nextMode);
    setReason('');
    setError('');
    setScope('URGENT');
    setDuration('1');
    setCustomEnd('');
    setLoaded(false);
    dialog.current.showModal();
    if (nextMode !== 'restriction') return;
    setBusy(true);
    try {
      setRestrictions(await getChatRestrictions(Number(patientId)));
      setLoaded(true);
    } catch (err) {
      setError(err.message || 'Could not load restrictions.');
    } finally {
      setBusy(false);
    }
  }

  async function changePriority(action, explanation) {
    setBusy(true);
    setError('');
    try {
      await updateChatPriority(chatId, action, explanation);
      dialog.current?.close();
      await onPriorityChanged();
    } catch (err) {
      setError(err.message || 'Could not update priority.');
    } finally {
      setBusy(false);
    }
  }

  async function saveRestriction(restore) {
    setError('');
    const end = duration === 'custom' ? Date.parse(customEnd) : Date.now() + Number(duration) * 86_400_000;
    if (!restore && !(end > Date.now())) {
      setError('Choose a future end time.');
      return;
    }
    setBusy(true);
    try {
      setRestrictions(await setChatRestriction({
        patientId: Number(patientId), scope, reason: reason.trim(),
        expiresAt: restore ? null : new Date(end).toISOString(),
      }));
      dialog.current.close();
    } catch (err) {
      setError(err.message || 'Could not update access.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shrink-0 border-b border-neutral-300 px-4 py-2 text-xs dark:border-neutral-700">
      <div className="flex flex-wrap items-center gap-2" {...tutorialStep('triage-controls', 'Priority and chat access', 'Acknowledge urgent requests, update their priority, or manage temporary restrictions for this patient.')}>
        {active && ticket.urgent && (
          <>
            {ticket.urgencyAcknowledgedAt ? (
              <span>Acknowledged{ticket.urgencyAcknowledgedBy ? ` by staff #${ticket.urgencyAcknowledgedBy}` : ''}</span>
            ) : (
              <button type="button" className={buttonClass} disabled={busy} onClick={() => changePriority('ACKNOWLEDGE')}>
                Acknowledge urgency
              </button>
            )}
            <button type="button" className={buttonClass} disabled={busy} onClick={() => openDialog('clear')}>Clear urgency</button>
          </>
        )}
        {active && !ticket.urgent && (
          <button type="button" className={buttonClass} disabled={busy} onClick={() => changePriority('RAISE')}>Mark as urgent</button>
        )}
        <button type="button" className={buttonClass} disabled={busy} onClick={() => openDialog('restriction')}>Manage chat access</button>
      </div>
      {error && !dialog.current?.open && <p role="alert" className="mt-2 text-red-700 dark:text-red-300">{error}</p>}
      <dialog
        ref={dialog}
        aria-labelledby="health-chat-triage-title"
        data-tutorial-dialog=""
        data-tutorial-view="health-chat-triage-dialog"
        onCancel={e => { if (busy) e.preventDefault(); }}
        className="w-[min(92vw,28rem)] rounded-xl bg-white p-5 text-sm text-neutral-900 shadow-xl backdrop:bg-black/50 dark:bg-neutral-800 dark:text-neutral-100"
      >
        <form className="space-y-3" onSubmit={e => {
          e.preventDefault();
          if (mode === 'clear') void changePriority('CLEAR', reason.trim());
          else void saveRestriction(false);
        }}>
          <h2 id="health-chat-triage-title" className="text-base font-semibold">{mode === 'clear' ? 'Clear urgency' : 'Manage Health Chat access'}</h2>
          {mode === 'restriction' && (
            <>
              <label className="block" {...tutorialStep('restriction-scope', 'Choose what to suspend', 'Urgent-only suspensions allow regular requests. All-new-request suspensions leave existing conversations available.')}>
                Restriction
                <select value={scope} disabled={busy} className={fieldClass} onChange={e => setScope(e.target.value)}>
                  {Object.entries(scopes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              {restriction && loaded && <p role="status">Suspended until {new Date(restriction.expiresAt).toLocaleString()}.</p>}
              <label className="block">
                Duration
                <select value={duration} disabled={busy} className={fieldClass} onChange={e => setDuration(e.target.value)}>
                  <option value="1">1 day</option>
                  <option value="7">7 days</option>
                  <option value="custom">Custom end date and time</option>
                </select>
              </label>
              {duration === 'custom' && (
                <label className="block">
                  End date and time (local)
                  <input type="datetime-local" value={customEnd} disabled={busy} className={fieldClass} onChange={e => setCustomEnd(e.target.value)} />
                </label>
              )}
            </>
          )}
          <label className="block">
            Reason
            <textarea required maxLength={500} value={reason} disabled={busy} className={fieldClass} onChange={e => setReason(e.target.value)} />
          </label>
          {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={buttonClass} disabled={busy} onClick={() => dialog.current.close()}>Cancel</button>
            {mode === 'restriction' && loaded && restriction && (
              <button type="button" className={buttonClass} disabled={busy || !reason.trim()} onClick={() => saveRestriction(true)}>Restore access</button>
            )}
            <button type="submit" className={buttonClass} disabled={busy || !reason.trim() || (mode === 'restriction' && !loaded)}>
              {mode === 'clear' ? 'Clear urgency' : 'Save suspension'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
