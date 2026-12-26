import PatientRefreshArea from './patient-refresh-area';
import './patient-shell.css';
import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Sidebar from './sidebar';
import TopBar from './top-bar';
import { useSettings } from '../../context/settings-context';

const Layout = ({ children, isInactive = false, allowInactiveRecordUpdate = true }) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const shellRef = useRef(null);
  const mainRef = useRef(null);
  const { pathname } = useLocation();
  React.useLayoutEffect(() => {
    mainRef.current.scrollTop = 0;
  }, [pathname]);
  useEffect(() => {
    const shell = shellRef.current;
    const viewport = window.visualViewport;
    if (!viewport || !shell) return undefined;

    // Let CSS follow browser toolbars. A keyboard can shrink and pan the
    // visible area without resizing the layout viewport (especially on iOS).
    const supportsDvh = window.CSS?.supports('height', '100dvh');
    const syncHeight = () => {
      const editing = document.activeElement?.matches('input, textarea, [contenteditable="true"]');
      const keyboardOverlap = editing && viewport.height < document.documentElement.clientHeight - 1;
      if (Math.abs(viewport.scale - 1) >= 0.01 || (supportsDvh && !keyboardOverlap)) {
        shell.style.removeProperty('--patient-viewport-top');
        shell.style.removeProperty('--patient-viewport-height');
        return;
      }
      shell.style.setProperty('--patient-viewport-top', `${Math.max(0, viewport.offsetTop)}px`);
      shell.style.setProperty('--patient-viewport-height', `${Math.floor(viewport.height)}px`);
    };
    syncHeight();
    viewport.addEventListener('resize', syncHeight);
    viewport.addEventListener('scroll', syncHeight);
    window.addEventListener('resize', syncHeight);
    return () => {
      viewport.removeEventListener('resize', syncHeight);
      viewport.removeEventListener('scroll', syncHeight);
      window.removeEventListener('resize', syncHeight);
    };
  }, []);

  // Pause transitions while the window is resized, so crossing the phone/desktop
  // breakpoint doesn't slide the sidebar or fade the top bar colours.
  useEffect(() => {
    let timer;
    const onResize = () => {
      setIsResizing(true);
      clearTimeout(timer);
      timer = setTimeout(() => setIsResizing(false), 200);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      clearTimeout(timer);
    };
  }, []);
  // Desktop collapse state is the saved "compact sidebar" preference
  const { settings, updateSettings } = useSettings();
  const isCollapsed = Boolean(settings.compactSidebar);
  const toggleCollapse = () => updateSettings((prev) => ({ ...prev, compactSidebar: !prev.compactSidebar }));

  const toggleSidebar = () => {
    setSidebarOpen(!sidebarOpen);
  };

  const closeSidebar = () => {
    setSidebarOpen(false);
  };

  // Only <main> scrolls, keeping the top bar in view.
  return (
    <div ref={shellRef} data-app-shell="" data-resizing={isResizing ? '' : undefined} className="relative flex overflow-hidden bg-stone-100 dark:bg-neutral-900">
      {/* Sidebar */}
      <Sidebar
        isOpen={sidebarOpen}
        onClose={closeSidebar}
        isInactive={isInactive}
        allowInactiveRecordUpdate={allowInactiveRecordUpdate}
        isCollapsed={isCollapsed}
        onToggleCollapse={toggleCollapse}
      />

      {/* Main Content Area */}
      <div data-app-column="" className={`flex-1 flex flex-col min-w-0 overflow-hidden transition-[margin-left] duration-300 ${isCollapsed ? 'md:ml-16' : 'md:ml-56'}`}>
        {/* Top Bar */}
        <TopBar onMenuClick={toggleSidebar} isSidebarOpen={sidebarOpen} />

        {/* Page Content */}
        <PatientRefreshArea mainRef={mainRef}>
          <div className="container mx-auto px-4 py-6 max-w-7xl">
            {children}
          </div>
        </PatientRefreshArea>
      </div>
    </div>
  );
};

export default Layout;
