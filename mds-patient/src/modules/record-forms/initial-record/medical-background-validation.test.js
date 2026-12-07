import { getMedicalBackgroundErrors } from './medical-background-validation';

test('requires allergy severity and accepts blank operation and admission dates', () => {
  const data = {
    hasAllergies: 'Yes', allergies: { 1: { checked: true, status: 'Active', severity: 'Unknown' } },
    hasHospitalization: 'Yes', hospitalizationConditions: { 2: true }, hospitalizationDates: {},
    hasOperation: 'Yes', operationConditions: { 3: true }, operationDates: {},
  };
  const messages = getMedicalBackgroundErrors(data).map(error => error.message);
  expect(messages).toEqual([
    'Please fill in Status and Severity for all selected allergies.',
  ]);
  data.allergies[1].severity = 'Mild';
  expect(getMedicalBackgroundErrors(data)).toEqual([]);
});
