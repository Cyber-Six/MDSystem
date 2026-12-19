import { personalInfoLimits, CONTACT_NUMBER_INPUT_LENGTH, limitContactNumberInput } from '@mdsystem/core/validation/personal-info';
import React from 'react';
import { Input, Select, StepSectionHeader } from './form-elements';
import { Briefcase, GraduationCap, PhoneCall } from 'lucide-react';
import ProgramSearch from '../program-search';

const PersonalInfoStep = ({ formData, onChange }) => {
  const handleInputChange = (field, value) => {
    onChange({ ...formData, [field]: value });
  };

  return (
    <div className="space-y-4">
      {formData.profileType === 'Employee' ? (
      <div className="form-section space-y-3 rounded-xl">
        <StepSectionHeader icon={<Briefcase />} title="Employment Information" />
        <ProgramSearch kind="department" label="Department" required={true}
          program={formData.employeeDepartment} programId={formData.employeeDepartmentId}
          onChange={item => onChange({ ...formData, employeeDepartment: item?.label || '', employeeDepartmentId: item?.id || '' })}
        />
        <Select
          label="Employment Category" data-record-field="employmentCategory"
          required
          value={formData.employeeRole || ''}
          onChange={(event) => onChange({ ...formData, employeeRole: event.target.value, employeeCategoryOther: event.target.value === 'Other' ? formData.employeeCategoryOther || '' : '' })}
          options={[
            { value: 'Teaching', label: 'Teaching' },
            { value: 'Teaching (Officer)', label: 'Teaching (Officer)' },
            { value: 'Non-Teaching', label: 'Non-Teaching' },
            { value: 'Non-Teaching (Officer)', label: 'Non-Teaching (Officer)' },
            { value: 'Other', label: 'Other' },
          ]}
        />
        {formData.employeeRole === 'Other' && <Input label="Specify Employment Category" data-record-field="employmentCategoryOther" required placeholder="Enter your employment category" value={formData.employeeCategoryOther || ''} onChange={(event) => onChange({ ...formData, employeeCategoryOther: event.target.value })} />}
        <ProgramSearch kind="position" label="Position" required={false}
          program={formData.employeePosition} programId={formData.employeePositionId}
          onChange={item => onChange({ ...formData, employeePosition: item?.label || '', employeePositionId: item?.id || '' })}
        />
      </div>
      ) : (
      <>
      {/* School Information Card */}
      <div className="form-section rounded-xl">
        <StepSectionHeader icon={<GraduationCap />} title="School Information" />

        <div className="mb-3">
          <ProgramSearch program={formData.program} programId={formData.programId}
            onChange={item => {
              if (item || formData.programId) onChange({ ...formData, program: item?.label || '', programId: item?.id || '' });
            }} />
        </div>
        <Select
          label="Student Category" data-record-field="studentCategory"
          required
          options={[
            { value: 'Grade11', label: 'Grade 11' },
            { value: 'Grade12', label: 'Grade 12' },
            { value: 'Freshman', label: 'Freshman' },
            { value: 'Sophomore', label: 'Sophomore' },
            { value: 'Junior', label: 'Junior' },
            { value: 'Senior', label: 'Senior' },
            { value: 'Masteral', label: 'Masteral' },
            { value: 'Doctorate', label: 'Doctorate' },
            { value: 'Returnee', label: 'Returnee' }
          ]}
          value={formData.schoolYear || ''}
          onChange={(e) => handleInputChange('schoolYear', e.target.value)}
        />
      </div>
      </>
      )}

      {/* Emergency Contact Card */}
      <div className="form-section rounded-xl">
        <StepSectionHeader icon={<PhoneCall />} title="Emergency Contact" tone="red" />

        {/* Primary Emergency Contact */}
        <div className="mb-3 rounded-xl bg-neutral-100/60 p-3 dark:bg-neutral-700/60 sm:p-4">
          <h5 className="m-0 mb-2 text-sm font-bold text-neutral-800 dark:text-neutral-100">Primary Emergency Contact</h5>
          <div className="grid grid-cols-1 gap-x-3 md:grid-cols-3">
            <Input
              label="Name" data-record-field="emergencyContact1Name"
              required
              placeholder="Contact Name"
              value={formData.emergencyContact1Name || ''}
              onChange={(e) => handleInputChange('emergencyContact1Name', e.target.value)}
            />
            <Input
              label="Relationship" data-record-field="emergencyContact1Relationship"
              required
              placeholder="e.g., Mother, Father"
              value={formData.emergencyContact1Relationship || ''}
              onChange={(e) => handleInputChange('emergencyContact1Relationship', e.target.value)}
            />
            <Input
              label="Contact Number" data-record-field="emergencyContact1ContactNumber"
              required
              type="tel"
              placeholder="Contact Number"
              maxLength={CONTACT_NUMBER_INPUT_LENGTH}
              inputMode="numeric"
              value={formData.emergencyContact1Number || ''}
              onChange={(e) => handleInputChange('emergencyContact1Number', limitContactNumberInput(e.target.value))}
            />
          </div>
          <div>
            <Input
              label="Address"
              placeholder="Contact's home address"
              value={formData.emergencyContact1Address || ''}
              onChange={(e) => handleInputChange('emergencyContact1Address', e.target.value)}
            />
          </div>
        </div>

        {/* Secondary Emergency Contact */}
        <div className="rounded-xl bg-neutral-100/60 p-3 dark:bg-neutral-700/60 sm:p-4">
          <h5 className="m-0 mb-2 text-sm font-bold text-neutral-800 dark:text-neutral-100">Secondary Emergency Contact</h5>
          <div className="grid grid-cols-1 gap-x-3 md:grid-cols-3">
            <Input
              label="Name" data-record-field="emergencyContact2Name"
              required
              placeholder="Contact Name"
              value={formData.emergencyContact2Name || ''}
              onChange={(e) => handleInputChange('emergencyContact2Name', e.target.value)}
            />
            <Input
              label="Relationship" data-record-field="emergencyContact2Relationship"
              required
              placeholder="e.g., Sibling, Guardian"
              value={formData.emergencyContact2Relationship || ''}
              onChange={(e) => handleInputChange('emergencyContact2Relationship', e.target.value)}
            />
            <Input
              label="Contact Number" data-record-field="emergencyContact2ContactNumber"
              required
              type="tel"
              placeholder="Contact Number"
              maxLength={CONTACT_NUMBER_INPUT_LENGTH}
              inputMode="numeric"
              value={formData.emergencyContact2Number || ''}
              onChange={(e) => handleInputChange('emergencyContact2Number', limitContactNumberInput(e.target.value))}
            />
          </div>
          <div>
            <Input
              label="Address"
              placeholder="Contact's home address"
              value={formData.emergencyContact2Address || ''}
              onChange={(e) => handleInputChange('emergencyContact2Address', e.target.value)}
            />
          </div>
        </div>
      </div>
    </div>
	);
};

export default PersonalInfoStep;
