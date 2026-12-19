import { NotificationActions } from '@mdsystem/core/web/notification-history';
import { tutorialStep } from '../../tutorial/tutorial-steps';
import React, { useState, useRef, useEffect } from 'react';
import { useTutorial } from '../../tutorial/TutorialProvider';
import { useLocation, useNavigate } from 'react-router-dom';
import { useStaffNotifications } from '../../modules/notification/notification-context';
import { useSettings } from '../../context/settings-context';
import { usePatientTabs } from '../../context/patient-tabs-context';
import { useStaffProfile } from '../../hooks/use-staff-profile';
import { usePermissions } from '../../context/permissions-context';
import { formatBranchLabel } from '../../utils/branch-utils';
import { logoutStaffSession } from '../../services/auth-session-service';
import { usePageCrumb } from './page-crumb-context';
import FAQsModal from '../help-support/faqs-modal';
import StaffAccountModal from '../profile/staff-account-modal';
import { Sliders, Lock, ShieldCheck, Activity } from 'lucide-react';

function formatRelativeTime(iso) {
  const date = new Date(iso);
  const now = new Date();

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfThisWeek = new Date(startOfToday);
  startOfThisWeek.setDate(startOfToday.getDate() - 6); // 7-day window (Mon-Sun relative to today)

  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  if (date >= startOfToday) {
    // Same calendar day → show time only (e.g. "2:30 PM")
    return timeStr;
  }

  if (date >= startOfThisWeek) {
    // Within the last 7 days → show day abbreviation + time (e.g. "Mon 2:30 PM")
    const dayStr = date.toLocaleDateString([], { weekday: 'short' });
    return `${dayStr} ${timeStr}`;
  }

  // Older than a week → show date (e.g. "Jan 23, 2026")
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * Staff Top Bar Component
 * Contains page title, search, notifications, and user menu
 */
const StaffTopBar = ({ onMenuClick }) => {
  const location = useLocation();
  const tutorial = useTutorial();
  const avatarRef = useRef(null);
  const { crumb } = usePageCrumb();
  const navigate = useNavigate();
  const [showNotifications, setShowNotifications] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [userMenuPanel, setUserMenuPanel] = useState('main');
  const [staffActiveModal, setStaffActiveModal] = useState(null);
  const [activeNotifTab, setActiveNotifTab] = useState('all');

  const { notifications, unreadCount, markAsRead, markAsUnread, deleteNotification, markAllAsRead, setInventoryAction, inventoryAlerts, unseenInventoryCount, markInventoryAlertsAsSeen } = useStaffNotifications();
  const { settings, updateSettings } = useSettings();
  const { profile } = useStaffProfile();
  const { isAdmin, hasPermission, isLoading: permissionsLoading, searchPatientPermissionFlags } = usePermissions();
  const { clearTabs } = usePatientTabs();
  const { themeMode } = settings;
  const displayUnreadCount = settings.showBadges ? unreadCount : 0;
  const displayName = [profile?.firstName, profile?.lastName]
    .filter(Boolean)
    .join(' ')
    .trim() || profile?.fullName || profile?.name || 'Staff Member';

  const handleNotifClick = (notif) => {
    const moduleId = { record: 'pendingRequests', appointment: 'appointments', medicine: 'inventory', chat: 'healthChat' }[notif.type];
    if (moduleId && (permissionsLoading || !hasPermission(moduleId))) return;
    if (notif.type === 'document' && (permissionsLoading || !searchPatientPermissionFlags?.document_allow_view)) return;

    markAsRead(notif.id);
    if (!notif.route) return;
    setShowNotifications(false);
    const patientId = notif.patientId ?? notif.routeState?.patientId;
    const route = notif.type === 'document' && patientId
      ? `/patient/${encodeURIComponent(patientId)}?tab=documents`
      : notif.route;
    const state = notif.type === 'appointment' ? { section: 'queue' } : notif.routeState;
    navigate(route, { state });
  };

  const notifRef = useRef(null);
  const userMenuRef = useRef(null);

  // Apply theme — handled by SettingsProvider; nothing here

  // Page title = module name on every page (the active tab is added as a breadcrumb).
  const getPageTitle = () => {
    const path = location.pathname;
    if (path === '/' || path === '') return 'Dashboard';
    if (path.includes('/health-chat')) return 'Health Chat';
    if (path.includes('/search')) return 'Search Patient';
    if (path.includes('/patient')) return 'Patient Record';
    if (path.includes('/pending')) return 'Record Requests';
    if (path.includes('/appointments')) return 'Appointments';
    if (path.includes('/analytics')) return 'Analytics';
    if (path.includes('/inventory')) return 'Inventory';
    if (path.includes('/announcements')) return 'Announcements';
    if (path.includes('/notifications')) return 'Notifications';
    if (path.includes('/settings/roles')) return 'Management';
    if (path.includes('/settings')) return 'Settings';
    if (path === '/about-us') return 'About Us';
    return 'Staff Portal';
  };

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setShowNotifications(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
        setShowUserMenu(false);
        setUserMenuPanel('main');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const toggleTheme = () => {
    updateSettings((prev) => {
      const order = ['light', 'dark', 'system'];
      const next = order[(order.indexOf(prev.themeMode) + 1) % order.length];
      return { ...prev, themeMode: next };
    });
  };

  const getThemeIcon = () => {
    if (themeMode === 'dark') {
      return (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
        </svg>
      );
    }
    if (themeMode === 'light') {
      return (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
        </svg>
      );
    }
    return (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
      </svg>
    );
  };

  return (
    <>
    <header data-tutorial-shell="" data-tutorial-view="staff-top-bar" className="h-14 bg-white dark:bg-neutral-800 border-b border-neutral-200 dark:border-neutral-700 flex items-center justify-between px-4 sticky top-0 z-20">
      {/* Left: Menu + Title */}
      <div className="flex items-center gap-3">
        {/* Mobile Menu Button */}
        <button
          aria-label="Open staff navigation"
          {...tutorialStep("menu", "Staff navigation", "Open this menu to move between the workspaces available to you.")}
          onClick={onMenuClick}
          className="md:hidden p-1.5 rounded-md text-secondary-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-700"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        
        <nav aria-label="Breadcrumb" className="min-w-0">
          <ol className="flex items-center gap-1.5 m-0 p-0 list-none text-base leading-none">
            <li className={crumb ? 'text-secondary-500 dark:text-neutral-400 font-medium' : 'font-semibold text-secondary-800 dark:text-white'}>
              {getPageTitle()}
            </li>
            {crumb && (
              <>
                <li aria-hidden="true" className="text-secondary-400 dark:text-neutral-500">›</li>
                <li aria-current="page" className="font-semibold text-secondary-800 dark:text-white truncate">{crumb}</li>
              </>
            )}
          </ol>
        </nav>
      </div>

      {/* Right: Actions */}
      <div className="flex items-center gap-2">
        {/* Notifications */}
        <div className="relative" ref={notifRef}>
          <button
            aria-label="Notifications"
            {...tutorialStep("notifications", "Notifications", "Open the bell to see updates. Choose a category to narrow the list or open an alert to go to its workspace.")}
            onClick={() => {
              const opening = !showNotifications;
              setShowNotifications(opening);
            }}
            className="p-1.5 rounded-md text-secondary-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-700 relative"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
            </svg>
            {displayUnreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-error-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center shadow-md ring-2 ring-white dark:ring-neutral-800 leading-none">
                {displayUnreadCount > 99 ? '99+' : displayUnreadCount}
              </span>
            )}
          </button>

          {/* Notifications Dropdown */}
          {showNotifications && (() => {
            const canSee = (moduleId) => !permissionsLoading && hasPermission(moduleId);
            const canSeeRecords = canSee('pendingRequests');
            const canSeeDocuments = !permissionsLoading && searchPatientPermissionFlags?.document_allow_view;
            const canSeeInventory = canSee('inventory');
            const tabs = [
              { key: 'all', label: 'All', visible: true, matches: () => true },
              { key: 'requests', label: 'Requests', visible: canSeeRecords || canSeeDocuments,
                matches: (n) => (canSeeRecords && n.type === 'record') || (canSeeDocuments && n.type === 'document') },
              { key: 'appointment', label: 'Appointments', visible: canSee('appointments'), matches: (n) => n.type === 'appointment' },
              { key: 'inventory', label: 'Inventory', visible: canSeeInventory, matches: (n) => n.type === 'medicine' },
              { key: 'chat', label: 'Chats', visible: canSee('healthChat'), matches: (n) => n.type === 'chat' },
              { key: 'general', label: 'Others', visible: true, matches: (n) => n.type === 'general' || n.type === 'automation' },
            ].filter((tab) => tab.visible).map((tab) => {
              const items = notifications.filter(tab.matches);
              const count = items.filter((n) => n.unread).length + (tab.key === 'inventory' || tab.key === 'all' ? unseenInventoryCount : 0);
              return { ...tab, items, count };
            });
            const activeTab = tabs.find((tab) => tab.key === activeNotifTab) ?? tabs[0];
            const resolvedTab = activeTab.key;

            return (
              <div className="absolute right-0 mt-2 w-[min(400px,calc(100vw-1rem))] max-h-[min(80vh,520px)] bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700 shadow-lg z-50 flex flex-col overflow-hidden">
                {/* Header */}
                <div className="px-3 py-2.5 border-b border-neutral-200 dark:border-neutral-700 flex items-center justify-between bg-white dark:bg-neutral-800 shrink-0">
                  <p className="m-0 text-sm font-semibold text-neutral-900 dark:text-white">Notifications</p>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        markAllAsRead();
                        if (canSeeInventory) markInventoryAlertsAsSeen();
                      }}
                      className="rounded px-1 text-[11px] font-medium text-primary-900 dark:text-primary-400 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500"
                    >
                      Mark all read
                    </button>
                  )}
                </div>

                {/* Notifications-disabled banner */}
                {!settings.channels?.web && (
                  <div className="px-4 py-2 bg-amber-50 dark:bg-amber-950/20 border-b-[0.5px] border-amber-200 dark:border-amber-700/50 shrink-0">
                    <p className="text-[11px] text-amber-700 dark:text-amber-200 font-medium">
                      Web notifications are disabled.{' '}
                      <button
                        onClick={() => { setShowNotifications(false); navigate('/settings'); }}
                        className="underline hover:text-amber-900 dark:hover:text-amber-100"
                      >
                        Enable in Settings
                      </button>
                    </p>
                  </div>
                )}

                {/* Tabs — text labels with unread counts; scroll sideways if they don't fit */}
                <div role="tablist" aria-label="Notification categories" className="flex min-w-0 shrink-0 gap-0.5 overflow-x-auto border-b border-neutral-200 bg-white px-1.5 dark:border-neutral-700 dark:bg-neutral-800 [scrollbar-width:none]">
                  {tabs.map((tab) => {
                    const isActiveTab = resolvedTab === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        role="tab"
                        aria-selected={isActiveTab}
                        onClick={(event) => {
                          setActiveNotifTab(tab.key);
                          event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                        }}
                        className={`relative flex shrink-0 items-center gap-1.5 whitespace-nowrap px-2 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary-500 after:absolute after:inset-x-1.5 after:bottom-0 after:h-0.5 after:rounded-full after:content-[''] ${
                          isActiveTab
                            ? 'text-navigation-ink dark:text-[#fff] after:bg-navigation dark:after:bg-primary-500'
                            : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 after:bg-transparent'
                        }`}
                      >
                        {tab.label}
                        {tab.count > 0 && (
                          <span className="inline-flex min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 py-0.5 text-[10px] font-semibold leading-none text-white">
                            {tab.count > 99 ? '99+' : tab.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Tab Content */}
                <div className="min-h-[min(156px,25vh)] max-h-[320px] overflow-y-auto flex-1 bg-white dark:bg-neutral-800">

                  {(resolvedTab === 'inventory' || (resolvedTab === 'all' && inventoryAlerts.length > 0)) && (
                    inventoryAlerts.length === 0 ? (activeTab.items.length ? null : (
                      <div className="flex flex-col items-center justify-center py-6 text-center px-4">
                        <div className="p-1.5 rounded-full bg-emerald-100 dark:bg-emerald-900/30 mb-1.5">
                          <svg className="w-5 h-5 text-emerald-600 dark:text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                          </svg>
                        </div>
                        <p className="text-xs font-medium text-neutral-700 dark:text-neutral-300">All clear</p>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">No inventory alerts at this time.</p>
                      </div>
                    )) : (
                      <div className="divide-y-[0.5px] divide-neutral-200 dark:divide-neutral-700">
                        {inventoryAlerts.map((alert) => {
                          const isLowStock = alert.notificationType === 'low-stock';
                          const daysLeft = Number.isFinite(Number(alert.daysLeft)) ? Number(alert.daysLeft) : null;
                          const dotColor = isLowStock ? 'bg-[#BA7517]' : 'bg-red-500';
                          const label = isLowStock ? 'Low stock' : 'Expiring';
                          const quantity = Number.isFinite(Number(alert.currentQuantity)) ? Number(alert.currentQuantity) : null;
                          const location = alert.location || alert.locationName || '—';
                          const batch = alert.batchNumber ? `Batch ${alert.batchNumber}` : 'Batch —';
                          const metaLine = isLowStock
                            ? `${quantity ?? '—'} unit${quantity === 1 ? '' : 's'} · ${location} · ${batch}`
                            : `${daysLeft !== null ? (daysLeft < 0 ? `expired ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} ago` : `expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`) : 'expires soon'} · ${batch} · ${location}`;
                          const rowStamp = isLowStock
                            ? 'now'
                            : daysLeft !== null
                            ? (daysLeft < 0 ? 'urgent' : `${daysLeft}d`)
                            : 'soon';

                          return (
                            <div key={alert.id}>
                            <button
                              type="button"
                              onClick={() => {
                                if (permissionsLoading || !hasPermission('inventory')) return;
                                setInventoryAction(alert.id, 'read');
                                setShowNotifications(false);
                                navigate('/inventory', { state: { section: 'items' } });
                              }}
                              className="w-full text-left px-4 py-2.5 hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors"
                            >
                              <div className="flex items-start gap-2.5">
                                <span className={`mt-1.5 w-[7px] h-[7px] rounded-full shrink-0 ${dotColor}`} />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-start justify-between gap-2 mb-0.5">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <p className="text-[13px] font-medium text-neutral-900 dark:text-white truncate leading-tight m-0">{alert.itemName}</p>
                                      <span className={`text-[10px] font-medium px-2 py-[1px] rounded-[20px] shrink-0 ${isLowStock ? 'bg-amber-50 dark:bg-amber-950/30 text-[#BA7517] dark:text-amber-300 border border-amber-200 dark:border-amber-700/50' : 'bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-300 border border-red-200 dark:border-red-700/50'}`}>
                                        {label}
                                      </span>
                                    </div>
                                    <span className="text-[10px] text-neutral-400 dark:text-neutral-500 shrink-0">{rowStamp}</span>
                                  </div>
                                  <p className="text-[11.5px] text-neutral-500 dark:text-neutral-400 truncate leading-snug m-0">
                                    {metaLine}
                                  </p>
                                </div>
                              </div>
                            </button>
                            <NotificationActions notice={alert}
                              markAsRead={id => setInventoryAction(id, 'read')}
                              markAsUnread={id => setInventoryAction(id, 'unread')}
                              deleteNotification={id => setInventoryAction(id, 'deleted')} />
                            </div>
                          );
                        })}
                      </div>
                    )
                  )}

                  {activeTab.items.length > 0 ? (
                    <div className="divide-y divide-neutral-100 dark:divide-neutral-700">
                      {activeTab.items.map((notif) => (
                        <div key={notif.id}>
                        <button type="button" onClick={() => handleNotifClick(notif)}
                          className="w-full px-4 py-2.5 text-left transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-700">
                          <span className="flex items-start gap-2.5">
                            <span aria-hidden="true" className={`mt-1.5 h-[7px] w-[7px] shrink-0 rounded-full ${notif.unread ? 'bg-blue-500' : 'bg-neutral-400'}`} />
                            <span className="min-w-0 flex-1">
                              <span className="mb-0.5 flex items-start justify-between gap-2">
                                <span className="text-[13px] font-medium leading-tight text-neutral-900 dark:text-white">{notif.title}</span>
                                <span className="shrink-0 text-[10px] text-neutral-500 dark:text-neutral-400">{formatRelativeTime(notif.time)}</span>
                              </span>
                              <span className="block whitespace-pre-wrap break-words text-[11.5px] leading-snug text-neutral-600 dark:text-neutral-400">{notif.message}</span>
                            </span>
                          </span>
                        </button>
                        <NotificationActions notice={notif} markAsRead={markAsRead} markAsUnread={markAsUnread} deleteNotification={deleteNotification} />
                        </div>
                      ))}
                    </div>
                  ) : resolvedTab !== 'inventory' && !(resolvedTab === 'all' && inventoryAlerts.length) && (
                    <p className="px-4 py-8 text-center text-xs text-neutral-500 dark:text-neutral-400">No notifications in this category.</p>
                  )}
                </div>

                {/* Footer */}
                <div className="px-4 py-2.5 border-t-[0.5px] border-neutral-200 dark:border-neutral-700 shrink-0 bg-white dark:bg-neutral-800 flex items-center justify-end gap-3">
                  <span className="text-[10px] text-neutral-500 dark:text-neutral-400">{activeTab.count} unread</span>
                </div>
              </div>
            );
          })()}
        </div>

        {/* User Menu */}
        <div className="relative" ref={userMenuRef}>
          <button
            ref={avatarRef}
            aria-label="Profile menu"
            aria-expanded={showUserMenu}
            {...tutorialStep("profile", "Profile menu", "Open your profile menu to view your profile, change the theme, open Settings, or choose Show Tutorial to revisit this workspace.")}
            onClick={() => { setShowUserMenu(!showUserMenu); setUserMenuPanel('main'); }}
            className="flex items-center gap-2 p-1 rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-700"
          >
            <div className="w-7 h-7 bg-primary-500 rounded-full flex items-center justify-center text-[#fff] text-xs font-medium">
              {profile?.firstName?.[0] ?? profile?.email?.[0]?.toUpperCase() ?? 'S'}
            </div>
            <svg className="w-4 h-4 text-secondary-500 dark:text-neutral-400 hidden sm:block" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {/* User Dropdown */}
          {showUserMenu && (
            <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-neutral-800 rounded-lg shadow-lg border border-neutral-200 dark:border-neutral-700 overflow-hidden z-50">
              {/* Main Panel */}
              <div className={`
                transition-transform duration-300 ease-in-out bg-white dark:bg-neutral-800
                ${userMenuPanel === 'main' ? 'translate-x-0 relative' : '-translate-x-full absolute top-0 left-0 w-full opacity-0 pointer-events-none'}
              `}>
                {/* User profile header with avatar */}
                <div className="flex items-center gap-2.5 px-3 py-2 border-b border-neutral-200 dark:border-neutral-700">
                  <div className="w-10 h-10 rounded-full bg-primary-500 flex items-center justify-center text-[#fff] text-sm font-semibold flex-shrink-0">
                    {profile?.firstName?.[0] ?? profile?.email?.[0]?.toUpperCase() ?? 'S'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-secondary-800 dark:text-white truncate leading-tight m-0" title={displayName}>
                      {displayName}
                    </p>
                    {profile?.email && (
                      <p className="text-xs text-secondary-500 dark:text-neutral-400 truncate leading-tight mt-0.5 mb-0" title={profile.email}>
                        {profile.email}
                      </p>
                    )}
                    {(isAdmin || profile?.role || profile?.branch) && (
                      <div className="flex items-center gap-1.5 flex-wrap mt-1">
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400 truncate" title={isAdmin ? 'Admin' : (profile?.role ?? '')}>
                          {isAdmin ? 'Admin' : (profile?.role ?? '—')}
                        </span>
                        {profile?.branch && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-700 text-secondary-600 dark:text-neutral-300">
                            {formatBranchLabel(profile.branch)}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <div className="py-1">
                  <button type="button" onClick={() => { setShowUserMenu(false); setStaffActiveModal('profile'); }} className="w-full px-3 py-2 text-left text-sm text-secondary-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-700">
                    Profile
                  </button>
                  <button
                    onClick={() => setUserMenuPanel('settings')}
                    className="w-full px-3 py-2 text-left text-sm text-secondary-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-700 flex items-center justify-between"
                  >
                    <span>Settings</span><span aria-hidden="true">&#8250;</span>
                  </button>
                  <button
                    onClick={() => setUserMenuPanel('help')}
                    className="w-full px-3 py-2 text-left text-sm text-secondary-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-700 flex items-center justify-between"
                  >
                    <span>Help &amp; Support</span>
                    <svg className="w-4 h-4 text-secondary-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowUserMenu(false); setUserMenuPanel('main'); navigate('/about-us'); }}
                    className="w-full px-3 py-2 text-left text-sm text-secondary-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-700"
                  >
                    About Us
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); toggleTheme(); }}
                    className="w-full px-3 py-2 text-left text-sm text-secondary-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-700 flex items-center justify-between"
                    title={`Theme: ${themeMode}`}
                  >
                    <span>Theme</span>
                    <span className="flex items-center gap-1 text-xs">
                      {getThemeIcon()}
                      <span className="text-secondary-400 dark:text-neutral-500 capitalize">{themeMode}</span>
                    </span>
                  </button>
                  {tutorial?.canReplay && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowUserMenu(false);
                        setUserMenuPanel('main');
                        avatarRef.current?.focus();
                        tutorial.replayView();
                      }}
                      className="w-full px-3 py-2 text-left text-sm text-secondary-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-700"
                    >
                      Show Tutorial
                    </button>
                  )}
                </div>
                <div className="border-t border-neutral-200 dark:border-neutral-700 py-1">
                  <button
                    onClick={async () => {
                      await logoutStaffSession({
                        redirectToAuth: true,
                        clearTabs,
                      });
                    }}
                    className="w-full px-3 py-2 text-left text-sm text-error-600 dark:text-error-400 hover:bg-neutral-50 dark:hover:bg-neutral-700"
                  >
                    Logout
                  </button>
                </div>
              </div>

              {/* Settings Panel */}
              {userMenuPanel === 'settings' && (
                <div className="bg-white dark:bg-neutral-800">
                  <div className="px-3 py-2.5 border-b border-neutral-200 dark:border-neutral-700">
                    <button type="button" onClick={() => setUserMenuPanel('main')} className="text-sm font-medium text-secondary-600 dark:text-neutral-300">&#8249; &nbsp; Settings</button>
                  </div>
                  <div className="py-1">
                    {[
                      ['Portal Preferences', Sliders, 'preferences'],
                      ['Change Password', Lock, 'password'],
                      ['Two-Factor Auth', ShieldCheck, 'totp'],
                      ['Login Activity', Activity, 'activity'],
                    ].map(([label, Icon, action]) => (
                      <button key={action} type="button" onClick={() => {
                        setShowUserMenu(false); setUserMenuPanel('main');
                        if (action === 'activity') setStaffActiveModal('activity');
                        else navigate(action === 'preferences' ? '/settings' : '/settings?section=security&focus=' + action);
                      }} className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm text-secondary-600 hover:bg-neutral-50 dark:text-neutral-300 dark:hover:bg-neutral-700">
                        <Icon aria-hidden="true" className="h-4 w-4" />{label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Help & Support Panel */}
              <div className={`
                transition-transform duration-300 ease-in-out bg-white dark:bg-neutral-800
                ${userMenuPanel === 'help' ? 'translate-x-0 relative' : 'translate-x-full absolute top-0 left-0 w-full opacity-0 pointer-events-none'}
              `}>
                <div className="px-3 py-2.5 border-b border-neutral-200 dark:border-neutral-700">
                  <button
                    onClick={() => setUserMenuPanel('main')}
                    className="flex items-center gap-1.5 text-secondary-600 dark:text-neutral-300 hover:text-secondary-800 dark:hover:text-white transition-colors"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                    </svg>
                    <span className="text-sm font-medium">Help &amp; Support</span>
                  </button>
                </div>
                <div className="py-1">
                  <button
                    onClick={() => {
                      setStaffActiveModal('faqs');
                      setShowUserMenu(false);
                      setUserMenuPanel('main');
                    }}
                    className="w-full px-3 py-2 text-left text-sm text-secondary-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-700"
                  >
                    FAQs / Knowledge Base
                  </button>
                  <a
                    href="https://mail.google.com/mail/?view=cm&fs=1&to=mcjyabut%40tip.edu.ph"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Contact Support (opens in a new tab)"
                    onClick={() => { setShowUserMenu(false); setUserMenuPanel('main'); }}
                    className="block w-full px-3 py-2 text-left text-sm text-secondary-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-700"
                  >
                    Contact Support
                  </a>
                  <a
                    href="https://forms.gle/V6Y2WCaxs8R5K73o8"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Feedback (opens in a new tab)"
                    onClick={() => { setShowUserMenu(false); setUserMenuPanel('main'); }}
                    className="block w-full px-3 py-2 text-left text-sm text-secondary-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-700"
                  >
                    Feedback
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
    <StaffAccountModal kind={staffActiveModal === 'profile' || staffActiveModal === 'activity' ? staffActiveModal : null} onClose={() => { setStaffActiveModal(null); requestAnimationFrame(() => avatarRef.current?.focus()); }} />
    <FAQsModal
      isOpen={staffActiveModal === 'faqs'}
      onClose={() => setStaffActiveModal(null)}
    />
    </>
  );
};

export default StaffTopBar;
