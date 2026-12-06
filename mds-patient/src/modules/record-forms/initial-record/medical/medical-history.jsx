import RecordDisclosure from '../../record-disclosure';
import useCatalogSearch, { isNotApplicableCondition } from '../../use-catalog-search';
import React, { useState } from 'react';
import { Checkbox, Input } from './form-elements';
import { searchDomainCatalog, createDomainCatalog } from '@core/services/emr-service';
import { additionalCatalogItems } from '../review-components';
import ExpandableOptionList, { OptionListSummary } from '../../expandable-option-list';
import CatalogActivityOverlay from '../../catalog-activity-overlay';

const isValidCatalogId = (id) => /^[1-9]\d*$/.test(String(id ?? ''));


/**
 * MedicalHistoryForm
 *
 * Renders self and family medical history checkboxes from the backend
 * MedicalCondition domain catalog (fetched via fetchAllCatalogs in the parent).
 *
 * Form data shape (medicalHistory):
 *  {
 *    self:               { [conditionCatalogId]: boolean }
 *    family:             { [conditionCatalogId]: boolean }
 *    familyWhoHasIt:     { [conditionCatalogId]: string }  -- "Mother", "Father", etc.
 *  }
 */
const MedicalHistoryForm = ({
  data,
  onChange,
  medicalConditionCatalog = [],
  catalogsLoading = false,
  onCatalogItemSelected,
}) => {
  const [activeTab, setActiveTab] = useState('self');
  const [historyOpen, setHistoryOpen] = useState(true);

  const conditionOthers = useCatalogSearch({
    catalog: medicalConditionCatalog,
    searchFn: (q) => searchDomainCatalog('MedicalCondition', q),
    createFn: (name) => createDomainCatalog('MedicalCondition', name),
    onItemSelected: onCatalogItemSelected,
  });

  const handleSelfConditionChange = (id, checked) => {
    if (!isValidCatalogId(id)) return;
    const self = { ...data.self, [id]: checked };
    onChange({ ...data, self, noSelfConditions: false });
  };

  const handleFamilyConditionChange = (id, checked) => {
    if (!isValidCatalogId(id)) return;
    const family = { ...data.family, [id]: checked };
    if (!checked) {
      const familyWhoHasIt = { ...data.familyWhoHasIt };
      delete familyWhoHasIt[id];
      onChange({ ...data, family, familyWhoHasIt });
    } else {
      onChange({ ...data, family, noFamilyConditions: false });
    }
  };

  const handleFamilyWhoHasItChange = (id, value) => {
    const familyWhoHasIt = { ...data.familyWhoHasIt, [id]: value };
    onChange({ ...data, familyWhoHasIt });
  };

  const CatalogLoader = () => (
    <div className="flex items-center gap-2 text-sm text-secondary-500 py-4">
      <svg className="animate-spin w-4 h-4 text-primary-500" fill="none" viewBox="0 0 24 24">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
      </svg>
      Loading conditions...
    </div>
  );

  return (
    <div className="form-section">
      <button type="button" data-record-accordion="medical-history" aria-expanded={historyOpen}
        onClick={() => setHistoryOpen(open => !open)}
        className="mb-4 flex min-h-11 w-full items-center justify-between gap-3 text-left font-semibold">
        Medical History <span aria-hidden="true">{historyOpen ? '−' : '+'}</span>
      </button>
      <RecordDisclosure open={historyOpen}>
      {/* Tabs */}
      <div role="tablist" aria-label="Medical history category" className="relative flex border-b border-neutral-200 dark:border-neutral-700 mb-6">
        <span aria-hidden="true" className="absolute bottom-0 h-0.5 rounded-full bg-primary-500 transition-transform duration-200 motion-reduce:transition-none" style={{ width: 104, transform: `translateX(${activeTab === 'self' ? 0 : 104}px)` }} />
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'self'}
          style={{ width: 104 }}
          className={`min-h-11 px-6 font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-inset ${
            activeTab === 'self'
              ? 'text-primary-700 dark:text-primary-400'
              : 'text-secondary-500 hover:text-secondary-700 dark:text-neutral-400 dark:hover:text-neutral-200'
          }`}
          onClick={() => setActiveTab('self')}
        >
          Yourself
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'family'} data-record-tab="family"
          style={{ width: 104 }}
          className={`min-h-11 px-6 font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-inset ${
            activeTab === 'family'
              ? 'text-primary-700 dark:text-primary-400'
              : 'text-secondary-500 hover:text-secondary-700 dark:text-neutral-400 dark:hover:text-neutral-200'
          }`}
          onClick={() => setActiveTab('family')}
        >
          Family
        </button>
      </div>

      {/* Self Medical History */}
      {activeTab === 'self' && (
        <div role="tabpanel" aria-label="Yourself" className="record-history-panel">
          <p className="text-sm text-secondary-600 mb-4">
            Check any conditions that apply to you:
          </p>

          {catalogsLoading ? (
            <CatalogLoader />
          ) : medicalConditionCatalog.length === 0 ? (
            <p className="text-sm text-secondary-400 italic">No conditions available.</p>
          ) : (
            <ExpandableOptionList showSummary={false} items={medicalConditionCatalog.filter(condition => !isNotApplicableCondition(condition.name) || data.self?.[condition.id])} isSelected={condition => !!data.self?.[condition.id]} className="grid grid-cols-1 md:grid-cols-2 gap-4" renderItem={(condition) => (
                <div
                  key={condition.id}
                  className="border border-neutral-200 rounded-lg p-4 hover:border-primary-400 transition-colors"
                >
                  <Checkbox
                    label={condition.name}
                    checked={data.self?.[condition.id] || false}
                    onChange={(e) => handleSelfConditionChange(condition.id, e.target.checked)}
                  />
                </div>
              )} />
          )}

          {/* Dynamically added conditions from search */}
          {conditionOthers.dynamicItems.length > 0 && (
            <div className="mt-4"><ExpandableOptionList showSummary={false} items={additionalCatalogItems(medicalConditionCatalog, conditionOthers.dynamicItems)} className="grid grid-cols-1 md:grid-cols-2 gap-4" renderItem={(condition) => (
                <div
                  key={condition.id}
                  className="border border-neutral-200 rounded-lg p-4 hover:border-primary-400 transition-colors"
                >
                  <Checkbox
                    label={condition.name}
                    checked={data.self?.[condition.id] || false}
                    onChange={(e) => handleSelfConditionChange(condition.id, e.target.checked)}
                  />
                </div>
              )} /></div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            <div className="border border-neutral-200 rounded-lg p-4 hover:border-primary-400 transition-colors">
              <Checkbox label="N/A — no applicable conditions" checked={!!data.noSelfConditions}
                onChange={e => onChange({ ...data, noSelfConditions: e.target.checked, self: {} })} />
            </div>
          </div>
          {!catalogsLoading && <OptionListSummary count={medicalConditionCatalog.filter(condition => !isNotApplicableCondition(condition.name) || data.self?.[condition.id]).length} />}
          <OptionListSummary count={additionalCatalogItems(medicalConditionCatalog, conditionOthers.dynamicItems).length} />
          {/* Search or add conditions */}
          <div className="mt-4">
            <label className="block text-sm font-medium text-secondary-700 mb-1">Other Conditions (search or add):</label>
            <div ref={conditionOthers.wrapperRef} className="relative">
              <CatalogActivityOverlay action={conditionOthers.creating ? 'adding' : conditionOthers.searching ? 'searching' : null} />
              <input
                type="text"
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm bg-white text-secondary-800 focus:outline-none focus:ring-2 focus:ring-primary-400"
                placeholder="Type to search for a condition..."
                value={conditionOthers.input}
                autoComplete="off"
                onFocus={() => conditionOthers.setFocused(true)}
                onChange={(e) => conditionOthers.handleInputChange(e.target.value)}
              />
              {conditionOthers.focused && conditionOthers.input.trim().length >= 3 && (
                <div className="mt-1 border border-neutral-200 rounded-lg bg-white shadow-sm max-h-60 overflow-y-auto">
                  {conditionOthers.searching && (
                    <div className="px-4 py-2 text-xs text-secondary-400 italic">Searching...</div>
                  )}
                  {isNotApplicableCondition(conditionOthers.input) ? (
                    <p className="px-4 py-2 text-sm text-secondary-700">Select the N/A option above instead.</p>
                  ) : conditionOthers.suggestions.length > 0 ? (
                    <>
                      {conditionOthers.suggestions.filter(result => !isNotApplicableCondition(result.name)).slice(0, 5).map(result => (
                        <button
                          key={result.id}
                          type="button"
                          className="w-full text-left px-4 py-2 text-sm text-secondary-800 hover:bg-primary-50 focus:bg-primary-50 focus:outline-none first:rounded-t-lg last:rounded-b-lg border-b border-neutral-100 last:border-0"
                          onClick={(e) => { e.preventDefault(); const item = conditionOthers.selectItem(result); handleSelfConditionChange(item.id, true); }}
                        >
                          {result.name}
                          {data.self?.[result.id] && (
                            <span className="ml-2 text-xs text-primary-500 font-medium">✓ Already selected</span>
                          )}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="w-full text-left px-4 py-2 text-sm text-primary-600 hover:bg-primary-50 focus:outline-none rounded-b-lg border-t border-neutral-200 disabled:opacity-50"
                        disabled={conditionOthers.creating || conditionOthers.searching || conditionOthers.hasExactMatch}
                        onClick={async (e) => { e.preventDefault(); const item = await conditionOthers.createItem(conditionOthers.input.trim()); if (item) handleSelfConditionChange(item.id, true); }}
                      >
                        {conditionOthers.creating ? 'Adding...' : conditionOthers.hasExactMatch ? 'Already in the list. Select the matching option.' : conditionOthers.searching ? 'Checking for existing options...' : `+ Add "${conditionOthers.input.trim()}" as a new condition`}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="w-full text-left px-4 py-2 text-sm text-primary-600 hover:bg-primary-50 focus:outline-none rounded-lg disabled:opacity-50"
                      disabled={conditionOthers.creating || conditionOthers.searching || conditionOthers.hasExactMatch}
                      onClick={async (e) => { e.preventDefault(); const item = await conditionOthers.createItem(conditionOthers.input.trim()); if (item) handleSelfConditionChange(item.id, true); }}
                    >
                      {conditionOthers.creating ? 'Adding...' : conditionOthers.hasExactMatch ? 'Already in the list. Select the matching option.' : conditionOthers.searching ? 'Checking for existing options...' : `+ Add "${conditionOthers.input.trim()}" as a new condition`}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

        </div>
      )}

      {/* Family Medical History */}
      {activeTab === 'family' && (
        <div role="tabpanel" aria-label="Family" className="record-history-panel">
          <p className="text-sm text-secondary-600 mb-4">
            Check any conditions that apply to your immediate family members and specify who has it:
          </p>

          {catalogsLoading ? (
            <CatalogLoader />
          ) : medicalConditionCatalog.length === 0 ? (
            <p className="text-sm text-secondary-400 italic">No conditions available.</p>
          ) : (
            <ExpandableOptionList showSummary={false} items={medicalConditionCatalog.filter(condition => !isNotApplicableCondition(condition.name) || data.family?.[condition.id])} isSelected={condition => !!data.family?.[condition.id]} className="grid grid-cols-1 md:grid-cols-2 gap-4" renderItem={(condition) => (
                <div
                  key={condition.id}
                  className="border border-neutral-200 rounded-lg p-4 hover:border-primary-400 transition-colors"
                >
                  <Checkbox
                    label={condition.name}
                    checked={data.family?.[condition.id] || false}
                    onChange={(e) => handleFamilyConditionChange(condition.id, e.target.checked)}
                  />
                  {data.family?.[condition.id] && (
                    <div className="mt-2 ml-6">
                      <Input
                        placeholder="Who has this condition? (e.g., Mother, Father, Sibling)"
                        value={data.familyWhoHasIt?.[condition.id] || ''}
                        onChange={(e) => handleFamilyWhoHasItChange(condition.id, e.target.value)}
                        className="text-sm"
                      />
                    </div>
                  )}
                </div>
              )} />
          )}

          {/* Dynamically added conditions from search */}
          {conditionOthers.dynamicItems.length > 0 && (
            <div className="mt-4"><ExpandableOptionList showSummary={false} items={additionalCatalogItems(medicalConditionCatalog, conditionOthers.dynamicItems)} className="grid grid-cols-1 md:grid-cols-2 gap-4" renderItem={(condition) => (
                <div
                  key={condition.id}
                  className="border border-neutral-200 rounded-lg p-4 hover:border-primary-400 transition-colors"
                >
                  <Checkbox
                    label={condition.name}
                    checked={data.family?.[condition.id] || false}
                    onChange={(e) => handleFamilyConditionChange(condition.id, e.target.checked)}
                  />
                  {data.family?.[condition.id] && (
                    <div className="mt-2 ml-6">
                      <Input
                        placeholder="Who has this condition? (e.g., Mother, Father, Sibling)"
                        value={data.familyWhoHasIt?.[condition.id] || ''}
                        onChange={(e) => handleFamilyWhoHasItChange(condition.id, e.target.value)}
                        className="text-sm"
                      />
                    </div>
                  )}
                </div>
              )} /></div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            <div className="border border-neutral-200 rounded-lg p-4 hover:border-primary-400 transition-colors">
              <Checkbox label="N/A — no applicable conditions" checked={!!data.noFamilyConditions}
                onChange={e => onChange({ ...data, noFamilyConditions: e.target.checked, family: {}, familyWhoHasIt: {} })} />
            </div>
          </div>
          {!catalogsLoading && <OptionListSummary count={medicalConditionCatalog.filter(condition => !isNotApplicableCondition(condition.name) || data.family?.[condition.id]).length} />}
          <OptionListSummary count={additionalCatalogItems(medicalConditionCatalog, conditionOthers.dynamicItems).length} />
          {/* Search or add conditions */}
          <div className="mt-4">
            <label className="block text-sm font-medium text-secondary-700 mb-1">Other Conditions (search or add):</label>
            <div ref={conditionOthers.wrapperRef} className="relative">
              <CatalogActivityOverlay action={conditionOthers.creating ? 'adding' : conditionOthers.searching ? 'searching' : null} />
              <input
                type="text"
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm bg-white text-secondary-800 focus:outline-none focus:ring-2 focus:ring-primary-400"
                placeholder="Type to search for a condition..."
                value={conditionOthers.input}
                autoComplete="off"
                onFocus={() => conditionOthers.setFocused(true)}
                onChange={(e) => conditionOthers.handleInputChange(e.target.value)}
              />
              {conditionOthers.focused && conditionOthers.input.trim().length >= 3 && (
                <div className="mt-1 border border-neutral-200 rounded-lg bg-white shadow-sm max-h-60 overflow-y-auto">
                  {conditionOthers.searching && (
                    <div className="px-4 py-2 text-xs text-secondary-400 italic">Searching...</div>
                  )}
                  {isNotApplicableCondition(conditionOthers.input) ? (
                    <p className="px-4 py-2 text-sm text-secondary-700">Select the N/A option above instead.</p>
                  ) : conditionOthers.suggestions.length > 0 ? (
                    <>
                      {conditionOthers.suggestions.filter(result => !isNotApplicableCondition(result.name)).slice(0, 5).map(result => (
                        <button
                          key={result.id}
                          type="button"
                          className="w-full text-left px-4 py-2 text-sm text-secondary-800 hover:bg-primary-50 focus:bg-primary-50 focus:outline-none first:rounded-t-lg last:rounded-b-lg border-b border-neutral-100 last:border-0"
                          onClick={(e) => { e.preventDefault(); const item = conditionOthers.selectItem(result); handleFamilyConditionChange(item.id, true); }}
                        >
                          {result.name}
                          {data.family?.[result.id] && (
                            <span className="ml-2 text-xs text-primary-500 font-medium">✓ Already selected</span>
                          )}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="w-full text-left px-4 py-2 text-sm text-primary-600 hover:bg-primary-50 focus:outline-none rounded-b-lg border-t border-neutral-200 disabled:opacity-50"
                        disabled={conditionOthers.creating || conditionOthers.searching || conditionOthers.hasExactMatch}
                        onClick={async (e) => { e.preventDefault(); const item = await conditionOthers.createItem(conditionOthers.input.trim()); if (item) handleFamilyConditionChange(item.id, true); }}
                      >
                        {conditionOthers.creating ? 'Adding...' : conditionOthers.hasExactMatch ? 'Already in the list. Select the matching option.' : conditionOthers.searching ? 'Checking for existing options...' : `+ Add "${conditionOthers.input.trim()}" as a new condition`}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="w-full text-left px-4 py-2 text-sm text-primary-600 hover:bg-primary-50 focus:outline-none rounded-lg disabled:opacity-50"
                      disabled={conditionOthers.creating || conditionOthers.searching || conditionOthers.hasExactMatch}
                      onClick={async (e) => { e.preventDefault(); const item = await conditionOthers.createItem(conditionOthers.input.trim()); if (item) handleFamilyConditionChange(item.id, true); }}
                    >
                      {conditionOthers.creating ? 'Adding...' : conditionOthers.hasExactMatch ? 'Already in the list. Select the matching option.' : conditionOthers.searching ? 'Checking for existing options...' : `+ Add "${conditionOthers.input.trim()}" as a new condition`}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

        </div>
      )}
      </RecordDisclosure>
    </div>
  );
};

export default MedicalHistoryForm;
