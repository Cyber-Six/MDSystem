import React from 'react';
import { Pencil } from 'lucide-react';

export const ReviewVisionGrades = ({ eyes, labels = [] }) => (
  <div className="grid grid-cols-1 gap-2 py-2 sm:grid-cols-2" aria-label="Vision grades by eye">
    {[['Left Eye', 'OS', 'os'], ['Right Eye', 'OD', 'od']].map(([name, code, key]) => (
      <div key={key} className="rounded-lg border border-secondary-200 bg-white px-3 py-2 dark:border-neutral-700 dark:bg-neutral-800/60">
        <div className="flex items-center justify-between gap-2 border-b border-secondary-200 pb-2 dark:border-neutral-700">
          <span className="text-sm font-semibold text-secondary-700 dark:text-neutral-200">{name}</span>
          <span className="rounded-full bg-secondary-200 px-2 py-0.5 text-xs font-bold text-secondary-700 dark:bg-neutral-700 dark:text-neutral-200">{code}</span>
        </div>
        <div className="grid gap-2 pt-2">{labels.map(label => {
          const value = eyes?.[key]?.[label];
          return <div key={label}><div className="text-xs text-secondary-600 dark:text-neutral-400">{label}</div><div className="text-sm font-semibold text-secondary-900 dark:text-neutral-100">{value !== undefined && value !== null && String(value).trim() !== '' ? value : 'Not provided'}</div></div>;
        })}</div>
      </div>
    ))}
  </div>
);

export const InitialReviewVisionGrades = ({ data = {} }) => {
  const both = data.eyeglasses && data.contactLenses;
  const labels = [...(data.eyeglasses ? ['Eyeglasses'] : []), ...(data.contactLenses ? ['Contact lenses'] : [])];
  if (!labels.length) return null;
  const eyes = {};
  for (const [eye, suffix] of [['os', 'OS'], ['od', 'OD']]) {
    eyes[eye] = {};
    if (data.eyeglasses) eyes[eye].Eyeglasses = both ? data[`grade${suffix}Eyeglasses`] : data[`grade${suffix}`];
    if (data.contactLenses) eyes[eye]['Contact lenses'] = both ? data[`grade${suffix}ContactLenses`] : data[`grade${suffix}`];
  }
  return <ReviewVisionGrades eyes={eyes} labels={labels} />;
};

export const ReviewSectionHeader = ({ title, onEditClick }) => (
  <div className="flex items-center justify-between mb-4 pb-2 border-b-2 border-primary-400">
    <h4 className="text-lg font-heading font-semibold text-secondary-900">{title}</h4>
    {onEditClick && <button type="button" onClick={onEditClick} className="text-sm text-primary-700 hover:text-primary-800 font-semibold flex items-center transition-colors">
      <Pencil aria-hidden="true" className="mr-1 h-3.5 w-3.5" />Edit
    </button>}
  </div>
);

export const ReviewDataRow = ({ label, value, className = '' }) => {
  const hasValue = value !== undefined && value !== null && value !== '' && value !== 'undefined';
  const normalized = typeof value === 'string' ? value.toLowerCase() : value;
  const displayValue = typeof value === 'boolean' ? (value ? 'Yes' : 'No') : normalized === 'yes' ? 'Yes' : normalized === 'no' ? 'No' : value;
  return (
    <div className={`grid grid-cols-3 gap-3 py-2 border-b border-neutral-100 ${className}`}>
      <dt className="font-medium text-secondary-600">{label}</dt>
      <dd className="col-span-2 text-secondary-900 whitespace-pre-wrap break-words">{hasValue ? displayValue : <span className="text-secondary-400">Not provided</span>}</dd>
    </div>
  );
};

export const ReviewNote = ({ label, value }) => {
  // VA_META is structured vision state stored in the legacy notes column, not
  // user-authored notes. Never render that internal payload as note text.
  const displayValue = typeof value === 'string' && value.startsWith('VA_META::') ? '' : value;
  const hasValue = displayValue !== undefined && displayValue !== null && String(displayValue).trim() !== '';
  if (!hasValue) return null;
  return (
    <dl className="my-2 min-w-0 border-b border-neutral-200 py-2 dark:border-neutral-700">
      <dt className="mb-1 text-xs font-semibold uppercase tracking-wide text-secondary-500 dark:text-neutral-400">{label}</dt>
      <dd className="break-words whitespace-pre-wrap text-base leading-relaxed text-secondary-900 dark:text-neutral-100">
        {displayValue}
      </dd>
    </dl>
  );
};

export const resolveCatalogLabel = (catalog, id, registry = {}) => {
  if (id === undefined || id === null || String(id) === 'undefined') return null;
  const item = (catalog || []).find((entry) => String(entry.id) === String(id));
  const registered = registry?.[String(id)];
  return item?.name || item?.allergen || item?.allergy || registered?.name || registered?.allergen || registered?.allergy || (typeof registered === 'string' ? registered : null);
};

export const isResolvableCatalogSelection = (catalog, id, registry = {}) =>
  /^[1-9]\d*$/.test(String(id ?? '')) && Boolean(resolveCatalogLabel(catalog, id, registry));

export const selectedCatalogEntries = (selection = {}, catalog, registry = {}) =>
  Object.entries(selection || {}).filter(([id, selected]) => Boolean(selected) && isResolvableCatalogSelection(catalog, id, registry));

export const additionalCatalogItems = (catalog = [], dynamicItems = []) => {
  const seenIds = new Set((catalog || []).map((item) => String(item?.id)));
  return (dynamicItems || []).filter((item) => {
    if (item?.id === undefined || item?.id === null) return false;
    const id = String(item.id);
    if (seenIds.has(id)) return false;
    seenIds.add(id);
    return true;
  });
};

export const collectUnresolvedCatalogSelections = (formData = {}, catalogs = {}) => {
  const selected = (selection, catalogKey, active = (value) => Boolean(value)) =>
    Object.entries(selection || {}).filter(([, value]) => active(value)).map(([id]) => [catalogKey, id]);
  const candidates = [
    ...selected(formData.medicalHistory?.self, 'medicalConditionCatalog'),
    ...selected(formData.medicalHistory?.family, 'medicalConditionCatalog'),
    ...selected(formData.medicalBackground?.immunizations, 'immunizationCatalog'),
    ...selected(formData.medicalBackground?.allergies, 'allergenCatalog', (value) => typeof value === 'object' ? Boolean(value?.checked) : Boolean(value)),
    ...selected(formData.medicalBackground?.hospitalizationConditions, 'hospitalizationCatalog'),
    ...selected(formData.medicalBackground?.operationConditions, 'operationCatalog'),
    ...selected(formData.medicalBackground?.selectedMedications, 'medicationCatalog'),
    // "Other" is a form-only appliance option with its own description and
    // arch fields; it is not an oral-appliance catalog ID to resolve.
    ...selected(formData.dentalHistory?.intraOralAppliances, 'oralApplianceCatalog', (value) => typeof value === 'object' ? Boolean(value?.checked) : Boolean(value))
      .filter(([, id]) => String(id).toLowerCase() !== 'other'),
    ...selected(formData.dentalHistory?.selectedDentalProcedures, 'dentalProcedureCatalog'),
  ];
  return candidates.filter(([key, id]) => !isResolvableCatalogSelection(catalogs[key], id, catalogs.registry));
};

export const formatReviewDate = (value) => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
};

export const formatReviewAnswer = (value) => {
  if (value === true || String(value).toLowerCase() === 'yes') return 'Yes';
  if (value === false || String(value).toLowerCase() === 'no') return 'No';
  if (value === 0) return '0';
  return value;
};
