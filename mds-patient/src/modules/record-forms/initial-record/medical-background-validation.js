export function getMedicalBackgroundErrors(data = {}) {
  const messages = [];
  if (data.hasAllergies === 'Yes' && Object.values(data.allergies || {}).some(item =>
    item && (typeof item !== 'object' || (item.checked && (!item.status || !['Mild', 'Moderate', 'Severe'].includes(item.severity)))))) {
    messages.push('Please fill in Status and Severity for all selected allergies.');
  }
  if (data.hasHospitalization === 'Yes' && Object.entries(data.hospitalizationConditions || {}).some(
    ([id, selected]) => selected && !data.hospitalizationDates?.[id]?.admissionDate,
  )) messages.push('Please fill in the Admission Date for all selected hospitalizations.');
  if (data.hasOperation === 'Yes' && Object.entries(data.operationConditions || {}).some(
    ([id, selected]) => selected && !data.operationDates?.[id],
  )) messages.push('Please fill in the Operation Date for all selected surgeries.');
  return messages.map(message => ({ section: 'Medical Background', sectionIndex: 2, message }));
}
