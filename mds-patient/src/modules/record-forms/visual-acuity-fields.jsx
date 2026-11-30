import React from 'react';
import RecordDisclosure from './record-disclosure';
import { Checkbox, Input } from './initial-record/medical/form-elements';
import { isValidVisualGrade } from './visual-grade-validation';

export default function VisualAcuityFields({ data, onFieldChange: handleChange }) {
  const hasVisualAcuity = data.eyeglasses || data.contactLenses;
  const hasDualLensTypes = data.eyeglasses && data.contactLenses;
  return (
    <div className="visual-acuity-fields space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <Checkbox
            label="Eyeglasses"
            checked={data.eyeglasses || false}
            onChange={(e) => handleChange('eyeglasses', e.target.checked)}
          />
        </div>
        <div>
          <Checkbox
            label="Contact Lenses"
            checked={data.contactLenses || false}
            onChange={(e) => handleChange('contactLenses', e.target.checked)}
          />
        </div>
      </div>
      <RecordDisclosure open={hasVisualAcuity && !hasDualLensTypes}>
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Grade: OS (Left Eye)"
              placeholder="e.g., -1.75"
              error={!isValidVisualGrade(data.gradeOS) ? 'Use a number from -9999 to 9999 or a ratio with parts from 1 to 9999.' : undefined}
              value={data.gradeOS || ''}
              onChange={(e) => handleChange('gradeOS', e.target.value)}
            />
            <Input
              label="Grade: OD (Right Eye)"
              placeholder="e.g., -2.00"
              error={!isValidVisualGrade(data.gradeOD) ? 'Use a number from -9999 to 9999 or a ratio with parts from 1 to 9999.' : undefined}
              value={data.gradeOD || ''}
              onChange={(e) => handleChange('gradeOD', e.target.value)}
            />
          </div>
        </>
      </RecordDisclosure>
      <RecordDisclosure open={hasDualLensTypes}>
        <div className="space-y-4">
          <div className="visual-acuity-grade-panel rounded-xl border border-primary-200 p-4">
            <h4 className="text-sm font-semibold text-primary-800 mb-3">Eyeglasses Grade</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="OS (Left Eye)"
                placeholder="e.g., -1.75"
                error={!isValidVisualGrade(data.gradeOSEyeglasses) ? 'Use a number from -9999 to 9999 or a ratio with parts from 1 to 9999.' : undefined}
              value={data.gradeOSEyeglasses || ''}
                onChange={(e) => handleChange('gradeOSEyeglasses', e.target.value)}
              />
              <Input
                label="OD (Right Eye)"
                placeholder="e.g., -2.00"
                error={!isValidVisualGrade(data.gradeODEyeglasses) ? 'Use a number from -9999 to 9999 or a ratio with parts from 1 to 9999.' : undefined}
              value={data.gradeODEyeglasses || ''}
                onChange={(e) => handleChange('gradeODEyeglasses', e.target.value)}
              />
            </div>
          </div>

          <div className="visual-acuity-grade-panel rounded-xl border border-primary-200 p-4">
            <h4 className="text-sm font-semibold text-primary-800 mb-3">Contact Lenses Grade</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="OS (Left Eye)"
                placeholder="e.g., -1.75"
                error={!isValidVisualGrade(data.gradeOSContactLenses) ? 'Use a number from -9999 to 9999 or a ratio with parts from 1 to 9999.' : undefined}
              value={data.gradeOSContactLenses || ''}
                onChange={(e) => handleChange('gradeOSContactLenses', e.target.value)}
              />
              <Input
                label="OD (Right Eye)"
                placeholder="e.g., -2.00"
                error={!isValidVisualGrade(data.gradeODContactLenses) ? 'Use a number from -9999 to 9999 or a ratio with parts from 1 to 9999.' : undefined}
              value={data.gradeODContactLenses || ''}
                onChange={(e) => handleChange('gradeODContactLenses', e.target.value)}
              />
            </div>
          </div>
        </div>
      </RecordDisclosure>
    </div>
  );
}
