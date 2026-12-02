import React, { useState, useEffect } from 'react';
import { Input, Select, Textarea, AccordionSection } from './form-elements';
import { fetchAllDentalCatalogs } from './dental-history-service';
import { useBanner } from '../../../context/use-banner.js';
import useCatalogSearch from '../use-catalog-search';
import { searchOralApplianceCatalog, createOralApplianceCatalog } from '@core/services/emr-service';

const DentalHistoryStep = ({ formData, onChange, onCatalogItemSelected = () => {} }) => {
  const { clearAllBanners } = useBanner();
  const [activeAccordion, setActiveAccordion] = useState('visits');
  const [catalogs, setCatalogs] = useState({
    oralAppliances: [],
    dentalProcedures: [],
    isLoading: true,
    error: null
  });
  const [applianceError, setApplianceError] = useState('');
  const applianceSearch = useCatalogSearch({ catalog: catalogs.oralAppliances, searchFn: searchOralApplianceCatalog, createFn: createOralApplianceCatalog, onItemSelected: item => onCatalogItemSelected('oralAppliances', item) });
  const applianceOptions = [...catalogs.oralAppliances, ...applianceSearch.dynamicItems.filter(item => !catalogs.oralAppliances.some(entry => String(entry.id) === String(item.id)))];
  const selectAppliance = item => {
    if (!item) { setApplianceError('Unable to add the appliance. Please try again.'); return; }
    setApplianceError('');
    if (!(formData.oralAppliances || []).some(entry => String(entry.tagId) === String(item.id))) {
      handleInputChange('oralAppliances', [...(formData.oralAppliances || []), { tagId: item.id, status: 'Active', dateIssued: new Date().toISOString().slice(0, 10), arch: 'None' }]);
    }
  };
  const hasDentalProcedures = formData.hasDentalProcedures ?? (formData.dentalProcedures?.length > 0 ? true : null);

  // Fetch catalogs on mount
  useEffect(() => {
    let isMounted = true;
    
    const loadCatalogs = async () => {
      try {
        console.log('📥 Loading dental catalogs...');
        const result = await fetchAllDentalCatalogs();
        
        if (isMounted) {
          setCatalogs({
            ...result,
            isLoading: false,
            error: result.error
          });
          clearAllBanners();
          console.log('✅ Dental catalogs loaded');
        }
      } catch (err) {
        if (isMounted) {
          console.error('❌ Failed to load dental catalogs:', err);
          setCatalogs(prev => ({
            ...prev,
            isLoading: false,
            error: err.message
          }));
        }
      }
    };

    loadCatalogs();
    
    return () => { isMounted = false; };
  }, []);

  useEffect(() => {
    (catalogs.oralAppliances || []).forEach((item) => onCatalogItemSelected('oralAppliances', item));
    (catalogs.dentalProcedures || []).forEach((item) => onCatalogItemSelected('dentalProcedures', item));
  }, [catalogs.oralAppliances, catalogs.dentalProcedures, onCatalogItemSelected]);

  const handleInputChange = (field, value) => {
    onChange({ ...formData, [field]: value });
  };

  const toggleAccordion = (id) => {
    setActiveAccordion(activeAccordion === id ? null : id);
  };

  return (
    <div className="bg-white dark:bg-neutral-900 rounded-xl p-6 shadow-lg border border-neutral-200 dark:border-neutral-700">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6 pb-4 border-b border-neutral-200 dark:border-neutral-700">
        <div className="w-10 h-10 rounded-lg bg-primary-100 dark:bg-primary-500/20 flex items-center justify-center">
          <svg className="w-5 h-5 text-primary-600 dark:text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
          </svg>
        </div>
        <h3 className="text-xl font-heading font-semibold text-secondary-800 dark:text-white" style={{ margin: 0 }}>
          Dental History
        </h3>
      </div>

      <div className="space-y-4">
        {/* Dentist Visits Section */}
        <AccordionSection
          id="visits"
          title="Dentist Visits"
          icon="🦷"
          isOpen={activeAccordion === 'visits'}
          onToggle={toggleAccordion}
        >
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-secondary-700 dark:text-primary-500 mb-2">
                Have you visited a dentist? *
              </label>
              <div className="flex items-center gap-6">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="seenByDentist"
                    value="true"
                    checked={formData.seenByDentist === true}
                    onChange={(e) => handleInputChange('seenByDentist', true)}
                    className="w-4 h-4 text-primary-500 focus:ring-primary-500"
                  />
                  <span className="text-sm text-secondary-700 dark:text-neutral-300">Yes</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="seenByDentist"
                    value="false"
                    checked={formData.seenByDentist === false}
                    onChange={(e) => handleInputChange('seenByDentist', false)}
                    className="w-4 h-4 text-primary-500 focus:ring-primary-500"
                  />
                  <span className="text-sm text-secondary-700 dark:text-neutral-300">No</span>
                </label>
              </div>
            </div>
            
            <Select
              label="When was your last dental cleaning? *"
              required
              options={[
                { value: '0-6', label: '0 to 6 months ago' },
                { value: '7-12', label: '7 to 11 months ago' },
                { value: '12-24', label: '1 year or more' }
              ]}
              value={formData.lastDentalCleaning || ''}
              onChange={(e) => handleInputChange('lastDentalCleaning', e.target.value)}
            />

            {formData.seenByDentist === true && (
              <Input
                label="When was your last dental consultation?"
                type="month"
                placeholder="YYYY-MM"
                value={formData.lastVisitDate || ''}
                onChange={(e) => handleInputChange('lastVisitDate', e.target.value)}
              />
            )}

            {formData.seenByDentist === true && (
              <Input
                label="Purpose of Last Visit"
                placeholder="e.g., Regular checkup, Tooth extraction, Cleaning"
                value={formData.purpose || ''}
                onChange={(e) => handleInputChange('purpose', e.target.value)}
              />
            )}
          </div>
        </AccordionSection>

        {/* Intraoral Appliances Section */}
        <AccordionSection
          id="appliances"
          title="Intraoral Appliances"
          icon="🔧"
          isOpen={activeAccordion === 'appliances'}
          onToggle={toggleAccordion}
        >
          <div className="space-y-5">
            <fieldset>
              <legend className="form-label">ARE YOU WEARING ANY INTRA-ORAL APPLIANCE (e.g. braces, dentures, etc.) <span className="text-error-500">*</span></legend>
              <div className="flex gap-4 mt-2 ml-6">
                {[true, false].map(value => <label key={String(value)} className="flex items-center cursor-pointer">
                  <input type="radio" name="hasOralAppliances" checked={formData.hasOralAppliances === value} onChange={() => onChange({ ...formData, hasOralAppliances: value, ...(value ? {} : { oralAppliances: [], oralApplianceNotes: '', oralApplianceOtherDescription: '', oralApplianceOtherArch: 'None' }) })} className="form-checkbox" />
                  <span className="ml-2 text-secondary-700">{value ? 'Yes' : 'No'}</span>
                </label>)}
              </div>
            </fieldset>
            {formData.hasOralAppliances === true && <div>
              <p className="form-label mb-3">IF YES, KINDLY CHECK BELOW</p>
              {catalogs.isLoading ? <p className="text-sm">Loading appliances...</p> : applianceOptions.length === 0 ? <p className="text-sm text-amber-600">Appliance catalog unavailable. Please try again later.</p> :
                <div className="dental-option-grid ml-2" role="group" aria-label="Intra-oral appliance types">
                  {applianceOptions.map(appliance => {
                    const selected = (formData.oralAppliances || []).find(entry => String(entry.tagId) === String(appliance.id));
                    return <div key={appliance.id} className={'dental-option-card' + (selected ? ' is-selected' : '')}>
                      <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={!!selected} onChange={event => event.target.checked ? selectAppliance(appliance) : handleInputChange('oralAppliances', (formData.oralAppliances || []).filter(entry => String(entry.tagId) !== String(appliance.id)))} /><span className="text-sm">{appliance.name}</span></label>
                      {selected && <div className="dental-option-details flex flex-wrap gap-x-3">{['Upper', 'Lower', 'Both'].map(loc => <label key={loc} className="flex items-center text-sm"><input type="radio" name={'update-appliance-arch-' + appliance.id} checked={selected.arch === loc} onChange={() => handleInputChange('oralAppliances', formData.oralAppliances.map(entry => String(entry.tagId) === String(appliance.id) ? { ...entry, arch: loc } : entry))} className="form-checkbox" /><span className="ml-1 text-secondary-700">{loc}</span></label>)}</div>}
                    </div>;
                  })}
                </div>}
              <div className="mt-4" ref={applianceSearch.wrapperRef}>
                <label htmlFor="update-appliance-search" className="block text-sm font-medium mb-2">Other appliances (search or add)</label>
                <input id="update-appliance-search" className="form-input w-full" value={applianceSearch.input} placeholder="Type at least 3 characters" onFocus={() => applianceSearch.setFocused(true)} onChange={event => { setApplianceError(''); applianceSearch.handleInputChange(event.target.value); }} />
                {applianceSearch.focused && applianceSearch.input.trim().length >= 3 && <div className="mt-2 rounded-lg border border-neutral-300 dark:border-neutral-600 p-2">
                  {applianceSearch.suggestions.map(item => <button key={item.id} type="button" className="block w-full rounded px-3 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-700" onMouseDown={event => event.preventDefault()} onClick={() => selectAppliance(applianceSearch.selectItem(item))}>{item.name}</button>)}
                  <button type="button" disabled={applianceSearch.creating || applianceSearch.searching || applianceSearch.hasExactMatch} className="block w-full px-3 py-2 text-left text-sm font-semibold text-primary-600 dark:text-primary-400 disabled:opacity-50" onMouseDown={event => event.preventDefault()} onClick={async () => selectAppliance(await applianceSearch.createItem(applianceSearch.input))}>{applianceSearch.creating ? 'Adding?' : applianceSearch.searching ? 'Checking for existing options?' : applianceSearch.hasExactMatch ? 'Already in the list. Select the matching option.' : '+ Add "' + applianceSearch.input.trim() + '" as a new appliance'}</button>
                </div>}
                {applianceError && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{applianceError}</p>}
              </div>
              <div className="mt-4"><Input label="Appliance notes" placeholder="Enter any additional details..." value={formData.oralApplianceNotes || ''} onChange={event => handleInputChange('oralApplianceNotes', event.target.value)} /></div>
            </div>}
          </div>
        </AccordionSection>

        {/* Dental Procedures Section */}
        <AccordionSection
          id="procedures"
          title="Dental Procedures"
          icon="🔬"
          isOpen={activeAccordion === 'procedures'}
          onToggle={toggleAccordion}
        >
          <div className="space-y-4">
            {catalogs.isLoading ? (
              <p className="text-sm text-secondary-500 dark:text-neutral-400 italic">Loading procedure catalog...</p>
            ) : (
              <>
            <div>
              <p className="text-sm font-semibold text-secondary-700 dark:text-neutral-300 mb-3">Which of the following dental procedures have you had for the past 24 months (2 years) or more? <span className="text-xs font-normal">(Select all that apply)</span></p>
                {catalogs.dentalProcedures.length === 0 ? (
                  <p className="text-sm text-amber-600 p-3 bg-amber-50 rounded-lg border border-amber-200">
                    Dental procedure catalog unavailable. Please try again later.
                  </p>
                ) : (
                  <div className="dental-option-grid">{catalogs.dentalProcedures.map((procedure) => {
                    const isSelected = (formData.dentalProcedures || []).some(p => p.procedureTypeId === procedure.id);
                    return (
                      <div key={procedure.id} className={`dental-option-card${isSelected ? ' is-selected' : ''}`}>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={isSelected} onChange={(event) => {
                            const procedures = formData.dentalProcedures || [];
                            handleInputChange('dentalProcedures', event.target.checked
                              ? [...procedures, { procedureTypeId: procedure.id, procedureDate: '' }]
                              : procedures.filter(item => item.procedureTypeId !== procedure.id));
                          }} />
                          <span className="text-sm">{procedure.name}</span>
                        </label>
                      </div>
                    );
                  })}</div>
                )}
            </div>
              </>
            )}
          </div>
        </AccordionSection>

        {/* Dental Photos Section */}
        <AccordionSection
          id="photos"
          title="Dental Photos"
          icon="📸"
          isOpen={activeAccordion === 'photos'}
          onToggle={toggleAccordion}
        >
          <div className="space-y-4">
            <p className="text-sm text-secondary-600 dark:text-neutral-400">Upload photos of your upper and lower teeth.</p>

            {/* Upper Teeth Photo */}
            <div data-missing-record-detail="upper-teeth-photo" className="border-2 border-dashed border-neutral-300 dark:border-neutral-600 rounded-lg p-5">
              <label className="block text-sm font-medium text-secondary-700 dark:text-primary-500 mb-2">
                Upload Photo of Upper Teeth *
              </label>
              {formData.upperTeethPhoto?.preview && (
                <div className="mb-3">
                  <img src={formData.upperTeethPhoto.preview} alt="Upper teeth preview" className="max-w-xs rounded-lg border border-neutral-200" />
                </div>
              )}
              <label className="cursor-pointer inline-flex items-center px-4 py-2 border border-primary-600 text-primary-600 rounded-md hover:bg-primary-50 dark:hover:bg-primary-500/10 transition-colors text-sm">
                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" /></svg>
                {formData.upperTeethPhoto ? 'Change file' : 'Add file'}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => {
                  const file = e.target.files[0];
                  if (file) {
                    const reader = new FileReader();
                    reader.onloadend = () => handleInputChange('upperTeethPhoto', { file, preview: reader.result, name: file.name });
                    reader.readAsDataURL(file);
                  }
                }} />
              </label>
              {formData.upperTeethPhoto?.name && (
                <p className="text-xs text-secondary-500 mt-2">{formData.upperTeethPhoto.name}</p>
              )}
            </div>

            {/* Lower Teeth Photo */}
            <div data-missing-record-detail="lower-teeth-photo" className="border-2 border-dashed border-neutral-300 dark:border-neutral-600 rounded-lg p-5">
              <label className="block text-sm font-medium text-secondary-700 dark:text-primary-500 mb-2">
                Upload Photo of Lower Teeth *
              </label>
              {formData.lowerTeethPhoto?.preview && (
                <div className="mb-3">
                  <img src={formData.lowerTeethPhoto.preview} alt="Lower teeth preview" className="max-w-xs rounded-lg border border-neutral-200" />
                </div>
              )}
              <label className="cursor-pointer inline-flex items-center px-4 py-2 border border-primary-600 text-primary-600 rounded-md hover:bg-primary-50 dark:hover:bg-primary-500/10 transition-colors text-sm">
                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" /></svg>
                {formData.lowerTeethPhoto ? 'Change file' : 'Add file'}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => {
                  const file = e.target.files[0];
                  if (file) {
                    const reader = new FileReader();
                    reader.onloadend = () => handleInputChange('lowerTeethPhoto', { file, preview: reader.result, name: file.name });
                    reader.readAsDataURL(file);
                  }
                }} />
              </label>
              {formData.lowerTeethPhoto?.name && (
                <p className="text-xs text-secondary-500 mt-2">{formData.lowerTeethPhoto.name}</p>
              )}
            </div>
          </div>
        </AccordionSection>


      </div>
    </div>
  );
};

export default DentalHistoryStep;
