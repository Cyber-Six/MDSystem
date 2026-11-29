import { getMedicalBackgroundErrors } from './medical-background-validation';

test('requires severity and selected hospitalization and surgery dates', () => {
  const data = {
    hasAllergies: 'Yes', allergies: { 1: { checked: true, status: 'Active', severity: 'Unknown' } },
    hasHospitalization: 'Yes', hospitalizationConditions: { 2: true }, hospitalizationDates: {},
    hasOperation: 'Yes', operationConditions: { 3: true }, operationDates: {},
  };
  expect(getMedicalBackgroundErrors(data)).toHaveLength(3);
  data.allergies[1].severity = 'Mild';
  data.hospitalizationDates[2] = { admissionDate: '2026-01-01' };
  data.operationDates[3] = '2026-01-02';
  expect(getMedicalBackgroundErrors(data)).toEqual([]);
});
