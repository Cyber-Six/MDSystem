import React, { useState, createContext, useEffect, useRef } from 'react';
import StaffSidebar from './StaffSidebar';
import StaffTopBar from './StaffTopBar';
import { useSettings } from '../../context/settings-context';
import { PageCrumbContext } from './page-crumb-context';

/**
 * Context for sidebar state
 */
export const SidebarContext = createContext({
  sidebarExpanded: true,
});

/**
 * Staff Layout Component
 * Main layout wrapper for staff dashboard with sidebar and topbar
 */
const StaffLayout = ({ children }) => {
  const { settings } = useSettings();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [crumb, setCrumb] = useState(null);
  const { compactSidebar } = settings;
  const previousCompactSidebar = useRef(compactSidebar);
  const [isDesktop, setIsDesktop] = useState(() => window.innerWidth >= 768);
  const [desktopSidebarExpanded, setDesktopSidebarExpanded] = useState(() =>
    !compactSidebar && localStorage.getItem('staff_sidebar_expanded') !== 'false'
  );
  const sidebarExpanded = isDesktop && desktopSidebarExpanded;

  useEffect(() => {
    if (previousCompactSidebar.current !== compactSidebar) {
      previousCompactSidebar.current = compactSidebar;
      setDesktopSidebarExpanded(!compactSidebar);
    }
  }, [compactSidebar]);

  useEffect(() => {
    localStorage.setItem('staff_sidebar_expanded', JSON.stringify(desktopSidebarExpanded));
  }, [desktopSidebarExpanded]);

  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const toggleSidebar = () => setSidebarOpen(!sidebarOpen);
  const closeSidebar = () => setSidebarOpen(false);
  const toggleSidebarExpand = () => setDesktopSidebarExpanded(expanded => !expanded);

  return (
    <SidebarContext.Provider value={{ sidebarExpanded }}>
    <PageCrumbContext.Provider value={{ crumb, setCrumb }}>
      <div className="staff-workspace flex h-screen bg-neutral-50 dark:bg-neutral-900">
        {/* Sidebar */}
        <StaffSidebar
          isOpen={sidebarOpen}
          isExpanded={sidebarExpanded}
          onClose={closeSidebar}
          onToggleExpand={toggleSidebarExpand}
        />

        {/* Main Content Area */}
        <div className={`flex-1 flex flex-col min-w-0 transition-[margin-left] duration-300 ${
          sidebarExpanded ? 'md:ml-56' : 'md:ml-16'
        }`}>
          {/* Top Bar */}
          <StaffTopBar
            onMenuClick={toggleSidebar}
            isSidebarOpen={sidebarOpen}
          />

          {/* Page Content */}
          <main className="flex-1 overflow-y-auto bg-[linear-gradient(150deg,#e5f1f5,#f1f7f9_85%)] dark:bg-neutral-900 dark:bg-none">
            <div className="p-4 md:p-6 max-w-full">
              {children}
            </div>
          </main>
        </div>
      </div>
    </PageCrumbContext.Provider>
    </SidebarContext.Provider>
  );
};

export default StaffLayout;
