import React, { useEffect, useRef, useState } from 'react';
import { ChevronUp, FileSignature } from 'lucide-react';
import { ProfileAvatar } from '../../../../packages/core/src/web/profile-avatar';
import { useSettings } from '../../context/settings-context';
import IssuerProfile from './IssuerProfile';

const statuses = { Online: 'bg-emerald-500', Away: 'bg-amber-500', Busy: 'bg-red-500' };
const row = 'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium hover:bg-neutral-100 dark:hover:bg-neutral-700';

export default function AccountMenu({ profile, expanded, canIssue, isAdmin }) {
  const { settings, saveProfile } = useSettings();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const root = useRef(null);
  const trigger = useRef(null);
  const name = profile?.name || [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || profile?.email || 'Staff';
  const status = settings.availability;
  useEffect(() => {
    if (!open) return;
    const dismiss = event => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    const escape = event => {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('focusin', dismiss);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  async function choose(availability) {
    setSaving(true);
    setError('');
    try {
      await saveProfile({ availability });
    } catch {
      setError('Could not update availability. Try again.');
    } finally {
      setSaving(false);
    }
  }

  function close() {
    setEditing(false);
    trigger.current?.focus();
  }

  return (
    <>
      <div ref={root} className="relative border-t border-neutral-200 p-2 text-secondary-800 dark:border-neutral-700 dark:text-neutral-100">
        <button type="button" ref={trigger} aria-expanded={open} aria-label="Staff availability and credentials"
          onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 rounded-lg p-1.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-700">
          <span className="relative flex">
            <ProfileAvatar avatar={settings.avatar} />
            <span className={'absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white dark:border-neutral-800 ' + (statuses[status] || 'bg-neutral-400')} />
          </span>
          {expanded && <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold">{name}</span>
              <span className="block truncate text-[11px] text-secondary-500 dark:text-neutral-400">{[isAdmin ? 'Admin' : profile?.role, status].filter(Boolean).join(' · ')}</span>
            </span>
            <ChevronUp size={15} className={open ? 'rotate-180' : ''} />
          </>}
        </button>
        {open && <div className="absolute bottom-full left-2 mb-1 max-h-[65dvh] w-64 max-w-[90vw] overflow-y-auto rounded-xl border border-neutral-200 bg-white p-1.5 shadow-xl dark:border-neutral-600 dark:bg-neutral-800">
          <div className="mb-1 border-b border-neutral-200 p-2 dark:border-neutral-700">
            <div className="flex items-center justify-between text-xs font-semibold">Availability
              {status && <button type="button" disabled={saving} onClick={() => choose('')} className="text-[11px] underline">Clear</button>}
            </div>
            <div className="my-2 flex gap-1">
              {Object.entries(statuses).map(([label, color]) => (
                <button type="button" key={label} aria-pressed={status === label} disabled={saving} onClick={() => choose(label)}
                  className="flex flex-1 items-center justify-center gap-1 rounded-md border border-neutral-200 py-2 text-[11px] aria-pressed:border-primary-500 aria-pressed:bg-primary-500/10 dark:border-neutral-600">
                  <span className={'h-2 w-2 rounded-full ' + color} />{label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-secondary-500 dark:text-neutral-400">Shown to staff during chat transfers until you change or clear it.</p>
            {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
          </div>
          {canIssue && <button type="button" className={row} onClick={() => {
            setOpen(false);
            setEditing(true);
          }}><FileSignature size={16} />Document credentials</button>}
        </div>}
      </div>
      {editing && canIssue && <IssuerProfile close={close} />}
    </>
  );
}
