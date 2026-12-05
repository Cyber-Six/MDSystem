import { canStartRefresh, refreshPatientModule } from './patient-refresh';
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
  const gesture = useRef(null);
  const refreshing = useRef(false);
  const [refreshStatus, setRefreshStatus] = useState('');

  async function refresh() {
    if (refreshing.current) return;
    refreshing.current = true;
    setRefreshStatus('Refreshing…');
    try {
      await refreshPatientModule();
    } finally {
      refreshing.current = false;
      setRefreshStatus('');
    }
  }

  function startPull(event) {
    gesture.current = null;
    const touch = event.touches[0];
    if (!refreshing.current && event.touches.length === 1 && event.target instanceof Element &&
        canStartRefresh(event.target, event.currentTarget)) {
      gesture.current = { x: touch.clientX, y: touch.clientY };
    }
  }

  function finishPull(event) {
    const start = gesture.current;
    gesture.current = null;
    if (!start || event.touches.length || event.currentTarget.scrollTop > 0) return;
    const touch = event.changedTouches[0];
    const downward = touch.clientY - start.y;
    if (downward >= 70 && downward > 1.5 * Math.abs(touch.clientX - start.x)) void refresh();
  }

  useEffect(() => {
    const shell = shellRef.current;
    const viewport = window.visualViewport;
    if (!viewport || !shell) return undefined;

    const syncHeight = () => {
      if (Math.abs(viewport.scale - 1) < 0.01) {
        shell.style.setProperty('--patient-viewport-top', `${viewport.offsetTop}px`);
        shell.style.setProperty('--patient-viewport-height', `${Math.floor(viewport.height)}px`);
      }
    };
    syncHeight();
    viewport.addEventListener('resize', syncHeight);
    viewport.addEventListener('scroll', syncHeight);
    return () => {
      viewport.removeEventListener('resize', syncHeight);
      viewport.removeEventListener('scroll', syncHeight);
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

  // h-dvh follows the visible height on phones; only <main> scrolls
  return (
    <div ref={shellRef} data-app-shell="" data-resizing={isResizing ? '' : undefined} className="relative flex overflow-hidden bg-stone-100 dark:bg-neutral-800">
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
        <main ref={mainRef} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
          onTouchStart={startPull} onTouchEnd={finishPull} onTouchCancel={() => { gesture.current = null; }}>
          <button type="button" onClick={refresh} className="sr-only focus:not-sr-only">Refresh current page</button>
          <div role="status" className={refreshStatus ? 'sticky top-0 z-20 bg-white px-4 py-2 text-center dark:bg-neutral-900' : 'sr-only'}>
            {refreshStatus}
          </div>
          <div className="container mx-auto px-4 py-6 max-w-7xl">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};

export default Layout;
