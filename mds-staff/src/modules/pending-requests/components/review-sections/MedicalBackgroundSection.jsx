import { catalogDisplay } from '../../../catalog-display';
import { displayableAcuityNote, readVisionGrades } from '../../../search-patient/visual-acuity';
import React from 'react';
import SectionWrapper, { DataRow, EditableField, formatReviewDate, hasReviewValue, ReviewChip, ReviewGroup, ReviewNote } from './SectionWrapper';

const NoEntries = ({ children }) => (
  <p className="m-0 text-sm text-secondary-600 dark:text-neutral-300">{children}</p>
);

const groupedNotes = (items, sharedNote, getName) => {
  const groups = new Map();
  const keyOf = (value) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toLowerCase() : '';
  const sharedKey = keyOf(sharedNote);
  items.forEach((item) => {
    const key = keyOf(item.notes);
    if (!key || key === sharedKey) return;
    const group = groups.get(key) || { value: item.notes, names: [] };
    group.names.push(getName(item));
    groups.set(key, group);
  });
  return [...groups.values()];
};

/**
 * MedicalBackgroundSection
 *
 * Displays sub-sections for: Allergies, Immunizations, Hospitalizations,
 * Operations/Surgeries, Medications, Lifestyle, Visual Acuity, Vital Signs.
 */
const MedicalBackgroundSection = ({
  allergyProfile,
  immunizationProfile,
  hospitalizationProfile,
  operationProfile,
  medicationProfile,
  lifestyle,
  visualAcuityProfile,
  vitalSigns,
  catalogs = {},
  isEditing = false,
  editedFields = {},
  onFieldChange,
  onToggleEdit,
  isPending = false,
  isLocked = false,
}) => {
  const hasEdits = Object.keys(editedFields).length > 0;

  const lifestyleKeys = ['smoker', 'cigarettesPerDay', 'yearsSmoked', 'alcoholConsumer', 'alcoholFrequency', 'vaper', 'vapeType', 'vapeFrequency', 'lifestyleNotes'];
  const hasLifestyleEdits = lifestyleKeys.some((key) => editedFields[key] !== undefined);
  const acuityKeys = ['acuityLeft', 'acuityRight', 'acuityNotes'];
  const hasAcuityEdits = acuityKeys.some((key) => editedFields[key] !== undefined);
  const vitalKeys = ['height_cm', 'weight_kg', 'blood_pressure', 'heart_rate', 'temperature'];
  const hasVitalEdits = vitalKeys.some((key) => editedFields[key] !== undefined);

  const getVal = (key, fallback) =>
    editedFields[key] !== undefined ? editedFields[key] : fallback;

  const getOriginal = (key, current) =>
    editedFields[key] !== undefined ? current : undefined;

  const showVapingDetails = !isEditing || getVal('vaper', lifestyle?.vapeUser ? 'Yes' : 'No') === 'Yes';
  const yesNo = (value) => value == null ? '' : value ? 'Yes' : 'No';
  const getCatalogName = (catalog, id, nameField = 'name') => {
    if (!catalog?.length || id === undefined || id === null) return null;
    const item = catalog.find((c) => String(c.id) === String(id));
    return catalogDisplay(item, nameField);
  };

  const immunizations = immunizationProfile?.immunizations ?? [];
  const allergies = allergyProfile?.allergies ?? [];
  const hospitalizations = hospitalizationProfile?.hospitalizations ?? [];
  const operations = operationProfile?.operations ?? [];
  const medications = medicationProfile?.medications ?? [];
  const allergyNotes = groupedNotes(allergies, allergyProfile?.notes, item => catalogs.allergenCatalog?.find(entry => String(entry.id) === String(item.allergenCatalogId))?.allergen || 'Unresolved choice');
  const hospitalizationNotes = groupedNotes(hospitalizations, hospitalizationProfile?.notes, item => getCatalogName(catalogs.hospitalizationCatalog, item.conditionId) || 'Unresolved choice');
  const operationNotes = groupedNotes(operations, operationProfile?.notes, item => getCatalogName(catalogs.operationCatalog, item.procedureId) || 'Unresolved choice');
  const medicationReasons = groupedNotes(medications.map(item => ({ ...item, notes: item.description })), null, item => getCatalogName(catalogs.medicationCatalog, item.medicineId) || 'Unresolved choice');

  const showLifestyle = [lifestyle?.smoker, lifestyle?.alcoholConsumer, lifestyle?.vapeUser, lifestyle?.notes,
    lifestyle?.numberOfCigarettesPerDay, lifestyle?.yearsSmoked, lifestyle?.frequencyOfAlcoholConsumption,
    lifestyle?.vapeType, lifestyle?.vapeFrequency, lifestyle?.yearsVaping].some(hasReviewValue);
  const acuity = visualAcuityProfile?.acuity;
  const { details: visualDetails, rows: visionGrades } = readVisionGrades(acuity, visualAcuityProfile?.notes);
  const acuityType = getCatalogName(catalogs.visualAcuityCatalog, acuity?.acuityId);
  const showAcuity = [acuityType, acuity?.left_eye, acuity?.right_eye, acuity?.recorded_at, acuity?.notes, visualAcuityProfile?.notes].some(hasReviewValue);
  const showVitals = [...vitalKeys, 'notes', 'created_at'].some((key) => hasReviewValue(vitalSigns?.[key]));

  return (
    <SectionWrapper
      title="Medical Background"
      isLocked={isLocked}
      isEditing={isEditing}
      onToggleEdit={onToggleEdit}
      hasEdits={hasEdits}
      isPending={isPending}
    >
      <ReviewGroup title="Immunizations">
        {immunizations.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {immunizations.map((item, index) => (
              <ReviewChip key={item.id ?? index} tone="vaccine" data-review-entry={`immunizationProfile:${index}`}
                detail={[formatReviewDate(item.immunizationDate), hasReviewValue(item.doseNumber) && `Dose ${item.doseNumber}`].filter(Boolean).join(' · ')}>
                {getCatalogName(catalogs.immunizationCatalog, item.vaccineTypeId) || 'Unresolved choice'}
              </ReviewChip>
            ))}
          </div>
        ) : <NoEntries>No immunizations recorded for this ticket.</NoEntries>}
      </ReviewGroup>

      <ReviewGroup title="Allergies" className="record-review-group record-review-allergies">
        {allergies.length > 0 ? (
          <>
            <dl><DataRow label="Has Allergies" value={true} /></dl>
            <p className="mb-1 mt-2 text-sm text-secondary-900 dark:text-neutral-100">Selected Allergies</p>
            <div className="flex flex-wrap gap-2">
              {allergies.map((item, index) => {
                const allergen = catalogs.allergenCatalog?.find((entry) => String(entry.id) === String(item.allergenCatalogId));
                const details = [allergen?.type, item.severity, item.status, formatReviewDate(item.dateIdentified)]
                  .filter(hasReviewValue).join(' · ');
                const category = String(allergen?.type || 'other').toLowerCase().replace(/[^a-z]+/g, '-');
                const severity = String(item.severity || 'unknown').toLowerCase().replace(/[^a-z]+/g, '-');
                return (
                  <ReviewChip key={item.id ?? index} tone={`allergy-${category}`} detail={details && `(${details})`} data-severity={severity} data-review-entry={`allergyProfile:${index}`}>
                    {catalogDisplay(allergen, 'allergen') || 'Unresolved choice'}
                  </ReviewChip>
                );
              })}
            </div>
          </>
        ) : <NoEntries>No allergy entries recorded for this ticket.</NoEntries>}
        <ReviewNote label="Allergy Notes" value={allergyProfile?.notes} />
        {allergyNotes.map((note, index) => <ReviewNote key={index} label={`Allergy Notes (${note.names.join(', ')})`} value={note.value} />)}
      </ReviewGroup>

      <ReviewGroup title="Hospitalizations">
        {hospitalizations.length > 0 ? <>
          <dl><DataRow label="Hospitalization" value={true} /></dl>
          <div className="flex flex-wrap gap-2" aria-label="Hospitalization records">
            {hospitalizations.map((item, index) => <ReviewChip key={item.id ?? index} tone="hospitalization" data-review-entry={`hospitalizationProfile:${index}`}
              detail={`(${[item.admissionDate && `Admitted ${formatReviewDate(item.admissionDate)}`, item.dischargeDate && `Discharged ${formatReviewDate(item.dischargeDate)}`].filter(Boolean).join(' · ') || 'Date not specified'})`}>
              {getCatalogName(catalogs.hospitalizationCatalog, item.conditionId) || 'Unresolved choice'}
            </ReviewChip>)}
          </div>
        </> : <NoEntries>No hospitalizations recorded for this ticket.</NoEntries>}
        <ReviewNote label="Hospitalization Notes" value={hospitalizationProfile?.notes} />
        {hospitalizationNotes.map((note, index) => <ReviewNote key={index} label={`Hospitalization Notes (${note.names.join(', ')})`} value={note.value} />)}
      </ReviewGroup>

      <ReviewGroup title="Surgery and Operations">
        {operations.length > 0 ? <>
          <dl><DataRow label="Surgery/Operation" value={true} /></dl>
          <div className="flex flex-wrap gap-2" aria-label="Surgery and operation records">
            {operations.map((item, index) => <ReviewChip key={item.id ?? index} tone="procedure" detail={`(${formatReviewDate(item.operationDate) || 'Date not specified'})`} data-review-entry={`operationProfile:${index}`}>
              {getCatalogName(catalogs.operationCatalog, item.procedureId) || 'Unresolved choice'}
            </ReviewChip>)}
          </div>
        </> : <NoEntries>No surgeries or operations recorded for this ticket.</NoEntries>}
        <ReviewNote label="Operation Notes" value={operationProfile?.notes} />
        {operationNotes.map((note, index) => <ReviewNote key={index} label={`Operation Notes (${note.names.join(', ')})`} value={note.value} />)}
      </ReviewGroup>

      <ReviewGroup title="Medications">
        {medications.length > 0
          ? <dl><DataRow label="Maintenance Medications" value={true} /></dl>
          : <NoEntries>No medications recorded for this ticket.</NoEntries>}
        {medications.length > 0 && <>
          <p className="mb-1 mt-2 text-sm text-secondary-900 dark:text-neutral-100">Selected Medications</p>
          <div className="flex flex-wrap gap-2">
            {medications.map((item, index) => (
              <ReviewChip key={item.id ?? index} tone="medication" data-review-entry={`medicationProfile:${index}`}>
                {getCatalogName(catalogs.medicationCatalog, item.medicineId) || 'Unresolved choice'}
              </ReviewChip>
            ))}
          </div>
        </>}
        {medicationReasons.map((reason, index) => <ReviewNote key={index} label={`Medication Reason (${reason.names.join(', ')})`} value={reason.value} />)}
        <ReviewNote label="Medication Notes" value={medicationProfile?.notes} />
      </ReviewGroup>

      <ReviewGroup title="Daily Habits and Vision">
        {!(showLifestyle || showAcuity || isEditing || hasLifestyleEdits || hasAcuityEdits) && (
          <NoEntries>No daily habits or vision details recorded for this ticket.</NoEntries>
        )}
        {(showLifestyle || isEditing || hasLifestyleEdits) && (
          <dl className="space-y-0">
            <EditableField
              label="Smoker"
              value={isEditing ? getVal('smoker', yesNo(lifestyle?.smoker)) : yesNo(lifestyle?.smoker)}
              originalValue={getOriginal('smoker', lifestyle?.smoker == null ? '' : lifestyle.smoker ? 'Yes' : 'No')}
              isEditing={isEditing}
              onChange={(v) => onFieldChange?.('smoker', v)}
              type="select"
              options={['Yes', 'No']}
            />
            {!isEditing && hasReviewValue(lifestyle?.numberOfCigarettesPerDay) && <DataRow label="Cigarettes/Day" value={lifestyle.numberOfCigarettesPerDay} />}
            {!isEditing && hasReviewValue(lifestyle?.yearsSmoked) && <DataRow label="Years Smoked" value={lifestyle.yearsSmoked} />}
            {isEditing && getVal('smoker', yesNo(lifestyle?.smoker)) === 'Yes' && <>
              <EditableField label="Cigarettes per day" value={getVal('cigarettesPerDay', String(lifestyle?.numberOfCigarettesPerDay ?? ''))} originalValue={getOriginal('cigarettesPerDay', String(lifestyle?.numberOfCigarettesPerDay ?? ''))} isEditing onChange={v => onFieldChange?.('cigarettesPerDay', v)} type="number" />
              <EditableField label="Years smoked" value={getVal('yearsSmoked', String(lifestyle?.yearsSmoked ?? ''))} originalValue={getOriginal('yearsSmoked', String(lifestyle?.yearsSmoked ?? ''))} isEditing onChange={v => onFieldChange?.('yearsSmoked', v)} type="number" />
            </>}
            <EditableField
              label="Alcohol Drinker"
              value={isEditing ? getVal('alcoholConsumer', yesNo(lifestyle?.alcoholConsumer)) : yesNo(lifestyle?.alcoholConsumer)}
              originalValue={getOriginal('alcoholConsumer', lifestyle?.alcoholConsumer == null ? '' : lifestyle.alcoholConsumer ? 'Yes' : 'No')}
              isEditing={isEditing}
              onChange={(v) => onFieldChange?.('alcoholConsumer', v)}
              type="select"
              options={['Yes', 'No']}
            />
            {!isEditing && hasReviewValue(lifestyle?.frequencyOfAlcoholConsumption) && <DataRow label="Alcohol Frequency" value={lifestyle.frequencyOfAlcoholConsumption} />}
            {isEditing && getVal('alcoholConsumer', yesNo(lifestyle?.alcoholConsumer)) === 'Yes' && <EditableField label="Alcohol frequency" value={getVal('alcoholFrequency', lifestyle?.frequencyOfAlcoholConsumption ?? '')} originalValue={getOriginal('alcoholFrequency', lifestyle?.frequencyOfAlcoholConsumption ?? '')} isEditing onChange={v => onFieldChange?.('alcoholFrequency', v)} />}
            <EditableField
              label="Vaper"
              value={isEditing ? getVal('vaper', yesNo(lifestyle?.vapeUser)) : yesNo(lifestyle?.vapeUser)}
              originalValue={getOriginal('vaper', lifestyle?.vapeUser == null ? '' : lifestyle.vapeUser ? 'Yes' : 'No')}
              isEditing={isEditing}
              onChange={(v) => onFieldChange?.('vaper', v)}
              type="select"
              options={['Yes', 'No']}
            />
            {!isEditing && hasReviewValue(lifestyle?.vapeType) && <DataRow label="Vape Type" value={lifestyle.vapeType} />}
            {!isEditing && hasReviewValue(lifestyle?.vapeFrequency) && <DataRow label="Vape Frequency" value={lifestyle.vapeFrequency} />}
            {isEditing && getVal('vaper', yesNo(lifestyle?.vapeUser)) === 'Yes' && <>
              <EditableField label="Vape type" value={getVal('vapeType', lifestyle?.vapeType ?? '')} originalValue={getOriginal('vapeType', lifestyle?.vapeType ?? '')} isEditing onChange={v => onFieldChange?.('vapeType', v)} />
              <EditableField label="Vape frequency" value={getVal('vapeFrequency', lifestyle?.vapeFrequency ?? '')} originalValue={getOriginal('vapeFrequency', lifestyle?.vapeFrequency ?? '')} isEditing onChange={v => onFieldChange?.('vapeFrequency', v)} />
            </>}
            {showVapingDetails && <DataRow label="Years Vaping" value={lifestyle?.yearsVaping} />}
            <EditableField
              label="Lifestyle Notes"
              value={getVal('lifestyleNotes', lifestyle?.notes ?? '')}
              originalValue={getOriginal('lifestyleNotes', lifestyle?.notes ?? '')}
              isEditing={isEditing}
              onChange={(v) => onFieldChange?.('lifestyleNotes', v)}
              type="textarea"
            />
          </dl>
        )}

        {(showAcuity || isEditing || hasAcuityEdits) && (
          <dl className="space-y-0">
            {acuity?.recorded_at && <DataRow label="Recorded" value={formatReviewDate(acuity.recorded_at)} />}
            {visualDetails && (
              <>
                <DataRow label="Eyeglasses" value={visualDetails.eyeglasses} />
                <DataRow label="Contact Lenses" value={visualDetails.contactLenses} />
                <div className="grid grid-cols-1 gap-2 py-2 sm:grid-cols-2" role="group" aria-label="Vision grades by eye">
                  <div className="rounded-lg border border-secondary-200 bg-secondary-50/70 px-3 py-2 dark:border-neutral-700 dark:bg-neutral-800/60">
                    <div className="flex items-center justify-between gap-2 border-b border-secondary-200 pb-2 dark:border-neutral-700"><div className="text-xs font-semibold text-secondary-700 dark:text-neutral-200">Left Eye</div><span className="rounded-full bg-secondary-200 px-2 py-0.5 text-[10px] font-bold tracking-wide text-secondary-700 dark:bg-neutral-700 dark:text-neutral-200">OS</span></div>
                    <div className="grid grid-cols-1 gap-2 pt-2">
                      {visualDetails.eyeglasses && <div><div className="text-[11px] text-secondary-600 dark:text-neutral-400">Eyeglasses</div><div className="mt-0.5 text-sm font-semibold tabular-nums text-secondary-900 dark:text-neutral-100">{hasReviewValue(visualDetails.grades?.eyeglasses?.os) ? visualDetails.grades.eyeglasses.os : 'Not recorded'}</div></div>}
                      {visualDetails.contactLenses && <div><div className="text-[11px] text-secondary-600 dark:text-neutral-400">Contact lenses</div><div className="mt-0.5 text-sm font-semibold tabular-nums text-secondary-900 dark:text-neutral-100">{hasReviewValue(visualDetails.grades?.contactLenses?.os) ? visualDetails.grades.contactLenses.os : 'Not recorded'}</div></div>}
                    </div>
                  </div>
                  <div className="rounded-lg border border-secondary-200 bg-secondary-50/70 px-3 py-2 dark:border-neutral-700 dark:bg-neutral-800/60">
                    <div className="flex items-center justify-between gap-2 border-b border-secondary-200 pb-2 dark:border-neutral-700"><div className="text-xs font-semibold text-secondary-700 dark:text-neutral-200">Right Eye</div><span className="rounded-full bg-secondary-200 px-2 py-0.5 text-[10px] font-bold tracking-wide text-secondary-700 dark:bg-neutral-700 dark:text-neutral-200">OD</span></div>
                    <div className="grid grid-cols-1 gap-2 pt-2">
                      {visualDetails.eyeglasses && <div><div className="text-[11px] text-secondary-600 dark:text-neutral-400">Eyeglasses</div><div className="mt-0.5 text-sm font-semibold tabular-nums text-secondary-900 dark:text-neutral-100">{hasReviewValue(visualDetails.grades?.eyeglasses?.od) ? visualDetails.grades.eyeglasses.od : 'Not recorded'}</div></div>}
                      {visualDetails.contactLenses && <div><div className="text-[11px] text-secondary-600 dark:text-neutral-400">Contact lenses</div><div className="mt-0.5 text-sm font-semibold tabular-nums text-secondary-900 dark:text-neutral-100">{hasReviewValue(visualDetails.grades?.contactLenses?.od) ? visualDetails.grades.contactLenses.od : 'Not recorded'}</div></div>}
                    </div>
                  </div>
                </div>
              </>
            )}
            {!visualDetails && !isEditing && visionGrades.map(({ label, value }) => (
              <DataRow key={label} label={label} value={value} />
            ))}
            {isEditing && <DataRow label="Vision Assessment" value={acuityType} />}
            {isEditing && <EditableField
              label="Left Eye (OS)"
              value={getVal('acuityLeft', visualAcuityProfile?.acuity?.left_eye ?? '')}
              originalValue={getOriginal('acuityLeft', visualAcuityProfile?.acuity?.left_eye ?? '')}
              isEditing={isEditing}
              onChange={(v) => onFieldChange?.('acuityLeft', v)}
            />}
            {isEditing && <EditableField
              label="Right Eye (OD)"
              value={getVal('acuityRight', visualAcuityProfile?.acuity?.right_eye ?? '')}
              originalValue={getOriginal('acuityRight', visualAcuityProfile?.acuity?.right_eye ?? '')}
              isEditing={isEditing}
              onChange={(v) => onFieldChange?.('acuityRight', v)}
            />}
            {!visualDetails && <EditableField
              label="Notes"
              value={displayableAcuityNote(getVal('acuityNotes', acuity?.notes ?? ''))}
              originalValue={displayableAcuityNote(getOriginal('acuityNotes', acuity?.notes ?? ''))}
              isEditing={isEditing}
              onChange={(v) => onFieldChange?.('acuityNotes', v)}
              type="textarea"
            />}
          </dl>
        )}
        <ReviewNote label="Visual Acuity Notes" value={displayableAcuityNote(visualDetails?.patientNote ?? visualAcuityProfile?.notes)} />
      </ReviewGroup>

      {/* ── Vital Signs (Height / Weight) ── */}
      {(showVitals || isEditing || hasVitalEdits) && (
        <ReviewGroup title="Physical Measurements">
          <dl className="space-y-0">
            <EditableField
              label="Height (cm)"
              value={getVal('height_cm', String(vitalSigns?.height_cm ?? ''))}
              originalValue={getOriginal('height_cm', String(vitalSigns?.height_cm ?? ''))}
              isEditing={isEditing}
              onChange={(v) => onFieldChange?.('height_cm', v)}
              type="number"
            />
            <EditableField
              label="Weight (kg)"
              value={getVal('weight_kg', String(vitalSigns?.weight_kg ?? ''))}
              originalValue={getOriginal('weight_kg', String(vitalSigns?.weight_kg ?? ''))}
              isEditing={isEditing}
              onChange={(v) => onFieldChange?.('weight_kg', v)}
              type="number"
            />
            <EditableField
              label="Blood Pressure"
              value={getVal('blood_pressure', vitalSigns?.blood_pressure ?? '')}
              originalValue={getOriginal('blood_pressure', vitalSigns?.blood_pressure ?? '')}
              isEditing={isEditing}
              onChange={(v) => onFieldChange?.('blood_pressure', v)}
              placeholder="e.g. 120/80"
            />
            <EditableField
              label="Heart Rate (bpm)"
              value={getVal('heart_rate', String(vitalSigns?.heart_rate ?? ''))}
              originalValue={getOriginal('heart_rate', String(vitalSigns?.heart_rate ?? ''))}
              isEditing={isEditing}
              onChange={(v) => onFieldChange?.('heart_rate', v)}
              type="number"
            />
            <EditableField
              label="Temperature (°C)"
              value={getVal('temperature', String(vitalSigns?.temperature ?? ''))}
              originalValue={getOriginal('temperature', String(vitalSigns?.temperature ?? ''))}
              isEditing={isEditing}
              onChange={(v) => onFieldChange?.('temperature', v)}
              type="number"
            />
            <DataRow label="Measurement Date" value={formatReviewDate(vitalSigns?.created_at)} />
            <DataRow label="Measurement Notes" value={vitalSigns?.notes} />
          </dl>
        </ReviewGroup>
      )}
    </SectionWrapper>
  );
};

export default MedicalBackgroundSection;
