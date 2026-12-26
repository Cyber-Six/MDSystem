import React, { useState } from 'react';
import { useAction } from '../../../context/action-gate';
import { caption, primary, field } from './catalog-ui';

const spelling = name => (name || '').toLowerCase().replace(/(?<=\p{L})[- ]+(?=\p{L})/gu, '').trim();
const secondary = 'min-h-11 rounded-lg border border-neutral-400 px-3 text-sm disabled:opacity-50';

export function ReviewActions({ item, items, busy, decide, editPermission }) {
  const can = useAction();
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('Spelling variation');
  const [confirm, setConfirm] = useState('');
  const choices = items.filter(other => !other.request && !other.archived && other.kind === item.kind && other.id !== item.id &&
    (item.request || (other.active && other.name && item.name && !other.state && item.category === other.category &&
      spelling(other.name) === spelling(item.name))));
  const selected = choices.find(other => String(other.id) === target);
  const labels = {
    propose: 'Submit for approval', approve: 'Approve alias', reverse: 'Reverse alias',
    create: 'Approve and add', associate: 'Use existing entry', reject: 'Reject request',
  };
  const button = (action, disabled = false) => <button type="button" className={action === 'reject' ? secondary : primary}
    disabled={busy || disabled} onClick={() => setConfirm(action)}>{labels[action]}</button>;
  if (confirm) return <div className="space-y-2 text-sm dark:text-neutral-200">
    <strong>{labels[confirm]}?</strong>
    <p>{item.name}{confirm !== 'reject' && confirm !== 'create' && <> &rarr; {selected?.name || item.targetName}</>}</p>
    <p>{item.request ? 'The requester will see the decision. Their profile stays unchanged.'
      : 'Original selections and linked records stay unchanged. Only approved aliases affect grouping.'}</p>
    <div className="flex gap-2">
      <button disabled={busy} className={secondary} onClick={() => setConfirm('')}>Cancel</button>
      <button disabled={busy} className={primary} onClick={() => decide(item, confirm, selected?.id, reason)}>Confirm</button>
    </div>
  </div>;
  const picker = <label className={caption}>{item.request ? 'Existing entry' : 'Validated spelling variants'}
    <select className={field} value={target} disabled={busy} onChange={event => setTarget(event.target.value)}>
      <option value="">Choose an entry</option>
      {choices.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
    </select>
  </label>;
  if (item.request) return can(editPermission) && <div className="flex flex-wrap items-end gap-3">
    {button('create')}{picker}{button('associate', !selected)}{button('reject')}
  </div>;
  if (item.state) return <div className="space-y-2 text-sm dark:text-neutral-200">
    <p>{item.name} &rarr; <strong>{item.targetName}</strong> / {item.reason}</p>
    <p>Original records are preserved.</p>
    {item.state === 'pending' && item.mine ? <p>Waiting for another reviewer.</p> :
      can('catalogs_allow_status') && <div className="flex gap-2">
        {item.state === 'approved' ? button('reverse') : <>{button('approve')}{button('reject')}</>}
      </div>}
  </div>;
  if (item.locked) return <p className="text-sm dark:text-neutral-200">This entry is a review destination. Resolve its pending requests or reverse its aliases first.</p>;
  if (!can('catalogs_allow_transfer')) return null;
  return <div className="space-y-2 text-sm dark:text-neutral-200">
    <h4 className="font-semibold">Normalize entry</h4>
    {!choices.length ? <p>No validated spelling variants found in this category.</p> :
      <div className="flex flex-wrap items-end gap-3">
        {picker}
        <label className={caption}>Reason
          <select className={field} value={reason} onChange={e => setReason(e.target.value)}>
            <option>Spelling variation</option><option>Spacing or punctuation</option><option>Capitalization</option>
          </select>
        </label>
        {button('propose', !selected)}
      </div>}
  </div>;
}
