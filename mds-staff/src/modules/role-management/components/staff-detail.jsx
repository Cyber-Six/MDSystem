import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useState, useEffect } from 'react';
import { updateStaffAccount, fetchTemplates, deleteMedicalStaff, sendGraphQL } from '../staff-service';
import ActivityLog from './activity-log';
import { useBanner } from '../../../context/use-banner';
import { usePermissions } from '../../../context/permissions-context';
import ConfirmationModal from '../../../components/modals/ConfirmationModal.jsx';
import { formatBranchLabel } from '../../../utils/branch-utils';

const STAFF_SESSIONS_QUERY = `query StaffSessions($id: ID!) {
  listStaffSessions(userId: $id) {
    sessions { deviceId status presence createdAt updatedAt expiresAt isCurrent }
  }
}`;

const formatSessionTime = value => value ? new Date(value).toLocaleString() : '—';

function StaffSessions({ staffId, canEndSessions }) {
  const [expanded, setExpanded] = useState(true);
  const [sessions, setSessions] = useState(null);
  const [error, setError] = useState('');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [ending, setEnding] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!expanded) return;
    let mounted = true;
    async function load() {
      try {
        const data = await sendGraphQL(STAFF_SESSIONS_QUERY, { id: staffId });
        if (!mounted) return;
        setSessions(data.listStaffSessions.sessions);
        setError('');
      } catch (error) {
        if (mounted) setError(error.message || 'Could not load staff sessions.');
      }
    }
    load();
    const timer = window.setInterval(load, 30000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [expanded, staffId, revision]);

  async function endSessions() {
    setEnding(true);
    setError('');
    try {
      const data = await sendGraphQL(
        'mutation ($id: ID!) { rotateStaffAnchor(userId: $id) { ok message } }',
        { id: staffId },
      );
      if (!data.rotateStaffAnchor?.ok) throw new Error(data.rotateStaffAnchor?.message || 'Could not end sessions.');
      setConfirmEnd(false);
      setRevision(value => value + 1);
    } catch (error) {
      setError(error.message);
      setConfirmEnd(false);
    } finally {
      setEnding(false);
    }
  }

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-700 dark:bg-neutral-800/50">
        <div><h4 className="text-sm font-semibold">Staff sessions</h4><p className="mt-1 text-xs text-secondary-500 dark:text-neutral-400">Signed-in devices and recent portal activity.</p></div>
        {canEndSessions && sessions?.some(session => session.status === 'Signed in') && <button type="button" onClick={() => setConfirmEnd(true)} disabled={ending} className="min-h-10 rounded-md border border-error-300 px-3 text-xs font-semibold text-error-700 disabled:opacity-60 dark:border-error-800 dark:text-error-300">{ending ? 'Ending…' : 'End all sessions'}</button>}
      </header>
      {sessions && <p className="text-xs text-secondary-500 dark:text-neutral-400">{sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}</p>}
      <div className="space-y-3 text-sm">
        {error && <p role="alert" className="text-error-600 dark:text-error-400">{error}</p>}
        {!sessions && !error && <p role="status">Loading sessions…</p>}
        {sessions?.length === 0 && <p>No staff sessions found.</p>}
        <ul className="grid gap-3 sm:grid-cols-2">
          {sessions?.map(session => (
            <li key={session.deviceId} className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><h5 className="text-sm font-semibold">Device {session.deviceId.slice(-8)}</h5>{session.isCurrent && <span className="text-xs text-primary-600 dark:text-primary-300">This device</span>}</div>
                <span className={session.status === 'Signed in' ? 'rounded-full bg-success-50 px-2 py-1 text-xs font-medium text-success-700 dark:bg-success-900/30 dark:text-success-300' : 'rounded-full bg-neutral-100 px-2 py-1 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300'}>{session.status} · {session.presence}</span>
              </div>
              <dl className="mt-3 grid gap-2 border-t border-neutral-100 pt-3 text-xs dark:border-neutral-800">
                <div><dt className="text-secondary-500 dark:text-neutral-400">Signed in</dt><dd>{formatSessionTime(session.createdAt)}</dd></div>
                <div><dt className="text-secondary-500 dark:text-neutral-400">Last activity</dt><dd>{formatSessionTime(session.updatedAt)}</dd></div>
                <div><dt className="text-secondary-500 dark:text-neutral-400">Expires</dt><dd>{formatSessionTime(session.expiresAt)}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
        {canEndSessions && sessions?.some(session => session.status === 'Signed in') && (
          <button type="button" onClick={() => setConfirmEnd(true)} disabled={ending}
            className="rounded bg-error-600 px-2 py-1.5 font-semibold text-white">End all staff sessions</button>
        )}
      </div>
      <ConfirmationModal isOpen={confirmEnd} onClose={() => setConfirmEnd(false)} onConfirm={endSessions}
        isLoading={ending} title="End staff sessions" message="This signs the staff member out of the staff portal on every device."
        confirmText="End sessions" cancelText="Cancel" variant="danger" />
    </section>
  );
}

/**
 * Staff Detail Component
 * Centered modal with Info, Sessions, and Audit Trail tabs
 * Role dropdown populated from backend Role Templates.
 * Permissions are template-only — no per-staff overrides.
 */
const StaffDetail = ({ staff, onClose, onSave, onDelete }) => {
  const { showBanner } = useBanner();
  const { isAdmin: isCurrentUserAdmin } = usePermissions();
  const isPending = staff.status === 'Pending';

  const [activeTab, setActiveTab] = useState('info');
  const [templates, setTemplates] = useState([]);
  const [role, setRole] = useState(staff.role || '');
  const [originalRole] = useState(staff.role || '');
  const [branch, setBranch] = useState(staff.branch || 'Both');
  const [originalBranch] = useState(staff.branch || 'Both');
  const [status, setStatus] = useState(isPending ? 'Active' : staff.status);
  const [hasChanges, setHasChanges] = useState(isPending);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [showAccountUpdateConfirm, setShowAccountUpdateConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);
  const [staffTitle, setStaffTitle] = useState(null);
  const [titleDraft, setTitleDraft] = useState(null);
  const [titleMessage, setTitleMessage] = useState('');
  const [titleSaving, setTitleSaving] = useState(false);

  // Load templates from backend
  useEffect(() => {
    fetchTemplates().then(setTemplates).catch(() => setTemplates([]));
  }, []);

  const currentTemplate = templates.find(t => t.label === role);
  const isTargetAdmin = staff.permissions?.is_admin === true;

  useEffect(() => {
    if (!isCurrentUserAdmin || isPending) return;
    let active = true;
    sendGraphQL('query ($id: ID!) { getMedicalPersonnel(userId: $id) { title } }', { id: staff.id })
      .then(data => { if (active) setStaffTitle(data.getMedicalPersonnel?.title ?? ''); })
      .catch(() => { if (active) setTitleMessage('Could not load the staff title.'); });
    return () => { active = false; };
  }, [staff.id, isCurrentUserAdmin, isPending]);

  async function saveTitle() {
    setTitleSaving(true);
    setTitleMessage('');
    try {
      const title = titleDraft.trim();
      const data = await sendGraphQL(
        'mutation ($id: ID!, $input: UpdateMedicalPersonnelInput!) { updateMedicalPersonnel(userId: $id, input: $input) { ok message } }',
        { id: staff.id, input: { title } },
      );
      if (!data.updateMedicalPersonnel?.ok) throw new Error(data.updateMedicalPersonnel?.message || 'Could not save title.');
      setStaffTitle(title);
      setTitleDraft(null);
      setTitleMessage('Staff title saved.');
    } catch (error) {
      setTitleMessage(error.message);
    } finally {
      setTitleSaving(false);
    }
  }

  const handleRoleChange = (newRole) => {
    setRole(newRole);
    setHasChanges(true);
  };

  const handleDeleteStaff = async () => {
    if (!isCurrentUserAdmin) return;
    if (isTargetAdmin) {
      setDeleteError('Admin staff record cannot be deleted directly. Use Admin Transfer first.');
      return;
    }

    setDeleteError(null);
    setIsDeleting(true);

    try {
      const result = await deleteMedicalStaff(staff.id);
      if (!result?.ok) {
        throw new Error(result?.message || 'Failed to delete medical staff record.');
      }

      showBanner({
        type: 'success',
        message: result.message || 'Medical staff record deleted successfully.',
        duration: 5000,
      });

      if (typeof onDelete === 'function') {
        onDelete(String(staff.id));
      } else {
        onClose();
      }
    } catch (err) {
      setDeleteError(err.message || 'Failed to delete medical staff record.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSave = async (confirmedAccountUpdate = false) => {
    setSaveError(null);
    try {
      const roleChanged = role !== originalRole;
      const branchChanged = branch !== originalBranch;

      if (!confirmedAccountUpdate) {
        setShowAccountUpdateConfirm(true);
        return;
      }

      setIsSaving(true);

      const result = await updateStaffAccount(
        staff.id,
        status,
        roleChanged ? role : undefined,
        roleChanged && currentTemplate ? currentTemplate.id : undefined,
        branchChanged ? branch : undefined,
      );
      const updatedStaff = result.staff
        ? result.staff
        : { ...staff, role, status, branch };

      showBanner({
        type: 'success',
        message: 'Staff account updated and staff notified.',
        duration: 5000,
      });

      onSave(updatedStaff);
      setHasChanges(false);
    } catch (err) {
      setSaveError(err.message || 'Failed to save changes. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const [auditView, setAuditView] = useState('login');

  const tabs = [
    { id: 'info', label: 'Info' },
    ...(!isPending && isCurrentUserAdmin ? [{ id: 'sessions', label: 'Sessions' }] : []),
    { id: 'activity', label: 'Audit Trail' },
  ];

  return (
    <div data-tutorial-view="management-staff-detail" data-tutorial-dialog="" className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />

      {/* Modal */}
      <div className={`relative w-full ${activeTab === 'activity' || activeTab === 'sessions' ? 'max-w-6xl' : 'max-w-lg'} bg-white dark:bg-neutral-900 rounded-xl shadow-2xl flex flex-col max-h-[90vh] animate-fade-in`}>
        {/* Header */}
        <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-700 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#F1C526] flex items-center justify-center text-[10px] font-bold text-white flex-shrink-0">
              {staff.name.split(' ').map((n) => n[0]).join('').substring(0, 2)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 {...tutorialStep("overview", "Staff account", "Verify the staff identity and current account status before assigning a role or changing access.")} className="text-sm font-semibold text-secondary-900 dark:text-white truncate" style={{ lineHeight: 1.2, margin: 0 }}>{staff.name}</h3>
                {isPending ? (
                  <span className="text-[9px] px-1.5 py-0.5 bg-warning-100 dark:bg-warning-900/30 text-warning-600 dark:text-warning-400 rounded font-medium flex-shrink-0">
                    Pending
                  </span>
                ) : isTargetAdmin && (
                  <span className="text-[9px] px-1.5 py-0.5 bg-error-100 dark:bg-error-900/30 text-error-600 dark:text-error-400 rounded font-medium flex-shrink-0">
                    Admin
                  </span>
                )}
              </div>
              <p className="text-xs text-secondary-500 dark:text-neutral-400 truncate" style={{ lineHeight: 1.2, margin: 0 }}>
                {isPending ? 'No role assigned yet' : (role || 'No role')} · {staff.email}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close staff details"
            className="p-1 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors flex-shrink-0"
          >
            <svg className="w-4 h-4 text-secondary-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-0.5 px-4 pt-1 border-b border-neutral-200 dark:border-neutral-700 flex-shrink-0">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              id={`staff-detail-tab-${tab.id}`}
              aria-controls={`staff-detail-panel-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium transition-colors border-b-2 ${
                activeTab === tab.id
                  ? 'staff-subtab-active'
                  : 'border-transparent text-secondary-500 dark:text-neutral-400 hover:text-secondary-700 dark:hover:text-neutral-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto px-4 py-2.5">
          {/* ── Info Tab ── */}
          {activeTab === 'info' && (
            <div className="space-y-2.5">
              {/* Account Details */}
              <div className="border border-neutral-200 dark:border-neutral-700 rounded-lg overflow-hidden">
                <div className="bg-neutral-50 dark:bg-neutral-800/50 px-3 py-1.5 border-b border-neutral-200 dark:border-neutral-700">
                  <h4 className="text-xs font-semibold text-secondary-800 dark:text-white uppercase tracking-wide">Account Details</h4>
                </div>
                <div className="p-3 grid grid-cols-2 gap-2.5">
                  <div>
                    <p className="text-[10px] font-medium text-secondary-500 dark:text-neutral-400 uppercase tracking-wider mb-0.5">Full Name</p>
                    <p className="text-xs font-medium text-secondary-900 dark:text-white">{staff.name}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-medium text-secondary-500 dark:text-neutral-400 uppercase tracking-wider mb-0.5">Email</p>
                    <p className="text-xs font-medium text-secondary-900 dark:text-white break-all">{staff.email}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-medium text-secondary-500 dark:text-neutral-400 uppercase tracking-wider mb-0.5">Staff ID</p>
                    <p className="text-xs font-medium text-secondary-900 dark:text-white">{staff.id}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-medium text-secondary-500 dark:text-neutral-400 uppercase tracking-wider mb-0.5">Branch</p>
                    {isTargetAdmin ? (
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-medium text-secondary-900 dark:text-white">{formatBranchLabel(branch)}</p>
                        <span className="text-[8px] px-1 py-0.5 bg-warning-100 dark:bg-warning-900/30 text-warning-600 dark:text-warning-400 rounded font-medium leading-none">Locked</span>
                      </div>
                    ) : (
                      <select
                        value={branch}
                        onChange={(e) => { setBranch(e.target.value); setHasChanges(true); }}
                        className="w-full mt-0.5 px-2 py-1 text-xs bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-600 rounded-lg text-secondary-800 dark:text-white focus:ring-2 focus:ring-primary-500 focus:border-primary-500 outline-none"
                      >
                        <option value="Manila">Manila</option>
                        <option value="QuezonCity">Quezon City</option>
                        <option value="Both">MLA & QC</option>
                      </select>
                    )}
                  </div>
                  <div>
                    <p className="text-[10px] font-medium text-secondary-500 dark:text-neutral-400 uppercase tracking-wider mb-0.5">Last Login</p>
                    <p className="text-xs font-medium text-secondary-900 dark:text-white">{staff.lastLogin || 'Never'}</p>
                  </div>
                  {isCurrentUserAdmin && !isPending && (
                    <div className="col-span-full border-t border-neutral-200 pt-2.5 dark:border-neutral-700">
                      <label htmlFor={titleDraft !== null ? 'staff-title' : undefined} className="block text-[10px] font-medium uppercase tracking-wider text-secondary-500 dark:text-neutral-400">Staff title</label>
                      {titleDraft !== null ? (
                        <form onSubmit={event => { event.preventDefault(); saveTitle(); }} className="mt-1 flex flex-wrap gap-2">
                          <input id="staff-title" autoFocus value={titleDraft} disabled={titleSaving}
                            onChange={event => setTitleDraft(event.target.value)}
                            className="min-w-32 flex-1 rounded-md border border-neutral-300 px-2 py-1.5 text-xs dark:border-neutral-600 dark:bg-neutral-800" />
                          <button type="submit" disabled={titleSaving} className="rounded-md bg-primary-600 px-2.5 py-1.5 text-xs font-semibold text-white">{titleSaving ? 'Saving…' : 'Save title'}</button>
                          <button type="button" disabled={titleSaving} onClick={() => { setTitleDraft(null); setTitleMessage(''); }} className="rounded-md px-2 py-1.5 text-xs hover:bg-neutral-100 dark:hover:bg-neutral-800">Cancel</button>
                        </form>
                      ) : staffTitle !== null ? (
                        <button type="button" onClick={() => { setTitleDraft(staffTitle); setTitleMessage(''); }}
                          className="mt-0.5 inline-flex max-w-full items-center gap-2 rounded px-1 py-1 text-left text-xs hover:bg-neutral-100 dark:hover:bg-neutral-800">
                          <span className="break-all font-medium">{staffTitle || 'No title set'}</span>
                          <span className="shrink-0 font-semibold text-primary-700 dark:text-primary-400">Edit</span>
                        </button>
                      ) : !titleMessage ? <p className="text-xs text-secondary-500">Loading title…</p> : null}
                      {titleMessage && <p role="status" className="mt-1 text-xs">{titleMessage}</p>}
                    </div>
                  )}
                </div>
              </div>

              {/* Role Assignment */}
              <div className="border border-neutral-200 dark:border-neutral-700 rounded-lg overflow-hidden">
                <div className="bg-neutral-50 dark:bg-neutral-800/50 px-3 py-1.5 border-b border-neutral-200 dark:border-neutral-700">
                  <h4 {...tutorialStep("role", "Role assignment", "Choose the role that reflects the staff member’s responsibilities and review its permissions.")} className="text-xs font-semibold text-secondary-800 dark:text-white uppercase tracking-wide">Role Assignment</h4>
                </div>
                <div className="p-3">
                  <label className="text-[10px] font-medium text-secondary-500 dark:text-neutral-400 uppercase tracking-wider mb-1 block">Assigned Role</label>
                  <select
                    value={role}
                    onChange={(e) => handleRoleChange(e.target.value)}
                    disabled={isTargetAdmin}
                    className={`w-full px-2.5 py-1.5 text-xs bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-600 rounded-lg text-secondary-800 dark:text-white focus:ring-2 focus:ring-primary-500 focus:border-primary-500 outline-none ${isTargetAdmin ? 'opacity-60 cursor-not-allowed' : ''}`}
                  >
                    <option value="">Select a role…</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.label}>{t.label}</option>
                    ))}
                  </select>
                  {isTargetAdmin ? (
                    <p className="text-xs text-warning-600 dark:text-warning-400 mt-1">
                      Admin role cannot be changed directly. Use Admin Transfer instead.
                    </p>
                  ) : currentTemplate ? (
                    <p className="text-xs text-secondary-400 dark:text-neutral-500 mt-1">
                      Template with {currentTemplate.permissionCount} permissions
                    </p>
                  ) : templates.length === 0 ? (
                    <p className="text-[9px] text-warning-600 dark:text-warning-400 mt-1">
                      No role templates found. Create templates in the Role Templates tab first.
                    </p>
                  ) : null}
                </div>
              </div>

              {/* Account Status */}
              <div className="border border-neutral-200 dark:border-neutral-700 rounded-lg overflow-hidden">
                <div className="bg-neutral-50 dark:bg-neutral-800/50 px-3 py-1.5 border-b border-neutral-200 dark:border-neutral-700">
                  <h4 {...tutorialStep("activation", "Account activation", "Pending staff need a role before you can activate portal access. Review the account settings before saving.")} className="text-xs font-semibold text-secondary-800 dark:text-white uppercase tracking-wide">Account Status</h4>
                </div>
                <div className="p-3">
                  {isPending ? (
                    <p className="text-xs text-secondary-500 dark:text-neutral-400">
                      This account is <span className="font-semibold text-warning-600 dark:text-warning-400">pending</span>. Assign a role and save to grant staff portal access.
                    </p>
                  ) : isTargetAdmin ? (
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-success-500 flex-shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-secondary-800 dark:text-white" style={{ lineHeight: 1.2, margin: 0 }}>Admin Account — Always Active</p>
                        <p className="text-xs text-secondary-400 dark:text-neutral-500 mt-0.5" style={{ lineHeight: 1.2, margin: 0 }}>Admin account cannot be deactivated. Use Admin Transfer to change admin control.</p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-medium text-secondary-800 dark:text-white">Suspend staff access</p>
                        <p className="text-xs text-secondary-400 dark:text-neutral-500">
                          {status === 'Suspended' ? 'Suspended' : 'Active'} · Save changes to apply.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-label="Suspend staff access"
                        aria-checked={status === 'Suspended'}
                        disabled={!isCurrentUserAdmin || isSaving}
                        onClick={() => { setStatus(status === 'Active' ? 'Suspended' : 'Active'); setHasChanges(true); }}
                        className={`relative w-10 h-5 rounded-full transition-colors ${
                          status === 'Suspended' ? 'bg-error-600' : 'bg-neutral-300 dark:bg-neutral-600'
                        }`}
                      >
                        <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all duration-200 ${
                          status === 'Suspended' ? 'left-5' : 'left-0.5'
                        }`} />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {isCurrentUserAdmin && (
                <div className="border border-error-200 dark:border-error-800 rounded-lg overflow-hidden">
                  <div className="bg-error-50 dark:bg-error-900/20 px-3 py-2 border-b border-error-200 dark:border-error-800">
                    <h4 className="text-xs font-semibold text-error-700 dark:text-error-300 uppercase tracking-wide">Danger Zone</h4>
                  </div>
                  <div className="p-3 space-y-2">
                    {isTargetAdmin ? (
                      <p className="text-xs text-warning-600 dark:text-warning-400">
                        Admin staff record cannot be deleted directly. Use Admin Transfer to move admin privileges first.
                      </p>
                    ) : (
                      <>
                        <p className="text-xs text-secondary-600 dark:text-neutral-400">
                          Delete this staff record from MedicalPersonnel. This action removes role-management access for the selected account.
                        </p>
                        {deleteError && (
                          <p className="text-xs text-error-600 dark:text-error-400">{deleteError}</p>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowDeleteConfirm(true)}
                          disabled={isDeleting}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg bg-error-600 hover:bg-error-700 text-white transition-colors disabled:opacity-60"
                        >
                          Delete Staff Record
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'sessions' && isCurrentUserAdmin && !isPending && (
            <div id="staff-detail-panel-sessions" role="tabpanel" aria-labelledby="staff-detail-tab-sessions" className="py-2">
              <StaffSessions key={staff.id} staffId={staff.id} canEndSessions={!isTargetAdmin} />
            </div>
          )}

          {/* ── Activity Log Tab ── */}
          {activeTab === 'activity' && (
            <div className="space-y-3">
              <div className="flex gap-2" role="group" aria-label="Audit trail views">
                <button type="button" aria-pressed={auditView === 'login'} onClick={() => setAuditView('login')} className={auditView === 'login' ? 'rounded-md bg-primary-500 px-3 py-1.5 text-xs font-semibold text-neutral-900' : 'rounded-md border border-neutral-300 dark:border-neutral-600 px-3 py-1.5 text-xs dark:text-white'}>Login History</button>
                <button type="button" aria-pressed={auditView === 'activity'} onClick={() => setAuditView('activity')} className={auditView === 'activity' ? 'rounded-md bg-primary-500 px-3 py-1.5 text-xs font-semibold text-neutral-900' : 'rounded-md border border-neutral-300 dark:border-neutral-600 px-3 py-1.5 text-xs dark:text-white'}>Activity Log</button>
              </div>
              <ActivityLog key={auditView} staffId={staff.id} view={auditView} />
            </div>
          )}
        </div>

        {/* Footer — Save / Cancel */}
        {(hasChanges || saveError) && (
          <div className="px-4 py-2 border-t border-neutral-200 dark:border-neutral-700 flex items-center justify-between gap-2 flex-shrink-0 bg-neutral-50 dark:bg-neutral-800/50 rounded-b-xl">
            <div className="flex-1 min-w-0">
              {saveError && (
                <p className="text-xs text-error-600 dark:text-error-400 truncate">{saveError}</p>
              )}
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              {!isPending && (
                <button
                  disabled={isSaving}
                  onClick={() => { setRole(staff.role); setStatus(staff.status); setBranch(staff.branch || 'Both'); setHasChanges(false); setSaveError(null); }}
                  className="px-3 py-1.5 text-xs font-medium text-secondary-600 dark:text-neutral-400 hover:text-secondary-800 dark:hover:text-white transition-colors disabled:opacity-50"
                >
                  Discard
                </button>
              )}
              <button
                onClick={handleSave}
                disabled={isSaving}
                className="px-4 py-1.5 text-xs font-medium bg-primary-500 text-white rounded-lg hover:bg-primary-600 transition-colors disabled:opacity-60 flex items-center gap-1.5"
              >
                {isSaving && <span className="w-3 h-3 border border-white border-t-transparent rounded-full animate-spin" />}
                {isPending ? 'Activate Staff Account' : 'Save Changes'}
              </button>
            </div>
          </div>
        )}
      </div>

      <ConfirmationModal
        isOpen={showAccountUpdateConfirm}
        onClose={() => setShowAccountUpdateConfirm(false)}
        onConfirm={async () => {
          setShowAccountUpdateConfirm(false);
          await handleSave(true);
        }}
        title="Confirm Account Update"
        message="Updating this account will notify the staff and reload their page."
        description="Proceed with account update?"
        confirmText="Update Account"
        cancelText="Cancel"
        variant="primary"
      />

      <ConfirmationModal
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={async () => {
          setShowDeleteConfirm(false);
          await handleDeleteStaff();
        }}
        isLoading={isDeleting}
        title="Confirm Staff Deletion"
        message="Delete this medical staff record?"
        description="This deletes the record from MedicalPersonnel and removes role-management staff access."
        confirmText="Delete Staff"
        cancelText="Cancel"
        variant="danger"
      />
    </div>
  );
};

export default StaffDetail;
