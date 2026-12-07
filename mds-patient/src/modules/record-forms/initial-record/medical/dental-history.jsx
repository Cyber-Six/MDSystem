import { formatMediaUploadLimit, useMediaUploadLimit } from '@mdsystem/core/validation/use-media-upload-limit';
import { axiosRequest } from '../../../../packages-core-adapter';
import DentalProcedureDateInput from '../../dental-procedure-date-input';
import { getFileSizeError } from '@mdsystem/core/validation/file-upload';
import React from 'react';
import { Input, Checkbox } from './form-elements';
import useCatalogSearch from '../../use-catalog-search';
import { searchOralApplianceCatalog, createOralApplianceCatalog } from '@core/services/emr-service';
import RecordDisclosure from '../../record-disclosure';

const DentalHistoryForm = ({ data, onChange, oralApplianceCatalog = [], dentalProcedureCatalog = [], catalogsLoading = false, fieldErrors = {}, onClearFieldError = () => {}, onCatalogItemSelected }) => {
  const fileSizeMB = useMediaUploadLimit(axiosRequest);
  const uploadLimit = formatMediaUploadLimit(fileSizeMB);
  const [photoError, setPhotoError] = React.useState('');
  const [applianceError, setApplianceError] = React.useState('');
  const [proceduresOpen, setProceduresOpen] = React.useState(true);
  const applianceSearch = useCatalogSearch({ catalog: oralApplianceCatalog, searchFn: searchOralApplianceCatalog, createFn: createOralApplianceCatalog, onItemSelected: onCatalogItemSelected });
  const selectAppliance = (item) => {
    if (!item) { setApplianceError('Unable to add the appliance. Please try again.'); return; }
    setApplianceError('');
    handleApplianceChange(item.id, true);
  };
  const handleChange = (field, value) => {
    onClearFieldError(field);
    onChange({ ...data, [field]: value });
  };

  const handleApplianceChange = (applianceId, checked) => {
    const current = data.intraOralAppliances?.[applianceId];
    const arch = (typeof current === 'object' && current?.arch) ? current.arch : '';
    onChange({
      ...data,
      intraOralAppliances: {
        ...data.intraOralAppliances,
        [applianceId]: { checked, arch }
      }
    });
  };

  const handleApplianceArchChange = (applianceId, arch) => {
    const current = data.intraOralAppliances?.[applianceId];
    const prevChecked = typeof current === 'object' ? !!current?.checked : !!current;
    onChange({
      ...data,
      intraOralAppliances: {
        ...data.intraOralAppliances,
        [applianceId]: { checked: prevChecked, arch }
      }
    });
  };

  const handleDentalProcedureChange = (id, checked) => {
    onChange({
      ...data,
      selectedDentalProcedures: {
        ...data.selectedDentalProcedures,
        [id]: checked
      }
    });
  };

  const handleFileChange = (field, event) => {
    const file = event.target.files[0];
    if (file) {
      const sizeError = getFileSizeError(file, fileSizeMB);
      setPhotoError(sizeError ?? '');
      if (sizeError) {
        event.target.value = '';
        return;
      }
      // Create a preview URL for the image
      const reader = new FileReader();
      reader.onloadend = () => {
        handleChange(field, {
          file: file,
          preview: reader.result,
          name: file.name
        });
      };
      reader.readAsDataURL(file);
    }
  };

  return (
    <div className="space-y-4">
      {/* ── Dental Visit History Card ── */}
      <div className="form-section">
        <h3 className="text-lg font-heading font-semibold text-secondary-900 mb-5 flex items-center gap-2">
          <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-blue-100 text-blue-600">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </span>
          Dental Visit History
        </h3>

        <div className="space-y-5">
          {/* First Time to See Dentist */}
          <div className={`${fieldErrors.firstTimeDentist ? 'border-2 border-error-500 rounded-lg p-4 bg-error-50' : ''}`}>
            <label className="form-label">
              IS THIS YOUR FIRST TIME TO BE SEEN BY A DENTIST ? <span className="text-error-500">*</span>
            </label>
            <div className="flex gap-4 mt-2 ml-6">
              <label className="flex items-center">
                <input
                  type="radio"
                  name="firstTimeDentist"
                  value="yes"
                  checked={data.firstTimeDentist === 'yes'}
                  onChange={(e) => handleChange('firstTimeDentist', e.target.value)}
                  className="form-checkbox"
                />
                <span className="ml-2 text-secondary-700">Yes</span>
              </label>
              <label className="flex items-center">
                <input
                  type="radio"
                  name="firstTimeDentist"
                  value="no"
                  checked={data.firstTimeDentist === 'no'}
                  onChange={(e) => handleChange('firstTimeDentist', e.target.value)}
                  className="form-checkbox"
                />
                <span className="ml-2 text-secondary-700">No</span>
              </label>
            </div>
            {fieldErrors.firstTimeDentist && (
              <p className="text-sm text-error-600 mt-2 ml-6">{fieldErrors.firstTimeDentist}</p>
            )}
          </div>

          {/* Last Dental Consultation */}
          {data.firstTimeDentist === 'no' && (
            <div>
              <Input
                label="When was your last dental consultation?"
                type="month"
                placeholder="YYYY-MM"
                value={data.lastDentalConsultation || ''}
                onChange={(e) => handleChange('lastDentalConsultation', e.target.value)}
              />
            </div>
          )}

          {/* Last Dental Cleaning */}
          <div className={`${fieldErrors.lastDentalCleaning ? 'border-2 border-error-500 rounded-lg p-4 bg-error-50' : ''}`}>
            <label className="form-label">
              WHEN WAS YOUR LAST DENTAL CLEANING? <span className="text-error-500">*</span>
            </label>
            <div className="space-y-2 mt-2 ml-6">
              <label className="flex items-center">
                <input type="radio" name="lastDentalCleaning" value="0 to 6 months ago" checked={data.lastDentalCleaning === '0 to 6 months ago'} onChange={(e) => handleChange('lastDentalCleaning', e.target.value)} className="form-checkbox" />
                <span className="ml-2 text-secondary-700">0 to 6 months ago</span>
              </label>
              <label className="flex items-center">
                <input type="radio" name="lastDentalCleaning" value="7 to 11 months ago" checked={data.lastDentalCleaning === '7 to 11 months ago'} onChange={(e) => handleChange('lastDentalCleaning', e.target.value)} className="form-checkbox" />
                <span className="ml-2 text-secondary-700">7 to 11 months ago</span>
              </label>
              <label className="flex items-center">
                <input type="radio" name="lastDentalCleaning" value="1 year or more" checked={data.lastDentalCleaning === '1 year or more'} onChange={(e) => handleChange('lastDentalCleaning', e.target.value)} className="form-checkbox" />
                <span className="ml-2 text-secondary-700">1 year or more</span>
              </label>
            </div>
            {fieldErrors.lastDentalCleaning && (
              <p className="text-sm text-error-600 mt-2 ml-6">{fieldErrors.lastDentalCleaning}</p>
            )}
          </div>
        </div>
      </div>

      {/* ── Intra-Oral Appliances Card ── */}
      <div className="form-section">
        <h3 className="text-lg font-heading font-semibold text-secondary-900 mb-5 flex items-center gap-2">
          <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-purple-100 text-purple-600">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
            </svg>
          </span>
          Intra-Oral Appliances
        </h3>

        <div className="space-y-5">
          <div className={`${fieldErrors.hasIntraOralAppliance ? 'border-2 border-error-500 rounded-lg p-4 bg-error-50' : ''}`}>
            <label className="form-label">
              ARE YOU WEARING ANY INTRA-ORAL APPLIANCE (e.g. braces, dentures, etc.) <span className="text-error-500">*</span>
            </label>
            <div className="flex gap-4 mt-2 ml-6">
              <label className="flex items-center">
                <input type="radio" name="hasIntraOralAppliance" value="yes" checked={data.hasIntraOralAppliance === 'yes'} onChange={(e) => handleChange('hasIntraOralAppliance', e.target.value)} className="form-checkbox" />
                <span className="ml-2 text-secondary-700">Yes</span>
              </label>
              <label className="flex items-center">
                <input type="radio" name="hasIntraOralAppliance" value="no" checked={data.hasIntraOralAppliance === 'no'} onChange={(e) => handleChange('hasIntraOralAppliance', e.target.value)} className="form-checkbox" />
                <span className="ml-2 text-secondary-700">No</span>
              </label>
            </div>
            {fieldErrors.hasIntraOralAppliance && (
              <p className="text-sm text-error-600 mt-2 ml-6">{fieldErrors.hasIntraOralAppliance}</p>
            )}
          </div>

        {/* Appliance Types */}
        {data.hasIntraOralAppliance === 'yes' && (
          <div>
            <label className="form-label mb-3">IF YES, KINDLY CHECK BELOW</label>
            {catalogsLoading ? (
              <div className="flex items-center gap-2 text-sm text-secondary-500 py-4">
                <svg className="animate-spin w-4 h-4 text-primary-500" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Loading appliances...
              </div>
            ) : oralApplianceCatalog.length === 0 ? (
              <p className="text-sm text-secondary-400 italic">No appliances available.</p>
            ) : (
              <div className="dental-option-grid ml-2" role="group" aria-label="Intra-oral appliance types">
                {oralApplianceCatalog.map((appliance) => {
                  const appVal = data.intraOralAppliances?.[appliance.id];
                  const isChecked = typeof appVal === 'object' ? !!appVal?.checked : !!appVal;
                  const arch = typeof appVal === 'object' ? (appVal?.arch || '') : '';
                  return (
                    <div key={appliance.id} className={`dental-option-card${isChecked ? ' is-selected' : ''}`}>
                      <Checkbox label={appliance.name} checked={isChecked} onChange={(e) => handleApplianceChange(appliance.id, e.target.checked)} />
                      {isChecked && (
                        <div className="dental-option-details flex flex-wrap gap-x-3">
                          {['Upper', 'Lower', 'Both'].map((loc) => (
                            <label key={loc} className="flex items-center text-sm">
                              <input
                                type="radio"
                                name={`applianceArch-${appliance.id}`}
                                value={loc}
                                checked={arch === loc}
                                onChange={(e) => handleApplianceArchChange(appliance.id, e.target.value)}
                                className="form-checkbox"
                              />
                              <span className="ml-1 text-secondary-700">{loc}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-4" ref={applianceSearch.wrapperRef}>
              <label htmlFor="appliance-search" className="block text-sm font-medium mb-2">Other appliances (search or add)</label>
              <input id="appliance-search" className="form-input w-full" value={applianceSearch.input} placeholder="Type at least 3 characters" onFocus={() => applianceSearch.setFocused(true)} onChange={(event) => { setApplianceError(''); applianceSearch.handleInputChange(event.target.value); }} />
              {applianceSearch.focused && applianceSearch.input.trim().length >= 3 && (
                <div className="mt-2 rounded-lg border border-neutral-300 dark:border-neutral-600 p-2">
                  {applianceSearch.suggestions.map(item => <button key={item.id} type="button" className="block w-full rounded px-3 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-700" onMouseDown={event => event.preventDefault()} onClick={() => selectAppliance(applianceSearch.selectItem(item))}>{item.name}</button>)}
                  <button type="button" disabled={applianceSearch.creating || applianceSearch.searching || applianceSearch.hasExactMatch} className="block w-full px-3 py-2 text-left text-sm font-semibold text-primary-600 dark:text-primary-400 disabled:opacity-50" onMouseDown={event => event.preventDefault()} onClick={async () => selectAppliance(await applianceSearch.createItem(applianceSearch.input))}>{applianceSearch.creating ? 'Adding…' : applianceSearch.searching ? 'Checking for existing options…' : applianceSearch.hasExactMatch ? 'Already in the list. Select the matching option.' : `+ Add "${applianceSearch.input.trim()}" as a new appliance`}</button>
                  {applianceSearch.searching && <p className="px-3 py-2 text-sm">Searching…</p>}
                </div>
              )}
              {applianceError && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{applianceError}</p>}
            </div>
          </div>
        )}

        </div>
      </div>

      {/* ── Dental Procedures Card ── */}
      <div className="form-section">
        <h3 className="text-lg font-heading font-semibold text-secondary-900 mb-5">
          <button type="button" data-record-accordion="procedures" aria-expanded={proceduresOpen}
            onClick={() => setProceduresOpen(open => !open)}
            className="flex w-full items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
          <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-amber-100 text-amber-600">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
            </svg>
          </span>
          <span className="flex-1">Dental Procedures</span>
          <span aria-hidden="true">{proceduresOpen ? '−' : '+'}</span>
          </button>
        </h3>

        <RecordDisclosure open={proceduresOpen}>
        <div className="space-y-4">
          <label className="form-label">
            WHICH OF THE FOLLOWING DENTAL PROCEDURES HAVE YOU HAD FOR THE PAST 24 MONTHS (2 YEARS) OR MORE?
            <span className="text-xs font-normal text-secondary-500 ml-2">(Select all that apply)</span>
          </label>

          {catalogsLoading ? (
            <div className="flex items-center gap-2 text-sm text-secondary-500 py-4">
              <svg className="animate-spin w-4 h-4 text-primary-500" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Loading procedures...
            </div>
          ) : dentalProcedureCatalog.length === 0 ? (
            <p className="text-sm text-secondary-400 italic">No procedures available.</p>
          ) : (
            <div className="dental-option-grid">
              {dentalProcedureCatalog.map((procedure) => (
                <div key={procedure.id} className={`dental-option-card${data.selectedDentalProcedures?.[procedure.id] ? ' is-selected' : ''}`}>
                  <Checkbox
                    label={procedure.name}
                    checked={data.selectedDentalProcedures?.[procedure.id] || false}
                    onChange={(e) => handleDentalProcedureChange(procedure.id, e.target.checked)}
                  />
                  {data.selectedDentalProcedures?.[procedure.id] && (
                    <DentalProcedureDateInput name={procedure.name}
                      value={data.procedureDates?.[procedure.id]}
                      showError={Boolean(fieldErrors.dentalProcedureDate)}
                      onChange={value => handleChange('procedureDates', { ...data.procedureDates, [procedure.id]: value })} />
                  )}
                </div>
              ))}
            </div>
          )}

        </div>
        </RecordDisclosure>
      </div>

      {photoError && <p role="alert" className="text-error-600">{photoError}</p>}

      {/* ── Dental Photos Card ── */}
      <div className="form-section">
        <h3 className="text-lg font-heading font-semibold text-secondary-900 mb-5 flex items-center gap-2">
          <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-green-100 text-green-600">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </span>
          Dental Photos
        </h3>

        <div className="space-y-5">
        <div data-record-field="upperTeethPhoto" className={`border-2 ${fieldErrors.upperTeethPhoto ? 'border-error-500 bg-error-50' : 'border-dashed border-secondary-300'} rounded-lg p-6`}>
          <label className="form-label">
            UPLOAD PHOTO OF UPPER TEETH <span className="text-error-500">*</span>
          </label>
          <p className="text-xs text-secondary-600 mb-4">Please upload your DENTAL PHOTOS AS SEEN IN THE PHOTO</p>
          {fieldErrors.upperTeethPhoto && (
            <p className="text-sm text-error-600 mb-3 font-semibold">{fieldErrors.upperTeethPhoto}</p>
          )}

          {data.upperTeethPhoto?.preview && (
            <div className="mb-4">
              <img
                src={data.upperTeethPhoto.preview}
                alt="Upper teeth preview"
                className="max-w-md rounded-lg border border-secondary-200"
              />
              <p className="text-xs text-secondary-500 mt-2">UPPER PHOTO SAMPLE</p>
              <p className="text-xs text-secondary-500">Upload one supported file{uploadLimit}.</p>
            </div>
          )}

          <label className="cursor-pointer inline-flex items-center px-4 py-2 border border-primary-600 text-primary-600 rounded-md hover:bg-primary-50 transition-colors">
            <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
            </svg>
            Add file
            <input
              type="file"
              accept="image/*"
              onChange={(e) => handleFileChange('upperTeethPhoto', e)}
              className="hidden"
            />
          </label>
          {data.upperTeethPhoto?.name && (
            <p className="text-sm text-secondary-700 mt-2">{data.upperTeethPhoto.name}</p>
          )}
        </div>

        {/* Upload Lower Teeth Photo */}
        <div data-record-field="lowerTeethPhoto" className={`border-2 ${fieldErrors.lowerTeethPhoto ? 'border-error-500 bg-error-50' : 'border-dashed border-secondary-300'} rounded-lg p-6`}>
          <label className="form-label">
            UPLOAD PHOTO OF LOWER TEETH <span className="text-error-500">*</span>
          </label>
          <p className="text-xs text-secondary-600 mb-4">Please upload your DENTAL PHOTOS AS SEEN IN THE PHOTO</p>
          {fieldErrors.lowerTeethPhoto && (
            <p className="text-sm text-error-600 mb-3 font-semibold">{fieldErrors.lowerTeethPhoto}</p>
          )}

          {data.lowerTeethPhoto?.preview && (
            <div className="mb-4">
              <img
                src={data.lowerTeethPhoto.preview}
                alt="Lower teeth preview"
                className="max-w-md rounded-lg border border-secondary-200"
              />
              <p className="text-xs text-secondary-500 mt-2">LOWER PHOTO SAMPLE</p>
              <p className="text-xs text-secondary-500">Upload one supported file{uploadLimit}.</p>
            </div>
          )}

          <label className="cursor-pointer inline-flex items-center px-4 py-2 border border-primary-600 text-primary-600 rounded-md hover:bg-primary-50 transition-colors">
            <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
            </svg>
            Add file
            <input
              type="file"
              accept="image/*"
              onChange={(e) => handleFileChange('lowerTeethPhoto', e)}
              className="hidden"
            />
          </label>
          {data.lowerTeethPhoto?.name && (
            <p className="text-sm text-secondary-700 mt-2">{data.lowerTeethPhoto.name}</p>
          )}
        </div>
        </div>
      </div>
    </div>
  );
};

export default DentalHistoryForm;
