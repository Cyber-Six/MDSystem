import React from 'react';
import RecordDisclosure from './record-disclosure';
import { Checkbox, Input } from './initial-record/medical/form-elements';
import { isValidVisualGrade } from './visual-grade-validation';

const lensTypes = [
  { checkbox: 'eyeglasses', label: 'Eyeglasses', suffix: 'Eyeglasses' },
  { checkbox: 'contactLenses', label: 'Contact Lenses', suffix: 'ContactLenses' },
];

const eyes = [
  { code: 'OS', label: 'OS (Left Eye)', placeholder: 'e.g., -1.75' },
  { code: 'OD', label: 'OD (Right Eye)', placeholder: 'e.g., -2.00' },
];

export default function VisualAcuityFields({ data, onFieldChange: handleChange }) {
  return (
    <div className="visual-acuity-fields space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {lensTypes.map(({ checkbox, label }) => (
          <div key={checkbox}>
            <Checkbox
              label={label}
              checked={Boolean(data[checkbox])}
              onChange={(event) => handleChange(checkbox, event.target.checked)}
            />
          </div>
        ))}
      </div>
      <RecordDisclosure open={Boolean(data.eyeglasses || data.contactLenses)}>
        <div className="space-y-4">
          {lensTypes.filter(({ checkbox }) => data[checkbox]).map(({ label, suffix }) => (
            <div
              key={suffix}
              role="group"
              aria-label={label + ' Grade'}
              className="visual-acuity-grade-panel rounded-xl border border-primary-200 p-4"
            >
              <h4 className="text-sm font-semibold text-primary-800 mb-3">{label} Grade</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {eyes.map(({ code, label: eyeLabel, placeholder }) => {
                  const field = 'grade' + code + suffix;
                  return (
                    <Input
                      key={field}
                      label={eyeLabel}
                      placeholder={placeholder}
                      error={!isValidVisualGrade(data[field]) ? 'Use a number from -9999 to 9999 or a ratio with parts from 1 to 9999.' : undefined}
                      value={data[field] ?? ''}
                      onChange={(event) => handleChange(field, event.target.value)}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </RecordDisclosure>
    </div>
  );
}
