import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useState, useEffect, useCallback } from 'react';
import { DEFAULT_ROLE_TEMPLATES, MAJOR_PERMISSION_SWITCHES, ROLE_COLORS, allModules, clonePermissions, normalizePermissions } from '../role-permissions';
import ConfirmationModal from '../../../components/modals/ConfirmationModal.jsx';
import { fetchTemplates, createTemplate, updateTemplate, deleteTemplate } from '../staff-service';
import PermissionMatrix from './permission-matrix';

/**
 * Role Templates Component
 * Left panel: list of role presets with add/delete.
 * Right panel: view/edit permissions for selected role.
 */
const RoleTemplates = () => {
  const [roles, setRoles] = useState(DEFAULT_ROLE_TEMPLATES);
  const [selectedRoleId, setSelectedRoleId] = useState(roles[0]?.id || null);
  const [workingPermissions, setWorkingPermissions] = useState(() => normalizePermissions(clonePermissions(roles[0]?.permissions || {})));
  const [hasChanges, setHasChanges] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [addError, setAddError] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmProtectedSave, setConfirmProtectedSave] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState(null); // { type: 'success'|'error', message }
  const [editingName, setEditingName] = useState(false);
  const [workingName, setWorkingName] = useState('');

  // Load templates from API on mount
  const loadTemplates = useCallback(async () => {
    setIsLoading(true);
    try {
      const apiTemplates = await fetchTemplates();
      // Merge: keep default locked templates + add API templates
      const merged = [...DEFAULT_ROLE_TEMPLATES.filter(t => t.locked)];
      for (const t of apiTemplates) {
        // Skip if it matches a locked default
        if (merged.some(m => m.id === t.id || (m.locked && m.name === t.label))) continue;
        const defaultMatch = DEFAULT_ROLE_TEMPLATES.find(d => d.label === t.label || d.id === t.id);
        merged.push({
          id: t.id,
          name: t.label,
          description: defaultMatch?.description || 'Custom role — configure permissions below',
          color: defaultMatch?.color || ROLE_COLORS[merged.length % ROLE_COLORS.length],
          locked: false,
          permissions: normalizePermissions(t.permissions || {}),
          permissionBranches: t.permissionBranches || {},
          _backendId: t.id,
        });
      }
      setRoles(merged);
      const sel = merged[0];
      setSelectedRoleId(sel?.id || null);
      setWorkingPermissions(normalizePermissions(clonePermissions(sel?.permissions || {})));
    } catch {
      // Fallback to defaults on error
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  const selectedRole = roles.find((r) => r.id === selectedRoleId);
  const newProtectedGrants = MAJOR_PERMISSION_SWITCHES.filter(
    ({ key }) => workingPermissions[key] && !selectedRole?.permissions[key],
  );

  const colorMap = {
    error: 'bg-error-100 dark:bg-error-900/30 text-error-700 dark:text-error-400 border-error-200 dark:border-error-800',
    accent: 'bg-accent-100 dark:bg-accent-900/30 text-accent-700 dark:text-accent-400 border-accent-200 dark:border-accent-800',
    primary: 'bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400 border-primary-200 dark:border-primary-800',
    success: 'bg-success-100 dark:bg-success-900/30 text-success-700 dark:text-success-400 border-success-200 dark:border-success-800',
    purple: 'bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400 border-purple-200 dark:border-purple-800',
    warning: 'bg-warning-100 dark:bg-warning-900/30 text-warning-700 dark:text-warning-400 border-warning-200 dark:border-warning-800',
  };

  const dotColor = (c) =>
    c === 'error' ? 'bg-error-500'
    : c === 'accent' ? 'bg-accent-500'
    : c === 'primary' ? 'bg-primary-500'
    : c === 'success' ? 'bg-success-500'
    : c === 'purple' ? 'bg-purple-500'
    : 'bg-warning-500';

  const handleSelectRole = (roleId) => {
    if (hasChanges) {
      if (!window.confirm('You have unsaved changes. Discard?')) return;
    }
    const role = roles.find((r) => r.id === roleId);
    setSelectedRoleId(roleId);
    setWorkingPermissions(normalizePermissions(clonePermissions(role?.permissions || {})));
    setHasChanges(false);
    setConfirmDeleteId(null);
    setEditingName(false);
    setWorkingName('');
  };

  const handlePermissionChange = (updated) => {
    setWorkingPermissions(normalizePermissions(updated));
    setHasChanges(true);
  };

  const handleSave = async (confirmed = false) => {
    const role = roles.find((r) => r.id === selectedRoleId);
    if (!role || role.locked || isSaving) return;
    if (!confirmed && newProtectedGrants.length) {
      setConfirmProtectedSave(true);
      return;
    }
    setIsSaving(true);
    setSaveFeedback(null);
    try {
      const normalizedWorkingPermissions = normalizePermissions(clonePermissions(workingPermissions));
      const nameChanged = workingName && workingName !== role.name;
      let permissionBranches = role.permissionBranches;
      if (role._backendId) {
        const result = await updateTemplate(
          role._backendId,
          nameChanged ? workingName : undefined,
          normalizedWorkingPermissions,
          role.permissionBranches,
        );
        if (result.message) {
          setSaveFeedback({ type: 'success', message: result.message });
        }
        permissionBranches = result.template.permissionBranches;
      } else {
        const effectiveName = nameChanged ? workingName : role.name;
        const result = await createTemplate(effectiveName, normalizedWorkingPermissions);
        if (result) {
          setRoles((prev) =>
            prev.map((r) => r.id === selectedRoleId ? { ...r, _backendId: result.id, name: effectiveName, permissions: normalizePermissions(clonePermissions(normalizedWorkingPermissions)) } : r)
          );
        }
        setSaveFeedback({ type: 'success', message: 'Template created successfully.' });
      }
      setRoles((prev) =>
        prev.map((r) =>
          r.id === selectedRoleId
            ? { ...r, name: nameChanged ? workingName : r.name, permissions: normalizePermissions(clonePermissions(normalizedWorkingPermissions)), permissionBranches }
            : r
        )
      );
      setHasChanges(false);
      setEditingName(false);
      setWorkingName('');
      // Auto-dismiss feedback after 5 seconds
      setTimeout(() => setSaveFeedback(null), 5000);
    } catch (err) {
      console.error('Failed to save template:', err.message);
      setSaveFeedback({ type: 'error', message: err.message || 'Failed to save template.' });
      setTimeout(() => setSaveFeedback(null), 5000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    setWorkingPermissions(normalizePermissions(clonePermissions(selectedRole.permissions)));
    setHasChanges(false);
    setEditingName(false);
    setWorkingName('');
  };

  // ── Add Role ──
  const handleAddRole = async (event) => {
    event.preventDefault();
    const name = newRoleName.trim();
    if (!name || isSaving) return;
    if (roles.some(role => role.name === name)) {
      setAddError('A role with this name already exists.');
      return;
    }
    const usedColors = roles.map((r) => r.color);
    const color = ROLE_COLORS.find((c) => !usedColors.includes(c)) || ROLE_COLORS[roles.length % ROLE_COLORS.length];
    const perms = normalizePermissions(allModules(false));
    setAddError(null);
    setIsSaving(true);
    try {
      const created = await createTemplate(name, perms);
      const newRole = {
        id: created.id,
        name: created.label,
        description: 'Custom role — configure permissions below',
        color,
        locked: false,
        permissions: normalizePermissions(created.permissions),
        _backendId: created.id,
      };
      setRoles((prev) => [...prev, newRole]);
      setSelectedRoleId(newRole.id);
      setWorkingPermissions(normalizePermissions(clonePermissions(newRole.permissions)));
      setShowAddForm(false);
      setNewRoleName('');
      setHasChanges(false);
      setEditingName(false);
      setWorkingName('');
    } catch (err) {
      setAddError(err.message || 'Failed to create role.');
    } finally {
      setIsSaving(false);
    }
  };

  // ── Delete Role ──
  const handleDeleteRole = async (roleId) => {
    const role = roles.find((r) => r.id === roleId);
    if (!role || role.locked) return;
    setIsSaving(true);
    try {
      if (role._backendId) {
        await deleteTemplate(role._backendId);
      }
      const updated = roles.filter((r) => r.id !== roleId);
      setRoles(updated);
      if (selectedRoleId === roleId) {
        const fallback = updated[0];
        setSelectedRoleId(fallback?.id || null);
        setWorkingPermissions(normalizePermissions(clonePermissions(fallback?.permissions || {})));
        setHasChanges(false);
      }
    } catch (err) {
      console.error('Failed to delete template:', err.message);
    } finally {
      setIsSaving(false);
      setConfirmDeleteId(null);
    }
  };

  return (
    <div className="flex flex-col gap-4 h-full md:flex-row">
      {/* Left — Role List */}
      <div {...tutorialStep("role-list", "Role templates", "Choose a role to review or add a role for a new set of responsibilities.")} className="w-full flex-shrink-0 md:w-48">
        <div className="space-y-1">
          {roles.map((role) => (
            <div key={role.id} className="group relative">
              <button
                onClick={() => handleSelectRole(role.id)}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  selectedRoleId === role.id
                    ? 'bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400'
                    : 'text-secondary-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full flex-shrink-0 ${dotColor(role.color)}`} />
                  <span className="truncate flex-1">{role.name}</span>
                </div>
              </button>
              {/* Delete button — hidden for locked roles */}
              {!role.locked && (
                <>
                  {confirmDeleteId === role.id ? (
                    <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                      <button
                        onClick={() => handleDeleteRole(role.id)}
                        className="p-1 rounded bg-error-500 text-white hover:bg-error-600 transition-colors"
                        title="Confirm delete"
                      >
                        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                        </svg>
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        className="p-1 rounded bg-neutral-200 dark:bg-neutral-700 text-secondary-600 dark:text-neutral-400 hover:bg-neutral-300 dark:hover:bg-neutral-600 transition-colors"
                        title="Cancel"
                      >
                        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={(e) => { e.stopPropagation(); setConfirmDeleteId(role.id); }}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded opacity-0 group-hover:opacity-100 text-neutral-400 hover:text-error-500 hover:bg-error-50 dark:hover:bg-error-900/30 transition-all"
                      title="Delete role"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
        </div>

        {/* Add Role */}
        {showAddForm ? (
          <form onSubmit={handleAddRole} className="mt-2 space-y-1.5">
            <label htmlFor="new-role-name" className="block text-xs font-medium text-secondary-600 dark:text-neutral-400">
              Role name
            </label>
            <input
              id="new-role-name"
              type="text"
              value={newRoleName}
              readOnly={isSaving}
              onChange={(e) => { setNewRoleName(e.target.value); setAddError(null); }}
              aria-describedby={addError ? 'new-role-error' : undefined}
              placeholder="Role name..."
              autoFocus
              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-600 rounded-lg text-secondary-800 dark:text-white placeholder-neutral-400 focus:ring-2 focus:ring-primary-500 focus:border-primary-500 outline-none"
            />
            <div className="flex gap-1">
              <button
                type="submit"
                disabled={isSaving || !newRoleName.trim()}
                className="flex-1 px-2 py-1 text-[10px] font-medium bg-primary-500 text-white rounded-md hover:bg-primary-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {isSaving ? 'Adding…' : 'Add'}
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => { setShowAddForm(false); setNewRoleName(''); setAddError(null); }}
                className="px-2 py-1 text-[10px] font-medium text-secondary-500 dark:text-neutral-400 hover:text-secondary-700 dark:hover:text-neutral-300 transition-colors"
              >
                Cancel
              </button>
            </div>
            {addError && (
              <p id="new-role-error" role="alert" className="break-words text-xs text-error-700 dark:text-error-400">
                {addError}
              </p>
            )}
          </form>
        ) : (
          <button
            onClick={() => setShowAddForm(true)}
            disabled={isLoading || isSaving}
            className="w-full mt-2 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-secondary-500 dark:text-neutral-400 border border-dashed border-neutral-300 dark:border-neutral-600 rounded-lg hover:border-primary-400 hover:text-primary-600 dark:hover:text-primary-400 disabled:opacity-40 transition-colors"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Add Role
          </button>
        )}
      </div>

      {/* Right — Role Detail */}
      {selectedRole && (
        <div data-tutorial-view="management-role-template-detail" className="flex-1 min-w-0">
          {/* Role Header */}
          <div className="flex items-center justify-between mb-4">
            <div>
              <div className="flex items-center gap-2">
                {!selectedRole.locked && editingName ? (
                  <input
                    type="text"
                    value={workingName}
                    onChange={(e) => { setWorkingName(e.target.value); setHasChanges(true); }}
                    onKeyDown={(e) => { if (e.key === 'Escape') { setEditingName(false); setWorkingName(''); } }}
                    autoFocus
                    className="text-lg font-semibold text-secondary-900 dark:text-white leading-none bg-transparent border-b-2 border-primary-500 outline-none px-0 py-0 w-48"
                  />
                ) : (
                  <h4
                    className={`text-lg font-semibold text-secondary-900 dark:text-white leading-none ${!selectedRole.locked ? 'cursor-pointer hover:text-primary-600 dark:hover:text-primary-400' : ''}`}
                    onClick={() => {
                      if (!selectedRole.locked) {
                        setEditingName(true);
                        setWorkingName(selectedRole.name);
                      }
                    }}
                    title={!selectedRole.locked ? 'Click to rename' : undefined}
                  >
                    {(editingName && workingName) || selectedRole.name}
                  </h4>
                )}
                <span className={`text-xs px-2 py-0.5 rounded-full border leading-none ${colorMap[selectedRole.color] || colorMap.primary}`}>
                  {selectedRole.locked ? 'System' : 'Custom'}
                </span>
                {!selectedRole.locked && !editingName && (
                  <button
                    onClick={() => { setEditingName(true); setWorkingName(selectedRole.name); }}
                    className="p-0.5 rounded text-neutral-400 hover:text-primary-500 transition-colors"
                    title="Rename template"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                    </svg>
                  </button>
                )}
              </div>
              <p className="text-xs text-secondary-500 dark:text-neutral-400 mt-1">{selectedRole.description}</p>
            </div>

          </div>

          {/* Admin lock notice */}
          {selectedRole.locked && (
            <div className="mb-3 px-3 py-2 bg-warning-50 dark:bg-warning-900/20 border border-warning-200 dark:border-warning-800 rounded-lg">
              <p className="m-0 text-xs text-warning-700 dark:text-warning-400 flex items-center gap-1.5">
                <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
                Admin role has full access and cannot be modified
              </p>
            </div>
          )}

          {/* Permission Matrix */}
          <div>
            <PermissionMatrix
              key={selectedRoleId}
              permissions={workingPermissions}
              onChange={handlePermissionChange}
              readOnly={selectedRole.locked}
            />
          </div>

          {/* Save feedback banner */}
          {saveFeedback && (
            <div role={saveFeedback.type === 'success' ? 'status' : 'alert'} className={`flex items-center gap-2 px-3 py-2 mt-2 rounded-lg text-xs font-medium ${
              saveFeedback.type === 'success'
                ? 'bg-success-50 dark:bg-success-900/20 text-success-700 dark:text-success-400 border border-success-200 dark:border-success-800'
                : 'bg-error-50 dark:bg-error-900/20 text-error-700 dark:text-error-400 border border-error-200 dark:border-error-800'
            }`}>
              <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                {saveFeedback.type === 'success' ? (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                )}
              </svg>
              <span>{saveFeedback.message}</span>
              <button onClick={() => setSaveFeedback(null)} className="ml-auto opacity-60 hover:opacity-100">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          )}

          {/* Save / Cancel */}
          {hasChanges && (
            <div className="flex items-center justify-end gap-2 mt-3 pt-3 border-t border-neutral-200 dark:border-neutral-700">
              <button
                onClick={handleCancel}
                className="px-3 py-1.5 text-xs font-medium text-secondary-600 dark:text-neutral-400 hover:text-secondary-800 dark:hover:text-white transition-colors"
              >
                Discard
              </button>
              <button
                onClick={() => handleSave()}
                disabled={isSaving}
                className="px-4 py-1.5 text-xs font-medium bg-primary-500 text-white rounded-lg hover:bg-primary-600 disabled:opacity-50 transition-colors"
              >
                {isSaving ? 'Saving…' : 'Save Template'}
              </button>
            </div>
          )}
        </div>
      )}
      <ConfirmationModal
        isOpen={confirmProtectedSave}
        onClose={() => setConfirmProtectedSave(false)}
        onConfirm={() => {
          setConfirmProtectedSave(false);
          return handleSave(true);
        }}
        title="Confirm protected patient permissions"
        message="Saving this template will grant the following protected patient permissions."
        description={
          <span className="block space-y-3 text-left">
            {newProtectedGrants.map(({ key, label, description }) => (
              <span key={key} className="block">
                <strong className="block">{label}</strong>
                <span>{description}</span>
              </span>
            ))}
          </span>
        }
        confirmText="Confirm and save"
        cancelText="Keep editing"
        variant="danger"
      />
    </div>
  );
};

export default RoleTemplates;
