import ApplianceArchOptions from '../appliance-arch-options';
import { formatMediaUploadLimit, useMediaUploadLimit } from '@mdsystem/core/validation/use-media-upload-limit';
import { axiosRequest } from '../../../packages-core-adapter';
import DentalProcedureDateInput from '../dental-procedure-date-input';
import { getProcedureDateInput } from '../dental-procedure-date';
import { getFileSizeError } from '@mdsystem/core/validation/file-upload';
import React, { useState, useEffect } from 'react';
import { Input, Select, Textarea, AccordionSection, StepSectionHeader } from './form-elements';
import { Camera, ClipboardList, Wrench } from 'lucide-react';
import ToothIcon from './tooth-icon';
import { fetchAllDentalCatalogs } from './dental-history-service';
import { useBanner } from '../../../context/use-banner.js';
import useCatalogSearch from '../use-catalog-search';
import { searchOralApplianceCatalog, createOralApplianceCatalog } from '@core/services/emr-service';

const DentalHistoryStep = ({ formData, onChange, onCatalogItemSelected = () => {}, showProcedureDateErrors, showApplianceArchErrors }) => {
  const fileSizeMB = useMediaUploadLimit(axiosRequest);
  const uploadLimit = formatMediaUploadLimit(fileSizeMB);
  const { clearAllBanners } = useBanner();
  const [activeAccordion, setActiveAccordion] = useState('visits');
  const [catalogs, setCatalogs] = useState({
    oralAppliances: [],
    dentalProcedures: [],
    isLoading: true,
    error: null
  });
  const [photoError, setPhotoError] = useState('');
  const [applianceError, setApplianceError] = useState('');
  const applianceSearch = useCatalogSearch({ catalog: catalogs.oralAppliances, searchFn: searchOralApplianceCatalog, createFn: createOralApplianceCatalog, onItemSelected: item => onCatalogItemSelected('oralAppliances', item) });
  const applianceOptions = [...catalogs.oralAppliances, ...applianceSearch.dynamicItems.filter(item => !catalogs.oralAppliances.some(entry => String(entry.id) === String(item.id)))];
  const selectAppliance = item => {
    if (!item) { setApplianceError('Unable to add the appliance. Please try again.'); return; }
    setApplianceError('');
    if (!(formData.oralAppliances || []).some(entry => String(entry.tagId) === String(item.id))) {
      onChange({
        ...formData,
        catalogRegistry: {
          ...formData.catalogRegistry,
          oralAppliances: { ...formData.catalogRegistry?.oralAppliances, [item.id]: item },
        },
        oralAppliances: [...(formData.oralAppliances || []), { tagId: item.id, status: 'Active', dateIssued: new Date().toISOString().slice(0, 10), arch: 'None' }],
      });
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
    <div className="rounded-2xl border border-solid border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900 sm:p-6">
      <StepSectionHeader icon={<ToothIcon />} title="Dental History" tone="green" />

      <div className="space-y-3">
        {/* Dentist Visits Section */}
        <AccordionSection
          id="visits"
          title="Dentist Visits"
          icon={<ToothIcon />}
          isOpen={activeAccordion === 'visits'}
          onToggle={toggleAccordion}
        >
          <div className="space-y-4">
            <div>
              <p className="form-label m-0 text-secondary-800 dark:text-neutral-100">
                Have you visited a dentist? <span className="text-error-500">*</span>
              </p>
              <div className="flex items-center gap-6">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="seenByDentist" data-record-field="firstTimeDentist"
                    value="true"
                    checked={formData.seenByDentist === true}
                    onChange={(e) => handleInputChange('seenByDentist', true)}
                    className="w-4 h-4 text-primary-500 focus:ring-primary-500"
                  />
                  <span className="text-sm text-secondary-800 dark:text-neutral-200">Yes</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="seenByDentist" data-record-field="firstTimeDentist"
                    value="false"
                    checked={formData.seenByDentist === false}
                    onChange={(e) => handleInputChange('seenByDentist', false)}
                    className="w-4 h-4 text-primary-500 focus:ring-primary-500"
                  />
                  <span className="text-sm text-secondary-800 dark:text-neutral-200">No</span>
                </label>
              </div>
            </div>
            
            <Select
              label="When was your last dental cleaning?"
              required
              options={[
                { value: '0-6', label: '0 to 6 months ago' },
                { value: '7-12', label: '7 to 11 months ago' },
                { value: '12-24', label: '1 year or more' }
              ]}
              data-record-field="lastDentalCleaning" value={formData.lastDentalCleaning || ''}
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
          icon={<Wrench />}
          isOpen={activeAccordion === 'appliances'}
          onToggle={toggleAccordion}
        >
          <div className="space-y-5">
            <fieldset>
              <legend className="form-label text-secondary-800 dark:text-neutral-100">Are you wearing any intra-oral appliance? (e.g. braces, dentures) <span className="text-error-500">*</span></legend>
              <div className="flex gap-6">
                {[true, false].map(value => <label key={String(value)} className="flex items-center cursor-pointer">
                  <input type="radio" name="hasOralAppliances" data-record-field="hasIntraOralAppliance" checked={formData.hasOralAppliances === value} onChange={() => onChange({ ...formData, hasOralAppliances: value, ...(value ? {} : { oralAppliances: [], oralApplianceNotes: '', oralApplianceOtherDescription: '', oralApplianceOtherArch: 'None' }) })} className="form-checkbox" />
                  <span className="ml-2 text-sm text-secondary-800 dark:text-neutral-200">{value ? 'Yes' : 'No'}</span>
                </label>)}
              </div>
            </fieldset>
            {formData.hasOralAppliances === true && <div>
              <p className="form-label m-0 mb-2 text-secondary-800 dark:text-neutral-100">Select the appliances you wear</p>
              {catalogs.isLoading ? <p className="text-sm">Loading appliances...</p> : applianceOptions.length === 0 ? <p className="text-sm text-amber-600">Appliance catalog unavailable. Please try again later.</p> :
                <div className="dental-option-grid" role="group" aria-label="Intra-oral appliance types">
                  {applianceOptions.map(appliance => {
                    const selected = (formData.oralAppliances || []).find(entry => String(entry.tagId) === String(appliance.id));
                    return <div key={appliance.id} className={'dental-option-card' + (selected ? ' is-selected' : '')}>
                      <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={!!selected} onChange={event => event.target.checked ? selectAppliance(appliance) : handleInputChange('oralAppliances', (formData.oralAppliances || []).filter(entry => String(entry.tagId) !== String(appliance.id)))} /><span className="text-sm">{appliance.name}</span></label>
                      {selected && <ApplianceArchOptions appliance={appliance} arch={selected.arch}
                        onChange={arch => handleInputChange('oralAppliances', formData.oralAppliances.map(entry =>
                          String(entry.tagId) === String(appliance.id) ? { ...entry, arch } : entry))}
                        showError={showApplianceArchErrors} />}
                    </div>;
                  })}
                </div>}
              <div className="mt-4" ref={applianceSearch.wrapperRef}>
                <label htmlFor="update-appliance-search" className="block text-sm font-medium text-secondary-700 dark:text-neutral-300 mb-1">Other appliances (search or add)</label>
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
          icon={<ClipboardList />}
          isOpen={activeAccordion === 'procedures'}
          onToggle={toggleAccordion}
        >
          <div className="space-y-4">
            {catalogs.isLoading ? (
              <p className="text-sm text-secondary-500 dark:text-neutral-400 italic">Loading procedure catalog...</p>
            ) : (
              <>
            <div>
              <p className="m-0 mb-3 text-sm font-semibold text-secondary-800 dark:text-neutral-100">Which of the following dental procedures have you had for the past 24 months (2 years) or more? <span className="text-xs font-normal">(Select all that apply)</span></p>
                {catalogs.dentalProcedures.length === 0 ? (
                  <p className="text-sm text-amber-600 p-3 bg-amber-50 rounded-lg border border-amber-200">
                    Dental procedure catalog unavailable. Please try again later.
                  </p>
                ) : (
                  <div className="dental-option-grid">{catalogs.dentalProcedures.map((procedure) => {
                    const selected = (formData.dentalProcedures || []).find(p => String(p.procedureTypeId) === String(procedure.id));
                    return (
                      <div key={procedure.id} className={`dental-option-card${selected ? ' is-selected' : ''}`}>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={Boolean(selected)} onChange={(event) => {
                            const procedures = formData.dentalProcedures || [];
                            handleInputChange('dentalProcedures', event.target.checked
                              ? [...procedures, { procedureTypeId: procedure.id, procedureDate: '' }]
                              : procedures.filter(item => item !== selected));
                          }} />
                          <span className="text-sm">{procedure.name}</span>
                        </label>
                        {selected && <DentalProcedureDateInput name={procedure.name}
                          value={selected.dateInput || getProcedureDateInput(selected)}
                          showError={showProcedureDateErrors}
                          onChange={dateInput => handleInputChange('dentalProcedures', formData.dentalProcedures.map(item =>
                            item === selected ? { ...item, dateInput } : item
                          ))} />}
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
          icon={<Camera />}
          isOpen={activeAccordion === 'photos'}
          onToggle={toggleAccordion}
        >
          <div className="space-y-4">
            <p className="m-0 text-sm text-secondary-600 dark:text-neutral-400">Upload photos of your upper and lower teeth.</p>

            {photoError && <p role="alert" className="text-error-600">{photoError}</p>}

            {/* Upper Teeth Photo */}
            <div data-record-field="upperTeethPhoto" data-missing-record-detail="upper-teeth-photo" className="rounded-xl border-2 border-dashed border-neutral-300 p-4 dark:border-neutral-600 sm:p-5">
              <label className="block text-sm font-semibold text-secondary-800 dark:text-neutral-100 mb-2">
                Upload Photo of Upper Teeth *
              </label>
              {formData.upperTeethPhoto?.preview && (
                <div className="mb-3">
                  <img src={formData.upperTeethPhoto.preview} alt="Upper teeth preview" className="h-auto max-w-[min(100%,20rem)] rounded-lg border border-neutral-200" />
                </div>
              )}
              <label className="cursor-pointer inline-flex items-center rounded-full bg-primary-500 px-4 py-2 text-sm font-semibold text-neutral-800 transition-colors hover:bg-primary-600">
                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" /></svg>
                {formData.upperTeethPhoto ? 'Change file' : 'Add file'}{uploadLimit}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => {
                  const file = e.target.files[0];
                  if (file) {
                    const sizeError = getFileSizeError(file, fileSizeMB);
                    setPhotoError(sizeError ?? '');
                    if (sizeError) {
                      e.target.value = '';
                      return;
                    }
                    const reader = new FileReader();
                    reader.onloadend = () => handleInputChange('upperTeethPhoto', { file, preview: reader.result, name: file.name });
                    reader.readAsDataURL(file);
                  }
                }} />
              </label>
              {formData.upperTeethPhoto?.name && (
                <p className="m-0 mt-2 text-xs text-secondary-500 dark:text-neutral-400 break-words">{formData.upperTeethPhoto.name}</p>
              )}
            </div>

            {/* Lower Teeth Photo */}
            <div data-record-field="lowerTeethPhoto" data-missing-record-detail="lower-teeth-photo" className="rounded-xl border-2 border-dashed border-neutral-300 p-4 dark:border-neutral-600 sm:p-5">
              <label className="block text-sm font-semibold text-secondary-800 dark:text-neutral-100 mb-2">
                Upload Photo of Lower Teeth *
              </label>
              {formData.lowerTeethPhoto?.preview && (
                <div className="mb-3">
                  <img src={formData.lowerTeethPhoto.preview} alt="Lower teeth preview" className="h-auto max-w-[min(100%,20rem)] rounded-lg border border-neutral-200" />
                </div>
              )}
              <label className="cursor-pointer inline-flex items-center rounded-full bg-primary-500 px-4 py-2 text-sm font-semibold text-neutral-800 transition-colors hover:bg-primary-600">
                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" /></svg>
                {formData.lowerTeethPhoto ? 'Change file' : 'Add file'}{uploadLimit}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => {
                  const file = e.target.files[0];
                  if (file) {
                    const sizeError = getFileSizeError(file, fileSizeMB);
                    setPhotoError(sizeError ?? '');
                    if (sizeError) {
                      e.target.value = '';
                      return;
                    }
                    const reader = new FileReader();
                    reader.onloadend = () => handleInputChange('lowerTeethPhoto', { file, preview: reader.result, name: file.name });
                    reader.readAsDataURL(file);
                  }
                }} />
              </label>
              {formData.lowerTeethPhoto?.name && (
                <p className="m-0 mt-2 text-xs text-secondary-500 dark:text-neutral-400 break-words">{formData.lowerTeethPhoto.name}</p>
              )}
            </div>
          </div>
        </AccordionSection>


      </div>
    </div>
  );
};

export default DentalHistoryStep;
