import { getMedicalBackgroundErrors } from './medical-background-validation';

test('requires allergy severity and surgery dates and accepts a blank admission date', () => {
  const data = {
    hasAllergies: 'Yes', allergies: { 1: { checked: true, status: 'Active', severity: 'Unknown' } },
    hasHospitalization: 'Yes', hospitalizationConditions: { 2: true }, hospitalizationDates: {},
    hasOperation: 'Yes', operationConditions: { 3: true }, operationDates: {},
  };
  const messages = getMedicalBackgroundErrors(data).map(error => error.message);
  expect(messages).toEqual([
    'Please fill in Status and Severity for all selected allergies.',
    'Please fill in the Operation Date for all selected surgeries.',
  ]);
  data.allergies[1].severity = 'Mild';
  data.operationDates[3] = '2026-01-02';
  expect(getMedicalBackgroundErrors(data)).toEqual([]);
});
