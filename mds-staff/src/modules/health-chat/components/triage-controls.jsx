import { Shield, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { tutorialStep } from '../../../tutorial/tutorial-steps';
import { getChatRestrictions, setChatRestriction, updateChatPriority } from '../health-chat-service';

const fieldClass = 'mt-1.5 block w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 font-normal text-secondary-900 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/30 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white';
const buttonClass = 'rounded-lg px-3 py-2 font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-50';
const scopes = { URGENT: 'Urgent requests only', ALL: 'All new requests' };

function TriageDialog({ dialog, title, submitLabel, busy, error, reason, setReason, onSubmit, children, ready }) {
  function close() {
    dialog.current.close();
  }

  return (
    <dialog ref={dialog} aria-label={title} data-tutorial-dialog="" data-tutorial-view="health-chat-triage-dialog"
      onClick={event => { if (event.target === event.currentTarget && !busy) close(); }}
      onCancel={event => { if (busy) event.preventDefault(); }}
      onClose={() => setReason('')}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-2xl bg-white p-0 text-left text-sm font-normal text-secondary-900 shadow-xl backdrop:bg-black/60 dark:bg-neutral-900 dark:text-white">
      <form className="space-y-4 p-5" onSubmit={event => {
        event.preventDefault();
        if (ready && !busy && reason.trim()) onSubmit();
      }}>
        <header className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">{title}</h2>
          <button type="button" aria-label="Close" disabled={busy} className={buttonClass} onClick={close}><X size={18} /></button>
        </header>
        {children}
        {ready && <label className="block font-medium">
          Reason
          <textarea required rows={3} maxLength={500} value={reason} disabled={busy} className={fieldClass} onChange={e => setReason(e.target.value)} />
        </label>}
        {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
        <footer className="flex flex-wrap justify-end gap-2 border-t border-neutral-200 pt-4 dark:border-neutral-700">
          <button type="button" className={buttonClass} disabled={busy} onClick={close}>Cancel</button>
          {ready && <button type="submit" className="rounded-lg bg-primary-500 px-3 py-2 font-semibold text-secondary-900 hover:bg-primary-600 disabled:opacity-50" disabled={busy || !reason.trim()}>
            {submitLabel}
          </button>}
        </footer>
      </form>
    </dialog>
  );
}

export function UrgencyToggle({ ticket, chatId, onPriorityChanged }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const urgent = !!ticket.urgent;
  const pending = urgent && ticket.urgencyRequested && !ticket.urgencyAcknowledgedAt;

  async function changePriority(action) {
    setBusy(true);
    setError('');
    try {
      await updateChatPriority(chatId, action);
      await onPriorityChanged();
    } catch (err) {
      setError(err.message || 'Could not update priority.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs leading-normal" {...tutorialStep('triage-controls', 'Ticket urgency', 'Choose Urgent to confirm a patient flag or Not urgent to clear it. Staff flags are confirmed automatically.')}>
      {pending && <span className="font-medium text-red-700 dark:text-red-300">Patient flagged urgent</span>}
      <div role="group" aria-label="Ticket urgency" className="inline-flex rounded-lg bg-neutral-100 p-0.5 font-semibold dark:bg-neutral-800">
        <button type="button" aria-pressed={urgent && !pending} disabled={busy || (urgent && !pending)}
          title={pending ? 'Confirm patient urgency' : 'Urgent'}
          className="rounded-md px-2 py-1 text-neutral-600 enabled:hover:bg-red-100 aria-pressed:bg-red-700 aria-pressed:text-white dark:text-neutral-300 dark:enabled:hover:bg-red-950 dark:aria-pressed:text-white"
          onClick={() => changePriority(pending ? 'ACKNOWLEDGE' : 'RAISE')}>Urgent</button>
        <button type="button" aria-pressed={!urgent} disabled={busy || !urgent}
          className="rounded-md px-2 py-1 text-neutral-600 enabled:hover:bg-neutral-200 aria-pressed:bg-white aria-pressed:text-secondary-900 aria-pressed:shadow-sm dark:text-neutral-300 dark:enabled:hover:bg-neutral-700 dark:aria-pressed:bg-neutral-600 dark:aria-pressed:text-white"
          onClick={() => changePriority('CLEAR')}>Not urgent</button>
      </div>
      {error && <span role="alert" className="text-red-700 dark:text-red-300">{error}</span>}
    </div>
  );
}

export function ChatAccess({ patientId }) {
  const dialog = useRef(null);
  const [restrictions, setRestrictions] = useState([]);
  const [scope, setScope] = useState('URGENT');
  const [duration, setDuration] = useState('1');
  const [customEnd, setCustomEnd] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const restriction = loaded && restrictions.find(row => row.scope === scope);

  const loadId = useRef(0);

  async function openDialog() {
    const id = ++loadId.current;
    setReason('');
    setError('');
    setScope('URGENT');
    setDuration('1');
    setCustomEnd('');
    setLoaded(false);
    dialog.current.showModal();
    try {
      const rows = await getChatRestrictions(Number(patientId));
      if (id !== loadId.current) return;
      setRestrictions(rows);
      setScope(rows.find(row => row.canLift)?.scope ?? rows[0]?.scope ?? 'URGENT');
      setLoaded(true);
    } catch (err) {
      if (id === loadId.current) setError(err.message || 'Could not load restrictions.');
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
      dialog.current?.close();
    } catch (err) {
      setError(err.message || 'Could not update access.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" aria-haspopup="dialog" className="mr-auto inline-flex items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800" onClick={openDialog}>
        <Shield size={16} />Manage chat access
      </button>
      <TriageDialog dialog={dialog} title="Manage Health Chat access"
        submitLabel={restriction ? 'Lift suspension' : 'Save suspension'} busy={busy} error={error}
        ready={loaded && (!restriction || restriction.canLift)}
        reason={reason} setReason={setReason} onSubmit={() => saveRestriction(!!restriction)}>
        {!loaded && !error && <p role="status">Loading access settings...</p>}
        <label className="block font-medium" {...tutorialStep('restriction-scope', 'Choose what to suspend', 'Urgent-only suspensions allow regular requests. All-new-request suspensions leave existing conversations available.')}>
          Restriction
          <select value={scope} disabled={busy || !loaded} className={fieldClass} onChange={e => { setScope(e.target.value); setReason(''); setError(''); }}>
            {Object.entries(scopes).map(([value, label]) => <option key={value} value={value}>{label}{restrictions.some(row => row.scope === value) && loaded ? ' (suspended)' : ''}</option>)}
          </select>
        </label>
        {restriction && (
          <div role="status" className="rounded-lg bg-primary-500/10 p-3">
            Suspended until {new Date(restriction.expiresAt).toLocaleString()}.
            {!restriction.canLift && <p className="mt-1 text-xs">Only the staff member who applied this suspension or an admin can lift it.</p>}
          </div>
        )}
        {loaded && !restriction && (
          <>
            <label className="block font-medium">
              Duration
              <select value={duration} disabled={busy} className={fieldClass} onChange={e => setDuration(e.target.value)}>
                <option value="1">1 day</option>
                <option value="7">7 days</option>
                <option value="custom">Custom end date and time</option>
              </select>
            </label>
            {duration === 'custom' && (
              <label className="block font-medium">
                End date and time (local)
                <input type="datetime-local" value={customEnd} disabled={busy} className={fieldClass} onChange={e => setCustomEnd(e.target.value)} />
              </label>
            )}
          </>
        )}
      </TriageDialog>
    </>
  );
}
