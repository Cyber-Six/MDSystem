import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import InitialRecordFormSelector from './initial-record-form-selector';

jest.mock('./medical/initial-medical-record-form.jsx', () => ({ isRevision }) => <div>Student {isRevision ? 'revision' : 'initial'}</div>);
jest.mock('./employee/initial-employee-record-form.jsx', () => ({ isRevision }) => <div>Employee {isRevision ? 'revision' : 'initial'}</div>);

test.each([
  ['Student', false, 'Student initial'],
  ['Employee', false, 'Employee initial'],
  ['Employee', true, 'Employee revision'],
  ['Superior', false, 'Employee initial'],
])('selects the form for %s', (patientType, isRevision, expected) => {
  const container = document.createElement('div');
  const root = createRoot(container);
  act(() => root.render(<InitialRecordFormSelector patientType={patientType} isRevision={isRevision} />));
  expect(container.textContent).toBe(expected);
  act(() => root.unmount());
});

test('does not guess a form when account type is unavailable and offers retry', () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const retry = jest.fn();
  act(() => root.render(<InitialRecordFormSelector patientType={null} onRetry={retry} />));
  expect(container.querySelector('[role="alert"]').textContent).toContain('could not determine');
  act(() => container.querySelector('button').click());
  expect(retry).toHaveBeenCalledTimes(1);
  act(() => root.unmount());
});
