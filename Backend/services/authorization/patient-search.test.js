const { patientLookupCampuses, resolvePatientLookupBranch } = require('./patient-search');

const grant = (key, branch, enabled = true) => ({ key, branch, enabled });

test('search ignores retired, disabled, and unrelated permissions', () => {
  const grants = [
    grant('patient_allow_search', 'Both'),
    grant('profile_allow_view', 'Both', false),
    grant('inventory_allow_prescribe', 'Manila'),
  ];
  expect(patientLookupCampuses(grants, 'Both', false, 'Records')).toEqual([]);
  expect(patientLookupCampuses(grants, 'Both', false, 'Inventory')).toEqual(['Manila']);
  expect(patientLookupCampuses(grants, 'Both', false, 'Unknown')).toEqual([]);
});

test('intersects workflow grants with staff designation', () => {
  const grants = [grant('dental_allow_view', 'Manila'), grant('emr_allow_view', 'QuezonCity')];
  expect(patientLookupCampuses(grants, 'Both', false, 'Records')).toEqual(['Manila', 'QuezonCity']);
  expect(patientLookupCampuses(grants, 'Manila', false, 'Records')).toEqual(['Manila']);
  expect(patientLookupCampuses([], 'QuezonCity', true, 'Records')).toEqual(['QuezonCity']);
});

test('resolves campus requests without widening access', () => {
  expect(resolvePatientLookupBranch(['Manila'], 'Both')).toBe('Manila');
  expect(resolvePatientLookupBranch(['Manila'], 'QuezonCity')).toBeNull();
  expect(resolvePatientLookupBranch(['Manila', 'QuezonCity'], 'Both')).toBe('Both');
  expect(resolvePatientLookupBranch([], 'Both')).toBeNull();
});
