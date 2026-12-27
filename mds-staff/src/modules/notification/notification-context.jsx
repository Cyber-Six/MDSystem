import { Link } from 'react-router-dom';
import { useNotificationHistory } from '@mdsystem/core/web/notification-history';
import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { createSocketService } from '@mdsystem/core/services/socket-service';
import { apiBaseUrlProvider, tokenService, axiosRequest } from '../../packages-core-adapter';
import { fetchMedicalItems, fetchAllBatchesForItems } from '../medical-inventory/medical-inventory-service';
import { computeItemStats } from '../medical-inventory/inventory-seed-data';
import { useStaffProfile } from '../../hooks/use-staff-profile';
import useStaffAccount, { getStaffAccountId } from '../../context/use-staff-account';
import { usePermissions } from '../../context/permissions-context';
import { getLocationsByBranch } from '../../utils/branch-utils';
import { getStaffSettings } from '../../context/settings-context';
import { playNotificationSound } from '../../utils/notification-sound';
import { useBanner } from '../../context/use-banner';

/**
 * Maps a socket event name to the frontend moduleId that must be enabled for a
 * staff member to receive it.  Events not listed here are always allowed through
 * (general / admin notifications, document:submitted which is user-specific, etc.)
 */
const EVENT_PERMISSION_MAP = {
  'healthchat:ticket-created': 'healthChat',
  'healthchat:priority-changed': 'healthChat',
  'healthchat:new-message': 'healthChat',
  'healthchat:ticket-closed': 'healthChat',
  'healthchat:ticket-status-changed': 'healthChat',
  'appointment:submitted': 'appointments',
  'medicine:request:new': 'inventory',
  'updateTicket': 'pendingRequests',
};

/**
 * Staff notification events emitted by the backend.
 *
 * Role-room events ('role:medical') — received automatically because the
 * socket server auto-joins every user to `role:${userRole}` on connect:
 *   healthchat:ticket-created    — new patient chat request
 *   healthchat:new-message       — new message in a chat
 *   healthchat:ticket-closed     — chat closed by patient
 *   healthchat:ticket-status-changed — ticket status changed
 *
 * Branch-room events — received after the client emits notification:join-branch:
 *   appointment:submitted        — patient submitted an appointment
 *   medicine:request:new         — patient submitted a medicine request
 *   updateTicket                 — patient submitted a record-update ticket
 */
const EVENT_MAP = {
  'healthchat:ticket-created': (data) => ({
    type: 'chat',
    route: '/health-chat',
    routeState: { chatId: data?.chat?.id ?? null, patientId: data?.chat?.patientId ?? data?.patientId },
    title: data?.urgentActionNeeded ? 'Urgent Health Chat: Action Needed' : 'New Chat Request',
    message: 'A patient submitted a new health chat request.',
    refId: data?.chat?.id ?? null,
  }),
  'healthchat:priority-changed': (data) => data?.urgentActionNeeded ? ({
    type: 'chat',
    route: '/health-chat',
    routeState: { chatId: data.chatId, patientId: data.patientId },
    title: data.reminded ? 'Urgent Health Chat: Review Overdue' : 'Urgent Health Chat: Action Needed',
    message: 'A Health Chat request needs priority review.',
    refId: data.chatId,
  }) : null,
  'healthchat:new-message': (data) => ({
    type: 'chat',
    route: '/health-chat',
    routeState: { chatId: data?.chatId ?? data?.chat?.id ?? null, patientId: data?.patientId ?? data?.chat?.patientId },
    title: 'New Chat Message',
    message: data?.message?.promptType === 'file'
      ? 'A patient sent an attachment.'
      : (data?.message?.text || data?.message?.content)
        ? `Patient: ${String(data.message.text || data.message.content).slice(0, 80)}`
        : 'A patient sent a new message.',
    refId: data?.chatId ?? data?.chat?.id ?? null,
  }),
  'healthchat:ticket-closed': (data) => ({
    type: 'chat',
    route: '/health-chat',
    routeState: { chatId: data?.chatId ?? data?.chat?.id ?? null, patientId: data?.patientId ?? data?.chat?.patientId },
    title: 'Chat Session Closed',
    message: 'A health chat session has been closed.',
    refId: data?.chat?.id ?? null,
  }),
  'healthchat:ticket-status-changed': (data) => ({
    type: 'chat',
    route: '/health-chat',
    routeState: { chatId: data?.chatId ?? data?.chat?.id ?? null, patientId: data?.patientId ?? data?.chat?.patientId },
    title: 'Chat Ticket Updated',
    message: `A health chat ticket is now ${(data?.status ?? '').toLowerCase() || 'updated'}.`,
    refId: data?.chat?.id ?? null,
  }),
  'appointment:submitted': (data) => ({
    type: 'appointment',
    route: '/appointments',
    routeState: { section: 'queue' },
    title: 'New Appointment Request',
    message: `A patient submitted an appointment request${data?.date ? ` for ${data.date}` : ''}.`,
    refId: data?.slotId ?? null,
  }),
  'medicine:request:new': (data) => ({
    type: 'medicine',
    route: '/inventory',
    routeState: { section: 'dispense' },
    title: 'New Medicine Request',
    message: `A patient submitted a new medicine request${data?.location ? ` at ${data.location}` : ''}.`,
    refId: data?.requestId ?? null,
    location: data?.location ?? null,
  }),
  'updateTicket': (data) => ({
    type: 'record',
    route: '/pending',
    title: 'Record Update Request',
    message: data?.status === 'Cancelled'
      ? 'A patient cancelled a record update request.'
      : data?.status === 'RevisionSubmitted'
        ? 'A patient submitted a revised record update request.'
        : 'A patient submitted a record update request.',
    refId: data?.ticketId ?? data?.recordId ?? null,
  }),
  'accountUpdated': (data) => ({
    type: 'general',
    route: null,
    title: 'Account Updated',
    message: data?._accountUpdateMessage || 'Your role has been updated. The page will reload to apply changes.',
    refId: data?.timestamp ?? null,
  }),
  'document:submitted': (data) => ({
    type: 'document',
    route: data?.patientId ? `/patient/${encodeURIComponent(data.patientId)}?tab=documents` : null,
    routeState: { section: 'documents', patientId: data?.patientId },
    title: 'Document Submitted',
    message: data?.message || (data?.patientName
      ? `${data.patientName} has submitted: ${data?.label || 'a document'}`
      : `A patient has submitted: ${data?.label || 'a document'}`),
    refId: data?.submissionId ?? null,
    patientId: data?.patientId ?? null,
  }),
  'admin:notification': (data) => {
    let title = 'Announcement';
    let message = data?.message ?? 'You received a notification.';
    try {
      const parsed = JSON.parse(data?.message);
      if (parsed?.title) { title = parsed.title; message = parsed.body ?? message; }
    } catch (_) {}
    return { type: 'general', route: null, title, message, refId: data?.id ?? null, from: data?.from ?? null };
  },
  'staff:notification': (data) => {
    let title = 'Staff Message';
    let message = data?.message ?? 'You received a notification.';
    try {
      const parsed = JSON.parse(data?.message);
      if (parsed?.title) { title = parsed.title; message = parsed.body ?? message; }
    } catch (_) {}
    return { type: 'general', route: null, title, message, refId: data?.id ?? null, from: data?.from ?? null };
  },
};

// ── Inventory alert helpers ─────────────────────────────────────────────────

const EXPIRY_WARN_DAYS = 60;

function computeInventoryAlerts(enrichedItems, batches) {
  const result = [];
  const now = new Date();

  enrichedItems.forEach((item) => {
    if (!item.isLowStock) return;
    const category = item.category?.toLowerCase();
    const lowBranches = item.lowStockBranches || [];

    lowBranches.forEach(({ location, stock }) => {
      // Find all batches for this item in this location
      const batchesForThisBranch = batches.filter(
        (b) => String(b.medicalItemId) === String(item.id) && b.location === location
      );
      const batchNumbers = batchesForThisBranch.map((b) => b.batchNumber).filter(Boolean);
      const batchLabel = batchNumbers.length > 0 ? ` · Batch ${batchNumbers.join(', ')}` : '';

      result.push({
        id: `low-stock-${item.id}-${location}`,
        notificationType: 'low-stock',
        itemType: category === 'medicine' ? 'Medicine' : 'Medical Supply',
        itemId: item.id,
        batchId: null,
        itemName: item.item_name,
        location,
        detail: `${stock} unit${stock === 1 ? '' : 's'} remaining in ${location}${batchLabel}`,
        currentQuantity: stock,
        reorderLevel: item.reorder_level,
        expiryDate: null,
        daysLeft: null,
      });
    });
  });

  const itemMap = new Map(enrichedItems.map((i) => [String(i.id), i]));

  batches.forEach((batch) => {
    if (!batch.expiryDate) return;
    const expiry = new Date(batch.expiryDate);
    const daysLeft = Math.ceil((expiry - now) / (1000 * 60 * 60 * 24));
    if (daysLeft > EXPIRY_WARN_DAYS) return;

    const item = itemMap.get(String(batch.medicalItemId));
    const itemName = item?.item_name ?? `Item #${batch.medicalItemId}`;
    const category = item?.category?.toLowerCase();
    const itemType = category === 'medicine' ? 'Medicine' : 'Medical Supply';
    const notificationType = daysLeft < 0 ? 'expired' : 'expiring';
    const expiryLabel =
      daysLeft < 0
        ? `Expired ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} ago`
        : daysLeft === 0
        ? 'Expires today'
        : `Expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`;

    result.push({
      id: `${notificationType}-batch-${batch.id}`,
      notificationType,
      itemType,
      itemId: batch.medicalItemId,
      batchId: batch.id,
      itemName,
      batchNumber: batch.batchNumber,
      location: batch.location,
      detail: `${expiryLabel} · Batch ${batch.batchNumber}${batch.location ? ` · ${batch.location}` : ''}`,
      currentQuantity: batch.availableQuantity ?? batch.currentQuantity ?? 0,
      reorderLevel: null,
      expiryDate: batch.expiryDate,
      daysLeft,
    });
  });

  return result;
}

const STORAGE_KEY = 'staff_notifications';
const INVENTORY_ALERTS_BOOTSTRAP_TTL_MS = 5_000;

let inventoryAlertsSnapshotCache = null;
let inventoryAlertsSnapshotCacheAt = 0;
let inventoryAlertsSnapshotCacheKey = '';
let inventoryAlertsSnapshotInFlight = null;
let inventoryAlertsSnapshotInFlightKey = '';

function buildInventoryAlertsSnapshotKey(allowedLocations) {
  return [...allowedLocations].sort().join('|');
}

async function fetchInventoryAlertsSnapshot(allowedLocations, options = {}) {
  const force = Boolean(options?.force);
  const cacheKey = buildInventoryAlertsSnapshotKey(allowedLocations);
  const now = Date.now();

  if (
    !force
    && inventoryAlertsSnapshotCache
    && inventoryAlertsSnapshotCacheKey === cacheKey
    && now - inventoryAlertsSnapshotCacheAt < INVENTORY_ALERTS_BOOTSTRAP_TTL_MS
  ) {
    return inventoryAlertsSnapshotCache;
  }

  if (!force && inventoryAlertsSnapshotInFlight && inventoryAlertsSnapshotInFlightKey === cacheKey) {
    return inventoryAlertsSnapshotInFlight;
  }

  inventoryAlertsSnapshotInFlightKey = cacheKey;
  inventoryAlertsSnapshotInFlight = (async () => {
    const items = await fetchMedicalItems(null, 0, 500);
    const flatBatches = await fetchAllBatchesForItems(items, allowedLocations);
    const enrichedItems = computeItemStats(items, flatBatches);
    const alerts = computeInventoryAlerts(enrichedItems, flatBatches);
    const snapshot = { alerts };

    inventoryAlertsSnapshotCache = snapshot;
    inventoryAlertsSnapshotCacheAt = Date.now();
    inventoryAlertsSnapshotCacheKey = cacheKey;

    return snapshot;
  })().finally(() => {
    inventoryAlertsSnapshotInFlight = null;
    inventoryAlertsSnapshotInFlightKey = '';
  });

  return inventoryAlertsSnapshotInFlight;
}

// Inventory alerts are computed from current stock. Store only the user's
// action for each active alert, never a copy of the inventory snapshot.
function loadAlertActions(key) {
  try {
    return new Map(JSON.parse(localStorage.getItem(key) || '[]'));
  } catch {
    return new Map();
  }
}

// Maps notification.type → soundByModule key
const TYPE_TO_SOUND_MODULE = {
  chat: 'healthChat',
  appointment: 'appointments',
  medicine: 'medicineRequests',
  record: 'general',
  document: 'general',
  general: 'general',
};

const NotificationContext = createContext(null);

function getSessionUserId() {
  try {
    const refreshToken = tokenService.TokenStorage.getRefreshToken();
    if (!refreshToken || typeof refreshToken !== 'string') return null;
    const [userId] = refreshToken.split(':');
    return userId ? String(userId) : null;
  } catch {
    return null;
  }
}

// Helper function to get allowed locations based on user's branch
function getAllowedLocations(profile) {
  return getLocationsByBranch(profile?.branch);
}

export function StaffNotificationProvider({ children }) {
  const accountId = useStaffAccount();
  const { branch } = usePermissions();
  const storageKey = accountId && branch ? `${STORAGE_KEY}:${accountId}:${branch}` : null;
  return (
    <StaffSessionNotifications key={storageKey ?? accountId ?? 'signed-out'} accountId={accountId} storageKey={storageKey}>
      {children}
    </StaffSessionNotifications>
  );
}

const NOTIFICATION_MODULES = {
  chat: 'healthChat',
  appointment: 'appointments',
  medicine: 'inventory',
  record: 'pendingRequests',
};

function StaffSessionNotifications({ children, accountId, storageKey }) {
  const { profile } = useStaffProfile();
  const { isAdmin, hasPermission, searchPatientPermissionFlags, isLoading, verifiedAccount, refetch: refetchPermissions, branch: permissionBranch } = usePermissions();
  const permissionsLoading = isLoading || !accountId || verifiedAccount !== accountId;
  const canViewDocuments = Boolean(searchPatientPermissionFlags?.document_allow_view);
  const { showBanner } = useBanner();
  const isCurrent = useCallback(() => accountId === getStaffAccountId(), [accountId]);
  const { notifications: localNotices, addEntry, updateHistory, markAsRead, markAsUnread, deleteNotification, markAllAsRead, clearAll, automated } = useNotificationHistory(storageKey, isCurrent, axiosRequest);
  const notifications = isAdmin ? [...localNotices, ...automated].sort((a,b) => Date.parse(b.time) - Date.parse(a.time)) : localNotices;
  const [urgentAlert, setUrgentAlert] = useState(null);
  const [inventoryAlerts, setInventoryAlerts] = useState([]);
  const alertKey = storageKey && storageKey + ':inventory';
  const [alertActions, setAlertActions] = useState(() => alertKey ? loadAlertActions(alertKey) : new Map());
  useEffect(() => {
    if (!alertKey) return;
    const sync = event => {
      if (event.key === alertKey || event.key === null) setAlertActions(loadAlertActions(alertKey));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [alertKey]);

  const updateAlerts = useCallback(change => {
    if (!alertKey || !isCurrent()) return;
    const actions = loadAlertActions(alertKey);
    change(actions);
    setAlertActions(actions);
    try {
      localStorage.setItem(alertKey, JSON.stringify([...actions]));
    } catch {
      // The menu still works if persistent storage is unavailable.
    }
  }, [alertKey, isCurrent]);
  const setInventoryAction = useCallback((id, action) => {
    updateAlerts(actions => actions.set(id, action));
  }, [updateAlerts]);
  const socketRef = useRef(null);
  const subscribersRef = useRef({});

  // Keep refs so socket event handlers always see the latest permission state
  // without closing over stale values from the initial mount.
  const hasPermissionRef = useRef(hasPermission);
  const canViewDocumentsRef = useRef(canViewDocuments);
  const permissionsLoadingRef = useRef(permissionsLoading);
  const deferredNotices = useRef([]);
  const profileRef = useRef(profile);
  const refetchPermissionsRef = useRef(refetchPermissions);
  const permissionBranchRef = useRef(permissionBranch);
  useEffect(() => { hasPermissionRef.current = hasPermission; }, [hasPermission]);
  useEffect(() => { canViewDocumentsRef.current = canViewDocuments; }, [canViewDocuments]);
  useEffect(() => {
    permissionsLoadingRef.current = permissionsLoading;
    if (!permissionsLoading) {
      const pending = deferredNotices.current.splice(0);
      for (const replay of pending) replay();
    }
  }, [permissionsLoading]);
  useEffect(() => { profileRef.current = profile; }, [profile]);
  useEffect(() => { refetchPermissionsRef.current = refetchPermissions; }, [refetchPermissions]);
  useEffect(() => { permissionBranchRef.current = permissionBranch; }, [permissionBranch]);
  const fetchInventoryRef = useRef(null);
  const accountReloadScheduledRef = useRef(false);

  const addNotification = useCallback((event, data, receipt) => {
    const factory = EVENT_MAP[event];
    if (!factory) return;

    const settings = getStaffSettings();
    const moduleKey = ({
      'appointment:submitted': 'appointments',
      'medicine:request:new': 'inventory',
      'updateTicket': 'emr',
      'document:submitted': 'documents',
      accountUpdated: 'roleManagement',
    })[event] ?? (event.startsWith('healthchat:') ? 'healthChat' : 'general');
    if ((settings.moduleChannels?.[moduleKey]?.web ?? settings.channels?.web) === false) return;
    if (event === 'healthchat:priority-changed' && !data?.urgentActionNeeded) {
      setUrgentAlert(current => current && String(current.refId) === String(data?.chatId) ? null : current);
    }
    const notif = factory(data);
    if (!notif) return;
    const entry = {
      id: receipt?.notificationId ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      ...notif,
      time: new Date().toISOString(),
      unread: true,
    };

    if (!addEntry(entry).changed) return;

    if (data?.urgentActionNeeded && notif.type === 'chat' && settings.showBanners !== false) {
      setUrgentAlert(entry);
    }

    // Play notification sound honoring per-module settings
    const soundModuleKey = TYPE_TO_SOUND_MODULE[notif.type] ?? 'general';
    const s = getStaffSettings();
    if (s.soundEnabled && s.soundByModule[soundModuleKey] !== false) {
      const moduleSound = s.soundFileByModule?.[soundModuleKey] ?? s.notificationSound;
      playNotificationSound(s.soundVolume, moduleSound, null);
    }
  }, [addEntry]);

  const clearNotificationsByType = useCallback(type => {
    updateHistory(prev => prev.filter(n => n.type !== type));
  }, [updateHistory]);

  const removeNotificationByRefId = useCallback((type, refId) => {
    updateHistory(prev => prev.filter(n => !(n.type === type && String(n.refId) === String(refId))));
  }, [updateHistory]);

  // Connect socket and subscribe to all staff notification events
  useEffect(() => {
    let isMounted = true;
    let service = null;

    const connect = async () => {
      service = createSocketService({
        getApiBaseUrl: apiBaseUrlProvider.getApiBaseUrl,
        getToken: () => tokenService.TokenStorage.getAccessToken(),
        onAuthError: async () => { await tokenService.refreshAccessToken(); },
        options: {
          reconnectionDelay: 1000,
          reconnectionDelayMax: 10000,
          reconnectionAttempts: 10,
          transports: ['websocket', 'polling'],
        },
      });

      try {
        await service.connect();
      } catch {
        console.error('[NOTIFICATION] Socket connection failed');
        return;
      }

      if (!isMounted) {
        service.disconnect();
        return;
      }

      console.log('[NOTIFICATION] Socket connected successfully');
      socketRef.current = service;
      service.on('clinic-queue:changed', () => {
        subscribersRef.current['clinic-queue:changed']?.forEach(callback => callback());
      });

      // Join user-specific room keyed by authenticated staff userId.
      // Server also auto-joins this room, but we emit explicitly for clarity.
      service.emit('notification:join-self', {});

      // Join the staff member's branch room so they receive branch-scoped events
      // (appointment:submitted, medicine:request:new, updateTicket)
      const joinBranch = () => service.emit('notification:join-branch', {});
      service.on('socket:connected', joinBranch);
      joinBranch();

      // Subscribe to all staff notification events
      Object.keys(EVENT_MAP).forEach((event) => {
        const handleEvent = (data, receipt) => {
          if (!isMounted || accountId !== getStaffAccountId()) return false;
          const requiredModule = EVENT_PERMISSION_MAP[event];
          if (event !== 'accountUpdated' && permissionsLoadingRef.current) {
            return new Promise(resolve => {
              if (deferredNotices.current.length >= 100) deferredNotices.current.shift()();
              deferredNotices.current.push(() => resolve(!isMounted || permissionsLoadingRef.current ? false : handleEvent(data, receipt)));
            });
          }

          // Extra safety: enforce user-targeted scoping for account updates.
          if (event === 'accountUpdated') {
            const payloadUserId = data?.userId != null ? String(data.userId) : null;
            const currentUserId = profileRef.current?.id != null
              ? String(profileRef.current.id)
              : getSessionUserId();

            if (payloadUserId && currentUserId && payloadUserId !== currentUserId) {
              return;
            }
          }

          // Permission gate: drop the event if the staff does not have the required
          // module permission.  We wait until permissions have finished loading to
          // avoid silently dropping valid notifications during the loading window.
          if (event === 'document:submitted' && !canViewDocumentsRef.current) return false;
          if (requiredModule) {
            if (!hasPermissionRef.current(requiredModule)) {
              console.log(`[NOTIFICATION] Dropping event "${event}" — no "${requiredModule}" permission`);
              return;
            }
          }

          let accountUpdateMessage = null;
          if (event === 'accountUpdated') {
            const currentRole = profileRef.current?.role ?? null;
            const currentBranch = profileRef.current?.branch ?? permissionBranchRef.current ?? null;
            const incomingRole = data?.newRole ?? null;
            const incomingBranch = data?.newBranch ?? null;
            const incomingStatus = data?.newStatus ?? null;
            const updateReason = typeof data?.reason === 'string' ? data.reason : null;

            const roleChanged =
              currentRole != null && incomingRole != null && String(currentRole) !== String(incomingRole);
            const branchChanged =
              currentBranch != null && incomingBranch != null && String(currentBranch) !== String(incomingBranch);
            const statusChanged =
              incomingStatus != null && String(incomingStatus).toLowerCase() === 'suspended';

            if (updateReason === 'templatePermissionsChanged') {
              accountUpdateMessage = 'Your role permissions have changed. Reloading...';
            } else if (incomingStatus === 'Suspended') {
              accountUpdateMessage = 'Your account has been suspended. The page will reload.';
            } else if (roleChanged || updateReason === 'roleChanged') {
              accountUpdateMessage = 'Your role has been updated. The page will reload to apply changes.';
            } else if (branchChanged || updateReason === 'branchChanged') {
              accountUpdateMessage = 'Your branch assignment has been updated. The page will reload to apply changes.';
            } else if (statusChanged || updateReason === 'statusChanged') {
              accountUpdateMessage = 'Your account status has been updated. The page will reload to apply changes.';
            } else {
              // Fallback when local profile/permissions are stale or still loading.
              accountUpdateMessage = 'Your role permissions have changed. Reloading...';
            }
          }

          addNotification(event, accountUpdateMessage ? { ...data, _accountUpdateMessage: accountUpdateMessage } : data, receipt);

          if (event === 'accountUpdated') {
            showBanner({
              message: accountUpdateMessage || 'Your role has been updated. The page will reload to apply changes.',
              type: 'info',
              duration: 4000,
            });

            if (!accountReloadScheduledRef.current) {
              accountReloadScheduledRef.current = true;

              Promise.resolve(refetchPermissionsRef.current?.())
                .catch(() => {
                  // Ignore refresh errors; a forced reload runs below.
                })
                .finally(() => {
                  window.setTimeout(() => {
                    window.location.reload();
                  }, 2000);
                });
            }
          }

          const subs = subscribersRef.current[event];
          if (subs) subs.forEach((cb) => cb(data));
        };
        service.on(event, handleEvent);
      });

      // Auto-remove medicine request notifications when requests are completed
      ['medicine:request:dispensed', 'medicine:request:approved', 'medicine:request:rejected'].forEach((event) => {
        service.on(event, (data) => {
          if (!isMounted) return false;
          if (data?.requestId) {
            removeNotificationByRefId('medicine', data.requestId);
          }
        });
      });

      // Re-fetch inventory alerts immediately when any stock change occurs
      service.on('inventory:stock-changed', () => {
        if (!isMounted) {
          console.warn('[NOTIFICATION] Not mounted, ignoring event');
          return;
        }
        if (fetchInventoryRef.current) {
          console.log('[NOTIFICATION] Triggering inventory re-fetch...');
          fetchInventoryRef.current({ force: true });
        } else {
          console.warn('[NOTIFICATION] fetchInventoryRef is null!');
        }
      });
      service.receivePendingNotifications();
    };

    if (storageKey) connect();

    return () => {
      isMounted = false;
      for (const replay of deferredNotices.current.splice(0)) replay();
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const markInventoryAlertsAsSeen = useCallback(() => {
    updateAlerts(actions => {
      for (const alert of inventoryAlerts) {
        if (actions.get(alert.id) !== 'deleted') actions.set(alert.id, 'read');
      }
    });
  }, [inventoryAlerts, updateAlerts]);

  const subscribe = useCallback((event, callback) => {
    const subs = subscribersRef.current;
    if (!subs[event]) subs[event] = new Set();
    subs[event].add(callback);
    return () => subs[event].delete(callback);
  }, []);

  // Fetch inventory data and compute alerts at the app level so they are
  // always available regardless of which page the user is currently on.
  useEffect(() => {
    let isMounted = true;

    const fetchAndComputeAlerts = async ({ force = false } = {}) => {
      try {
        // Skip inventory fetch if permissions are still loading or staff lacks inventory access
        if (permissionsLoading) return;
        if (!hasPermission('inventory')) {
          setInventoryAlerts([]);
          return;
        }

        // Get allowed locations based on user's profile
        const allowedLocations = getAllowedLocations(profile);
        
        // Wait for profile to load before making any requests
        if (allowedLocations.length === 0) {
          console.log('[INVENTORY_ALERTS] Waiting for profile or no location access - skipping fetch');
          setInventoryAlerts([]);
          return;
        }

        console.log('[INVENTORY_ALERTS] Fetching items and batches for locations:', allowedLocations);
        const snapshot = await fetchInventoryAlertsSnapshot(allowedLocations, { force });
        if (!isMounted) return;
        const alerts = snapshot.alerts;
        console.log('[INVENTORY_ALERTS] Computed alerts:', alerts);
        setInventoryAlerts(alerts);
        // A resolved condition can generate a fresh alert if it recurs.
        const currentIds = new Set(alerts.map(a => a.id));
        updateAlerts(actions => {
          for (const id of actions.keys()) if (!currentIds.has(id)) actions.delete(id);
        });
      } catch {
        console.warn('[Inventory notifications] Failed to fetch');
      }
    };

    fetchInventoryRef.current = fetchAndComputeAlerts;
    fetchAndComputeAlerts();

    return () => {
      isMounted = false;
      fetchInventoryRef.current = null;
    };
  }, [profile, hasPermission, permissionsLoading]); // Re-run when profile, permissions, or loading state changes

  const refreshInventoryAlerts = useCallback(() => {
    if (fetchInventoryRef.current) fetchInventoryRef.current({ force: true });
  }, []);

  // When permissions finish loading, prune any persisted notifications from
  // storage that the staff is no longer permitted to see.
  useEffect(() => {
    if (permissionsLoading) return;
    updateHistory((prev) => {
      const next = prev.filter((n) => {
        if (n.type === 'document') return canViewDocuments;
        const requiredModule = NOTIFICATION_MODULES[n.type];
        if (!requiredModule) return true;
        return hasPermission(requiredModule);
      });
      return next.length === prev.length ? prev : next;
    });
  }, [permissionsLoading, hasPermission, canViewDocuments, updateHistory]);

  // Play sound when new unseen inventory alerts arrive. Skip the very first
  // fetch so opening the app doesn't immediately chime.
  const prevInventoryIdsRef = useRef(null);
  useEffect(() => {
    const currentIds = new Set(inventoryAlerts.map((a) => a.id));
    if (prevInventoryIdsRef.current === null) {
      prevInventoryIdsRef.current = currentIds;
      return;
    }
    const hasNew = inventoryAlerts.some((a) => !prevInventoryIdsRef.current.has(a.id));
    prevInventoryIdsRef.current = currentIds;
    if (hasNew) {
      const s = getStaffSettings();
      if (s.soundEnabled && s.soundByModule.inventory !== false) {
        const moduleSound = s.soundFileByModule?.inventory ?? s.notificationSound;
        playNotificationSound(s.soundVolume, moduleSound, null);
      }
    }
  }, [inventoryAlerts]);

  const menuAlerts = permissionsLoading || !hasPermission('inventory') ? [] : inventoryAlerts
    .filter(alert => alertActions.get(alert.id) !== 'deleted')
    .map(alert => ({ ...alert, unread: alertActions.get(alert.id) !== 'read' }));
  const unseenInventoryCount = menuAlerts.filter(alert => alert.unread).length;
  const visibleNotifications = permissionsLoading ? [] : notifications.filter((n) => {
    if (n.type === 'document') return canViewDocuments;
    const moduleId = NOTIFICATION_MODULES[n.type];
    return !moduleId || hasPermission(moduleId);
  });
  const unreadCount = visibleNotifications.filter((n) => n.unread).length
    + (!permissionsLoading && hasPermission('inventory') ? unseenInventoryCount : 0);

  /** Emit a raw socket event (e.g. to join/leave a server-side room). */
  const emit = useCallback((event, data) => {
    socketRef.current?.emit(event, data);
  }, []);

  return (
    <NotificationContext.Provider value={{ notifications: visibleNotifications, unreadCount, markAsRead, markAsUnread, deleteNotification, markAllAsRead, clearAll, clearNotificationsByType, removeNotificationByRefId, subscribe, emit, inventoryAlerts: menuAlerts, setInventoryAction, unseenInventoryCount, markInventoryAlertsAsSeen, refreshInventoryAlerts }}>
      {children}
      {urgentAlert && visibleNotifications.some(n => n.id === urgentAlert.id && n.unread) && (
        <aside role="alert" className="fixed bottom-4 right-4 z-50 max-w-[calc(100vw-2rem)] rounded-xl border-2 border-red-700 bg-white p-4 text-red-900 shadow-lg dark:bg-red-950 dark:text-red-100">
          <strong>{urgentAlert.title}</strong>
          <p className="my-1 text-sm">Check the queue for requests awaiting review.</p>
          <div className="flex items-center justify-between gap-4">
            <Link to="/health-chat" className="font-semibold underline" onClick={() => setUrgentAlert(null)}>Open Health Chat</Link>
            <button type="button" className="rounded border px-3 py-2" onClick={() => setUrgentAlert(null)}>Dismiss</button>
          </div>
        </aside>
      )}
    </NotificationContext.Provider>
  );
}

export function useStaffNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useStaffNotifications must be used inside StaffNotificationProvider');
  return ctx;
}
