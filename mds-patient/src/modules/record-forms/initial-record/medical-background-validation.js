import { getSmokingErrors } from '../record-detail-validation';

export function getMedicalBackgroundErrors(data = {}) {
  const messages = [];
  if (data.hasAllergies === 'Yes' && Object.values(data.allergies || {}).some(item =>
    item && (typeof item !== 'object' || (item.checked && (!item.status || !['Mild', 'Moderate', 'Severe'].includes(item.severity)))))) {
    messages.push('Please fill in Status and Severity for all selected allergies.');
  }
  return [...messages.map(message => ({ message })), ...getSmokingErrors(data)]
    .map(issue => ({ ...issue, section: 'Medical Background', sectionIndex: 2 }));
}
