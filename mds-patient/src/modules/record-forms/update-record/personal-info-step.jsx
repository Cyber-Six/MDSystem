import { personalInfoLimits } from '@mdsystem/core/validation/personal-info';
import React from 'react';
import { Input, Select, StepSectionHeader } from './form-elements';
import { Briefcase, Check, GraduationCap, PhoneCall } from 'lucide-react';
import { searchStudentProgram } from '@core/services/emr-service';

const PersonalInfoStep = ({ formData, onChange }) => {
  // Program search state
  const [programInput, setProgramInput] = React.useState(formData.program || '');
  const [programSuggestions, setProgramSuggestions] = React.useState([]);
  const [programSearching, setProgramSearching] = React.useState(false);
  const [programFocused, setProgramFocused] = React.useState(false);
  const programWrapperRef = React.useRef(null);
  const programDebounceRef = React.useRef(null);

  // Sync programInput display when formData.program changes (e.g. revision prefill)
  React.useEffect(() => {
    setProgramInput(formData.program || '');
  }, [formData.program]);

  // Close dropdown on outside click
  React.useEffect(() => {
    const handler = (e) => {
      if (programWrapperRef.current && !programWrapperRef.current.contains(e.target)) {
        setProgramFocused(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleProgramInputChange = (value) => {
    setProgramInput(value);
    if (formData.programId) {
      onChange({ ...formData, program: '', programId: '' });
    }
    if (programDebounceRef.current) clearTimeout(programDebounceRef.current);
    if (value.trim().length < 3) { setProgramSuggestions([]); setProgramSearching(false); return; }
    programDebounceRef.current = setTimeout(async () => {
      setProgramSearching(true);
      try {
        const results = await searchStudentProgram(value.trim());
        setProgramSuggestions(results);
      } catch {
        setProgramSuggestions([]);
      } finally {
        setProgramSearching(false);
      }
    }, 300);
  };

  const selectProgram = (item) => {
    setProgramInput(item.label);
    setProgramFocused(false);
    setProgramSuggestions([]);
    onChange({ ...formData, program: item.label, programId: item.id });
  };

  const handleInputChange = (field, value) => {
    onChange({ ...formData, [field]: value });
  };

  const [phoneWarnings, setPhoneWarnings] = React.useState({});

  // Strip non-phone chars and enforce a maximum of 11 digits
  const handlePhone = (fieldKey, rawVal) => {
    const filtered = rawVal.replace(/[^\d+\-\s()]/g, '');
    const digits = filtered.replace(/\D/g, '');
    if (digits.length > 11) {
      let digitCount = 0;
      let result = '';
      for (const char of filtered) {
        if (/\d/.test(char)) {
          if (digitCount >= 11) break;
          digitCount++;
        }
        result += char;
      }
      setPhoneWarnings(prev => ({ ...prev, [fieldKey]: true }));
      return result;
    }
    setPhoneWarnings(prev => ({ ...prev, [fieldKey]: false }));
    return filtered;
  };

  return (
    <div className="space-y-4">
      {formData.profileType === 'Employee' ? (
      <div className="form-section rounded-xl">
        <StepSectionHeader icon={<Briefcase />} title="Employment Information" />
        <Input maxLength={personalInfoLimits.department} label="Department" data-record-field="department" required placeholder="Enter department" value={formData.employeeDepartment || ''} onChange={(event) => onChange({ ...formData, employeeDepartment: event.target.value })} />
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
        <Input maxLength={personalInfoLimits.position} label="Position" data-record-field="position" placeholder="Enter position" value={formData.employeePosition || ''} onChange={(event) => onChange({ ...formData, employeePosition: event.target.value })} />
      </div>
      ) : (
      <>
      {/* School Information Card */}
      <div className="form-section rounded-xl">
        <StepSectionHeader icon={<GraduationCap />} title="School Information" />

        <div className="mb-3">
          <label className="block text-xs font-medium text-secondary-700 dark:text-neutral-300 mb-1">
            Program <span className="text-error-500 ml-1">*</span>
          </label>
          <div ref={programWrapperRef} className="relative">
            <input
              type="text"
              className={`w-full px-3 py-2 text-sm border rounded-lg transition-all duration-200
                focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent
                placeholder:text-neutral-400
                dark:bg-neutral-800 dark:border-neutral-600 dark:text-white dark:placeholder:text-neutral-500
                ${formData.programId ? 'bg-primary-50 dark:bg-primary-500/10 border-primary-300' : 'bg-white border-neutral-300'}`}
              placeholder="Type to search for your program..."
              data-record-field="programId" value={programInput}
              autoComplete="off"
              onFocus={() => setProgramFocused(true)}
              onChange={(e) => handleProgramInputChange(e.target.value)}
            />
            {formData.programId && (
              <Check aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary-700 dark:text-primary-400" />
            )}
            {programFocused && programInput.trim() && (
              <div className="absolute z-10 mt-1 w-full border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 shadow-md max-h-60 overflow-y-auto">
                {programSearching && (
                  <div className="px-4 py-2 text-xs text-secondary-400 dark:text-neutral-500 italic">Searching...</div>
                )}
                {!programSearching && programInput.trim().length > 0 && programInput.trim().length < 3 && (
                  <div className="px-3 py-2 text-xs text-secondary-500">Type at least 3 characters to search.</div>
                )}
                {!programSearching && programInput.trim().length >= 3 && programSuggestions.length === 0 && (
                  <div className="px-4 py-2 text-xs text-secondary-400 dark:text-neutral-500 italic">No programs found.</div>
                )}
                {programSuggestions.slice(0, 5).map(item => (
                  <button
                    key={item.id}
                    type="button"
                    className="w-full text-left px-4 py-2 text-sm text-secondary-800 dark:text-neutral-200 hover:bg-primary-50 dark:hover:bg-primary-500/10 focus:bg-primary-50 focus:outline-none first:rounded-t-lg last:rounded-b-lg border-b border-neutral-100 dark:border-neutral-700 last:border-0"
                    onMouseDown={(e) => { e.preventDefault(); selectProgram(item); }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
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
        <div className="mb-3 rounded-xl bg-neutral-100/60 p-3 dark:bg-neutral-800/60 sm:p-4">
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
              maxLength={personalInfoLimits.contactNumber}
              value={formData.emergencyContact1Number || ''}
              onChange={(e) => handleInputChange('emergencyContact1Number', handlePhone('ec1', e.target.value))}
              error={phoneWarnings.ec1 ? 'Contact number cannot exceed 11 digits.' : undefined}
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
        <div className="rounded-xl bg-neutral-100/60 p-3 dark:bg-neutral-800/60 sm:p-4">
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
              maxLength={personalInfoLimits.contactNumber}
              value={formData.emergencyContact2Number || ''}
              onChange={(e) => handleInputChange('emergencyContact2Number', handlePhone('ec2', e.target.value))}
              error={phoneWarnings.ec2 ? 'Contact number cannot exceed 11 digits.' : undefined}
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
