import React, { useEffect, useState } from 'react';
import { useAction } from '../../../context/action-gate';
import { usePermissions } from '../../../context/permissions-context';
import { sendGraphQL } from '../staff-service';
import ActivityLog from './activity-log';

const list = 'query { listMedicalPersonnel { personnel { id title canModify designation isActive user { name } } } }';
const update = 'mutation Update($id: ID!, $input: UpdateMedicalPersonnelInput!) { updateMedicalPersonnel(userId: $id, input: $input) { ok message } }';
const revoke = 'mutation Revoke($id: ID!) { rotateStaffAnchor(userId: $id) { ok } }';

export default function PersonnelOperations() {
  const can = useAction();
  const { accountId } = usePermissions();
  const [staff, setStaff] = useState([]);
  const [selected, select] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    sendGraphQL(list).then(data => {
      if (active) setStaff(data.listMedicalPersonnel.personnel);
    }).catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [revision]);
  async function apply(id, input) {
    if (!window.confirm('Apply this change to the selected staff account?')) return;
    setBusy(true);
    setError('');
    try {
      const data = await sendGraphQL(input ? update : revoke, { id, input });
      const result = data.updateMedicalPersonnel || data.rotateStaffAnchor;
      if (!result?.ok) throw new Error(result?.message || 'Change failed');
      refresh(value => value + 1);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <div className="space-y-3 text-sm dark:text-neutral-100">
    {error && <p role="alert" className="text-error-600">{error}</p>}
    {staff.map(person => <fieldset key={person.id} disabled={busy}
      className="flex flex-wrap items-center gap-4 border-b border-neutral-200 py-3 dark:border-neutral-700">
      <span className="mr-auto">{person.user?.name} ({person.designation})</span>
      <span>{person.isActive ? 'Active' : 'Suspended'}</span>
      {String(accountId) !== String(person.id) && person.canModify && <>
        {can('personnel_allow_edit') && <form onSubmit={event => {
          event.preventDefault();
          apply(person.id, { title: event.currentTarget.elements.title.value.trim() });
        }}><input name="title" aria-label="Staff title" defaultValue={person.title || ''} className="rounded border p-2 dark:bg-neutral-900" />
          <button className="ml-2 text-primary-600">Save title</button></form>}
        {can('personnel_allow_status') && <button onClick={() => apply(person.id, { isActive: !person.isActive })}>
          {person.isActive ? 'Suspend' : 'Reactivate'}</button>}
        {can('personnel_allow_sessions') && <button onClick={() => apply(person.id)}>End sessions</button>}
      </>}
      {can('users_allow_audit') && <button onClick={() => select(person.id)}>View audit history</button>}
    </fieldset>)}
    {selected && <ActivityLog key={selected} staffId={selected} />}
  </div>;
}
