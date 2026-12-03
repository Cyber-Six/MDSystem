import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import './src/styles/index.css';
import Layout from './src/components/layout/layout';
import PatientAppointment from './src/modules/appointment/appointment';
import AppointmentStepper from './src/modules/appointment/components/AppointmentStepper';
import SchedulerPicker from './src/modules/appointment/components/SchedulerPicker';
import DateSessionPicker from './src/modules/appointment/components/DateSessionPicker';
import ReviewSubmit from './src/modules/appointment/components/ReviewSubmit';
import ActiveAppointmentCard from './src/modules/appointment/components/ActiveAppointmentCard';
import RequirementsUpload from './src/modules/appointment/components/RequirementsUpload';
import InfoCard from './src/modules/appointment/components/InfoCard';
import { SettingsProvider } from './src/context/settings-context';
import { BannerProvider } from './src/context/banner-context';
import { PatientNotificationProvider } from './src/modules/notification/notification-context';

const view = new URLSearchParams(location.search).get('view');
const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const schedulers = [
  { id: 1, label: 'Medical Consultation', location: 'Arlegui', schedulePerWeek: days, morningAllowed: 20, afternoonAllowed: 15, notes: 'Weekly medical consultation, Mon-Sat' },
  { id: 2, label: 'Medical Consultation', location: 'Casal', schedulePerWeek: days, morningAllowed: 25, afternoonAllowed: 20, notes: 'Weekly medical consultation, Mon-Sat', patientType: 'Student' },
  { id: 3, label: 'Dental Consultation', location: 'Arlegui', schedulePerWeek: days.slice(0, 5), morningAllowed: 10, afternoonAllowed: 10 },
  { id: 4, label: 'General', location: 'Arlegui', schedulePerWeek: ['Monday', 'Thursday'], morningAllowed: 10, afternoonAllowed: 10 },
];
const pad = (n) => String(n).padStart(2, '0');
const d = new Date(); const fmt = (x) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
const today = fmt(d); const max = new Date(d); max.setDate(d.getDate() + 7); const maxDate = fmt(max);
const sel = new Date(d); sel.setDate(d.getDate() + 4); while (sel.getDay() === 0) sel.setDate(sel.getDate() + 1);
const partial = new Date(d); partial.setDate(d.getDate() + 3);
function Wizard() {
  const [date, setDate] = useState(fmt(sel)); const [session, setSession] = useState('Morning');
  const step = { date: 1, req: 2, review: 3, active: 3 }[view] ?? 0;
  return (
    <div className="space-y-4 sm:space-y-5">
      {view !== 'active' && <AppointmentStepper step={step} />}
      {view === 'type' && <SchedulerPicker schedulers={schedulers} onSelect={() => {}} />}
      {view === 'date' && <DateSessionPicker scheduler={schedulers[0]} selectedDate={date} selectedSession={session} customDates={[]} availability={{ morningAllowed: 20, morningRegistered: 0, morningPending: 0, afternoonAllowed: 15, afternoonRegistered: 15, afternoonPending: 0 }} today={today} maxDate={maxDate} monthAvailability={{ [fmt(partial)]: { morningAllowed: 10, afternoonAllowed: 0, morningRegistered: 8 } }} onDateChange={setDate} onSessionSelect={setSession} onMonthChange={() => {}} onNext={() => {}} onBack={() => {}} />}
      {view === 'req' && <RequirementsUpload requirements={[{ id: 'a', label: 'Medical Certificate', notes: 'PDF or image, max 10MB' }, { id: 'b', label: 'Valid ID' }]} uploadedFiles={{ a: { fileName: 'cert.pdf' } }} onFileUpload={() => {}} onNext={() => {}} onBack={() => {}} />}
      {view === 'review' && <ReviewSubmit scheduler={schedulers[0]} selectedDate={date} selectedSession="Morning" requirements={[]} uploadedFiles={{}} purpose="" onPurposeChange={() => {}} showPurposeError={false} submitting={false} onSubmit={() => {}} onBack={() => {}} />}
      {view === 'active' && <ActiveAppointmentCard appointment={{ status: 'Pending', session: 'Morning', created_at: Date.now(), schedulerLabel: 'Medical Consultation', purpose: 'Annual check-up for OJT requirements' }} onCancel={() => {}} cancelling={false} />}
      <InfoCard />
    </div>
  );
}
createRoot(document.getElementById('root')).render(
  <MemoryRouter initialEntries={['/appointments']}><SettingsProvider><BannerProvider><PatientNotificationProvider>
    <Layout>{view === 'page' ? <PatientAppointment /> : <Wizard />}</Layout>
  </PatientNotificationProvider></BannerProvider></SettingsProvider></MemoryRouter>
);
