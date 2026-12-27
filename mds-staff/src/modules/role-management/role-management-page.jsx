import { tutorialStep } from '../../tutorial/tutorial-steps';
import React, { useEffect, useState } from 'react';
import Operations from '../operations';
import RoleTemplates from './components/role-templates';
import StaffAccounts from './components/staff-accounts';
import AdminTransfer from './components/admin-transfer';
import UserManagement from './components/user-management';
import ServiceManagementPage from './components/service-management-page';
import { CATALOG_TABS, SYSTEM_CATALOG_TAB, SYSTEM_SCHEDULES_TAB, SYSTEM_STATUS_TAB, serviceSectionsTutorial } from './components/service-tabs';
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
  { key: 'roles', label: 'Staff & Roles', description: 'Manage staff accounts, role templates and administrator transfer.', icon: icon('M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z') },
  { key: 'users', label: 'Patients', description: 'Review patient accounts and current sign-ins.', icon: icon('M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z') },
  { key: 'services', label: 'System', description: 'Manage catalogs and scheduled jobs, and review system health.', icon: icon('M9 7a3 3 0 110 6 3 3 0 010-6zm6 2a2 2 0 110 4 2 2 0 010-4zM2 18a4 4 0 018 0m4 0a3 3 0 016 0') },
  { key: 'quality', label: 'Data Quality', description: 'Review discrepancies and recheck corrected records.', icon: icon('M4 6h16M4 12h16M4 18h10') },
];

const ROLE_SECTIONS = [
  { key: 'staff', label: 'Staff Accounts' },
  { key: 'roles', label: 'Role Templates' },
  { key: 'reviews', label: 'Access Reviews' },
  { key: 'transfer', label: 'Admin Transfer' },
];

const OPERATIONS_TABS = [
  { key: 'targets', label: 'Service Targets' },
  { key: 'recovery', label: 'Recovery' },
  { key: 'integrations', label: 'Integrations' },
];

const USER_TABS = [
  { key: 'patients-list', label: 'Patient Accounts' },
  { key: 'active-sessions', label: 'Current Sessions' },
];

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
          className={`whitespace-nowrap border-b-2 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-navigation dark:focus-visible:ring-primary-500 ${
            active
              ? 'staff-subtab-active font-bold'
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
    readPersistedViewState(SERVICE_TAB_STORAGE_KEY, 'documents', isIn([...CATALOG_TABS, SYSTEM_SCHEDULES_TAB, SYSTEM_STATUS_TAB, ...OPERATIONS_TABS]))
  ));
  const [lastCatalogTab, setLastCatalogTab] = useState(activeServiceTab);
  const { refetch: refetchPermissions, isAdmin, isLoading, can } = usePermissions();

  const userTabs = USER_TABS.filter(({ key }) => ({
    'patients-list': can('users_allow_view'),
    'active-sessions': can('users_allow_sessions') || can('users_allow_counts'),
  })[key]);
  const catalogTabs = CATALOG_TABS.filter(({ permission }) => can(permission));
  const serviceTabs = [
    ...(catalogTabs.length ? [SYSTEM_CATALOG_TAB] : []),
    ...(can('schedules_allow_view') ? [SYSTEM_SCHEDULES_TAB] : []),
    ...(can('system_status_allow_view') ? [SYSTEM_STATUS_TAB] : []),
    ...(isAdmin ? OPERATIONS_TABS : []),
  ];
  const visibleModules = MODULES.filter(({ key }) =>
    ['roles','quality'].includes(key) ? isAdmin : key === 'users' ? userTabs.length > 0 : serviceTabs.length > 0);
  const selected = (tabs, key) => tabs.find(tab => tab.key === key)?.key || tabs[0]?.key;
  const current = selected(visibleModules, activeModule);
  const userTab = selected(userTabs, activeUserTab);
  const serviceSection = selected(serviceTabs,
    serviceTabs.some(tab => tab.key === activeServiceTab) ? activeServiceTab : SYSTEM_CATALOG_TAB.key);
  const catalogTab = catalogTabs.find(({ key }) => key === lastCatalogTab) ?? catalogTabs[0];

  const selectCatalog = (key) => {
    setLastCatalogTab(key);
    setActiveServiceTab(key);
  };

  const selectServiceSection = (key) => {
    if (key !== SYSTEM_CATALOG_TAB.key) setActiveServiceTab(key);
    else selectCatalog(catalogTab.key);
  };

  useEffect(() => { writePersistedViewState(ROLE_MANAGEMENT_MODULE_STORAGE_KEY, activeModule); }, [activeModule]);
  useEffect(() => { writePersistedViewState(ROLE_MANAGEMENT_SECTION_STORAGE_KEY, activeSection); }, [activeSection]);
  useEffect(() => { writePersistedViewState(USER_MANAGEMENT_TAB_STORAGE_KEY, activeUserTab); }, [activeUserTab]);
  useEffect(() => { writePersistedViewState(SERVICE_TAB_STORAGE_KEY, activeServiceTab); }, [activeServiceTab]);

  if (isLoading) return <p role="status">Loading management permissions...</p>;
  if (!current) return <p role="status">Your account has no available management sections.</p>;

  return (
    <div data-tutorial-page="roles" data-tutorial-view="roles" className="space-y-1">
      <ModuleHeader
        tabsTutorial={tutorialStep("sections", "Management workspaces", "Use these tabs to manage roles, patient accounts, and available service settings.")}
        title="Management"
        description={visibleModules.find(item => item.key === current).description}
        tabs={visibleModules}
        activeKey={current}
        onChange={setActiveModule}
        ariaLabel="Management modules"
      />

      <div className="bg-white dark:bg-neutral-800 rounded-lg shadow-sm border border-neutral-200 dark:border-neutral-700">
        {current === 'quality' && <Operations section="quality" />}
        {current === 'roles' && (
          <>
            <SubTabs tutorial={tutorialStep("access", "Manage staff access", "Open Staff Accounts to assign roles, Role Templates to configure permissions, or Admin Transfer to review administrator handover.")} tabs={ROLE_SECTIONS} activeKey={activeSection} onChange={setActiveSection} label="Role management sections" />
            <div data-tutorial-view={`management-${activeSection}`} className="p-5">
              {activeSection === 'reviews' && <Operations section="reviews" />}
              {activeSection === 'staff' && <StaffAccounts onRoleUpdate={refetchPermissions} />}
              {activeSection === 'roles' && <RoleTemplates onTemplateUpdate={refetchPermissions} />}
              {activeSection === 'transfer' && <AdminTransfer />}
            </div>
          </>
        )}

        {current === 'users' && (
          <>
            <SubTabs tabs={userTabs} activeKey={userTab} onChange={setActiveUserTab} label="Patient management sections" idPrefix="user-management-tab" />
            <div data-tutorial-view="management-users" className="p-3 sm:p-4">
              <UserManagement key={userTab} tab={userTab} />
            </div>
          </>
        )}

        {current === 'services' && !isLoading && (
          <div data-tutorial-view="management-services">
            <SubTabs tabs={serviceTabs} activeKey={serviceSection} onChange={selectServiceSection} label="Service management sections" idPrefix="service-tab" tutorial={serviceSectionsTutorial} />
            <div className="p-5">
              {OPERATIONS_TABS.some(item => item.key === serviceSection) ? <Operations key={serviceSection} section={serviceSection} /> : <ServiceManagementPage
                section={serviceSection}
                catalogTabs={catalogTabs}
                catalogTab={catalogTab}
                onCatalogChange={selectCatalog}
              />}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default RoleManagementPage;
