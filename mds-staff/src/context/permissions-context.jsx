import { ActionContext } from './action-gate';
import { PERMISSION_KEY_LABELS } from '../modules/role-management/role-permissions';
import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { axiosRequest } from '../packages-core-adapter';
import { logoutStaffSession } from '../services/auth-session-service';
import useStaffAccount, { getStaffAccountId } from './use-staff-account';
import {
  deriveEntangledPermissionsFromModules,
  isEntangledPermissionAllowed,
  mergeEntangledPermissionMaps,
} from '../services/entangled-permissions-service';

const PermissionsContext = createContext(null);

function exactActionRecords(flags) {
  return Object.fromEntries(Object.keys(PERMISSION_KEY_LABELS).map(code => [
    code, { code, enabled: flags[code] === true, hardBlocked: false },
  ]));
}

/**
 * Map from module IDs to sidebar route paths.
 * Used to check if a route requires a specific module permission.
 */
const MODULE_ROUTE_MAP = {
  pendingRequests: ['/pending'],
  medicalRecords: ['/patient'],
  appointments: ['/appointments'],
  inventory: ['/inventory'],
  announcements: ['/announcements'],
  healthChat: ['/health-chat'],
  sendNotification: ['/notifications'],
  analytics: ['/analytics'],
  // roleManagement: '/settings/roles' — handled via isAdmin check, not module permissions
};

/**
 * PermissionsProvider — fetches the current user's module permissions.
 * Wraps the app to provide permission checks via usePermissions().
 */
export const PermissionsProvider = ({ children }) => {
  const [actions, setActions] = useState({});
  const [permissionBranches, setPermissionBranches] = useState({});
  const [modules, setModules] = useState(null); // { moduleId: boolean }
  const [entangledPermissions, setEntangledPermissions] = useState({}); // { code: { code, enabled, hardBlocked } }
  const [isAdmin, setIsAdmin] = useState(false);
  const [branch, setBranch] = useState(null); // 'Manila' | 'QuezonCity' | 'Both'
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  const accountId = useStaffAccount();
  const [verifiedAccount, setVerifiedAccount] = useState(null);
  const latestRequest = useRef(0);

  const previous = useRef(null);
  const fetchPermissions = useCallback(async (force = false, update) => {
    if (update && JSON.stringify(update) === previous.current) return;
    const request = ++latestRequest.current;
    const isCurrent = () => request === latestRequest.current && getStaffAccountId() === accountId;
    if (!update) setVerifiedAccount(null);
    try {
      if (!update) setIsLoading(true);
      setError(null);
      const data = update || (await axiosRequest.get('/staff/me/permissions')).data;
      if (!isCurrent()) return;

      // Convert modules array to flat { moduleId: boolean } map
      if (!Array.isArray(data?.modules) || typeof data.isAdmin !== 'boolean') {
        throw new Error('Invalid staff permissions response');
      }
      const flat = {};
      for (const mod of data.modules) {
        flat[mod.moduleId] = mod.enabled;
      }
      flat.patientSearch = data.patientSearchBranches?.length > 0;

      const nextIsAdmin = Boolean(data.isAdmin);
      const actionFlags = Object.fromEntries(Object.keys(PERMISSION_KEY_LABELS).map(key =>
        [key, nextIsAdmin || data.searchPatientPermissions?.[key] === true]));
      const resolvedEntangled = mergeEntangledPermissionMaps(
        deriveEntangledPermissionsFromModules(flat, { isAdmin: nextIsAdmin }),
        exactActionRecords(actionFlags),
      );

      previous.current = JSON.stringify(data);
      setActions(actionFlags);
      setPermissionBranches(nextIsAdmin ? {} : data.permissionBranches || {});
      setModules(flat);
      setIsAdmin(nextIsAdmin);
      setBranch(data.branch || 'Both');
      setEntangledPermissions(resolvedEntangled);
      setVerifiedAccount(accountId);
    } catch (err) {
      if (!isCurrent()) return;
      console.error('Failed to fetch permissions:', err);
      setError(err.message || 'Failed to load permissions');
      // Default to no permissions on error
      previous.current = null;
      setActions({});
      setPermissionBranches({});
      setModules({});
      setEntangledPermissions({});
      setIsAdmin(false);
      setBranch('Both');
    } finally {
      if (isCurrent()) setIsLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    fetchPermissions();
    return () => { latestRequest.current += 1; };
  }, [fetchPermissions]);

  useEffect(() => {
    if (!accountId) return;
    return axiosRequest.watchAccess('/staff/me/permissions', logoutStaffSession, (data) => {
      if (getStaffAccountId() === accountId && data) fetchPermissions(false, data);
    });
  }, [accountId, fetchPermissions]);

  useEffect(() => {
    if (!accountId || verifiedAccount !== accountId) return;
    let lastInteraction = Date.now();
    const recordInteraction = () => { lastInteraction = Date.now(); };
    const report = () => {
      const active = !document.hidden && Date.now() - lastInteraction < 5 * 60 * 1000;
      axiosRequest.post('/staff/me/presence', { active }).catch(() => {});
    };
    window.addEventListener('pointerdown', recordInteraction);
    window.addEventListener('keydown', recordInteraction);
    document.addEventListener('visibilitychange', report);
    report();
    const timer = window.setInterval(report, 45000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', recordInteraction);
      window.removeEventListener('keydown', recordInteraction);
      document.removeEventListener('visibilitychange', report);
    };
  }, [accountId, verifiedAccount]);

  const getEntangledPermission = useCallback(
    (code) => {
      if (!code || typeof code !== 'string') return null;
      return entangledPermissions?.[code] || null;
    },
    [entangledPermissions]
  );

  const hasEntangledPermission = useCallback(
    (code) => {
      const record = getEntangledPermission(code);
      return isEntangledPermissionAllowed(record);
    },
    [getEntangledPermission]
  );

  /**
   * Check if the user has access to a specific module.
   * Admins have access to everything.
   */
  const hasPermission = useCallback(
    (moduleId) => {
      if (isAdmin) return true;
      if (!modules) return false;
      return Boolean(modules[moduleId]);
    },
    [modules, isAdmin, hasEntangledPermission]
  );

  const can = useCallback((key, targetBranch) =>
    verifiedAccount === accountId && actions[key] === true &&
    (!targetBranch || isAdmin || permissionBranches[key] === 'Both' ||
      targetBranch === 'Both' || permissionBranches[key] === targetBranch),
  [accountId, actions, isAdmin, permissionBranches, verifiedAccount]);
  const searchPatientPermissionFlags = actions;
  const hasSearchPatientAccess = verifiedAccount === accountId && Boolean(isAdmin || modules?.patientSearch);

  /**
   * Check if the user can access a specific route path.
   * Returns true if no module restricts this path, or if the user has the required module.
   */
  const canAccessRoute = useCallback(
    (path) => {
      if (!isAdmin && !modules) return false;

      // Dashboard is always accessible
      if (path === '/' || path === '') return true;

      // Role management route is guarded by admin + entangled permission.
      if (path === '/settings/roles' || path.startsWith('/settings/roles/')) {
        return hasPermission('management');
      }

      if (path === '/search' || path.startsWith('/search/') || path.startsWith('/patient/')) {
        return hasSearchPatientAccess;
      }

      // Check if any module maps to this path
      for (const [moduleId, paths] of Object.entries(MODULE_ROUTE_MAP)) {
        if (paths.some((p) => path === p || path.startsWith(p + '/'))) {
          if (!hasPermission(moduleId)) return false;
        }
      }

      return true;
    },
    [modules, isAdmin, hasPermission, hasSearchPatientAccess]
  );

  /**
   * Check if the user can access a specific branch location.
   * Staff with 'Both' can access any branch. Otherwise must match exactly.
   */
  const canAccessBranch = useCallback(
    (targetBranch) => {
      if (isAdmin) return true;
      if (!branch) return false;
      if (branch === 'Both') return true;
      if (targetBranch === 'Both') return false; // Branch-restricted staff can't access 'Both' scope
      return branch === targetBranch;
    },
    [branch, isAdmin]
  );

  /**
   * Get the list of branch options available to the current user.
   */
  const allowedBranches = useCallback(() => {
    if (isAdmin || branch === 'Both') return ['Both', 'Manila', 'QuezonCity'];
    if (branch === 'Manila') return ['Manila'];
    if (branch === 'QuezonCity') return ['QuezonCity'];
    return ['Both', 'Manila', 'QuezonCity'];
  }, [branch, isAdmin]);

  const value = {
    modules,
    can,
    isAdmin,
    branch,
    entangledPermissions,
    searchPatientPermissionFlags,
    hasSearchPatientAccess,
    isLoading: isLoading || Boolean(verifiedAccount && verifiedAccount !== accountId),
    accountId,
    verifiedAccount: verifiedAccount === accountId ? verifiedAccount : null,
    error,
    hasPermission,
    getEntangledPermission,
    hasEntangledPermission,
    canAccessRoute,
    canAccessBranch,
    allowedBranches,
    refetch: () => fetchPermissions(true),
  };

  return (
    <PermissionsContext.Provider value={value}>
      <ActionContext.Provider value={can}>
      {children}
      </ActionContext.Provider>
    </PermissionsContext.Provider>
  );
};

export const usePermissions = () => {
  const context = useContext(PermissionsContext);
  if (!context) {
    throw new Error('usePermissions must be used within a PermissionsProvider');
  }
  return context;
};

/**
 * Force refresh permissions from server.
 * Usage: const { refetch } = usePermissions(); await refetch();
 */
export function useRefetchPermissions() {
  const context = useContext(PermissionsContext);
  return async () => {
    if (context) {
      await context.refetch();
    }
  };
}
