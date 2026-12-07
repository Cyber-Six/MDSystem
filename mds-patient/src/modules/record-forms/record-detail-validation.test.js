import {
  getApplianceArchErrors, getInitialApplianceArchErrors, getSmokingErrors, optionalSmokingNumber,
} from './record-detail-validation';

test.each([
  ['', '', []],
  ['1', 0, []],
  ['200', '120', []],
  ['201', '121', ['smokerSticksPerDay', 'smokerYears']],
  ['-1', '-1', ['smokerSticksPerDay', 'smokerYears']],
  ['0', '0.5', ['smokerSticksPerDay', 'smokerYears']],
  ['123132132133133131', '1e2', ['smokerSticksPerDay', 'smokerYears']],
])('validates smoking counts %p and durations %p', (smokerSticksPerDay, smokerYears, fields) => {
  expect(getSmokingErrors({ smoker: 'yes', smokerSticksPerDay, smokerYears }).map(issue => issue.field)).toEqual(fields);
});

test('ignores hidden smoking details and preserves zero years', () => {
  expect(getSmokingErrors({ smoker: 'no', smokerSticksPerDay: '201' })).toEqual([]);
  expect(optionalSmokingNumber('')).toBeNull();
  expect(optionalSmokingNumber('0')).toBe(0);
  expect(optionalSmokingNumber(0)).toBe(0);
});

const catalog = [
  { id: '1', name: 'Dentures', archable: true },
  { id: '2', name: 'Synthetic archless appliance', archable: false },
  { id: '3', name: 'Custom appliance', archable: true },
];

test('requires a location only for the selected appliances that support it', () => {
  const form = {
    hasIntraOralAppliance: 'yes',
    intraOralAppliances: {
      1: true,
      2: { checked: true, arch: 'None' },
      3: { checked: false, arch: '' },
    },
  };
  expect(getInitialApplianceArchErrors(form, catalog)).toEqual([
    { field: 'applianceArch', message: 'Dentures. Choose Upper, Lower, or Both.' },
  ]);
  form.intraOralAppliances[1] = { checked: true, arch: 'Both' };
  expect(getInitialApplianceArchErrors(form, catalog)).toEqual([]);
  expect(getApplianceArchErrors([{ tagId: 3, arch: 'None' }], catalog)).toHaveLength(1);
  expect(getApplianceArchErrors([{ tagId: 3, arch: 'Lower' }], catalog)).toEqual([]);
});
