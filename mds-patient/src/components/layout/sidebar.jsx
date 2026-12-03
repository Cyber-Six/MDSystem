import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import logo from '@core/assets/MDSystem.png';

/**
 * Patient sidebar, same look as the staff sidebar.
 * Desktop: pinned inside the app shell, expanded (labels) or collapsed (icons only).
 * Phones: slide-out drawer, always expanded.
 */
const Sidebar = ({
  isOpen,
  onClose,
  isInactive = false,
  allowInactiveRecordUpdate = true,
  isCollapsed = false,
  onToggleCollapse,
}) => {
  const location = useLocation();

  const handleLogoClick = () => {
    if (typeof onClose === 'function') onClose();
    window.location.assign('/');
  };

  const navItems = [
    { path: '/', icon: 'dashboard', label: 'Dashboard' },
    { path: '/record-update', icon: 'edit', label: 'Record Update' },
    { path: '/appointments', icon: 'calendar', label: 'Appointment' },
    { path: '/medicine-request', icon: 'medication', label: 'Medicine Request' },
    { path: '/health-chat', icon: 'chat', label: 'Health Chat' },
    { path: '/my-documents', icon: 'documents', label: 'My Documents' },
  ];

  const icons = {
    dashboard: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
      </svg>
    ),
    edit: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
      </svg>
    ),
    calendar: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
      </svg>
    ),
    medication: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.5 20.5l10-10a4.95 4.95 0 10-7-7l-10 10a4.95 4.95 0 107 7z" />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.5 8.5l7 7" />
      </svg>
    ),
    chat: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
      </svg>
    ),
    documents: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
    ),
  };

  // Text fades out when collapsed on desktop (the phone drawer always shows it).
  // Icons keep the same left offset in both states, so they don't move.
  const labelClass = `whitespace-nowrap ${isCollapsed ? 'md:opacity-0 md:pointer-events-none' : ''} transition-opacity duration-200`;

  return (
    <>
      {/* Mobile overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 md:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex flex-col w-64 bg-white dark:bg-neutral-900 border-r border-solid border-gray-200 dark:border-neutral-700 shadow-2xl md:shadow-none transform transition-[transform,width] duration-300 ease-in-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        } md:absolute md:transform-none ${isCollapsed ? 'md:w-16' : 'md:w-56'}`}
      >
        {/* Logo: same height and line as the top bar */}
        <div className="flex h-[56px] shrink-0 items-center gap-2 overflow-hidden border-b border-solid border-gray-200 dark:border-neutral-700 px-4">
          <button
            type="button"
            onClick={handleLogoClick}
            aria-label="Go to Dashboard"
            className="flex shrink-0 items-center justify-center p-0 bg-transparent cursor-pointer"
          >
            <img src={logo} alt="MDSystem" className="h-8 w-8 rounded" />
          </button>
          <span className={`text-sm font-semibold whitespace-nowrap text-neutral-800 dark:text-white ${labelClass}`}>MDSystem</span>
        </div>

        {/* Collapse / expand (desktop) */}
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden md:flex absolute -right-3 top-[68px] z-10 w-6 h-6 items-center justify-center rounded-full border border-solid border-gray-200 dark:border-neutral-600 bg-white dark:bg-neutral-800 shadow-sm hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors"
          >
            <svg
              className={`w-3 h-3 text-neutral-600 dark:text-neutral-300 transition-transform ${isCollapsed ? '' : 'rotate-180'}`}
              fill="none" stroke="currentColor" viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        )}

        {/* Navigation */}
        <nav aria-label="Main" className="flex-1 overflow-y-auto overflow-x-hidden py-2">
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0 px-2">
            {navItems.map((item) => {
              // Exact match for all paths
              const isActive = location.pathname === item.path;
              // When account is inactive, only Record Update is accessible
              const isDisabled = isInactive && (!allowInactiveRecordUpdate || item.path !== '/record-update');

              const itemClassName = `flex items-center gap-3 min-h-[40px] px-3.5 py-2 rounded-md text-sm font-medium no-underline transition-colors ${
                isDisabled
                  ? 'opacity-40 cursor-not-allowed text-neutral-500 dark:text-neutral-400'
                  : isActive
                    ? 'bg-primary-100 dark:bg-primary-900/30 text-neutral-800 dark:text-primary-400'
                    : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-white'
              }`;

              const itemContent = (
                <>
                  <span className={`flex-shrink-0 ${isActive && !isDisabled ? 'text-primary-600 dark:text-primary-400' : ''}`}>
                    {icons[item.icon]}
                  </span>
                  <span className={`min-w-0 truncate ${labelClass}`}>{item.label}</span>
                </>
              );

              return (
                <li key={item.path}>
                  {isDisabled ? (
                    <span title={item.label} aria-disabled="true" className={itemClassName}>
                      {itemContent}
                    </span>
                  ) : (
                    <Link
                      to={item.path}
                      onClick={() => onClose()}
                      title={item.label}
                      aria-current={isActive ? 'page' : undefined}
                      className={itemClassName}
                    >
                      {itemContent}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Footer */}
        <div className="overflow-hidden border-t border-solid border-gray-200 dark:border-neutral-700 px-4 py-3">
          <p className={`m-0 text-[11px] text-neutral-400 dark:text-neutral-500 ${labelClass}`}>© 2026 mdsystem</p>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
