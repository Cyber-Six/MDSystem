import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import PatientTimeline from './patient-timeline';
import { getPatientRecords } from '../../appointment/staff-appointment-service';
import { fetchPatientMedicineRequests } from '../../medical-inventory/medicine-request-service';

jest.mock('../../../packages-core-adapter', () => ({ axiosRequest: { get: async () => ({ data: { events: [] } }) } }));
jest.mock('../../appointment/staff-appointment-service', () => ({ getPatientRecords: jest.fn() }));
jest.mock('../../medical-inventory/medicine-request-service', () => ({ fetchPatientMedicineRequests: jest.fn() }));

let host, root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  jest.clearAllMocks();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const render = node => act(async () => root.render(node));
const click = text => act(async () => {
  [...host.querySelectorAll('button')].find(button => button.textContent.trim() === text).click();
});

test('loads only permitted sources on demand and opens the original tab', async () => {
  getPatientRecords.mockResolvedValue([{ id: 1, created_at: '2026-12-20T01:00:00Z', notes: 'private details' }]);
  const onNavigate = jest.fn();
  await render(<PatientTimeline patientId="12" permissions={{ appointment_allow_view_records: true }}
    record={{ getUserMedicalHistory: [{ id: 1, created_at: '2026-12-20T01:00:00Z' }] }} onNavigate={onNavigate} />);
  expect(getPatientRecords).not.toHaveBeenCalled();
  await click('Timeline');
  expect(host.textContent).toContain('Appointment booked');
  expect(getPatientRecords).toHaveBeenCalledWith('12', 0, 20);
  expect(fetchPatientMedicineRequests).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain('Medical history recorded');
  expect(host.textContent).not.toContain('private details');
  await click('Open Appointments');
  expect(onNavigate).toHaveBeenCalledWith('appointments');
  expect(host.querySelector('dialog')).toBeNull();
});

test('retains dated consultation entries when another source fails', async () => {
  fetchPatientMedicineRequests.mockRejectedValue(new Error('offline'));
  await render(<PatientTimeline patientId="12" permissions={{ consultation_allow_view: true, medicine_request_allow_view: true }}
    consultations={[{ id: 2, createdAt: '2026-12-20T01:00:00Z' }]} />);
  await click('Timeline');
  expect(host.textContent).toContain('Could not load Medicine requests');
  expect(host.textContent).toContain('Consultation recorded');
});
