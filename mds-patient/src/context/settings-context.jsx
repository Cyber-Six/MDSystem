import { normalizeAvatar } from '../../../packages/core/src/web/profile-avatar';
import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { tokenService, axiosRequest } from '../packages-core-adapter';

// ── DB ↔ Frontend format converters ──────────────────────────────────────────
// Converts between the flat localStorage shape and the nested API shape.

function toBackendPrefs(s) {
  return {
    appearance:   { themeMode: s.themeMode, fontSize: s.fontSize, compactSidebar: s.compactSidebar },
    notification: {
      soundEnabled: s.soundEnabled, soundVolume: s.soundVolume,
      notificationSound: s.notificationSound,
      showBadges: s.showBadges, showBanners: s.showBanners, bannerErrorsOnly: s.bannerErrorsOnly,
      bannerCompact: s.bannerCompact, bannerAutoDismiss: s.bannerAutoDismiss, bannerDismissDelay: s.bannerDismissDelay,
      channels: s.channels,
      moduleChannels: s.moduleChannels,
    },
  };
}

function mergeFromBackendPrefs(prefs) {
  const flat = { ...(prefs.appearance || {}), ...(prefs.notification || {}) };
  const merged = sanitizeSettings(flat);
  if (prefs.notification?.channels && typeof prefs.notification.channels === 'object') {
    merged.channels = { ...DEFAULT_SETTINGS.channels, ...merged.channels };
  }
  return merged;
}

// Returns true only when a valid refresh token is present (user is logged in).
function isAuthenticated() {
  try {
    return !!tokenService.TokenStorage.getRefreshToken();
  } catch {
    return false;
  }
}

const NOTIFICATION_MODULE_KEYS = [
  'appointments', 'healthChat', 'medicineRequests', 'documents',
  'emr', 'inventory', 'roleManagement', 'general',
];

/**
 * Default settings for new users.
 * All flags are enabled by default to preserve existing behavior.
 */
const DEFAULT_SETTINGS = {
  // ── Sound Settings ──
  soundEnabled: true,
  soundVolume: 1,
  notificationSound: 'synthesis', // 'synthesis' | any id from AVAILABLE_SOUNDS

  // ── Notification Display ──
  showBadges: true,
  showBanners: true,
  bannerErrorsOnly: false,   // show only error/failed banners; suppress success
  bannerCompact: false,
  bannerAutoDismiss: true,
  bannerDismissDelay: 5,     // seconds

  // ── Notification Channels ──
  channels: {
    web: true,            // Web/socket notifications — enabled by default
    email: false,         // Always-send email — disabled by default
    emailFallback: true,  // Email only when offline — enabled by default
  },
  moduleChannels: {
    appointments:     { web: true, email: false, emailFallback: true },
    healthChat:       { web: true, email: false, emailFallback: true },
    medicineRequests: { web: true, email: false, emailFallback: true },
    documents:        { web: true, email: false, emailFallback: true },
    emr:              { web: true, email: false, emailFallback: true },
    inventory:        { web: true, email: false, emailFallback: true },
    roleManagement:   { web: true, email: false, emailFallback: true },
    general:          { web: true, email: false, emailFallback: true },
  },

  // ── Appearance ──
  themeMode: 'system',       // 'light' | 'dark' | 'system'
  fontSize: 'default',       // 'small' | 'default' | 'large'

  // ── Sidebar ──
  compactSidebar: false,
};

const SETTINGS_STORAGE_PREFIX = 'patient_settings_';
const THEME_SWITCHING_CLASS = 'theme-switching';
const THEME_SWITCH_ANIMATION_MS = 260;

// SECURITY: Only allow alphanumeric, underscore, and hyphen in userId to prevent
// key injection / namespace pollution in localStorage.
const VALID_USER_ID = /^[a-zA-Z0-9_-]{1,128}$/;

// SECURITY: Hash userId with djb2 before embedding it in the localStorage key so
// internal identifiers (e.g. sequential integers) are not exposed in DevTools.
function hashUserId(userId) {
  let h = 5381;
  for (let i = 0; i < userId.length; i++) {
    h = Math.imul(h, 33) ^ userId.charCodeAt(i);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Derive a per-user storage key from the current refresh token.
 * Falls back to a generic key if no user is logged in.
 */
function getUserSettingsKey() {
  try {
    const refreshToken = tokenService.TokenStorage.getRefreshToken();
    if (refreshToken) {
      const userId = refreshToken.split(':')[0];
      // SECURITY: Validate format before use
      if (userId && VALID_USER_ID.test(userId)) {
        return `${SETTINGS_STORAGE_PREFIX}${hashUserId(userId)}`;
      }
    }
  } catch {
    // token parsing failed
  }
  return `${SETTINGS_STORAGE_PREFIX}default`;
}

// Boolean settings keys — used by sanitizeSettings for strict type checking.
const BOOL_SETTINGS_KEYS = [
  'soundEnabled', 'showBadges', 'showBanners', 'bannerErrorsOnly',
  'bannerCompact', 'bannerAutoDismiss', 'compactSidebar',
];
// SECURITY: valid sound id — alphanumeric + dot/hyphen/underscore, max 64 chars.
const VALID_SOUND_ID = /^[a-zA-Z0-9_\-.]{1,64}$/;

function isAllowedSoundId(id) {
  // For patient portal, allow basic audio IDs
  return id === 'synthesis' || VALID_SOUND_ID.test(id);
}

/**
 * Strictly validate and sanitize a parsed settings object against known schema.
 * Unknown keys and wrong types are silently dropped — only valid values are kept.
 * SECURITY: Prevents XSS-planted localStorage values from poisoning app state.
 */
function sanitizeSettings(parsed) {
  const safe = {
    ...DEFAULT_SETTINGS,
    channels: { ...DEFAULT_SETTINGS.channels },
    moduleChannels: {},
  };
  safe.avatar = normalizeAvatar(parsed?.avatar, getUserSettingsKey());
  // Initialise moduleChannels from defaults
  for (const key of NOTIFICATION_MODULE_KEYS) {
    safe.moduleChannels[key] = { ...DEFAULT_SETTINGS.channels };
  }

  // Boolean keys
  BOOL_SETTINGS_KEYS.forEach((key) => {
    if (typeof parsed[key] === 'boolean') safe[key] = parsed[key];
  });

  // Clamped numbers
  if (typeof parsed.soundVolume === 'number' && isFinite(parsed.soundVolume)) {
    safe.soundVolume = Math.min(1, Math.max(0, parsed.soundVolume));
  }
  if (typeof parsed.bannerDismissDelay === 'number' && isFinite(parsed.bannerDismissDelay)) {
    safe.bannerDismissDelay = Math.min(60, Math.max(1, Math.round(parsed.bannerDismissDelay)));
  }

  // Enum keys
  if (['light', 'dark', 'system'].includes(parsed.themeMode)) safe.themeMode = parsed.themeMode;
  if (['small', 'default', 'large'].includes(parsed.fontSize)) safe.fontSize = parsed.fontSize;

  // notificationSound — SECURITY: only allow safe filenames or 'synthesis'
  if (
    typeof parsed.notificationSound === 'string'
    && VALID_SOUND_ID.test(parsed.notificationSound)
    && isAllowedSoundId(parsed.notificationSound)
  ) {
    safe.notificationSound = parsed.notificationSound;
  }

  // channels — global notification channel preferences
  if (parsed.channels && typeof parsed.channels === 'object') {
    if (typeof parsed.channels.web === 'boolean')           safe.channels.web = parsed.channels.web;
    if (typeof parsed.channels.email === 'boolean')         safe.channels.email = parsed.channels.email;
    if (typeof parsed.channels.emailFallback === 'boolean') safe.channels.emailFallback = parsed.channels.emailFallback;
  }

  // moduleChannels — per-module notification channel overrides
  for (const key of NOTIFICATION_MODULE_KEYS) safe.moduleChannels[key] = { ...safe.channels };
  if (parsed.moduleChannels && typeof parsed.moduleChannels === 'object') {
    for (const key of NOTIFICATION_MODULE_KEYS) {
      if (parsed.moduleChannels[key] && typeof parsed.moduleChannels[key] === 'object') {
        const mc = parsed.moduleChannels[key];
        if (typeof mc.web === 'boolean')           safe.moduleChannels[key].web = mc.web;
        if (typeof mc.email === 'boolean')         safe.moduleChannels[key].email = mc.email;
        if (typeof mc.emailFallback === 'boolean') safe.moduleChannels[key].emailFallback = mc.emailFallback;
      }
    }
  }

  return safe;
}

function loadSettings(userId) {
  try {
    const key = userId
      ? `${SETTINGS_STORAGE_PREFIX}${hashUserId(userId)}`
      : getUserSettingsKey();
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      return sanitizeSettings(parsed);
    }
  } catch {
    // corrupted data — fall through to defaults
  }
  return sanitizeSettings({});
}

/**
 * Standalone function: reads current user settings from localStorage.
 * Can be called outside of React (e.g. from banner component or services).
 */
export function getPatientSettings() {
  return loadSettings();
}

function saveSettings(settings) {
  try {
    const key = getUserSettingsKey();
    localStorage.setItem(key, JSON.stringify(settings));
  } catch {
    // localStorage full or blocked
  }
}

const SettingsContext = createContext(null);

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(() => loadSettings());
  const [systemPrefersDark, setSystemPrefersDark] = useState(() => (
    typeof window !== 'undefined'
      && window.matchMedia('(prefers-color-scheme: dark)').matches
  ));
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const resolvedTheme = settings.themeMode === 'system'
    ? (systemPrefersDark ? 'dark' : 'light')
    : settings.themeMode;
  const isDarkMode = resolvedTheme === 'dark';

  // Track which key we last loaded so we can detect user switches.
  const currentKeyRef = useRef(getUserSettingsKey());

  // ── Sync from DB after login ──────────────────────────────────────────────
  // Only fires when a refresh token is present (user is logged in).
  // localStorage loads instantly; DB values overlay it once fetched.
  const reloadSettings = useCallback(async (isCancelled = () => false) => {
    if (!isAuthenticated()) return;
    const requestedKey = getUserSettingsKey();
    try {
      const res = await axiosRequest.get('/settings');
      if (!res.data?.ok || isCancelled() || getUserSettingsKey() !== requestedKey) return;
      const fromDb = mergeFromBackendPrefs(res.data.preferences);
      setSettings(fromDb);
      saveSettings(fromDb);
    } catch {
      // Keep the locally saved preferences if the request fails.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void reloadSettings(() => cancelled);
    return () => { cancelled = true; };
  }, [reloadSettings]);

  // Reload settings whenever the active user changes (login / logout in the same tab
  // or from another tab). This is triggered by:
  //   1. A custom 'mds:auth-changed' event dispatched by login/logout handlers.
  //   2. The browser 'storage' event (cross-tab token changes).
  useEffect(() => {
    const reload = (e) => {
      // SECURITY (storage event): ignore writes to unrelated localStorage keys so
      // that other modules or third-party scripts writing frequently don't cause
      // repeated settings reloads and re-renders.
      if (e?.type === 'storage') {
        if (e.key !== null && !e.key.startsWith(SETTINGS_STORAGE_PREFIX)) return;
      }

      // SECURITY: validate userId from event detail before building a key from it.
      // Any same-origin script can dispatch 'mds:auth-changed' — don't trust the
      // payload blindly.
      const rawUserId = e?.detail?.userId ?? null;
      const userId = (rawUserId && VALID_USER_ID.test(rawUserId)) ? rawUserId : null;

      const newKey = userId
        ? `${SETTINGS_STORAGE_PREFIX}${hashUserId(userId)}`
        : getUserSettingsKey();

      if (newKey !== currentKeyRef.current) {
        currentKeyRef.current = newKey;
        setSettings(loadSettings(userId));
      }
    };

    window.addEventListener('mds:auth-changed', reload);
    window.addEventListener('storage', reload); // cross-tab
    return () => {
      window.removeEventListener('mds:auth-changed', reload);
      window.removeEventListener('storage', reload);
    };
  }, []);

  // Apply font-size class to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('font-size-small', 'font-size-large');
    if (settings.fontSize === 'small') {
      root.classList.add('font-size-small');
    } else if (settings.fontSize === 'large') {
      root.classList.add('font-size-large');
    }
  }, [settings.fontSize]);

  // Track system appearance so resolved theme updates immediately when in 'system' mode.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (event) => setSystemPrefersDark(event.matches);

    setSystemPrefersDark(mediaQuery.matches);

    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', handler);
      return () => mediaQuery.removeEventListener('change', handler);
    }

    mediaQuery.addListener(handler);
    return () => mediaQuery.removeListener(handler);
  }, []);

  // Apply resolved theme atomically to avoid per-component transition lag.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const root = document.documentElement;
    let cleanupTimer = 0;

    root.classList.add(THEME_SWITCHING_CLASS);
    root.classList.toggle('dark', isDarkMode);

    cleanupTimer = window.setTimeout(() => {
      root.classList.remove(THEME_SWITCHING_CLASS);
    }, THEME_SWITCH_ANIMATION_MS);

    return () => {
      if (cleanupTimer) window.clearTimeout(cleanupTimer);
      root.classList.remove(THEME_SWITCHING_CLASS);
    };
  }, [isDarkMode]);

  const updateSettings = useCallback((next) => {
    const updated = typeof next === 'function' ? next(settingsRef.current) : next;
    setSettings(updated);
    saveSettings(updated);
    // Fire-and-forget: persist to DB if logged in (localStorage is the offline fallback)
    if (isAuthenticated()) {
      axiosRequest.patch('/settings', toBackendPrefs(updated)).catch(() => {});
    }
  }, []);

  const saveProfile = useCallback(async appearance => {
    const requestedKey = getUserSettingsKey();
    await axiosRequest.patch('/settings', { appearance }, { sensitive: true });
    if (requestedKey !== getUserSettingsKey()) return;
    const updated = { ...settingsRef.current, ...appearance };
    settingsRef.current = updated;
    setSettings(updated);
    saveSettings(updated);
  }, []);

  const value = {
    saveProfile,
    settings,
    updateSettings,
    resolvedTheme,
    isDarkMode,
    DEFAULT_SETTINGS,
    reloadSettings,
  };

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used within a SettingsProvider');
  return ctx;
}

export { DEFAULT_SETTINGS };
export default SettingsContext;
