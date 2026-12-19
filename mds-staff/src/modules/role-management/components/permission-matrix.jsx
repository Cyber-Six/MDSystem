import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, ChevronRight } from 'lucide-react';
import {
  MAJOR_PERMISSION_SWITCHES, PERMISSION_KEY_LABELS,
} from '../role-permissions';
import { templateSections, updateTemplatePermissions } from '../template-workflow';
import workflow from '../template-workflow.json';
import permissionManual from '../permission-manual.json';

function PermissionSwitch({ label, checked, partial = false, disabled, onChange, title }) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      aria-description={partial ? 'Some permissions are on. Activate to turn all on.' : undefined}
      data-state={partial ? 'partial' : checked ? 'on' : 'off'}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      title={title}
      className="flex h-8 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:cursor-default disabled:opacity-70"
    >
      <span aria-hidden="true" className={`relative h-5 w-9 rounded-full transition-colors motion-reduce:transition-none ${partial ? 'bg-warning-600' : checked ? 'bg-primary-600' : 'bg-neutral-400 dark:bg-neutral-600'}`}>
        <span className={`absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow transition-transform duration-200 motion-reduce:transition-none ${partial ? 'translate-x-2' : checked ? 'translate-x-4' : ''}`} />
      </span>
    </button>
  );
}

const PermissionMatrix = ({ permissions, onChange, readOnly = false }) => {
  const [expandedModules, setExpandedModules] = useState({});
  const [expandedSubmodules, setExpandedSubmodules] = useState({});
  const [expandedCatalogGroups, setExpandedCatalogGroups] = useState({});
  const [manualEntry, setManualEntry] = useState(null);
  const manualDialog = useRef(null);
  const matrixId = React.useId();

  const [changeNotice, setChangeNotice] = useState('');

  useEffect(() => {
    if (manualEntry && !manualDialog.current.open) manualDialog.current.showModal();
  }, [manualEntry]);

  const renderManualButton = (key, label) => (
    <button type="button" aria-haspopup="dialog"
      title="Open permission manual"
      onClick={() => setManualEntry({ key, label })}
      className="flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded px-1 text-left text-xs font-medium text-secondary-800 hover:text-primary-700 focus-visible:outline-2 focus-visible:outline-primary-500 dark:text-neutral-200 dark:hover:text-primary-300">
      <span className="min-w-0">{label}</span>
      <BookOpen size={13} aria-hidden="true" className="shrink-0 text-secondary-500 dark:text-neutral-400" />
    </button>
  );

  const handleToggleKeys = (keys, checked) => {
    if (readOnly) return;
    const result = updateTemplatePermissions(permissions, keys, checked);
    const names = result.linkedChanges.map(key => PERMISSION_KEY_LABELS[key]);
    setChangeNotice(names.length ? `Also ${checked ? 'enabled' : 'disabled'} ${names.join(', ')}.` : '');
    onChange(result.permissions);
  };

  const renderBulkToggle = (label, keys) => {
    const enabled = keys.filter(key => permissions[key]).length;
    return (
      <PermissionSwitch
        label={`All permissions in ${label}`}
        title={enabled === keys.length ? 'Turn all permissions off' : 'Turn all permissions on'}
        checked={enabled === keys.length}
        partial={enabled > 0 && enabled < keys.length}
        onChange={checked => handleToggleKeys(keys, checked)}
        disabled={readOnly}
      />
    );
  };

  const handleToggleExpand = (moduleId) => {
    setExpandedModules((prev) => ({ ...prev, [moduleId]: !prev[moduleId] }));
  };

  const getModuleIcon = (iconId) => {
    const icons = {
      calendar: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />,
      pending: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />,
      medical: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />,
      dental: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />,
      consultation: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h8M8 14h5m-7 7h12a2 2 0 002-2V7a2 2 0 00-2-2h-3.172a2 2 0 01-1.414-.586l-.828-.828A2 2 0 0011.172 3H6a2 2 0 00-2 2v14a2 2 0 002 2z" />,
      search: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />,
      inventory: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />,
      chat: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />,
      chart: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />,
      document: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6M9 8h2m4-5H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V9l-4-4z" />,
      bell: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />,
      notification: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />,
      profile: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 14a4 4 0 00-8 0m8 0a4 4 0 00-8 0m8 0h1a2 2 0 012 2v1H5v-1a2 2 0 012-2h1m8 0H8m4-4a3 3 0 100-6 3 3 0 000 6z" />,
      shield: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />,
      settings: <><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></>,
    };
    return (
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        {icons[iconId] || icons.settings}
      </svg>
    );
  };

  const enabledModuleCount = templateSections.filter(
    (mod) => mod.keys.some(key => permissions[key])
  ).length;
  const enabledMajorCount = MAJOR_PERMISSION_SWITCHES.filter((sw) => !!permissions[sw.key]).length;

  return (
    <div {...tutorialStep("matrix", "Permission matrix", "Expand a module to see its individual permissions. Review the actions the role needs before saving it.")} className="space-y-2">
      <p className="m-0 mb-1 text-xs text-secondary-500 dark:text-neutral-400">
        {enabledModuleCount} of {templateSections.length} groups enabled
        {enabledMajorCount > 0 && (
          <span className="ml-2 text-warning-500 dark:text-warning-400 font-medium">
            · {enabledMajorCount} elevated switch{enabledMajorCount !== 1 ? 'es' : ''} active
          </span>
        )}
      </p>

      <p className="m-0 text-xs text-secondary-500 dark:text-neutral-400">
        Select a permission name to open its manual. Use the switches to change access. An amber group switch means some permissions are on.
      </p>
      {changeNotice && <p role="status" className="text-xs text-secondary-600 dark:text-neutral-300">{changeNotice}</p>}

      {templateSections.map((mod) => {
        const keys = mod.keys;
        const isExpanded = !!expandedModules[mod.id];
        const enabledKeyCount = keys.filter((k) => !!permissions[k]).length;
        const isEnabled = enabledKeyCount > 0;
        const isPartial = isEnabled && enabledKeyCount < keys.length;
        const panelId = `${matrixId}-group-${mod.id}`;

        const renderPermissionRow = (key, rowClassName = 'pl-7 pr-0.5') => {
          const keyEnabled = !!permissions[key];
          const keyLabel = PERMISSION_KEY_LABELS[key] || key;
          const elevated = key === 'users_allow_superior';

          return (
            <div key={key} className={`flex items-center justify-between gap-3 rounded-md py-1.5 transition-colors ${elevated
              ? 'border border-orange-500/50 bg-orange-500/10'
              : 'hover:bg-neutral-50 dark:hover:bg-neutral-700/30'} ${rowClassName}`}>
              {elevated && <span aria-hidden="true" className="shrink-0 text-orange-600 dark:text-orange-400">{getModuleIcon('shield')}</span>}
              {renderManualButton(key, keyLabel)}
              <PermissionSwitch
                label={keyLabel}
                checked={keyEnabled}
                onChange={checked => handleToggleKeys([key], checked)}
                disabled={readOnly}
              />
            </div>
          );
        };

        return (
          <div
            key={mod.id}
            className={`overflow-hidden rounded-lg border border-l-[3px] border-neutral-200 bg-white transition-colors dark:border-neutral-700 dark:bg-neutral-800 ${
              isEnabled
                ? isPartial
                  ? 'border-l-warning-400'
                  : 'border-l-primary-500'
                : 'border-l-neutral-300 dark:border-l-neutral-600'
            }`}
          >
            {/* Module Header Row */}
            <div className="flex min-h-12 items-stretch gap-3 px-3">
              {keys.length > 0 && (
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-controls={panelId}
                  aria-label={mod.label}
                  onClick={() => handleToggleExpand(mod.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded py-2.5 text-left focus-visible:outline-2 focus-visible:outline-primary-500"
                  title={isExpanded ? 'Collapse permissions' : 'Expand permissions'}
                >
                  <span className={`flex-shrink-0 ${isEnabled ? (isPartial ? 'text-warning-500 dark:text-warning-400' : 'text-primary-500 dark:text-primary-400') : 'text-neutral-400 dark:text-neutral-500'}`}>
                    {getModuleIcon(mod.icon)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-medium ${isEnabled ? 'text-secondary-800 dark:text-white' : 'text-secondary-500 dark:text-neutral-400'}`}>
                      {mod.label}
                    </span>
                    {mod.description && (
                      <span className="block truncate text-[11px] text-secondary-500 dark:text-neutral-400">
                        {mod.description}
                      </span>
                    )}
                  </span>
                  <span className="text-xs tabular-nums text-secondary-600 dark:text-neutral-300">
                    {enabledKeyCount}/{keys.length}
                  </span>
                </button>
              )}
              <span className="flex items-center">{renderBulkToggle(mod.label, keys)}</span>
            </div>

            {/* Expanded Granular Keys */}
            {keys.length > 0 && (
              <div id={panelId} inert={!isExpanded} aria-hidden={!isExpanded}
                className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${isExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
              >
                <div className="min-h-0 overflow-hidden">
                  <div className="border-t border-neutral-100 bg-neutral-50/60 px-3 pb-2 pt-2 dark:border-neutral-700/60 dark:bg-neutral-900/20">
                    <p className="m-0 mb-1 pl-7 text-[11px] text-secondary-500 dark:text-neutral-400">
                      {enabledKeyCount} of {keys.length} permissions enabled
                    </p>
                    {mod.modules.length === 1 ? (
                      <div className="grid gap-x-4 lg:grid-cols-2">
                        {keys.map(key => renderPermissionRow(key, 'px-2'))}
                      </div>
                    ) : mod.modules.map(module => {
                      const moduleKeys = module.keys;
                      const expanded = expandedSubmodules[mod.id] === module.id;
                      const panelId = `${matrixId}-subgroup-${module.id}`;
                      return (
                        <section key={module.id} className="mb-1.5 overflow-hidden rounded-md border border-neutral-200 dark:border-neutral-700">
                          <div className="flex items-center gap-2 px-2">
                            <button type="button" aria-label={module.label} aria-expanded={expanded} aria-controls={panelId}
                              onClick={() => setExpandedSubmodules(previous => ({
                                ...previous,
                                [mod.id]: expanded ? null : module.id,
                              }))}
                              className="flex min-h-10 min-w-0 flex-1 items-center gap-2 px-1 text-left text-xs font-semibold hover:text-primary-600 focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:text-primary-400"
                            >
                              <svg aria-hidden="true" className={`size-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${expanded ? 'rotate-90' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor">
                                <path strokeWidth="2" d="m9 6 6 6-6 6" />
                              </svg>
                              {module.label}
                              <span className="ml-auto text-xs tabular-nums font-normal text-neutral-500 dark:text-neutral-400">
                                {moduleKeys.filter(key => permissions[key]).length}/{moduleKeys.length}
                              </span>
                            </button>
                            {renderBulkToggle(`${module.label} subgroup`, moduleKeys)}
                          </div>
                          <div id={panelId} inert={!expanded} aria-hidden={!expanded}
                            className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
                          >
                            <div className="min-h-0 overflow-hidden">
                              {module.groups ? (
                                <div className="space-y-2 border-t border-neutral-200 p-2 dark:border-neutral-700">
                                  {module.groups.map(group => {
                                    const groupId = `${panelId}-${group.keys[0]}`;
                                    const groupOpen = Boolean(expandedCatalogGroups[groupId]);
                                    return <section key={groupId} className="rounded-md border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800">
                                      <div className="flex items-center gap-2 px-2">
                                        <button type="button" aria-expanded={groupOpen} aria-controls={groupId}
                                          onClick={() => setExpandedCatalogGroups(previous => ({ ...previous, [groupId]: !previous[groupId] }))}
                                          className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded px-1 text-left text-xs font-semibold focus-visible:outline-2 focus-visible:outline-primary-500">
                                          <ChevronRight size={16} aria-hidden="true" className={groupOpen ? 'shrink-0 rotate-90' : 'shrink-0'} />
                                          <span>{group.label}</span>
                                          <span className="ml-auto tabular-nums font-normal text-neutral-500 dark:text-neutral-400">
                                            {group.keys.filter(key => permissions[key]).length}/{group.keys.length}
                                          </span>
                                        </button>
                                        {renderBulkToggle(group.label, group.keys)}
                                      </div>
                                      <div id={groupId} hidden={!groupOpen} className="border-t border-neutral-200 px-2 dark:border-neutral-700">
                                        <div className="grid gap-x-4 lg:grid-cols-2">{group.keys.map(key => renderPermissionRow(key, 'px-2'))}</div>
                                      </div>
                                    </section>;
                                  })}
                                </div>
                              ) : (
                                <div className="grid gap-x-4 border-t border-neutral-200 px-2 py-1 dark:border-neutral-700 lg:grid-cols-2">
                                  {moduleKeys.map(key => renderPermissionRow(key, 'px-2'))}
                                </div>
                              )}
                            </div>
                          </div>
                        </section>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {/* ── Major Permission Switches ── */}
      {MAJOR_PERMISSION_SWITCHES.length > 0 && (
        <div className="mt-2 pt-3 border-t border-neutral-200 dark:border-neutral-700">
          <p className="text-[10px] font-semibold text-secondary-500 dark:text-neutral-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
            <svg className="w-3 h-3 text-warning-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            Elevated Permissions
          </p>
          <div className="space-y-2">
            {MAJOR_PERMISSION_SWITCHES.map((sw) => {
              const isEnabled = !!permissions[sw.key];
              return (
                <div
                  key={sw.id}
                  className={`rounded-lg border px-3 py-2.5 flex items-start gap-3 transition-colors ${
                    isEnabled
                      ? 'border-warning-300 dark:border-warning-700/60 bg-warning-50/60 dark:bg-warning-900/15'
                      : 'border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800/30'
                  }`}
                >
                  <span className={`flex-shrink-0 mt-0.5 ${isEnabled ? 'text-warning-500 dark:text-warning-400' : 'text-neutral-400 dark:text-neutral-500'}`}>
                    {getModuleIcon(sw.icon)}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      {renderManualButton(sw.key, sw.label)}
                      {isEnabled && (
                        <span className="text-[9px] px-1.5 py-0.5 bg-warning-100 dark:bg-warning-900/40 text-warning-700 dark:text-warning-400 rounded font-medium leading-none">
                          Active
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-secondary-400 dark:text-neutral-500 block mt-0.5">
                      {sw.description}
                    </span>
                  </div>
                  <PermissionSwitch
                    label={sw.label}
                    checked={isEnabled}
                    disabled={readOnly}
                    onChange={checked => handleToggleKeys([sw.key], checked)}
                    title={isEnabled ? 'Revoke elevated permission' : 'Grant elevated permission'}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
      <dialog ref={manualDialog} onClose={() => setManualEntry(null)} aria-labelledby={`${matrixId}-manual-title`}
        onClick={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right ||
              event.clientY < bounds.top || event.clientY > bounds.bottom) {
            event.currentTarget.close();
          }
        }}
        className="fixed left-1/2 top-1/2 m-0 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-neutral-200 bg-white p-5 text-secondary-900 shadow-xl backdrop:bg-black/60 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white sm:p-6">
        {manualEntry && (
          <div className="space-y-4">
            <header>
              <p className="text-xs font-medium text-secondary-500 dark:text-neutral-400">Permission manual</p>
              <h3 id={`${matrixId}-manual-title`} className="mt-1 text-lg font-semibold">{manualEntry.label}</h3>
            </header>
            <p className="text-sm leading-relaxed">{permissionManual[manualEntry.key]}</p>
            {workflow.paths[manualEntry.key]?.length > 0 && <section>
              <h4 className="text-sm font-semibold">Related workflows</h4>
              <ul className="mt-1 space-y-1 text-sm text-secondary-600 dark:text-neutral-300">
                {workflow.paths[manualEntry.key].map(path => <li key={path}>{path}</li>)}
              </ul>
            </section>}
            {workflow.prerequisites[manualEntry.key]?.length > 0 && <section>
              <h4 className="text-sm font-semibold">Required permissions</h4>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-secondary-600 dark:text-neutral-300">
                {workflow.prerequisites[manualEntry.key].map(key => <li key={key}>{PERMISSION_KEY_LABELS[key]}</li>)}
              </ul>
            </section>}
            <form method="dialog" className="flex justify-end">
              <button autoFocus className="min-h-9 rounded-md border border-neutral-300 px-3 text-sm font-medium hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-primary-500 dark:border-neutral-600 dark:hover:bg-neutral-700">Close</button>
            </form>
          </div>
        )}
      </dialog>
    </div>
  );
};

export default PermissionMatrix;
