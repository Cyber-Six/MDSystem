import React from 'react';
import InitialMedicalRecordForm from './medical/initial-medical-record-form.jsx';
import InitialEmployeeRecordForm from './employee/initial-employee-record-form.jsx';

export default function InitialRecordFormSelector({ patientType, onRetry, ...formProps }) {
  if (!['Student', 'Employee', 'Superior'].includes(patientType)) {
    return (
      <div role="alert" className="p-6 text-center">
        <p>We could not determine your account type. Please try again.</p>
        <button type="button" onClick={onRetry} className="mt-4 rounded-lg bg-primary-500 px-5 py-2 font-semibold text-white">Try again</button>
      </div>
    );
  }
  const Form = patientType === 'Student' ? InitialMedicalRecordForm : InitialEmployeeRecordForm;
  return <Form {...formProps} />;
}
