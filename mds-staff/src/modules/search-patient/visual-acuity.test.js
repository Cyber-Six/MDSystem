import { displayableAcuityNote, readVisionGrades } from './visual-acuity';

test('reads both correction types, a zero grade, and a missing eye independently', () => {
  const details = { version: 2, eyeglasses: true, contactLenses: true, grades: {
    eyeglasses: { os: 0, od: -1 },
    contactLenses: { od: -2 },
  } };
  expect(readVisionGrades({ notes: 'VA_META::' + JSON.stringify(details) }).rows).toEqual([
    { label: 'Eyeglasses · Left Eye (OS)', value: 0 },
    { label: 'Eyeglasses · Right Eye (OD)', value: -1 },
    { label: 'Contact lenses · Left Eye (OS)', value: 'Not recorded' },
    { label: 'Contact lenses · Right Eye (OD)', value: -2 },
  ]);
});

test('uses stored eye values for legacy data and malformed metadata', () => {
  const acuity = { notes: 'VA_META::{', left_eye: '1', right_eye: '2' };
  expect(readVisionGrades(acuity, 'Contact Lenses: Yes').rows[0]).toEqual({
    label: 'Contact lenses · Left Eye (OS)', value: '1',
  });
});

test('hides malformed metadata while showing an ordinary patient note', () => {
  expect(displayableAcuityNote('  VA_META::{broken')).toBe('');
  expect(displayableAcuityNote('Uses glasses for distance')).toBe('Uses glasses for distance');
});
