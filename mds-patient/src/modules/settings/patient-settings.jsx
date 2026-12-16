import { usePatientRefresh } from '../../components/layout/patient-refresh';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useSettings } from '../../context/settings-context';
import TotpSettings from './totp-settings';
import ChangePasswordSettings from './change-password-settings';
import { Bell, BellRing, Check, LayoutGrid, Mail, Monitor, Moon, Palette, RotateCcw, Settings as SettingsIcon, ShieldCheck, Sun, TriangleAlert, Volume2 } from 'lucide-react';

/**
 * Unsaved-changes guard dialog
 */
const DiscardDialog = ({ onDiscard, onApply, onCancel }) => (
  <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
    <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-2xl border border-solid border-neutral-200 bg-white p-5 shadow-2xl dark:border-neutral-700 dark:bg-neutral-800 sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-500 text-white">
          <TriangleAlert className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <h3 className="m-0 text-base font-bold text-neutral-800 dark:text-neutral-100">Unsaved Changes</h3>
          <p className="m-0 mt-1 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
            You have unsaved changes. Would you like to apply them or discard?
          </p>
        </div>
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          className="cursor-pointer rounded-full border-0 bg-neutral-100 px-4 py-2.5 text-sm font-semibold text-neutral-700 transition-colors hover:bg-neutral-200 dark:bg-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-600"
        >
          Stay
        </button>
        <button
          type="button"
          onClick={onDiscard}
          className="cursor-pointer rounded-full border border-solid border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50 dark:border-red-800/60 dark:bg-neutral-800 dark:text-red-400 dark:hover:bg-red-950/40"
        >
          Discard
        </button>
        <button
          type="button"
          onClick={onApply}
          className="cursor-pointer rounded-full border-0 bg-primary-500 px-4 py-2.5 text-sm font-semibold text-neutral-800 transition-colors hover:bg-primary-600"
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
const Toggle = ({ checked, onChange, disabled, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-0 p-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 ${
      disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'
    } ${checked ? 'bg-primary-500' : 'bg-neutral-300 dark:bg-neutral-600'}`}
  >
    <span
      className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
        checked ? 'translate-x-[22px]' : 'translate-x-[2px]'
      }`}
    />
  </button>
);

/**
 * Yellow checkbox with a white tick (same look as the record forms)
 */
const ChannelCheck = ({ checked, onChange, label }) => (
  <label className="relative inline-flex h-8 w-8 cursor-pointer items-center justify-center">
    <input type="checkbox" aria-label={label} checked={checked} onChange={onChange} className="peer sr-only" />
    <span
      aria-hidden="true"
      className="grid h-5 w-5 place-items-center rounded-md border-2 border-solid border-neutral-300 bg-white text-transparent transition-colors peer-checked:border-primary-500 peer-checked:bg-primary-500 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-primary-500/40 dark:border-neutral-600 dark:bg-neutral-800"
    >
      <Check className="h-3.5 w-3.5" strokeWidth={3.5} />
    </span>
  </label>
);

/**
 * Card that groups related settings (same structure as the staff Settings page).
 */
const Group = ({ icon: Icon, tone, title, description, children, flush = false }) => (
  <section className="overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800">
    <div className="flex items-center gap-3 border-0 border-b border-solid border-neutral-200 px-4 py-3.5 dark:border-neutral-700 sm:px-5">
      <span aria-hidden="true" className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white shadow-sm ${tone}`}>
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0">
        <h3 className="m-0 text-base font-bold leading-tight text-neutral-800 dark:text-neutral-100">{title}</h3>
        {description && <p className="m-0 mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">{description}</p>}
      </div>
    </div>
    <div className={flush ? '' : 'divide-y divide-neutral-100 px-4 dark:divide-neutral-700 sm:px-5'}>
      {children}
    </div>
  </section>
);

/**
 * Settings row: label + description on the left, control on the right.
 * `stack` puts a wide control under the label on phones.
 */
const SettingRow = ({ label, description, children, stack = false, disabled = false }) => (
  <div className={`flex gap-3 py-3.5 ${stack ? 'flex-col sm:flex-row sm:items-center sm:justify-between sm:gap-4' : 'items-center justify-between gap-4'} ${disabled ? 'opacity-50' : ''}`}>
    <div className="min-w-0 flex-1">
      <p className="m-0 text-sm font-semibold leading-tight text-neutral-800 dark:text-neutral-100">{label}</p>
      {description && <p className="m-0 mt-1 text-xs leading-snug text-neutral-500 dark:text-neutral-400">{description}</p>}
    </div>
    <div className={stack ? 'w-full sm:w-auto sm:shrink-0' : 'shrink-0'}>{children}</div>
  </div>
);

const CHANNEL_MODULE_LABELS = {
  appointments:     'Appointments',
  healthChat:       'Health Chat',
  medicineRequests: 'Medicine Requests',
  documents:        'Documents',
  emr:              'EMR Updates',
  general:          'General / Announcements',
};

// One page per category instead of one long scroll (same as staff Settings)
const SETTINGS_TABS = [
  { id: 'notifications', label: 'Notifications', description: 'Choose where you get notified and what is shown.', Icon: Bell },
  { id: 'sound', label: 'Sound', description: 'Notification sounds and volume.', Icon: Volume2 },
  { id: 'security', label: 'Security', description: 'Two-factor authentication and password.', Icon: ShieldCheck },
  { id: 'appearance', label: 'Appearance', description: 'Theme and font size.', Icon: Palette },
];

const SEGMENT_TRACK = 'grid w-full grid-cols-3 gap-1 rounded-full bg-neutral-100 p-1 dark:bg-neutral-700 sm:inline-grid sm:w-auto';
const segmentButton = (active) => `flex cursor-pointer items-center justify-center gap-1.5 rounded-full border-0 px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 ${
  active
    ? 'bg-primary-500 text-neutral-800 shadow-sm'
    : 'bg-transparent text-neutral-600 hover:bg-white dark:text-neutral-300 dark:hover:bg-neutral-700'
}`;

const THEME_OPTIONS = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
];

const FONT_SIZE_OPTIONS = [
  { value: 'small', label: 'Small' },
  { value: 'default', label: 'Default' },
  { value: 'large', label: 'Large' },
];
const THEME_SWITCH_ANIMATION_MS = 260;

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
 * Patient Settings Page
 */
const PatientSettings = () => {
  const { settings: savedSettings, updateSettings, reloadSettings, DEFAULT_SETTINGS } = useSettings();

  // Local draft state — only committed on save
  const [draft, setDraft] = useState(() => structuredClone(savedSettings));
  const [saved, setSaved] = useState(false);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);
  // Track if user has interacted with any control
  const [hasUserInteracted, setHasUserInteracted] = useState(false);
  // Active settings category (same tabs as the staff Settings page)
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || SETTINGS_TABS[0].id;
  const setActiveTab = (id) => setSearchParams((params) => {
    const next = new URLSearchParams(params);
    if (id === SETTINGS_TABS[0].id) next.delete('tab');
    else next.set('tab', id);
    return next;
  }, { replace: true });
  // 'back' = user hit browser back; null = user clicked Cancel in save bar
  const pendingActionRef = useRef(null);

  // Sync draft when savedSettings change externally (e.g. another tab)
  useEffect(() => {
    setDraft(structuredClone(savedSettings));
    setHasUserInteracted(false); // Reset when settings reload
  }, [savedSettings]);

  // Use BOTH: object comparison AND interaction tracking
  const hasChanges = hasUserInteracted && !deepEqual(draft, savedSettings);
  
  usePatientRefresh(() => hasChanges ? undefined : reloadSettings());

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
    let cleanupTimer = 0;

    const applyTheme = (mode) => {
      const root = document.documentElement;
      const nextIsDark = mode === 'dark'
        || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

      if (cleanupTimer) {
        window.clearTimeout(cleanupTimer);
      }

      root.classList.add('theme-switching');
      root.classList.toggle('dark', nextIsDark);

      cleanupTimer = window.setTimeout(() => {
        root.classList.remove('theme-switching');
      }, THEME_SWITCH_ANIMATION_MS);
    };

    applyTheme(draft.themeMode);

    return () => {
      if (cleanupTimer) {
        window.clearTimeout(cleanupTimer);
      }
      applyTheme(savedThemeModeRef.current);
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
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <div className="min-w-0 space-y-4">
        <Group icon={Mail} tone="bg-blue-500" title="Channels" description="Where notifications are delivered. Applies to every module unless you change it below.">
          <SettingRow label="Web notifications" description="Real-time notifications in the portal while you're online">
            <Toggle label="Web notifications" checked={draft.channels.web} onChange={(v) => setAllModuleChannel('web', v)} />
          </SettingRow>
          <SettingRow label="Email notifications" description="Always send an email, whether or not you're online">
            <Toggle label="Email notifications" checked={draft.channels.email} onChange={(v) => setAllModuleChannel('email', v)} />
          </SettingRow>
          <SettingRow label="Email fallback" description="Email only when you're offline or not connected to the portal">
            <Toggle label="Email fallback" checked={draft.channels.emailFallback} onChange={(v) => setAllModuleChannel('emailFallback', v)} />
          </SettingRow>
          {allChannelsOff && (
            <div className="py-3">
              <p className="m-0 flex items-start gap-2 rounded-xl border border-solid border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium leading-snug text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                <TriangleAlert aria-hidden="true" className="mt-px h-4 w-4 shrink-0 text-amber-500" />
                All channels are off, so you won't receive any notifications. Turn on at least one.
              </p>
            </div>
          )}
        </Group>

        <Group icon={BellRing} tone="bg-purple-500" title="Display" description="How notifications appear inside the portal.">
          <SettingRow label="Show badges" description="Unread count badges on the sidebar and header icons">
            <Toggle label="Show badges" checked={draft.showBadges} onChange={(v) => set('showBadges', v)} />
          </SettingRow>
          <SettingRow label="Show banners" description="Pop-up banners when a new notification arrives">
            <Toggle label="Show banners" checked={draft.showBanners} onChange={(v) => set('showBanners', v)} />
          </SettingRow>
        </Group>
      </div>

      <Group icon={LayoutGrid} tone="bg-green-600" title="Per module" description="Fine-tune channels for each module." flush>
        <table className="w-full border-collapse text-xs">
          <thead className="bg-neutral-100/70 dark:bg-neutral-700/60">
            <tr>
              <th scope="col" className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400 sm:px-5">Module</th>
              <th scope="col" className="w-14 px-1 py-2.5 text-center text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400 sm:w-20">Web</th>
              <th scope="col" className="w-14 px-1 py-2.5 text-center text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400 sm:w-20">Email</th>
              <th scope="col" className="w-16 px-1 py-2.5 pr-3 text-center text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400 sm:w-28 sm:pr-5">
                <span className="sm:hidden">Fallback</span>
                <span className="hidden sm:inline">Email fallback</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-700">
            {Object.entries(CHANNEL_MODULE_LABELS).map(([key, label]) => (
              <tr key={key} className="hover:bg-neutral-50 dark:hover:bg-neutral-700/40">
                <th scope="row" className="px-4 py-1.5 text-left text-sm font-medium text-neutral-800 dark:text-neutral-100 sm:px-5">{label}</th>
                {[
                  ['web', true],
                  ['email', false],
                  ['emailFallback', true],
                ].map(([channel, fallback]) => (
                  <td key={channel} className={`px-1 py-1.5 text-center ${channel === 'emailFallback' ? 'pr-3 sm:pr-5' : ''}`}>
                    <ChannelCheck
                      label={`${label}: ${channel === 'emailFallback' ? 'email fallback' : channel}`}
                      checked={draft.moduleChannels[key]?.[channel] ?? fallback}
                      onChange={(e) => setModuleChannel(key, channel, e.target.checked)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Group>
    </div>
  );

  const renderSoundTab = () => (
    <Group icon={Volume2} tone="bg-amber-500" title="Notification sound" description="Control notification sounds for the portal.">
      <SettingRow label="Enable notification sounds" description="Play a sound when a new notification arrives">
        <Toggle label="Enable notification sounds" checked={draft.soundEnabled} onChange={(v) => set('soundEnabled', v)} />
      </SettingRow>
      <SettingRow label="Volume" description="How loud the notification sound is" stack disabled={!draft.soundEnabled}>
        <div className="flex w-full items-center gap-3 sm:w-64">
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
            className="settings-volume-slider w-full disabled:cursor-not-allowed"
          />
          <span className="w-11 shrink-0 text-right text-sm font-semibold tabular-nums text-neutral-700 dark:text-neutral-200">
            {volumePct}%
          </span>
        </div>
      </SettingRow>
    </Group>
  );

  const renderSecurityTab = () => (
    <Group icon={ShieldCheck} tone="bg-green-600" title="Account security" description="Protect your account. Changes here apply right away (no Save needed).">
      <TotpSettings />
      <ChangePasswordSettings />
    </Group>
  );

  const renderAppearanceTab = () => (
    <Group icon={Palette} tone="bg-purple-500" title="Display" description="Theme changes preview instantly; Save to keep them.">
      <SettingRow label="Color theme" description="Light, dark, or follow your device" stack>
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
      <SettingRow label="Font size" description="Base text size across the portal" stack>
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
    </Group>
  );

  const tabContent = {
    notifications: renderNotificationsTab,
    sound: renderSoundTab,
    security: renderSecurityTab,
    appearance: renderAppearanceTab,
  }[currentTab.id];

  return (
    <div className={`space-y-4 transition-all duration-200 sm:space-y-5 ${hasChanges ? 'pb-28 sm:pb-24' : 'pb-4'}`}>
      {/* Header Banner (same style as the other pages) */}
      <header className="relative overflow-hidden rounded-2xl bg-primary-500 dark:bg-neutral-800 dark:ring-1 dark:ring-inset dark:ring-neutral-600 px-5 py-5 sm:px-7 sm:py-6">
        <span aria-hidden="true" className="absolute -right-8 -top-12 h-40 w-40 rounded-full bg-white/25 dark:bg-white/5" />
        <span aria-hidden="true" className="absolute -bottom-16 right-24 h-32 w-32 rounded-full bg-white/20 dark:bg-white/5" />
        <div className="relative flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="m-0 inline-flex items-center gap-1.5 rounded-full bg-white/25 dark:bg-primary-500/15 dark:text-primary-400 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-white">
              <SettingsIcon aria-hidden="true" className="h-3 w-3" />
              Your preferences
            </p>
            <h1 className="m-0 mt-2 font-heading text-2xl font-bold leading-tight text-white dark:text-white sm:text-3xl">Settings</h1>
            <p className="m-0 mt-1 text-sm text-white/90 dark:text-neutral-300">Customize your patient portal. Saved to your account.</p>
          </div>
          <div className="flex shrink-0 items-center gap-4">
            <div aria-hidden="true" className="mr-2 hidden items-center gap-3 lg:flex">
              <span className="grid h-12 w-12 -rotate-12 place-items-center rounded-2xl bg-white dark:bg-neutral-700 text-blue-500 shadow-md dark:text-blue-400"><Bell className="h-6 w-6" /></span>
              <span className="grid h-16 w-16 place-items-center rounded-2xl bg-white dark:bg-neutral-700 text-primary-600 shadow-md dark:text-primary-400"><SettingsIcon className="h-8 w-8" /></span>
              <span className="grid h-12 w-12 rotate-12 place-items-center rounded-2xl bg-white dark:bg-neutral-700 text-green-500 shadow-md dark:text-green-400"><ShieldCheck className="h-6 w-6" /></span>
            </div>
          </div>
        </div>
      </header>

      {/* Category tabs + reset */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav aria-label="Settings categories" className="grid grid-cols-4 gap-1 rounded-2xl border border-solid border-neutral-200 bg-white p-1.5 dark:border-neutral-700 dark:bg-neutral-800 sm:inline-flex">
          {SETTINGS_TABS.map(({ id, label, Icon }) => {
            const active = currentTab.id === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveTab(id)}
                className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-0 px-1 py-2 text-[11px] font-semibold transition-colors sm:flex-row sm:gap-2 sm:px-4 sm:text-sm ${
                  active
                    ? 'bg-primary-500 text-neutral-800 shadow-sm'
                    : 'bg-transparent text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-600'
                }`}
              >
                <Icon aria-hidden="true" className="h-4 w-4" />
                {label}
              </button>
            );
          })}
        </nav>
        <div className="flex items-center justify-between gap-3 sm:justify-end">
          <p className="m-0 text-xs text-neutral-500 dark:text-neutral-400 sm:hidden">{currentTab.description}</p>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-solid border-neutral-200 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-700 transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700 sm:text-sm"
          >
            <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
            Reset to defaults
          </button>
        </div>
      </div>

      {/* Active category */}
      <div className="min-w-0">
        {tabContent()}
      </div>

      {/* ── Save Bar ── */}
      <div className={`sticky bottom-3 z-30 rounded-2xl border border-solid border-primary-300 bg-white/95 shadow-xl ring-1 ring-black/5 backdrop-blur-md transition-all duration-300 dark:border-primary-500/40 dark:bg-neutral-800/95 dark:ring-white/5 ${
        showSaveBar
          ? 'translate-y-0 scale-y-100 opacity-100'
          : 'pointer-events-none translate-y-full scale-y-95 opacity-0'
      }`}>
        <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 animate-pulse rounded-full bg-amber-500" />
            <p className="m-0 text-sm font-semibold leading-tight text-amber-700 dark:text-amber-300">You have unsaved changes</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancelBar}
              className="flex-1 cursor-pointer rounded-full border-0 bg-neutral-100 px-4 py-2.5 text-sm font-semibold text-neutral-700 transition-colors hover:bg-neutral-200 dark:bg-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-600 sm:flex-none"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="flex-1 cursor-pointer rounded-full border-0 bg-primary-500 px-5 py-2.5 text-sm font-semibold text-neutral-800 transition-colors hover:bg-primary-600 sm:flex-none"
            >
              Save Changes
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

export default PatientSettings;
