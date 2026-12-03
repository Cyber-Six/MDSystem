import { tutorialStep } from '../../tutorial/tutorial-steps';
import React, { useEffect, useState } from 'react';
import RoleTemplates from './components/role-templates';
import StaffAccounts from './components/staff-accounts';
import AdminTransfer from './components/admin-transfer';
import UserManagement from './components/user-management';
import ServiceManagementPage from './components/service-management-page';
import { SERVICE_TABS, serviceSectionsTutorial } from './components/service-tabs';
import { usePermissions } from '../../context/permissions-context';
import { readPersistedViewState, writePersistedViewState } from '../../utils/persistent-view-state';
import ModuleHeader from '../../components/ui/ModuleHeader';

const ROLE_MANAGEMENT_MODULE_STORAGE_KEY = 'mds_staff_role_management_active_module';
const ROLE_MANAGEMENT_SECTION_STORAGE_KEY = 'mds_staff_role_management_active_section';
const USER_MANAGEMENT_TAB_STORAGE_KEY = 'mds_staff_user_management_active_tab';
const SERVICE_TAB_STORAGE_KEY = 'mds_staff_service_management_active_tab';

const icon = (d) => (
  <svg className="w-4 h-4" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
  </svg>
);

const MODULES = [
  { key: 'roles', label: 'Role Management', icon: icon('M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z') },
  { key: 'users', label: 'User Management', icon: icon('M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z') },
  { key: 'services', label: 'Service Management', icon: icon('M9 7a3 3 0 110 6 3 3 0 010-6zm6 2a2 2 0 110 4 2 2 0 010-4zM2 18a4 4 0 018 0m4 0a3 3 0 016 0') },
];

const ROLE_SECTIONS = [
  { key: 'staff', label: 'Staff Accounts' },
  { key: 'roles', label: 'Role Templates' },
  { key: 'transfer', label: 'Admin Transfer' },
];

const USER_TABS = [
  { key: 'patients-list', label: 'Patients List' },
  { key: 'active-sessions', label: 'Active Sessions' },
  { key: 'account-actions', label: 'Account Actions' },
];

const SERVICE_SUB_TABS = SERVICE_TABS.map(({ id, label }) => ({ key: id, label }));

const isIn = (list) => (value) => list.some((item) => item.key === value);

/**
 * Secondary navigation: lightweight underline tabs at the top of the content card.
 * Visually quieter than the module tabs in the page header, so the two levels don't compete.
 */
const SubTabs = ({ tabs, activeKey, onChange, label, idPrefix, tutorial }) => (
  <div {...tutorial} role="group" aria-label={label} className="flex gap-5 overflow-x-auto overflow-y-hidden px-5 border-b border-neutral-200 dark:border-neutral-700">
    {tabs.map((tab) => {
      const active = tab.key === activeKey;
      return (
        <button
          key={tab.key}
          id={idPrefix ? `${idPrefix}-${tab.key}` : undefined}
          type="button"
          aria-pressed={active}
          onClick={() => onChange(tab.key)}
          className={`whitespace-nowrap border-b-2 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:text-primary-600 ${
            active
              ? 'border-primary-500 font-bold text-primary-700 dark:text-primary-400'
              : 'border-transparent font-medium text-secondary-500 hover:text-secondary-700 dark:text-neutral-400 dark:hover:text-neutral-200'
          }`}
        >
          {tab.label}
        </button>
      );
    })}
  </div>
);

/**
 * Management Page — admin-only settings area.
 * Module tabs (Role / User / Service Management) live in the page header;
 * each module's sections are underline tabs inside its content card.
 */
const RoleManagementPage = () => {
  const [activeModule, setActiveModule] = useState(() => (
    readPersistedViewState(ROLE_MANAGEMENT_MODULE_STORAGE_KEY, 'roles', isIn(MODULES))
  ));
  const [activeSection, setActiveSection] = useState(() => (
    readPersistedViewState(ROLE_MANAGEMENT_SECTION_STORAGE_KEY, 'staff', isIn(ROLE_SECTIONS))
  ));
  const [activeUserTab, setActiveUserTab] = useState(() => (
    readPersistedViewState(USER_MANAGEMENT_TAB_STORAGE_KEY, 'patients-list', isIn(USER_TABS))
  ));
  const [activeServiceTab, setActiveServiceTab] = useState(() => (
    readPersistedViewState(SERVICE_TAB_STORAGE_KEY, 'documents', isIn(SERVICE_SUB_TABS))
  ));
  const { refetch: refetchPermissions, isAdmin, isLoading } = usePermissions();

  useEffect(() => {
    if (!isLoading && !isAdmin && activeModule === 'services') setActiveModule('roles');
  }, [activeModule, isAdmin, isLoading]);

  useEffect(() => { writePersistedViewState(ROLE_MANAGEMENT_MODULE_STORAGE_KEY, activeModule); }, [activeModule]);
  useEffect(() => { writePersistedViewState(ROLE_MANAGEMENT_SECTION_STORAGE_KEY, activeSection); }, [activeSection]);
  useEffect(() => { writePersistedViewState(USER_MANAGEMENT_TAB_STORAGE_KEY, activeUserTab); }, [activeUserTab]);
  useEffect(() => { writePersistedViewState(SERVICE_TAB_STORAGE_KEY, activeServiceTab); }, [activeServiceTab]);

  // Service Management is admin-only.
  const visibleModules = isAdmin ? MODULES : MODULES.filter((m) => m.key !== 'services');

  return (
    <div data-tutorial-page="roles" data-tutorial-view="roles" className="space-y-1">
      <ModuleHeader
        tabsTutorial={tutorialStep("sections", "Management workspaces", "Use these tabs to manage roles, patient accounts, and available service settings.")}
        title="Management"
        description="Manage staff access, permissions, and patient account sessions"
        tabs={visibleModules}
        activeKey={activeModule}
        onChange={setActiveModule}
        ariaLabel="Management modules"
      />

      <div className="bg-white dark:bg-neutral-800 rounded-lg shadow-sm border border-neutral-200 dark:border-neutral-700">
        {activeModule === 'roles' && (
          <>
            <SubTabs tutorial={tutorialStep("access", "Manage staff access", "Open Staff Accounts to assign roles, Role Templates to configure permissions, or Admin Transfer to review administrator handover.")} tabs={ROLE_SECTIONS} activeKey={activeSection} onChange={setActiveSection} label="Role management sections" />
            <div data-tutorial-view={`management-${activeSection}`} className="p-5">
              {activeSection === 'staff' && <StaffAccounts onRoleUpdate={refetchPermissions} />}
              {activeSection === 'roles' && <RoleTemplates onTemplateUpdate={refetchPermissions} />}
              {activeSection === 'transfer' && <AdminTransfer />}
            </div>
          </>
        )}

        {activeModule === 'users' && (
          <>
            <SubTabs tabs={USER_TABS} activeKey={activeUserTab} onChange={setActiveUserTab} label="User management sections" idPrefix="user-management-tab" />
            <div data-tutorial-view="management-users" className="p-3 sm:p-4">
              <UserManagement tab={activeUserTab} />
            </div>
          </>
        )}

        {activeModule === 'services' && isAdmin && !isLoading && (
          <div data-tutorial-view="management-services">
            <SubTabs tabs={SERVICE_SUB_TABS} activeKey={activeServiceTab} onChange={setActiveServiceTab} label="Service management sections" idPrefix="service-tab" tutorial={serviceSectionsTutorial} />
            <div className="p-5">
              <ServiceManagementPage tab={activeServiceTab} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default RoleManagementPage;
