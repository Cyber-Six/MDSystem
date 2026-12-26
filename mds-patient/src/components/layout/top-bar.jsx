import { NotificationActions } from '@mdsystem/core/web/notification-history';
import React, { useState, useRef, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bell, CalendarDays, FileText, Megaphone, MessageCircle, Pill } from 'lucide-react';
import UserMenu from '@core/components/user-menu/user-menu';
import { usePatientNotifications } from '../../modules/notification/notification-context';
import { useSettings } from '../../context/settings-context';
import { logoutPatientSession } from '../../services/auth-session-service';

function formatRelativeTime(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

// Icon and colour per notification type
const NOTIF_TYPES = {
  appointment: { Icon: CalendarDays, tile: 'bg-blue-600' },
  medicine: { Icon: Pill, tile: 'bg-green-600' },
  chat: { Icon: MessageCircle, tile: 'bg-purple-600' },
  record: { Icon: FileText, tile: 'bg-orange-500' },
  general: { Icon: Megaphone, tile: 'bg-primary-500' },
};

const TopBar = ({ onMenuClick, isSidebarOpen }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [showNotifications, setShowNotifications] = useState(false);
  const [visibleNotificationCount, setVisibleNotificationCount] = useState(10);
  const { notifications, unreadCount, markAsRead, markAsUnread, deleteNotification, markAllAsRead } = usePatientNotifications();
  const { settings, updateSettings } = useSettings();
  const displayUnreadCount = settings.showBadges ? unreadCount : 0;

  const handleNotifClick = (notif) => {
    markAsRead(notif.id);
    setShowNotifications(false);
    if (notif.route) navigate(notif.route);
  };
  const notifRef = useRef(null);

  // Get page title based on current route
  const getPageTitle = () => {
    const path = location.pathname;
    if (path.includes('/record-update')) return 'Update Record';
    if (path.includes('/appointments')) return 'Appointment';
    if (path.includes('/medicine-request')) return 'Medicine Request';
    if (path.includes('/health-chat')) return 'Health Chat';
    if (path.includes('/my-documents')) return 'My Documents';
    if (path.includes('/settings')) return 'Settings';
    if (path.includes('/dashboard') || path === '/') return 'Dashboard';
    return 'MDSystem';
  };

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setShowNotifications(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Cycle through theme modes: light -> dark -> system -> light
  // Writes through the settings context so Portal Preferences page sees the same value.
  const toggleTheme = () => {
    updateSettings((prev) => {
      const next = prev.themeMode === 'light' ? 'dark' : prev.themeMode === 'dark' ? 'system' : 'light';
      return { ...prev, themeMode: next };
    });
  };

  // Handle logout
  const handleLogout = async () => {
    await logoutPatientSession(true);
  };

  // Responsive: yellow in light mode, black in dark mode, on mobile
  return (
    <header
      className={`relative z-[35] h-[56px] shrink-0 transition-colors border-b
        md:bg-white md:dark:bg-neutral-800 md:border-gray-200 md:dark:border-neutral-700
        bg-primary-500 dark:bg-neutral-800 border-primary-600 dark:border-neutral-700
      `}
      style={{paddingLeft: 0}}
    >
      <div className="flex h-full items-center justify-between px-4">
        {/* Left Section */}
        <div className="flex items-center space-x-4">
          {/* Hamburger Menu */}
          <button
            aria-label="Open navigation"
            aria-expanded={isSidebarOpen}
            onClick={onMenuClick}
            className="md:hidden p-2 rounded-lg transition-colors hover:bg-gray-100 dark:hover:bg-neutral-600"
          >
            <svg className="w-6 h-6 text-black md:text-gray-600 dark:text-neutral-300 md:dark:text-neutral-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>

          {/* Page Title - Hidden on mobile when sidebar is closed */}
          <div className={`items-center space-x-2 ${
            isSidebarOpen ? 'hidden md:flex' : 'hidden md:flex'
          }`}>
            <div className="w-8 h-8 bg-primary-500 dark:bg-primary-500 rounded-lg flex items-center justify-center">
              <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 20 20">
                <path d="M9 2a1 1 0 000 2h2a1 1 0 100-2H9z" />
                <path fillRule="evenodd" d="M4 5a2 2 0 012-2 3 3 0 003 3h2a3 3 0 003-3 2 2 0 012 2v11a2 2 0 01-2 2H6a2 2 0 01-2-2V5zm3 4a1 1 0 000 2h.01a1 1 0 100-2H7zm3 0a1 1 0 000 2h3a1 1 0 100-2h-3zm-3 4a1 1 0 100 2h.01a1 1 0 100-2H7zm3 0a1 1 0 100 2h3a1 1 0 100-2h-3z" clipRule="evenodd" />
              </svg>
            </div>
            <span className="hidden sm:block text-lg font-semibold text-gray-800 dark:text-white">{getPageTitle()}</span>
          </div>
        </div>

        {/* Center Title - Visible on mobile when sidebar is closed */}
        <div className="md:hidden min-w-0 flex-1 px-2 text-center min-[390px]:pl-12">
          <span className="block text-base font-semibold leading-tight text-black dark:text-white sm:text-lg">{getPageTitle()}</span>
        </div>

        {/* Right Section */}
        <div className="flex items-center gap-1">
          {/* Notifications */}
          <div className="sm:relative" ref={notifRef}>
            <button
              onClick={() => setShowNotifications(!showNotifications)}
              aria-label="Notifications"
              aria-expanded={showNotifications}
              className="relative p-2 rounded-lg transition-colors hover:bg-gray-100 dark:hover:bg-neutral-600"
            >
              <svg className="w-6 h-6 text-black md:text-gray-600 dark:text-neutral-300 md:dark:text-neutral-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
              {displayUnreadCount > 0 && (
                <span className="absolute top-1 right-1 w-5 h-5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center">
                  {displayUnreadCount}
                </span>
              )}
            </button>

            {/* Notifications Dropdown */}
            {showNotifications && (
              <div className="absolute inset-x-2 top-full mt-2 z-50 flex max-h-[calc(var(--patient-viewport-height,100dvh)-100px)] flex-col overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white shadow-2xl dark:border-neutral-700 dark:bg-neutral-800 sm:left-auto sm:right-0 sm:top-auto sm:w-96">
                {/* Header */}
                <div className="flex shrink-0 items-center justify-between gap-3 border-0 border-b border-solid border-neutral-200 px-4 py-3 dark:border-neutral-700">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary-500 text-white shadow-sm">
                      <Bell className="h-[18px] w-[18px]" />
                    </span>
                    <h3 className="m-0 text-base font-bold leading-tight text-neutral-800 dark:text-neutral-100">Notifications</h3>
                    {displayUnreadCount > 0 && (
                      <span className="rounded-full bg-primary-100 px-2 py-0.5 text-[11px] font-bold leading-none text-primary-700 dark:bg-primary-500/15 dark:text-primary-300">
                        {displayUnreadCount} new
                      </span>
                    )}
                  </div>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllAsRead}
                      className="shrink-0 cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-primary-600 transition-colors hover:text-primary-500 dark:text-primary-400"
                    >
                      Mark all read
                    </button>
                  )}
                </div>

                {/* Notifications-disabled banner */}
                {!settings.channels?.web && (
                  <div className="shrink-0 border-0 border-b border-solid border-amber-200 bg-amber-50 px-4 py-2.5 dark:border-amber-800/60 dark:bg-amber-950/30">
                    <p className="m-0 text-xs font-medium text-amber-800 dark:text-amber-200">
                      Web notifications are disabled.{' '}
                      <button
                        type="button"
                        onClick={() => { setShowNotifications(false); navigate('/settings'); }}
                        className="cursor-pointer border-0 bg-transparent p-0 font-semibold underline"
                      >
                        Enable in Settings
                      </button>
                    </p>
                  </div>
                )}

                {/* List */}
                <div
                  className="max-h-96 flex-1 overflow-y-auto"
                  onScroll={(event) => {
                    const list = event.currentTarget;
                    if (list.scrollTop + list.clientHeight >= list.scrollHeight - 48) {
                      setVisibleNotificationCount((count) => Math.min(count + 10, notifications.length));
                    }
                  }}
                >
                  {notifications.length === 0 ? (
                    <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
                      <span aria-hidden="true" className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-neutral-100 text-neutral-400 dark:bg-neutral-700">
                        <Bell className="h-6 w-6" />
                      </span>
                      <p className="m-0 text-sm font-semibold text-neutral-700 dark:text-neutral-300">No notifications</p>
                      <p className="m-0 mt-1 text-xs text-neutral-500 dark:text-neutral-400">You're all caught up!</p>
                    </div>
                  ) : (
                    <div className="space-y-1 p-2">
                      {notifications.slice(0, visibleNotificationCount).map((notif) => {
                        const isStaff = notif.type === 'general';
                        const cfg = NOTIF_TYPES[notif.type] || NOTIF_TYPES.general;
                        const TypeIcon = cfg.Icon;

                        return (
                          <div key={notif.id}>
                          <button type="button"
                            onClick={() => handleNotifClick(notif)}
                            className={`flex w-full cursor-pointer items-start gap-3 rounded-xl border-0 bg-transparent p-2.5 text-left transition-colors ${
                              notif.unread
                                ? 'bg-primary-50 hover:bg-primary-100 dark:bg-primary-500/10 dark:hover:bg-primary-500/15'
                                : 'hover:bg-neutral-100 dark:hover:bg-neutral-600'
                            }`}
                          >
                            <span aria-hidden="true" className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white ${cfg.tile}`}>
                              <TypeIcon className="h-[18px] w-[18px]" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline justify-between gap-2">
                                <p className="m-0 truncate text-sm font-semibold leading-tight text-neutral-800 dark:text-neutral-100">{notif.title}</p>
                                <span className="shrink-0 text-[11px] text-neutral-500 dark:text-neutral-400">{formatRelativeTime(notif.time)}</span>
                              </div>
                              <p className="m-0 mt-0.5 line-clamp-2 text-xs leading-snug text-neutral-600 dark:text-neutral-400">{notif.message}</p>
                              {isStaff && (
                                <p className="m-0 mt-0.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                                  From: {notif.senderName || (notif.from != null ? 'MDS Admin' : 'MDS Staff')}
                                </p>
                              )}
                            </div>
                            {notif.unread && <span aria-label="Unread" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary-500" />}
                          </button>
                          <NotificationActions notice={notif} markAsRead={markAsRead} markAsUnread={markAsUnread} deleteNotification={deleteNotification} />
                          </div>
                        );
                      })}
                      {visibleNotificationCount < notifications.length && (
                        <p role="status" className="m-0 px-2 py-2 text-center text-xs text-neutral-500 dark:text-neutral-400">Scroll for more</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* User Avatar */}
          <UserMenu 
            settings={settings}
            themeMode={settings.themeMode}
            toggleTheme={toggleTheme}
            onLogout={handleLogout}
          />
        </div>
      </div>
    </header>
  );
};

export default TopBar;
