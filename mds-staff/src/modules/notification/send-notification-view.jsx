import { tutorialStep } from '../../tutorial/tutorial-steps';
import React, { useEffect, useRef, useState } from 'react';
import { Bell, ChevronDown, CircleAlert, CircleCheck, HeartPulse, LoaderCircle, Plus, Search, Send, Users, X } from 'lucide-react';
import ModuleHeader from '../../components/ui/ModuleHeader';
import {
  notifyStaffs, notifyPatients, fetchAllStaff, fetchPatientNotificationGroups, sendPatientGroupNotification,
} from './notification-service';
import { searchPatients, formatPatientName, getPatientYearLevelLabel } from '../../services/patient-search-service';
import { usePermissions } from '../../context/permissions-context';
import { useStaffProfile } from '../../hooks/use-staff-profile';

const MAX_TITLE_LENGTH = 80;
const MAX_MESSAGE_LENGTH = 500;
const SEARCH_DEBOUNCE_MS = 500;

// Audience switcher rendered by the shared ModuleHeader (same control as Inventory / Record Requests).
const audienceTabs = [
  { key: 'staff', label: 'Staff', icon: <Users aria-hidden="true" className="h-4 w-4" /> },
  { key: 'patients', label: 'Patients', icon: <HeartPulse aria-hidden="true" className="h-4 w-4" /> },
];
const recipientModes = [['individual', 'Individuals'], ['group', 'Patient group']];
const groupLabels = { Student: 'Students', Employee: 'Employees' };
const campusLabels = { Manila: 'Manila', QuezonCity: 'Quezon City', Both: 'Both campuses' };

// Tokens mirror the Record Requests / Inventory cards and filter controls.
const cardClass = 'min-w-0 rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800';
const mutedClass = 'text-secondary-500 dark:text-neutral-400';
const sectionLabelClass = 'm-0 text-[11px] font-semibold uppercase tracking-wide text-secondary-500 dark:text-neutral-400';
const fieldLabelClass = 'text-xs font-medium text-secondary-600 dark:text-neutral-300';
const focusClass = 'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500';
const linkClass = `rounded text-xs font-semibold text-primary-900 hover:underline dark:text-primary-400 ${focusClass}`;
const controlClass = 'rounded-md border border-neutral-200 bg-neutral-50 text-secondary-800 dark:border-neutral-600 dark:bg-neutral-700 dark:text-white';
const fieldClass = `w-full ${controlClass} px-2.5 py-1.5 text-sm placeholder:text-secondary-400 focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500 dark:placeholder:text-neutral-500`;
// Labelled filter pill, same as the Inventory Category / Clinic / Status filters: the border lives on the wrapping label.
const filterPillClass = 'flex h-7 items-center gap-1.5 rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-xs focus-within:border-primary-500 focus-within:ring-1 focus-within:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-700';
const filterLabelClass = 'shrink-0 font-medium text-secondary-500 dark:text-neutral-400';
const filterSelectClass = 'min-w-0 cursor-pointer rounded-none border-0 bg-neutral-50 p-0 pr-1 text-xs text-secondary-800 focus:shadow-none focus:outline-none focus:ring-0 dark:bg-neutral-700 dark:text-white';

function useRecipientSearch(isStaff, query, branch, browseStaff) {
  const [staff, setStaff] = useState(null);
  const [staffError, setStaffError] = useState(false);
  const [patientSearch, setPatientSearch] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const shouldLoadStaff = isStaff && Boolean(query || browseStaff);

  useEffect(() => {
    if (!shouldLoadStaff || staff || staffError) return;

    let active = true;
    fetchAllStaff().then(
      (users) => { if (active) setStaff(users); },
      () => { if (active) setStaffError(true); },
    );

    return () => { active = false; };
  }, [shouldLoadStaff, staff, staffError]);

  useEffect(() => {
    if (isStaff || !query) return;

    let active = true;
    const timer = setTimeout(async () => {
      try {
        const users = await searchPatients(query, 20, branch, null, false);
        if (active) setPatientSearch({ query, branch, users });
      } catch {
        if (active) setPatientSearch({ query, branch, error: true });
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [isStaff, query, branch, attempt]);

  const currentSearch = patientSearch?.query === query && patientSearch.branch === branch ? patientSearch : null;
  const staffQuery = query.toLowerCase();
  const matches = isStaff
    ? (staff ?? []).filter((user) => [user.name, user.email, user.role].some((value) => value?.toLowerCase().includes(staffQuery)))
    : currentSearch?.users ?? [];

  return {
    matches,
    loading: isStaff ? !staff && !staffError : Boolean(query && !currentSearch),
    error: isStaff ? staffError : Boolean(currentSearch?.error),
    resetPatientSearch: () => setPatientSearch(null),
    retry: () => {
      if (isStaff) {
        setStaffError(false);
      } else {
        setPatientSearch(null);
        setAttempt((previous) => previous + 1);
      }
    },
  };
}

function CharacterCount({ id, value, limit }) {
  return (
    <span id={id} className={`shrink-0 text-[11px] tabular-nums ${value.length === limit ? 'font-semibold text-primary-900 dark:text-primary-400' : mutedClass}`}>
      {value.length}/{limit}<span className="sr-only"> characters used</span>
    </span>
  );
}

function SendResult({ result }) {
  const isError = result?.type === 'error';
  const delivery = result?.details?.delivery;
  const counts = result?.details?.deliveryCounts ?? {
    delivered: delivery?.delivered?.length ?? 0,
    queued: delivery?.queued?.length ?? 0,
    suppressed: delivery?.suppressed?.length ?? 0,
    unconfirmed: delivery?.unconfirmed?.length ?? 0,
  };
  const hasUnconfirmed = counts.unconfirmed > 0;
  return (
    <div aria-live="polite" aria-atomic="true">
      {result && (
        <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${isError
          ? 'border-error-200 bg-error-50 text-error-900 dark:border-error-800 dark:bg-error-900/30 dark:text-error-200'
          : hasUnconfirmed
            ? 'border-warning-200 bg-warning-50 text-warning-900 dark:border-warning-800 dark:bg-warning-900/30 dark:text-warning-200'
            : 'border-success-200 bg-success-50 text-success-900 dark:border-success-800 dark:bg-success-900/30 dark:text-success-200'}`}>
          {isError || hasUnconfirmed
            ? <CircleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            : <CircleCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />}
          <div className="min-w-0 break-words">
            <p className="mb-0 font-semibold">{result.text}</p>
            {!isError && (
              <p className="mb-0 mt-0.5">
                {counts.delivered} sent in app · {counts.queued} queued
                {counts?.suppressed > 0 && ` · ${counts.suppressed} opted out`}
                {hasUnconfirmed && ` · ${counts.unconfirmed} unconfirmed`}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function SendNotificationView() {
  const { can } = usePermissions();
  const isAdmin = can('notification_allow_staff');
  const modes = recipientModes.filter(([value]) => value === 'group' ? can('notification_allow_groups') : can('notification_allow_send_to_patients') && can('patient_allow_search'));
  const { profile } = useStaffProfile();
  const [selectedAudience, setSelectedAudience] = useState(isAdmin ? 'staff' : 'patients');
  const [selected, setSelected] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [browseStaff, setBrowseStaff] = useState(false);
  const [recipientMode, setRecipientMode] = useState(modes[0]?.[0] || 'individual');
  const [groupOptions, setGroupOptions] = useState(null);
  const [groupAttempt, setGroupAttempt] = useState(0);
  const [groupProfile, setGroupProfile] = useState('');
  const [groupCampus, setGroupCampus] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [result, setResult] = useState(null);
  const searchInput = useRef(null);
  const sending = useRef(false);

  const isStaff = isAdmin && selectedAudience === 'staff';
  const isGroup = !isStaff && recipientMode === 'group';
  const audience = isStaff ? 'Staff' : 'Patients';
  const groupBranches = groupOptions?.data?.branches;
  const groupBranch = groupBranches?.includes(groupCampus) ? groupCampus
    : !groupCampus && groupBranches?.length === 1 ? groupBranches[0] : '';
  const group = groupOptions?.data?.groups?.find(option => option.profile === groupProfile && option.branch === groupBranch);
  const query = isGroup ? '' : searchTerm.trim();
  const branch = profile?.branch || null;
  const { matches, loading, error, resetPatientSearch, retry } = useRecipientSearch(isStaff, query, branch, browseStaff);
  const activeRecipients = selected.filter((recipient) => recipient.audience === audience);
  const selectedIds = new Set(activeRecipients.map((recipient) => recipient.id));
  const available = matches.filter((user) => !selectedIds.has(String(user.id)));
  const showResults = Boolean(query || (isStaff && browseStaff));
  const recipientCount = isGroup ? group?.count ?? 0 : activeRecipients.length;
  const hasMessage = Boolean(title.trim() && message.trim());
  const canSend = recipientCount > 0 && hasMessage && !isSending;

  useEffect(() => {
    if (!isGroup) return;

    let active = true;
    fetchPatientNotificationGroups().then(
      (data) => { if (active) setGroupOptions({ data }); },
      (err) => {
        if (active) setGroupOptions({ error: err?.response?.status === 403 ? 'forbidden' : 'unavailable' });
      },
    );
    return () => { active = false; };
  }, [isGroup, groupAttempt]);

  const reloadGroups = () => {
    setGroupOptions(null);
    setGroupAttempt(previous => previous + 1);
  };

  const changeRecipientMode = (mode) => {
    setRecipientMode(mode);
    setGroupOptions(null);
    setResult(null);
  };

  const updateSearch = (value) => {
    if (value.trim() !== query) resetPatientSearch();
    setSearchTerm(value);
  };

  const changeAudience = (value) => {
    setSelectedAudience(value);
    changeRecipientMode('individual');
    setGroupProfile('');
    setGroupCampus('');
    setSelected([]);
    updateSearch('');
    setBrowseStaff(false);
  };

  const addRecipient = (user) => {
    const id = String(user.id);
    const label = isStaff ? user.name : formatPatientName(user);
    setSelected((previous) => previous.some((recipient) => recipient.id === id && recipient.audience === audience)
      ? previous
      : [...previous, { id, label, audience }]);
    searchInput.current?.focus();
  };

  const removeRecipient = (id) => {
    setSelected((previous) => previous.filter((recipient) => recipient.id !== id || recipient.audience !== audience));
    searchInput.current?.focus();
  };

  const handleSend = async (event) => {
    event.preventDefault();
    if (!canSend || sending.current) return;

    sending.current = true;
    setIsSending(true);
    setResult(null);
    try {
      const recipientIds = activeRecipients.map((recipient) => recipient.id);
      const payload = JSON.stringify({ title: title.trim(), body: message.trim() });
      const send = isStaff ? notifyStaffs : notifyPatients;
      const data = isGroup ? await sendPatientGroupNotification(payload, group) : await send(payload, recipientIds);
      if (data.totalRecipients === 0) {
        setResult({ type: 'error', text: 'No selected recipients were eligible. Check your recipient list and try again.' });
        return;
      }
      const label = isStaff ? 'staff member' : 'patient';
      const plural = data.totalRecipients !== 1 ? 's' : '';
      setResult({
        type: 'success',
        text: isGroup
          ? `Group notification processed for ${data.totalRecipients.toLocaleString()} ${group.profile.toLowerCase()}${plural}.`
          : `Notification processed for ${data.totalRecipients} ${label}${plural}.`,
        details: data,
      });
      setTitle('');
      setMessage('');
      setSelected([]);
      updateSearch('');
      setBrowseStaff(false);
      if (isGroup) {
        setGroupProfile('');
        setGroupCampus('');
        reloadGroups();
      }
    } catch (err) {
      const status = err?.response?.status;
      let text = 'Failed to send notification. Please try again.';
      if (isGroup && status === 409) {
        text = 'The recipient count changed. Review the updated group before sending.';
        reloadGroups();
      } else if (status === 403) {
        text = 'You do not have permission to send notifications to this group.';
        if (isGroup) {
          setGroupProfile('');
          setGroupCampus('');
          reloadGroups();
        }
      } else if (status === 400) text = err?.response?.data?.message ?? 'Invalid request.';
      else if (isGroup && !status) text = 'Could not confirm the send. Check delivery before sending again.';
      else if (err?.message) text = err.message;
      setResult({ type: 'error', text });
    } finally {
      sending.current = false;
      setIsSending(false);
    }
  };

  // Enter in a single-line input should not send a notification.
  const preventImplicitSend = (event) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault();
  };

  let searchStatus = isStaff ? 'Search by name, email, or role.' : 'Search by name or patient ID.';
  if (showResults) {
    if (loading) searchStatus = isStaff ? 'Loading staff…' : 'Searching patients…';
    else if (error) searchStatus = isStaff ? 'Could not load the staff list.' : 'Could not search for patients.';
    else if (available.length) searchStatus = `${available.length} ${available.length === 1 ? 'match' : 'matches'} available to add.`;
    else if (matches.length) searchStatus = 'All matching recipients are already selected.';
    else searchStatus = query ? 'No matches. Try a different search.' : 'No staff are available to select.';
  }

  const handleAudienceTab = (value) => {
    if (isSending || value === selectedAudience) return;
    changeAudience(value);
  };

  return (
    <div data-tutorial-page="notifications" data-tutorial-view="notifications" className="flex w-full flex-col gap-3">
      <ModuleHeader
        title="Notifications"
        description="Send targeted notifications to staff or patients"
        tabs={isAdmin && modes.length ? audienceTabs : []}
        activeKey={selectedAudience}
        onChange={handleAudienceTab}
        tabsTutorial={tutorialStep("audience", "Notification audience", "Choose staff or patients before selecting recipients.")}
        ariaLabel="Audience"
      />

      <form onSubmit={handleSend} className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
        <fieldset disabled={isSending} className={cardClass}>
          <legend className="sr-only">Notification details</legend>

          {/* Toolbar: recipient mode + search (or group pickers), same shape as the Record Requests filter row */}
          <div className="flex flex-col items-stretch gap-1.5 border-b border-neutral-200 px-3 py-2 sm:flex-row sm:items-center dark:border-neutral-700">
            {!isStaff && (
              <fieldset {...tutorialStep("patient-mode", "Patient recipients", "Choose individual patients or a patient group. For a group, check the campus and the recipient count.")} className="min-w-0 shrink-0">
                <legend className="sr-only">Send to</legend>
                <div className="flex h-7 w-fit items-center gap-0.5 rounded-md bg-neutral-100 p-0.5 dark:bg-neutral-700/50">
                  {modes.map(([value, label]) => (
                    <label key={value} className="cursor-pointer">
                      <input
                        type="radio"
                        name="notification-recipient-mode"
                        value={value}
                        checked={recipientMode === value}
                        onChange={() => changeRecipientMode(value)}
                        className="peer sr-only"
                      />
                      <span className="flex h-6 items-center whitespace-nowrap rounded px-2.5 text-xs font-medium text-secondary-500 transition-colors hover:text-secondary-700 peer-checked:bg-white peer-checked:text-secondary-800 peer-checked:shadow-sm peer-focus-visible:ring-1 peer-focus-visible:ring-primary-500 peer-disabled:cursor-not-allowed dark:text-neutral-400 dark:hover:text-neutral-300 dark:peer-checked:bg-neutral-600 dark:peer-checked:text-white">
                        {label}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            {isGroup ? (
              groupBranches && (
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <label htmlFor="notification-group" className={filterPillClass}>
                    <span className={filterLabelClass}>Group</span>
                    <select
                      id="notification-group"
                      value={groupProfile}
                      onChange={event => { setGroupProfile(event.target.value); setResult(null); }}
                      className={filterSelectClass}
                    >
                      <option value="">Choose a group</option>
                      {Object.entries(groupLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                  <label htmlFor="notification-campus" className={filterPillClass}>
                    <span className={filterLabelClass}>Campus</span>
                    <select
                      id="notification-campus"
                      value={groupBranch}
                      onChange={event => { setGroupCampus(event.target.value); setResult(null); }}
                      className={filterSelectClass}
                    >
                      {(groupBranches.length > 1 || !groupBranch) && <option value="">Choose a campus</option>}
                      {groupBranches.map(value => <option key={value} value={value}>{campusLabels[value]}</option>)}
                    </select>
                  </label>
                </div>
              )
            ) : (
              <>
                <label htmlFor="notification-search" className="sr-only">Find {isStaff ? 'staff' : 'patients'}</label>
                <div className="relative flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md border border-neutral-200 bg-neutral-50 px-2.5 text-secondary-400 focus-within:border-primary-500 focus-within:ring-1 focus-within:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-500">
                  <Search aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <input
                    ref={searchInput}
                    id="notification-search"
                    type="search"
                    autoComplete="off"
                    value={searchTerm}
                    onChange={(event) => updateSearch(event.target.value)}
                    onKeyDown={preventImplicitSend}
                    aria-describedby="notification-search-status"
                    placeholder={isStaff ? 'Search staff by name, email, or role…' : 'Search patients by name or ID…'}
                    className="h-full min-w-0 flex-1 border-0 bg-transparent py-0 text-xs text-secondary-800 outline-none placeholder:text-secondary-400 focus:ring-0 dark:text-white dark:placeholder:text-neutral-500"
                  />
                </div>
                {isStaff && !query && (
                  <button
                    type="button"
                    aria-expanded={browseStaff}
                    aria-controls="notification-search-results"
                    onClick={() => setBrowseStaff(!browseStaff)}
                    className={`inline-flex h-7 shrink-0 cursor-pointer items-center justify-center gap-1 ${controlClass} px-2.5 text-xs hover:bg-neutral-100 dark:hover:bg-neutral-600 ${focusClass}`}
                  >
                    {browseStaff ? 'Hide list' : 'Browse staff'}
                    <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 text-secondary-400 transition-transform dark:text-neutral-500 ${browseStaff ? 'rotate-180' : ''}`} />
                  </button>
                )}
              </>
            )}
          </div>

          <section aria-labelledby="notification-recipients" className="border-b border-neutral-200 px-3 py-2.5 dark:border-neutral-700">
            {/* Fixed row height so the card does not change size between Individuals and Patient group */}
            <div className="flex h-4 items-center justify-between gap-2">
              <h2 {...tutorialStep("recipients", "Select recipients", "Check the recipients selected for this notice before composing the message.")} id="notification-recipients" className={`${sectionLabelClass} leading-4`}>Recipients</h2>
              {!isGroup && <span className={`text-xs leading-4 tabular-nums ${mutedClass}`}>{recipientCount} selected</span>}
            </div>

            {isGroup ? (
              <div className="mt-1">
                <p role="status" className={`mb-0 text-xs leading-4 ${mutedClass}`}>
                  {!groupOptions && 'Loading patient groups…'}
                  {groupOptions?.error === 'forbidden' && 'Your role does not allow patient group notifications.'}
                  {groupOptions?.error === 'unavailable' && 'Could not load patient groups.'}
                  {groupBranches && 'Campus options follow your notification permission in Role Management.'}
                </p>
                {groupOptions?.error === 'unavailable' && (
                  <button type="button" onClick={reloadGroups} className={`mt-1 ${linkClass}`}>Try again</button>
                )}
              </div>
            ) : (
              <div id="notification-search-results" className="mt-1">
                <p id="notification-search-status" role="status" className={`mb-0 text-xs leading-4 ${mutedClass}`}>{searchStatus}</p>
                {showResults && error && (
                  <button type="button" onClick={() => { retry(); searchInput.current?.focus(); }} className={`mt-1 ${linkClass}`}>
                    Try again
                  </button>
                )}
                {showResults && !loading && !error && available.length > 0 && (
                  <ul aria-label="Matching recipients" className="mt-1.5 max-h-56 divide-y divide-neutral-100 overflow-y-auto rounded-md border border-neutral-200 dark:divide-neutral-700 dark:border-neutral-700">
                    {available.map((user) => {
                      const name = isStaff ? user.name : formatPatientName(user);
                      const details = isStaff ? [user.role, user.branch, user.email] : [user.identifier, getPatientYearLevelLabel(user), user.branch];
                      return (
                        <li key={user.id}>
                          <button
                            type="button"
                            onClick={() => addRecipient(user)}
                            aria-label={`Add ${name}`}
                            aria-describedby={`notification-recipient-${user.id}`}
                            className="flex w-full cursor-pointer items-center justify-between gap-3 px-2.5 py-1.5 text-left hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary-500 dark:hover:bg-neutral-700"
                          >
                            <span className="min-w-0 break-words">
                              <span className="block text-xs font-medium text-secondary-800 dark:text-white">{name}</span>
                              <span id={`notification-recipient-${user.id}`} className={`block text-[11px] ${mutedClass}`}>{details.filter(Boolean).join(' · ')}</span>
                            </span>
                            <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-primary-900 dark:text-primary-400">
                              <Plus aria-hidden="true" className="h-3.5 w-3.5" /> Add
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {!isGroup && recipientCount > 0 && (
              <ul aria-label="Selected recipients" className="mt-2 flex flex-wrap gap-1.5">
                {activeRecipients.map(({ id, label }) => (
                  <li key={id} className="inline-flex max-w-full items-center gap-0.5 rounded-md border border-primary-200 bg-primary-50 pl-2 pr-0.5 text-xs text-primary-950 dark:border-primary-500/30 dark:bg-primary-500/10 dark:text-primary-200">
                    <span className="min-w-0 break-words py-0.5">{label}</span>
                    <button type="button" onClick={() => removeRecipient(id)} aria-label={`Remove ${label}`} className={`grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded hover:bg-primary-100 dark:hover:bg-primary-500/20 ${focusClass}`}>
                      <X aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="notification-content" className="space-y-2.5 px-3 py-2.5">
            <h2 id="notification-content" className={sectionLabelClass}>Message</h2>
            <div>
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <label htmlFor="notification-title" className={fieldLabelClass}>Title</label>
                <CharacterCount id="notification-title-count" value={title} limit={MAX_TITLE_LENGTH} />
              </div>
              <input
                {...tutorialStep("compose", "Compose the notice", "Write a brief subject and message that explains the action recipients should take.")}
                id="notification-title"
                type="text"
                autoComplete="off"
                required
                maxLength={MAX_TITLE_LENGTH}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                onKeyDown={preventImplicitSend}
                aria-describedby="notification-title-count"
                placeholder="Enter a short title"
                className={fieldClass}
              />
            </div>

            <div>
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <label htmlFor="notification-message" className={fieldLabelClass}>Message</label>
                <CharacterCount id="notification-message-count" value={message} limit={MAX_MESSAGE_LENGTH} />
              </div>
              <textarea
                id="notification-message"
                required
                maxLength={MAX_MESSAGE_LENGTH}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                aria-describedby="notification-message-count"
                placeholder="Write your notification"
                rows={6}
                className={`${fieldClass} block resize-y`}
              />
            </div>
          </section>
        </fieldset>

        <div className="min-w-0 space-y-3 lg:sticky lg:top-3">
          <section aria-labelledby="notification-preview" className={cardClass}>
            <div className="border-b border-neutral-200 px-3 py-2 dark:border-neutral-700">
              <h2 {...tutorialStep("preview", "Preview and send", "Review the recipients and message here before sending.")} id="notification-preview" className={sectionLabelClass}>Preview</h2>
            </div>
            <div className="p-3">
              <div className="flex min-h-20 items-start gap-2.5 rounded-md border border-neutral-200 bg-neutral-50 p-2.5 dark:border-neutral-700 dark:bg-neutral-900/40">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary-100 text-primary-950 dark:bg-primary-500/15 dark:text-primary-300">
                  <Bell aria-hidden="true" className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <p className={`mb-0 text-sm font-semibold ${title.trim() ? 'text-secondary-800 dark:text-white' : mutedClass}`}>{title.trim() || 'Your notification title'}</p>
                  <p className={`mb-0 mt-0.5 whitespace-pre-wrap text-xs leading-relaxed ${mutedClass}`}>{message.trim() || 'Your message appears here as you type.'}</p>
                </div>
              </div>
            </div>
            <div className="border-t border-neutral-200 px-3 py-2.5 dark:border-neutral-700">
              <dl className="mb-0 flex flex-wrap items-center justify-between gap-2 text-xs">
                <dt className={mutedClass}>{isGroup && group ? `${groupLabels[group.profile]} · ${campusLabels[group.branch]}` : audience}</dt>
                <dd className="mb-0 font-semibold tabular-nums text-secondary-800 dark:text-white">
                  <span role="status">
                    {isGroup
                      ? group && `${recipientCount.toLocaleString()} eligible ${recipientCount === 1 ? 'recipient' : 'recipients'}`
                      : `${recipientCount} ${recipientCount === 1 ? 'recipient' : 'recipients'} selected`}
                  </span>
                </dd>
              </dl>
              <button
                type="submit"
                disabled={!canSend}
                className="mt-2.5 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md bg-primary-500 px-3 py-2 text-sm font-semibold text-neutral-950 transition-colors hover:bg-primary-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:cursor-not-allowed disabled:bg-neutral-100 disabled:text-secondary-400 dark:focus-visible:ring-offset-neutral-800 dark:disabled:bg-neutral-700 dark:disabled:text-neutral-400"
              >
                {isSending
                  ? <><LoaderCircle aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" /> Sending…</>
                  : <><Send aria-hidden="true" className="h-4 w-4" /> {isGroup && recipientCount > 0 ? `Send to ${recipientCount.toLocaleString()}` : 'Send notification'}</>}
              </button>
              {!canSend && !isSending && (!isGroup || groupBranches) && (
                <p className={`mb-0 mt-1.5 text-center text-xs ${mutedClass}`}>
                  {isGroup && recipientCount === 0
                    ? group ? 'This group has no eligible recipients.' : 'Choose a group and campus.'
                    : recipientCount === 0 ? 'Select at least one recipient.' : 'Enter a title and message to send.'}
                </p>
              )}
            </div>
          </section>
          <SendResult result={result} />
        </div>
      </form>
    </div>
  );
}
