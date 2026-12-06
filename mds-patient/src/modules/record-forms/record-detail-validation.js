export const smokingFields = [
  { field: 'smokerSticksPerDay', label: 'Sticks per day', min: 1, max: 200 },
  { field: 'smokerYears', label: 'Number of years', min: 0, max: 120 },
];

export function smokingValueError(value, { min, max }) {
  if (value == null || value === '') return '';
  if (/^\d+$/.test(String(value)) && Number(value) >= min && Number(value) <= max) return '';
  return `Enter a whole number from ${min} to ${max}.`;
}

export function getSmokingErrors(data) {
  if (data.smoker !== 'yes') return [];
  return smokingFields.flatMap(rule => {
    const error = smokingValueError(data[rule.field], rule);
    return error ? [{ field: rule.field, message: `${rule.label}. ${error}` }] : [];
  });
}

export function optionalSmokingNumber(value) {
  return value == null || value === '' ? null : Number(value);
}

export const applianceArches = ['Upper', 'Lower', 'Both'];
export const applianceArchError = 'Choose Upper, Lower, or Both.';

export function getApplianceArchErrors(appliances, catalog = []) {
  return appliances.flatMap(({ tagId, arch }) => {
    const item = catalog.find(entry => String(entry.id) === String(tagId));
    if (item?.archable === false || applianceArches.includes(arch)) return [];
    return [{ field: 'applianceArch', message: item?.name ? `${item.name}. ${applianceArchError}` : applianceArchError }];
  });
}

export function getInitialApplianceArchErrors(data, catalog) {
  if (String(data.hasIntraOralAppliance).toLowerCase() !== 'yes') return [];
  const selected = Object.entries(data.intraOralAppliances || {})
    .filter(([id, entry]) => id !== 'other' && (typeof entry === 'object' ? entry?.checked : entry))
    .map(([tagId, entry]) => ({ tagId, arch: entry?.arch }));
  return getApplianceArchErrors(selected, catalog);
}
