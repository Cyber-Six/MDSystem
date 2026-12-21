import { ProfileEditor } from '../../../../packages/core/src/web/profile-avatar';
import { useSettings } from '../../context/settings-context';
import React, { useEffect, useRef, useState } from 'react';
import { Activity, Briefcase, Mail, MapPin, X } from 'lucide-react';
import { useStaffProfile } from '../../hooks/use-staff-profile';
import { axiosRequest } from '../../packages-core-adapter';
import { formatBranchLabel } from '../../utils/branch-utils';
import { tutorialStep } from '../../tutorial/tutorial-steps';

export default function StaffAccountModal({ kind, onClose }) {
  const { settings, saveProfile } = useSettings();
  const dialogRef = useRef(null);
  const { profile, isLoading, error, refetch } = useStaffProfile();
  const [activity, setActivity] = useState([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (kind && dialog && !dialog.open) dialog.showModal();
    if (!kind && dialog?.open) dialog.close();
  }, [kind]);
  useEffect(() => {
    if (kind !== 'activity') return;
    let cancelled = false;
    setActivityLoading(true); setActivityError(false);
    axiosRequest.get('/staff/me/login-activity').then(({ data }) => {
      if (!cancelled) setActivity(Array.isArray(data.sessions) ? data.sessions : []);
    }).catch(() => { if (!cancelled) setActivityError(true); }).finally(() => { if (!cancelled) setActivityLoading(false); });
    return () => { cancelled = true; };
  }, [kind, revision]);
  const name = profile?.name || [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || 'Staff Member';
  return (
    <dialog ref={dialogRef} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }} aria-labelledby="staff-account-title" data-tutorial-dialog="" data-tutorial-view={kind === 'profile' ? 'staff-profile' : undefined} className="fixed inset-0 m-auto max-h-[88vh] w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-lg border-0 bg-white p-0 text-secondary-800 shadow-xl backdrop:bg-black/70 dark:bg-neutral-900 dark:text-white">
      {kind && <>
        <header className="flex items-center justify-between border-b border-neutral-200 px-6 py-4 dark:border-neutral-700">
          <h2 id="staff-account-title" className="m-0 text-xl font-semibold">{kind === 'profile' ? 'Profile' : 'Login Activity'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-2 text-neutral-500 hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-primary-500 dark:hover:bg-neutral-800"><X className="h-5 w-5" /></button>
        </header>
        <div className="max-h-[calc(88vh-4.5rem)] overflow-y-auto px-6 py-4">
          {kind === 'profile' ? (
            isLoading ? <p role="status">Loading profile...</p> : error ? <div role="alert"><p>Unable to load your profile.</p><button type="button" onClick={refetch} className="underline">Retry</button></div> :
            <div {...tutorialStep('details', 'Your profile', 'Review your staff account details here.')} className="space-y-2">
              <div className="flex flex-col items-center border-b border-neutral-200 pb-4 dark:border-neutral-700">
                <ProfileEditor settings={settings} saveProfile={saveProfile} />
                <h3 className="m-0 text-center text-xl font-semibold">{name}</h3>
                <p className="m-0 text-sm text-neutral-500 dark:text-neutral-400">Medical Staff</p>
                <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                  {profile?.role && <span className="rounded-full border border-primary-200 bg-primary-50 px-2 py-0.5 text-xs text-primary-700 dark:border-primary-700 dark:bg-primary-900/30 dark:text-primary-300">{profile.role}</span>}
                  {profile?.branch && <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs dark:bg-neutral-700">{formatBranchLabel(profile.branch)}</span>}
                </div>
              </div>
              {[[Mail, 'Email Address', profile?.email], [Briefcase, 'Role', profile?.role], [MapPin, 'Branch', formatBranchLabel(profile?.branch)]].map(([Icon, label, value]) => (
                <div key={label} className="flex items-start gap-2.5 rounded-lg border border-neutral-200 bg-neutral-50 p-2.5 dark:border-neutral-700 dark:bg-neutral-800">
                  <Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary-500" /><div className="min-w-0"><p className="m-0 text-xs text-neutral-500 dark:text-neutral-400">{label}</p><p className="m-0 break-words text-sm font-semibold">{value || 'Not available'}</p></div>
                </div>
              ))}
            </div>
          ) : <div className="space-y-3">
            <p className="text-sm">Review recent staff login activity on your account.</p>
            <button type="button" onClick={() => setRevision((value) => value + 1)} disabled={activityLoading} className="rounded border border-neutral-300 px-3 py-1 text-sm dark:border-neutral-600">Refresh</button>
            {activityLoading ? <p role="status">Loading login activity...</p> : activityError ? <p role="alert">Unable to load login activity. Please try again.</p> : activity.length === 0 ? <p>No login activity found.</p> : activity.map((item) => <div key={item.id} className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm dark:border-neutral-700 dark:bg-neutral-800"><p className="font-semibold"><Activity aria-hidden="true" className="mr-2 inline h-4 w-4" />{item.wasSuccessful ? 'Successful Login' : 'Failed Login Attempt'}</p><p className="break-words">{item.userAgent || 'Unknown device'}</p><p>{item.ipAddress ? 'IP: ' + item.ipAddress : 'IP: Unavailable'}</p><p>{item.timestamp ? new Date(item.timestamp).toLocaleString() : 'Unknown time'}</p></div>)}
          </div>}
        </div>
      </>}
    </dialog>
  );
}
