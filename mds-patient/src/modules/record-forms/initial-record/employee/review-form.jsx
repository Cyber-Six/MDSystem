import React from 'react';
import { formatProcedureDateInput } from '../../dental-procedure-date';
import { Checkbox, Input } from '../medical/form-elements';
import { InitialReviewVisionGrades, ReviewSectionHeader, ReviewDataRow, ReviewNote, resolveCatalogLabel, formatReviewDate, collectUnresolvedCatalogSelections } from '../review-components';

const EmployeeReviewForm = ({ formData, onEdit, certification, onCertificationChange, catalogs = {}, fieldErrors = {}, onClearFieldError = () => {} }) => {
  const handleCertificationChange = (field, value) => {
    onClearFieldError(field);
    onCertificationChange({ ...certification, [field]: value });
  };

  const formatDate = formatReviewDate;

  const getCatalogName = (catalog, id) => {
    return resolveCatalogLabel(catalog, id, catalogs?.registry) || `Unresolved choice (${id})`;
  };
  const validId = (id) => /^[1-9]\d*$/.test(String(id ?? ''));
  const unresolvedSelections = collectUnresolvedCatalogSelections(formData, catalogs);
  const unresolvedStep = unresolvedSelections.some(([key]) => key === 'medicalConditionCatalog') ? 1
    : unresolvedSelections.some(([key]) => key === 'oralApplianceCatalog' || key === 'dentalProcedureCatalog') ? 3 : 2;

  const SectionHeader = ReviewSectionHeader;
  const DataRow = ReviewDataRow;

  return (
    <div className="space-y-6">
      {unresolvedSelections.length > 0 && <div role="alert" className="rounded-lg border border-error-400 bg-error-50 p-4 text-error-800">Some selected choices cannot be identified. Edit the affected section before certifying.<button type="button" className="ml-3 underline font-semibold" onClick={() => onEdit(unresolvedStep)}>Edit affected section</button></div>}
      {/* Error Banner */}
      {Object.keys(fieldErrors).length > 0 && (
        <div className="bg-orange-50 border-l-4 border-orange-500 p-3 rounded-lg">
          <div className="flex items-start gap-2">
            <svg className="w-4 h-4 text-orange-600 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <div className="flex-1">
              <h3 className="text-xs font-semibold text-orange-800 mb-0.5">Issues:</h3>
              <ul className="text-xs text-orange-700 space-y-0">
                {Object.entries(fieldErrors).map(([field, error]) => (
                  <li key={field} className="flex items-start">
                    <span className="mr-1.5 flex-shrink-0">•</span>
                    <span>{error}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Personal Information */}
      <div className="form-section">
        <SectionHeader title="Personal Information" onEditClick={() => onEdit(0)} />
        <dl className="space-y-1">
          <DataRow label="Full Name" value={`${formData.personalInfo?.surname || ''}${formData.personalInfo?.surname ? ', ' : ''}${formData.personalInfo?.firstName || ''} ${formData.personalInfo?.middleName || ''}`.trim()} />
          <DataRow label="Employee ID" value={formData.personalInfo?.employeeId} />
          <DataRow label="Birthday" value={formatDate(formData.personalInfo?.birthday)} />
          <DataRow label="Age" value={formData.personalInfo?.age} />
          <DataRow label="Gender" value={formData.personalInfo?.gender} />
          <DataRow label="Civil Status" value={formData.personalInfo?.civilStatus} />
          <DataRow label="Nationality" value={formData.personalInfo?.nationality} />
          <DataRow label="Religion" value={formData.personalInfo?.religion} />
          <DataRow label="Address" value={formData.personalInfo?.address} />
          <DataRow label="Contact Number" value={formData.personalInfo?.contactNumber} />
          <DataRow label="Email" value={formData.personalInfo?.activeEmail} />
          <DataRow label="Suffix" value={formData.personalInfo?.suffix} />
        </dl>
      </div>

      {/* Employment Information */}
      <div className="form-section">
        <SectionHeader title="Employment Information" onEditClick={() => onEdit(0)} />
        <dl className="space-y-1">
          <DataRow label="Department" value={formData.personalInfo?.department} />
          <DataRow 
            label="Employment Category" 
            value={formData.personalInfo?.employmentCategory === 'Other' 
              ? `Other: ${formData.personalInfo?.employmentCategoryOther || 'Not specified'}`
              : formData.personalInfo?.employmentCategory
            } 
          />
          <DataRow label="Position" value={formData.personalInfo?.position} />
          <DataRow label="Campus Branch" value={formData.personalInfo?.branch === 'QuezonCity' ? 'Quezon City' : formData.personalInfo?.branch} />
        </dl>
      </div>

      {/* Emergency Contacts */}
      <div className="form-section">
        <SectionHeader title="Emergency Contact Information" onEditClick={() => onEdit(0)} />
        {formData.personalInfo?.emergencyContacts?.map((contact, index) => {
          if (!contact?.name?.trim()) return null; // skip empty optional contacts
          return (
          <div key={index} className="medical-review-group mb-3">
              <h5 className="mb-2">Contact {index + 1}</h5>
              <dl className="space-y-1">
                <DataRow label="Person/s to be Contacted" value={contact.name} />
                <DataRow label="Relationship" value={contact.relationship} />
                <DataRow label="Address of Contact Person" value={contact.address} />
                <DataRow label="Contact Number During Emergency" value={contact.contactNumber} />
              </dl>
            </div>
          );
        })}
      </div>

      {/* Medical History */}
      <div className="form-section">
        <SectionHeader title="Medical History" onEditClick={() => onEdit(1)} />
        <div className="medical-review-groups">
        <div className="medical-review-group">
        <h5>Yourself</h5>
        <div className="flex flex-wrap gap-2">
          {formData.medicalHistory?.self && Object.entries(formData.medicalHistory.self).filter(([_, value]) => value).length > 0 ? (
            Object.entries(formData.medicalHistory.self)
              .filter(([, value]) => value)
              .map(([key, _]) => (
                <span key={key} className="inline-flex items-center px-3 py-1 rounded-full text-sm bg-error-100 text-error-800 font-medium">
                  {getCatalogName(catalogs?.medicalConditionCatalog, key)}
                </span>
              ))
          ) : (
            <p className="text-secondary-500 text-sm">No conditions reported</p>
          )}
        </div>
        </div>
        <div className="medical-review-group">
        <h5>Family</h5>
        {formData.medicalHistory?.family && Object.entries(formData.medicalHistory.family).some(([, value]) => value) ? (
          <div className="flex flex-wrap gap-2">
            {Object.entries(formData.medicalHistory.family).filter(([, value]) => value).map(([condition]) => (
              <div
                key={condition}
                className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-full border border-error-200 bg-error-50 px-3 py-1 text-sm text-error-800 dark:border-error-900 dark:bg-error-900/30 dark:text-error-200"
              >
                <span className="font-medium">{getCatalogName(catalogs?.medicalConditionCatalog, condition)}</span>
                <span className="text-xs opacity-80">{formData.medicalHistory?.familyWhoHasIt?.[condition] || 'Relative not specified'}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-secondary-500 text-sm">No family conditions reported</p>
        )}
        </div>
        </div>
      </div>

      {/* Medical Background */}
      <div className="form-section">
        <SectionHeader title="Medical Background" onEditClick={() => onEdit(2)} />
        
        {/* Immunizations */}
        <div className="medical-review-group mb-3">
          <h5 className="text-sm font-semibold text-secondary-700 mb-2">Immunizations</h5>
          <div className="flex flex-wrap gap-2">
            {formData.medicalBackground?.immunizations && Object.entries(formData.medicalBackground.immunizations).filter(([_, value]) => value).length > 0 ? (
              Object.entries(formData.medicalBackground.immunizations)
                .filter(([_, value]) => value)
                .map(([key, _]) => (
                  <span key={key} className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-sm bg-success-100 text-success-800 font-medium">
                    {getCatalogName(catalogs?.immunizationCatalog, key)}
                    <span className="text-xs opacity-70">({formData.medicalBackground?.immunizationDates?.[key] ? formatDate(formData.medicalBackground.immunizationDates[key]) : 'Date not provided'}; {formData.medicalBackground?.immunizationDoses?.[key] ?? 1} dose(s))</span>
                  </span>
                ))
            ) : (
              <p className="text-secondary-500 text-sm">None reported</p>
            )}
          </div>
        </div>

        <dl className="medical-review-groups">
          <div className="medical-review-group"><h5>Allergies</h5>
          <DataRow label="Allergies" value={formData.medicalBackground?.hasAllergies} />
          {formData.medicalBackground?.hasAllergies === 'Yes' && Object.entries(formData.medicalBackground?.allergies || {}).filter(([, entry]) => typeof entry === 'object' ? entry?.checked : entry).map(([id, entry]) => (
            <span key={`allergy-${id}`} className="mr-2 mt-2 inline-flex max-w-full flex-wrap items-baseline gap-x-1.5 rounded-full bg-error-100 px-3 py-1 text-sm font-semibold text-error-800 dark:bg-error-900/50 dark:text-error-200">
              {getCatalogName(catalogs?.allergenCatalog, id)}
              <span className="font-normal">({catalogs?.allergenCatalog?.find((item) => String(item.id) === String(id))?.type || 'Type not provided'}; {entry?.severity || 'Unknown'}; {entry?.status || 'Active'})</span>
            </span>
          ))}
          <ReviewNote label="Allergy Notes" value={formData.medicalBackground?.allergyOther} />
          </div>
          <div className="medical-review-group"><h5>Hospitalizations</h5>
          <DataRow label="Hospitalizations" value={formData.medicalBackground?.hasHospitalization} />
          {formData.medicalBackground?.hasHospitalization === 'Yes' &&
            Object.entries(formData.medicalBackground?.hospitalizationConditions || {})
              .filter(([, v]) => v)
              .map(([id]) => (
                <span key={id} className="mr-2 mt-2 inline-flex max-w-full flex-wrap items-baseline gap-x-1.5 rounded-full px-3 py-1 text-sm font-semibold bg-error-100 text-error-800 dark:bg-error-900/50 dark:text-error-200">
                  {getCatalogName(catalogs?.hospitalizationCatalog, id)}
                  <span className="font-normal">({[
                    formData.medicalBackground?.hospitalizationDates?.[id]?.admissionDate
                      ? `Admitted: ${formatDate(formData.medicalBackground.hospitalizationDates[id].admissionDate)}`
                      : 'Admitted: Not specified',
                    formData.medicalBackground?.hospitalizationDates?.[id]?.dischargeDate
                      ? `Discharged: ${formatDate(formData.medicalBackground.hospitalizationDates[id].dischargeDate)}`
                      : 'Discharged: Not specified',
                  ].join(' | ')})</span>
                </span>
              ))
          }
          <ReviewNote label="Hospitalization Notes" value={formData.medicalBackground?.hospitalizationNotes} />
          </div>
          <div className="medical-review-group"><h5>Operations</h5>
          <DataRow label="Operations" value={formData.medicalBackground?.hasOperation} />
          {formData.medicalBackground?.hasOperation === 'Yes' &&
            Object.entries(formData.medicalBackground?.operationConditions || {})
              .filter(([, v]) => v)
              .map(([id]) => (
                <span key={id} className="mr-2 mt-2 inline-flex max-w-full flex-wrap items-baseline gap-x-1.5 rounded-full px-3 py-1 text-sm font-semibold bg-warning-100 text-warning-800 dark:bg-warning-900/50 dark:text-warning-200">
                  {getCatalogName(catalogs?.operationCatalog, id)}
                  <span className="font-normal">({formData.medicalBackground?.operationDates?.[id]
                    ? formatDate(formData.medicalBackground.operationDates[id])
                    : 'Date not specified'})</span>
                </span>
              ))
          }
          <ReviewNote label="Operation Notes" value={formData.medicalBackground?.operationNotes} />
          </div>
          <div className="medical-review-group"><h5>Medications</h5>
          <DataRow label="Medications" value={formData.medicalBackground?.hasMedications} />
          <DataRow label="Medication Reason" value={formData.medicalBackground?.medicationReason} />
          {formData.medicalBackground?.hasMedications === 'Yes' && <div className="flex flex-wrap gap-2 py-2">{Object.entries(formData.medicalBackground?.selectedMedications || {}).filter(([, selected]) => selected).map(([id]) => (
            <span key={`medication-${id}`} className="inline-flex rounded-full bg-teal-100 px-3 py-1 text-xs font-semibold text-teal-800 dark:bg-teal-900/30 dark:text-teal-200">{getCatalogName(catalogs?.medicationCatalog, id)}</span>
          ))}</div>}
          <ReviewNote label="Medication Notes" value={formData.medicalBackground?.medicationNotes} />
          </div>
          <div className="medical-review-group"><h5>Daily habits and vision</h5>
          <DataRow label="Smoker" value={formData.medicalBackground?.smoker === 'yes' ? `Yes (${formData.medicalBackground?.smokerSticksPerDay ?? 'Not provided'} sticks/day, ${formData.medicalBackground?.smokerYears ?? 'Not provided'} years)` : formData.medicalBackground?.smoker === 'no' ? 'No' : undefined} />
          <DataRow label="Alcohol Drinker" value={formData.medicalBackground?.alcoholDrinker === 'yes' ? `Yes (${formData.medicalBackground?.alcoholFrequency || 'Not specified'})` : formData.medicalBackground?.alcoholDrinker === 'no' ? 'No' : undefined} />
          <DataRow label="Vaper" value={formData.medicalBackground?.vaper === 'yes' ? `Yes (${formData.medicalBackground?.vapeType || 'Not specified'}, ${formData.medicalBackground?.vapeFrequency || 'Not specified'})` : formData.medicalBackground?.vaper === 'no' ? 'No' : undefined} />
          <DataRow label="Eyeglasses" value={formData.medicalBackground?.eyeglasses === true ? 'Yes' : formData.medicalBackground?.eyeglasses === false ? 'No' : undefined} />
          <DataRow label="Contact Lenses" value={formData.medicalBackground?.contactLenses === true ? 'Yes' : formData.medicalBackground?.contactLenses === false ? 'No' : undefined} />
          <InitialReviewVisionGrades data={formData.medicalBackground} />
          </div>
        </dl>
      </div>

      {/* Dental History */}
      <div className="form-section">
        <SectionHeader title="Dental History" onEditClick={() => onEdit(3)} />
        <dl className="space-y-1">
          <DataRow label="First Time Dentist" value={formData.dentalHistory?.firstTimeDentist === 'yes' ? 'Yes' : formData.dentalHistory?.firstTimeDentist === 'no' ? 'No' : ''} />
          <DataRow label="Last Dental Cleaning" value={formData.dentalHistory?.lastDentalCleaning} />
          <DataRow label="Intra-Oral Appliance" value={formData.dentalHistory?.hasIntraOralAppliance === 'yes' ? 'Yes' : formData.dentalHistory?.hasIntraOralAppliance === 'no' ? 'No' : ''} />
          <DataRow label="Upper Teeth Photo" value={formData.dentalHistory?.upperTeethPhoto?.name || (formData.dentalHistory?.upperTeethPhoto ? 'Uploaded' : 'Not uploaded')} />
          <DataRow label="Lower Teeth Photo" value={formData.dentalHistory?.lowerTeethPhoto?.name || (formData.dentalHistory?.lowerTeethPhoto ? 'Uploaded' : 'Not uploaded')} />
          <DataRow label="Last Dental Consultation" value={formData.dentalHistory?.lastDentalConsultation ? formatDate(`${formData.dentalHistory.lastDentalConsultation}-01`) : undefined} />
        </dl>
        {Object.entries(formData.dentalHistory?.intraOralAppliances || {}).some(([id, entry]) => id !== 'other' && (typeof entry === 'object' ? entry?.checked : entry)) && (
          <div className="mt-4">
            <h5 className="text-sm font-semibold text-secondary-700 mb-2">Intra-Oral Appliances</h5>
            <div className="flex flex-wrap gap-2">
              {Object.entries(formData.dentalHistory.intraOralAppliances).filter(([id, entry]) => id !== 'other' && (typeof entry === 'object' ? entry?.checked : entry)).map(([id, entry]) => (
                <span key={id} className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-sm bg-blue-100 text-blue-800 font-medium">
                  {getCatalogName(catalogs?.oralApplianceCatalog, id)}{typeof entry === 'object' && entry?.arch && <span> · Location: {entry.arch}</span>}
                </span>
              ))}
            </div>
          </div>
        )}
        {Object.values(formData.dentalHistory?.selectedDentalProcedures || {}).some(Boolean) && (
          <div className="mt-4">
            <h5 className="text-sm font-semibold text-secondary-700 mb-2">Dental Procedures</h5>
            <div className="flex flex-wrap gap-2">
              {Object.entries(formData.dentalHistory.selectedDentalProcedures).filter(([, selected]) => selected).map(([id]) => {
                const name = getCatalogName(catalogs?.dentalProcedureCatalog, id);
                const date = formatProcedureDateInput(formData.dentalHistory.procedureDates?.[id]);
                return (
                  <span key={id} className="inline-flex items-center px-3 py-1 rounded-full text-sm bg-amber-100 text-amber-800 font-medium">
                    {date ? `${name} (${date})` : name}
                  </span>
                );
              })}
            </div>
          </div>
        )}
        <ReviewNote label="Appliance Notes" value={formData.dentalHistory?.applianceNotes} />
        {formData.dentalHistory?.upperTeethPhoto?.preview && <img className="mt-3 h-auto max-w-[min(100%,20rem)] rounded border" src={formData.dentalHistory.upperTeethPhoto.preview} alt="Upper teeth preview" />}
        {formData.dentalHistory?.lowerTeethPhoto?.preview && <img className="mt-3 h-auto max-w-[min(100%,20rem)] rounded border" src={formData.dentalHistory.lowerTeethPhoto.preview} alt="Lower teeth preview" />}
      </div>

      {/* OB-GYNE History (if female) */}
      {formData.personalInfo?.gender === 'Female' && (
        <div className="form-section">
          <SectionHeader title="OB-GYNE History" onEditClick={() => onEdit(4)} />
          <dl className="space-y-1">
            <DataRow label="Last Menstrual Period" value={formatDate(formData.obgyne?.lastMenstrualPeriod)} />
            <DataRow label="Menstruation Duration" value={formData.obgyne?.menstruationDuration === undefined || formData.obgyne?.menstruationDuration === null || formData.obgyne?.menstruationDuration === '' ? undefined : `${formData.obgyne.menstruationDuration} days`} />
            <DataRow label="Dysmenorrhea" value={formData.obgyne?.dysmenorrhea} />
          </dl>
        </div>
      )}

      {/* Certification */}
      <div className={`form-section ${fieldErrors.verified ? 'border-4 border-error-500 bg-error-50' : 'bg-primary-50 border-2 border-primary-300'}`}>
        <h3 className="text-xl font-heading font-semibold text-secondary-900 mb-6 flex items-center">
          <svg className="w-6 h-6 mr-2 text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          Certification
        </h3>

        {fieldErrors.verified && (
          <div className="mb-4 p-3 bg-error-100 border border-error-500 rounded-lg">
            <p className="text-sm text-error-700 font-semibold">{fieldErrors.verified}</p>
          </div>
        )}

        <div className={`bg-white p-4 rounded-xl ${fieldErrors.verified ? 'border-2 border-error-500' : 'border border-primary-200'}`}>
          <Checkbox
            label={
              <span className="text-sm text-secondary-700">
                I certify that the above information is <strong>true and correct</strong> to the best of my knowledge.
              </span>
            }
            data-record-field="verified" checked={certification.verified || false}
            onChange={(e) => handleCertificationChange('verified', e.target.checked)}
            disabled={unresolvedSelections.length > 0}
          />
        </div>
      </div>
    </div>
  );
};

export default EmployeeReviewForm;
