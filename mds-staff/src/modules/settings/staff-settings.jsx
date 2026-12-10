import { tutorialStep } from '../../tutorial/tutorial-steps';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSettings } from '../../context/settings-context';
import { useLocation } from 'react-router-dom';
import { applyThemeClass, resolveIsDark } from '../../context/theme-dom';
import { Bell, Monitor, Moon, Palette, ShieldCheck, Sun, Volume2 } from 'lucide-react';
import ModuleHeader from '../../components/ui/ModuleHeader';
import { readPersistedViewState, writePersistedViewState } from '../../utils/persistent-view-state';
import TotpSettings from './totp-settings';
import ChangePasswordSettings from './change-password-settings';
import { AVAILABLE_SOUNDS, playNotificationSound } from '../../utils/notification-sound';

/**
 * Unsaved-changes guard dialog
 */
const DiscardDialog = ({ onDiscard, onApply, onCancel }) => (
  <div data-tutorial-dialog="" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
    <div className="bg-white dark:bg-neutral-800 rounded-xl shadow-xl border border-neutral-200 dark:border-neutral-700 w-full max-w-sm mx-4 p-5">
      <div className="flex items-center gap-3 mb-3">
        <div className="p-2 rounded-full bg-warning-100 dark:bg-warning-900/30">
          <svg className="w-5 h-5 text-warning-600 dark:text-warning-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4.5c-.77-.833-2.694-.833-3.464 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z" />
          </svg>
        </div>
        <h3 className="text-sm font-semibold text-secondary-800 dark:text-white">Unsaved Changes</h3>
      </div>
      <p className="text-sm text-secondary-600 dark:text-neutral-400 mb-5">
        You have unsaved changes. Would you like to apply them or discard?
      </p>
      <div className="flex items-center justify-end gap-2">
        <button
          onClick={onCancel}
          className="px-4 py-2 text-sm font-medium rounded-lg text-secondary-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors"
        >
          Stay
        </button>
        <button
          onClick={onDiscard}
          className="px-4 py-2 text-sm font-medium rounded-lg text-error-600 dark:text-error-400 hover:bg-error-50 dark:hover:bg-error-900/20 transition-colors"
        >
          Discard
        </button>
        <button
          onClick={onApply}
          className="px-4 py-2 text-sm font-medium rounded-lg bg-primary-500 text-white hover:bg-primary-600 transition-colors"
        >
          Save &amp; Leave
        </button>
      </div>
    </div>
  </div>
);

/**
 * Toggle switch component
 */
const Toggle = ({ checked, onChange, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-primary-500/40 ${
      disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
    } ${checked ? 'bg-primary-500' : 'bg-neutral-300 dark:bg-neutral-600'}`}
  >
    <span
      className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
        checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
      }`}
    />
  </button>
);

// Every title/description pair on this page (page header, section header, rows) uses the
// shared `.text-stack` wrapper from index.css, so margins, line-height and gap come from
// ONE place. Do not re-add per-element margin/lineHeight inline styles here.
// `.text-stack--heading` (3px) is for headings; plain `.text-stack` (2px) is for rows.
const SECTION_HEADER_STYLES = {
  container: 'px-4 py-2.5 border-b border-neutral-200 dark:border-neutral-700',
  icon: 'flex items-center justify-center w-4 h-4 text-secondary-400 dark:text-neutral-500 flex-shrink-0 [&>svg]:w-4 [&>svg]:h-4',
  textWrap: 'text-stack text-stack--heading',
  title: 'm-0 text-[11px] font-semibold uppercase tracking-wide text-secondary-500 dark:text-neutral-400',
  description: 'm-0 mt-0.5 text-xs text-secondary-500 dark:text-neutral-400',
};

const SETTING_ROW_STYLES = {
  rowBase: 'flex items-center justify-between gap-4 py-2.5',
  textWrap: 'flex-1 text-stack',
  labelBase: 'text-sm font-medium text-secondary-700 dark:text-neutral-200 leading-tight',
  labelIndented: 'text-xs',
  description: 'text-xs text-secondary-400 dark:text-neutral-500',
};

/**
 * Card that groups related settings on a page.
 */
const Group = ({ title, description, children, tutorial, flush = false }) => (
  <section className="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800">
    <div className={SECTION_HEADER_STYLES.container}>
      <h3 className={SECTION_HEADER_STYLES.title}>{title}</h3>
      {description && <p className={SECTION_HEADER_STYLES.description}>{description}</p>}
    </div>
    <div {...tutorial} className={flush ? '' : 'divide-y divide-neutral-100 px-4 dark:divide-neutral-700/50'}>
      {children}
    </div>
  </section>
);

/**
 * Settings row: label + description on the left, control on the right.
 */
const SettingRow = ({ label, description, children, tutorial, disabled = false }) => (
  <div {...tutorial} className={`${SETTING_ROW_STYLES.rowBase} ${disabled ? 'opacity-50' : ''}`}>
    <div className={SETTING_ROW_STYLES.textWrap}>
      <p className={SETTING_ROW_STYLES.labelBase}>{label}</p>
      {description && <p className={SETTING_ROW_STYLES.description}>{description}</p>}
    </div>
    <div className="flex-shrink-0">{children}</div>
  </div>
);

/** Shared table styles for the per-module tables */
const TABLE_HEAD_CELL = 'px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-secondary-500 dark:text-neutral-400';
const TABLE_CELL = 'px-4 py-2';
const TABLE_CHECKBOX = 'h-4 w-4 cursor-pointer rounded border-neutral-300 text-primary-500 accent-primary-500 focus:ring-primary-500/40 disabled:cursor-not-allowed dark:border-neutral-600';

const MODULE_LABELS = {
  appointments: 'Appointments',
  medicineRequests: 'Requests',
  inventory: 'Inventory',
  healthChat: 'Health Chat',
  general: 'General',
};

const CHANNEL_MODULE_LABELS = {
  appointments:     'Appointments',
  healthChat:       'Health Chat',
  medicineRequests: 'Medicine Requests',
  documents:        'Documents',
  emr:              'EMR Updates',
  inventory:        'Inventory',
  roleManagement:   'Role Management',
  general:          'General / Announcements',
};

// One page per category instead of one long scroll
const SETTINGS_TABS = [
  { id: 'notifications', label: 'Notifications', description: 'Choose where you get notified and what is shown.', Icon: Bell },
  { id: 'sound', label: 'Sound', description: 'Notification sounds, volume, and per-module sounds.', Icon: Volume2 },
  { id: 'security', label: 'Security', description: 'Two-factor authentication and password.', Icon: ShieldCheck },
  { id: 'appearance', label: 'Appearance', description: 'Theme, font size, and sidebar.', Icon: Palette },
];
const SETTINGS_TAB_STORAGE_KEY = 'mds_staff_settings_tab';
const isSettingsTab = (value) => SETTINGS_TABS.some((tab) => tab.id === value);

// Compact control tokens shared by the selects / preview buttons
const CONTROL_SELECT = 'h-8 rounded-md border border-neutral-200 dark:border-neutral-600 bg-neutral-50 dark:bg-neutral-700 py-0 pl-2.5 pr-7 text-xs leading-none text-secondary-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-primary-500 focus:border-primary-500 disabled:opacity-40';
const CONTROL_ICON_BUTTON = 'grid h-8 w-8 shrink-0 place-items-center rounded-md border border-neutral-200 dark:border-neutral-600 bg-neutral-50 dark:bg-neutral-700 text-secondary-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors';
const SEGMENT_TRACK = 'flex items-center gap-0.5 rounded-md bg-neutral-100 p-0.5 dark:bg-neutral-700/50';
const segmentButton = (active) => `flex h-6 cursor-pointer items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 ${
  active
    ? 'bg-primary-500 text-white shadow-sm'
    : 'text-secondary-500 hover:text-secondary-700 dark:text-neutral-400 dark:hover:text-neutral-200'
}`;

const THEME_OPTIONS = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
];

const PlayIcon = () => (
  <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M8 5v14l11-7z" />
  </svg>
);

const FONT_SIZE_OPTIONS = [
  { value: 'small', label: 'Small' },
  { value: 'default', label: 'Default' },
  { value: 'large', label: 'Large' },
];

// Deep equality checker — handles nested objects and arrays reliably.
const deepEqual = (a, b) => {
  // Same reference
  if (a === b) return true;
  
  // One or both are null/undefined
  if (a == null || b == null) return a === b;
  
  // Different types
  if (typeof a !== typeof b) return false;
  
  // Handle arrays
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, idx) => deepEqual(item, b[idx]));
  }
  
  // Handle objects
  if (typeof a === 'object' && typeof b === 'object') {
    const keysA = Object.keys(a).sort();
    const keysB = Object.keys(b).sort();
    if (keysA.length !== keysB.length) return false;
    if (!keysA.every((k, i) => k === keysB[i])) return false;
    return keysA.every(k => deepEqual(a[k], b[k]));
  }
  
  // Primitives
  return false;
};

/**
 * Staff Settings Page
 */
const StaffSettings = () => {
  const { settings: savedSettings, updateSettings, DEFAULT_SETTINGS } = useSettings();
  const location = useLocation();

  // Local draft state — only committed on save
  const [draft, setDraft] = useState(() => structuredClone(savedSettings));
  const [saved, setSaved] = useState(false);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);
  // Track if user has interacted with any control
  const [hasUserInteracted, setHasUserInteracted] = useState(false);
  // Active settings page (remembered per browser)
  const [activeTab, setActiveTab] = useState(() => (
    readPersistedViewState(SETTINGS_TAB_STORAGE_KEY, SETTINGS_TABS[0].id, isSettingsTab)
  ));
  useEffect(() => {
    if (new URLSearchParams(location.search).get('section') === 'security') setActiveTab('security');
  }, [location.key, location.search]);
  useEffect(() => {
    const focus = new URLSearchParams(location.search).get('focus');
    if (activeTab === 'security' && (focus === 'password' || focus === 'totp')) {
      const target = document.getElementById('staff-settings-' + focus);
      target?.scrollIntoView({ block: 'center' });
      target?.querySelector('button')?.focus();
    }
  }, [activeTab, location.key, location.search]);
  useEffect(() => {
    writePersistedViewState(SETTINGS_TAB_STORAGE_KEY, activeTab);
  }, [activeTab]);
  useEffect(() => {
    const focus = new URLSearchParams(location.search).get('focus');
    if (activeTab === 'security' && (focus === 'password' || focus === 'totp')) {
      document.getElementById('staff-settings-' + focus)?.scrollIntoView({ block: 'center' });
      document.getElementById('staff-settings-' + focus)?.querySelector('button')?.focus();
    }
  }, [activeTab, location.key, location.search]);
  // 'back' = user hit browser back; null = user clicked Cancel in save bar
  const pendingActionRef = useRef(null);

  // Sync draft when savedSettings change externally (e.g. another tab)
  useEffect(() => {
    setDraft(structuredClone(savedSettings));
    setHasUserInteracted(false); // Reset when settings reload
  }, [savedSettings]);

  // Use BOTH: object comparison AND interaction tracking
  const hasChanges = hasUserInteracted && !deepEqual(draft, savedSettings);
  
  // DEBUG
  useEffect(() => {
    if (process.env.NODE_ENV === 'development') {
      console.log('[Settings]', { hasUserInteracted, hasChanges, draftEqualsSettings: deepEqual(draft, savedSettings) });
    }
  }, [hasUserInteracted, hasChanges, draft, savedSettings]);

  // Always-current ref for cleanup purposes
  const savedThemeModeRef = useRef(savedSettings.themeMode);
  useEffect(() => { savedThemeModeRef.current = savedSettings.themeMode; }, [savedSettings.themeMode]);

  // Live theme preview — applies draft.themeMode immediately without saving.
  // On unmount (navigating away without saving) the DOM is restored to the saved theme.
  useEffect(() => {
    applyThemeClass(resolveIsDark(draft.themeMode));

    return () => {
      // Navigating away without saving restores the saved theme.
      applyThemeClass(resolveIsDark(savedThemeModeRef.current));
    };
  }, [draft.themeMode]);

  const hasChangesRef = useRef(hasChanges);
  useEffect(() => { hasChangesRef.current = hasChanges; }, [hasChanges]);

  // ── Intercept browser back button when there are unsaved changes ──
  const guardPushedRef = useRef(false);

  // Push a guard history entry when unsaved changes first appear.
  useEffect(() => {
    if (hasChanges && !guardPushedRef.current) {
      window.history.pushState(null, '', window.location.href);
      guardPushedRef.current = true;
    }
  }, [hasChanges]);

  useEffect(() => {
    const onPopState = () => {
      if (hasChangesRef.current) {
        // Re-push so the URL stays, then show the dialog.
        window.history.pushState(null, '', window.location.href);
        pendingActionRef.current = 'back';
        setShowDiscardDialog(true);
      } else {
        guardPushedRef.current = false;
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // ── Draft updaters ──
  const set = useCallback((key, value) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setHasUserInteracted(true);
    setSaved(false);
  }, []);

  const setModuleSound = useCallback((moduleKey, value) => {
    setDraft((prev) => ({
      ...prev,
      soundByModule: { ...prev.soundByModule, [moduleKey]: value },
    }));
    setHasUserInteracted(true);
    setSaved(false);
  }, []);

  const setModuleSoundFile = useCallback((moduleKey, value) => {
    setDraft((prev) => ({
      ...prev,
      soundFileByModule: { ...prev.soundFileByModule, [moduleKey]: value },
    }));
    setHasUserInteracted(true);
    setSaved(false);
  }, []);

  const setModuleChannel = useCallback((moduleKey, channel, value) => {
    setDraft((prev) => ({
      ...prev,
      moduleChannels: {
        ...prev.moduleChannels,
        [moduleKey]: { ...prev.moduleChannels[moduleKey], [channel]: value },
      },
    }));
    setHasUserInteracted(true);
    setSaved(false);
  }, []);

  const setAllModuleChannel = useCallback((channel, value) => {
    setDraft((prev) => {
      const next = { ...prev.moduleChannels };
      for (const key of Object.keys(CHANNEL_MODULE_LABELS)) {
        next[key] = { ...(next[key] || {}), [channel]: value };
      }
      return { ...prev, channels: { ...prev.channels, [channel]: value }, moduleChannels: next };
    });
    setHasUserInteracted(true);
    setSaved(false);
  }, []);

  // ── Save / Reset ──
  const handleSave = () => {
    updateSettings(structuredClone(draft));
    setHasUserInteracted(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const handleReset = () => {
    const defaults = {
      ...DEFAULT_SETTINGS,
      soundByModule: { ...DEFAULT_SETTINGS.soundByModule },
      soundFileByModule: { ...DEFAULT_SETTINGS.soundFileByModule },
      channels: { ...DEFAULT_SETTINGS.channels },
      moduleChannels: {},
    };
    for (const key of Object.keys(DEFAULT_SETTINGS.moduleChannels)) {
      defaults.moduleChannels[key] = { ...DEFAULT_SETTINGS.channels };
    }
    setDraft(defaults);
    setHasUserInteracted(true);
    setSaved(false);
  };

  // ── Dialog handlers ──
  const handleDiscard = () => {
    setShowDiscardDialog(false);
    setDraft(structuredClone(savedSettings));
    setHasUserInteracted(false);
    if (pendingActionRef.current === 'back') {
      guardPushedRef.current = false;
      window.history.go(-2);
    }
    pendingActionRef.current = null;
  };

  const handleApplyAndGo = () => {
    updateSettings(structuredClone(draft));
    setHasUserInteracted(false);
    setShowDiscardDialog(false);
    if (pendingActionRef.current === 'back') {
      guardPushedRef.current = false;
      window.history.go(-2);
    }
    pendingActionRef.current = null;
  };

  const handleCancelNav = () => {
    setShowDiscardDialog(false);
    pendingActionRef.current = null;
  };

  // Also expose a way for the Cancel button in the save bar to trigger the dialog.
  const handleCancelBar = () => {
    if (hasChanges) {
      pendingActionRef.current = null;
      setShowDiscardDialog(true);
    }
  };

  // Warn on browser tab close / hard refresh
  useEffect(() => {
    const handler = (e) => {
      if (hasChanges) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasChanges]);

  const showSaveBar = hasChanges;
  const currentTab = SETTINGS_TABS.find((tab) => tab.id === activeTab) || SETTINGS_TABS[0];
  const allChannelsOff = !draft.channels.web && !draft.channels.email && !draft.channels.emailFallback;
  const volumePct = Math.round(Math.min(1, Math.max(0, Number.isFinite(draft.soundVolume) ? draft.soundVolume : 1)) * 100);

  const renderNotificationsTab = () => (
    <div className="grid items-start gap-3 xl:grid-cols-2">
      <div className="min-w-0 space-y-3">
      <Group title="Channels" description="Where notifications are delivered. Applies to every module unless you override it below.">
        <SettingRow tutorial={tutorialStep("notification-channels", "Notification Channels", "Choose whether to receive live notifications in the portal. Email delivery can be configured below.")} label="Web notifications" description="Real-time notifications in the portal while you're online">
          <Toggle checked={draft.channels.web} onChange={(v) => setAllModuleChannel('web', v)} />
        </SettingRow>
        <SettingRow label="Email notifications" description="Always send an email, whether or not you're online">
          <Toggle checked={draft.channels.email} onChange={(v) => setAllModuleChannel('email', v)} />
        </SettingRow>
        <SettingRow label="Email fallback" description="Email only when you're offline or not connected to the portal">
          <Toggle checked={draft.channels.emailFallback} onChange={(v) => setAllModuleChannel('emailFallback', v)} />
        </SettingRow>
        {allChannelsOff && (
          <div className="py-2.5">
            <p className="m-0 rounded-md border border-warning-200 bg-warning-50 px-3 py-2 text-xs font-medium leading-snug text-warning-700 dark:border-warning-800 dark:bg-warning-900/20 dark:text-warning-300">
              All channels are off, so you won't receive any notifications. Turn on at least one.
            </p>
          </div>
        )}
      </Group>

      <Group title="Display" description="How notifications appear inside the portal.">
        <SettingRow tutorial={tutorialStep("notification-display", "Notification Display", "Turn on badges to see unread counts in the sidebar and header.")} label="Show badges" description="Unread count badges on the sidebar and header icons">
          <Toggle checked={draft.showBadges} onChange={(v) => set('showBadges', v)} />
        </SettingRow>
        <SettingRow label="Show banners" description="Pop-up banners when a new notification arrives">
          <Toggle checked={draft.showBanners} onChange={(v) => set('showBanners', v)} />
        </SettingRow>
      </Group>
      </div>

      <Group title="Per module" description="Fine-tune channels for each module." flush>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse text-xs">
            <thead className="bg-neutral-50 dark:bg-neutral-900/30">
              <tr>
                <th scope="col" className={`${TABLE_HEAD_CELL} text-left`}>Module</th>
                <th scope="col" className={`${TABLE_HEAD_CELL} w-20 text-center`}>Web</th>
                <th scope="col" className={`${TABLE_HEAD_CELL} w-20 text-center`}>Email</th>
                <th scope="col" className={`${TABLE_HEAD_CELL} w-28 text-center`}>Email fallback</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-700/50">
              {Object.entries(CHANNEL_MODULE_LABELS).map(([key, label]) => (
                <tr key={key} className="hover:bg-neutral-50 dark:hover:bg-neutral-700/20">
                  <th scope="row" className={`${TABLE_CELL} text-left font-medium text-secondary-700 dark:text-neutral-200`}>{label}</th>
                  {[
                    ['web', true],
                    ['email', false],
                    ['emailFallback', true],
                  ].map(([channel, fallback]) => (
                    <td key={channel} className={`${TABLE_CELL} text-center`}>
                      <input
                        type="checkbox"
                        aria-label={`${label}: ${channel === 'emailFallback' ? 'email fallback' : channel}`}
                        checked={draft.moduleChannels[key]?.[channel] ?? fallback}
                        onChange={(e) => setModuleChannel(key, channel, e.target.checked)}
                        className={TABLE_CHECKBOX}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Group>
    </div>
  );

  const renderSoundTab = () => (
    <div className="grid items-start gap-3 xl:grid-cols-2">
      <Group title="Notification sound">
        <SettingRow label="Enable notification sounds" description="Play a sound when a new notification arrives">
          <Toggle checked={draft.soundEnabled} onChange={(v) => set('soundEnabled', v)} />
        </SettingRow>
        <SettingRow tutorial={tutorialStep("sound", "Sound & Audio", "With notification sounds enabled, choose a sound and use the play button to preview it.")} label="Default sound" description="Choose the sound that plays for new notifications" disabled={!draft.soundEnabled}>
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Default notification sound"
              value={draft.notificationSound}
              onChange={(e) => set('notificationSound', e.target.value)}
              disabled={!draft.soundEnabled}
              className={`${CONTROL_SELECT} w-48 max-w-full`}
            >
              {AVAILABLE_SOUNDS.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
            <button
              type="button"
              title="Preview sound"
              aria-label="Preview sound"
              disabled={!draft.soundEnabled}
              onClick={() => playNotificationSound(draft.soundVolume, draft.notificationSound)}
              className={CONTROL_ICON_BUTTON}
            >
              <PlayIcon />
            </button>
          </div>
        </SettingRow>
        <SettingRow label="Volume" disabled={!draft.soundEnabled}>
          <div className="flex w-56 items-center gap-3">
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              aria-label="Sound volume"
              value={volumePct}
              onChange={(e) => set('soundVolume', Number(e.target.value) / 100)}
              disabled={!draft.soundEnabled}
              style={{ '--fill': `${volumePct}%` }}
              className="settings-volume-slider w-full"
            />
            <span className="w-10 text-right text-xs font-medium tabular-nums text-secondary-500 dark:text-neutral-300">
              {volumePct}%
            </span>
          </div>
        </SettingRow>
      </Group>

      <Group title="Per module" description="Turn sounds on or off and pick a sound for each module." flush>
        <div className={`overflow-x-auto ${draft.soundEnabled ? '' : 'opacity-50'}`}>
          <table className="w-full min-w-[420px] border-collapse text-xs">
            <thead className="bg-neutral-50 dark:bg-neutral-900/30">
              <tr>
                <th scope="col" className={`${TABLE_HEAD_CELL} text-left`}>Module</th>
                <th scope="col" className={`${TABLE_HEAD_CELL} w-16 text-center`}>On</th>
                <th scope="col" className={`${TABLE_HEAD_CELL} text-left`}>Sound</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-700/50">
              {Object.entries(MODULE_LABELS).map(([key, label]) => {
                const moduleOn = draft.soundEnabled && draft.soundByModule[key];
                return (
                  <tr key={key} className="hover:bg-neutral-50 dark:hover:bg-neutral-700/20">
                    <th scope="row" className={`${TABLE_CELL} text-left font-medium text-secondary-700 dark:text-neutral-200`}>{label}</th>
                    <td className={`${TABLE_CELL} text-center`}>
                      <span className="inline-flex align-middle">
                        <Toggle
                          checked={draft.soundByModule[key]}
                          onChange={(v) => setModuleSound(key, v)}
                          disabled={!draft.soundEnabled}
                        />
                      </span>
                    </td>
                    <td className={TABLE_CELL}>
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`${label} sound`}
                          value={draft.soundFileByModule[key]}
                          onChange={(e) => setModuleSoundFile(key, e.target.value)}
                          disabled={!moduleOn}
                          className={`${CONTROL_SELECT} w-44 max-w-full`}
                        >
                          <option value="synthesis">System Chime</option>
                          {AVAILABLE_SOUNDS.filter((s) => s.id !== 'synthesis').map((s) => (
                            <option key={s.id} value={s.id}>{s.label}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          title={`Preview ${label} sound`}
                          aria-label={`Preview ${label} sound`}
                          disabled={!moduleOn}
                          onClick={() => playNotificationSound(
                            draft.soundVolume,
                            draft.soundFileByModule[key],
                            draft.notificationSound,
                          )}
                          className={CONTROL_ICON_BUTTON}
                        >
                          <PlayIcon />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Group>
    </div>
  );

  const renderSecurityTab = () => (
    <Group tutorial={tutorialStep("security", "Security", "Use the available controls to update your password and manage account security.")} title="Account security" description="Protect your account. Changes here apply immediately (no Save needed).">
      <div id="staff-settings-totp"><TotpSettings /></div>
      <div id="staff-settings-password"><ChangePasswordSettings /></div>
    </Group>
  );

  const renderAppearanceTab = () => (
    <Group title="Display" description="Theme changes preview instantly; Save to keep them.">
      <SettingRow tutorial={tutorialStep("appearance", "Appearance", "Choose Light, Dark, or System to follow your device’s theme.")} label="Color theme" description="Light, dark, or follow your system">
        <div className={SEGMENT_TRACK}>
          {THEME_OPTIONS.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              aria-pressed={draft.themeMode === value}
              onClick={() => set('themeMode', value)}
              className={segmentButton(draft.themeMode === value)}
            >
              <Icon aria-hidden="true" className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </SettingRow>
      <SettingRow label="Font size" description="Base text size across the portal">
        <div className={SEGMENT_TRACK}>
          {FONT_SIZE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={draft.fontSize === opt.value}
              onClick={() => set('fontSize', opt.value)}
              className={segmentButton(draft.fontSize === opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </SettingRow>
      <SettingRow label="Minimized sidebar" description="Keep the sidebar collapsed by default">
        <Toggle checked={draft.compactSidebar} onChange={(v) => set('compactSidebar', v)} />
      </SettingRow>
    </Group>
  );

  const tabContent = {
    notifications: renderNotificationsTab,
    sound: renderSoundTab,
    security: renderSecurityTab,
    appearance: renderAppearanceTab,
  }[currentTab.id];

  return (
    <div data-tutorial-page="settings" data-tutorial-view="settings" className={`flex w-full flex-col gap-3 transition-all duration-200 ${hasChanges ? 'pb-24' : 'pb-4'}`}>
      <ModuleHeader
        title="Settings"
        description={currentTab.description}
        tabs={SETTINGS_TABS.map(({ id, label, Icon }) => ({
          key: id,
          label,
          icon: <Icon aria-hidden="true" className="h-4 w-4" />,
        }))}
        activeKey={currentTab.id}
        onChange={setActiveTab}
        tabsTutorial={tutorialStep("categories", "Settings categories", "Choose Notifications, Sound, Security, or Appearance to review the settings for that area.")}
        ariaLabel="Settings categories"
        actions={(
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-neutral-200 bg-neutral-50 px-3 text-sm font-medium text-secondary-700 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-600"
          >
            Reset to defaults
          </button>
        )}
      />

      {/* Active category — the header tab and top-bar breadcrumb already name it */}
      <div className="min-w-0">
        {tabContent()}
      </div>

      {/* ── Save Bar ── */}
      <div className={`sticky bottom-2 z-30 bg-white/95 dark:bg-neutral-800/95 backdrop-blur-md rounded-lg border border-primary-300 dark:border-primary-700 shadow-xl ring-1 ring-black/5 dark:ring-white/5 transition-all duration-300 ${
        showSaveBar
          ? 'opacity-100 scale-y-100 translate-y-0'
          : 'opacity-0 scale-y-95 translate-y-full pointer-events-none'
      }`}>
        <div className="flex items-center justify-between gap-4 px-4 py-2">
          <div className="flex min-h-8 items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-warning-500 animate-pulse" />
            <p className="text-xs font-medium text-warning-600 dark:text-warning-400 m-0 leading-tight">You have unsaved changes</p>
          </div>
          <div className="ml-auto flex items-center gap-2 self-center">
            <button
              type="button"
              onClick={handleCancelBar}
              className="h-8 px-3 text-xs font-medium rounded-md border border-neutral-200 dark:border-neutral-600 text-secondary-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="h-8 px-3 text-xs font-semibold rounded-md transition-colors bg-primary-500 text-white hover:bg-primary-600 shadow-sm"
            >
              Save changes
            </button>
          </div>
        </div>
      </div>

      {/* Navigation guard dialog */}
      {showDiscardDialog && (
        <DiscardDialog
          onCancel={handleCancelNav}
          onDiscard={handleDiscard}
          onApply={handleApplyAndGo}
        />
      )}
    </div>
  );
};

export default StaffSettings;
