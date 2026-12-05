import { calculateAgeFromDateOfBirth, getDateOfBirthBounds, getDateOfBirthError, personalInfoLimits } from '@mdsystem/core/validation/personal-info';
import React from 'react';
import { Input, Select } from './form-elements';
import { searchStudentProgram } from '../../../../services/emr-service';

const PersonalInfoForm = ({ data, onChange, fieldErrors = {}, onClearFieldError = () => {} }) => {
  const handleChange = (field, value) => {
    // Clear error for this field when user starts typing
    onClearFieldError(field);
    onChange({ ...data, [field]: value });
  };


  // Strip non-phone chars and enforce the storage length limit
  const handlePhone = (rawVal) => {
    const filtered = rawVal.replace(/[^\d+\-\s()]/g, '');
    return filtered.slice(0, personalInfoLimits.contactNumber);
  };
  // Reject nonnumeric identifier input
  const filterStudentNumber = (val) => (/^[0-9]*$/.test(val) && Number(val) <= 2147483647 ? val : (data.studentNumber || ''));

  const handleEmergencyContactChange = (index, field, value) => {
    // Clear error for this emergency contact field when user starts typing
    const fieldName = `emergencyContact${index + 1}${field.charAt(0).toUpperCase() + field.slice(1)}`;
    onClearFieldError(fieldName);
    const contacts = [...data.emergencyContacts];
    contacts[index] = { ...contacts[index], [field]: value };
    onChange({ ...data, emergencyContacts: contacts });
  };

  const programOptions = [];

  // Program search state
  const [programInput, setProgramInput] = React.useState(data.program || '');
  const [programSuggestions, setProgramSuggestions] = React.useState([]);
  const [programSearching, setProgramSearching] = React.useState(false);
  const [programFocused, setProgramFocused] = React.useState(false);
  const programWrapperRef = React.useRef(null);
  const programDebounceRef = React.useRef(null);

  // Sync programInput display when data.program changes (e.g. revision prefill)
  React.useEffect(() => {
    setProgramInput(data.program || '');
  }, [data.program]);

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
    // Clear the stored selection when user edits the field
    if (data.programId) {
      onChange({ ...data, program: '', programId: '' });
    }
    onClearFieldError('program');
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
    onChange({ ...data, program: item.label, programId: item.id });
    onClearFieldError('program');
  };

  const studentCategoryOptions = [
    { value: 'Grade11', label: 'Grade 11' },
    { value: 'Grade12', label: 'Grade 12' },
    { value: 'Freshman', label: 'Freshman' },
    { value: 'Sophomore', label: 'Sophomore' },
    { value: 'Junior', label: 'Junior' },
    { value: 'Senior', label: 'Senior' },
    { value: 'Masteral', label: 'Masteral' },
    { value: 'Doctorate', label: 'Doctorate' },
    { value: 'Returnee', label: 'Returnee' },
  ];

  const birthdayBounds = getDateOfBirthBounds();

  React.useEffect(() => {
    if (data.birthday) {
      const age = calculateAgeFromDateOfBirth(data.birthday);
      if (age !== data.age) {
        handleChange('age', age);
      }
    }
  }, [data.birthday]);

  return (
    <div className="space-y-4">
      {/* ── Personal Information Card ── */}
      <div className="form-section">
        <h3 className="text-lg font-heading font-semibold text-secondary-900 mb-5 flex items-center gap-2">
          <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-primary-100 text-primary-700">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
          </span>
          Personal Information
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Input
            label="Surname" data-record-field="surname"
            required
            maxLength={personalInfoLimits.surname}
            value={data.surname || ''}
            onChange={(e) => handleChange('surname', e.target.value)}
            placeholder="Enter surname"
            error={fieldErrors.surname}
          />
          <Input
            label="First Name" data-record-field="firstName"
            required
            maxLength={personalInfoLimits.firstName}
            value={data.firstName || ''}
            onChange={(e) => handleChange('firstName', e.target.value)}
            placeholder="Enter first name"
            error={fieldErrors.firstName}
          />
          <Input
            label="Middle Name" data-record-field="middleName"
            maxLength={personalInfoLimits.middleName}
            value={data.middleName || ''}
            onChange={(e) => handleChange('middleName', e.target.value)}
            placeholder="Enter middle name"
          />
          <Input
            label="Suffix" data-record-field="suffix"
            maxLength={personalInfoLimits.suffix}
            value={data.suffix || ''}
            onChange={(e) => handleChange('suffix', e.target.value)}
            placeholder="e.g., Jr., Sr., III"
          />
          <Input
            label="Birthday" data-record-field="birthday"
            type="date"
            min={birthdayBounds.min}
            max={birthdayBounds.max}
            required
            value={data.birthday || ''}
            onChange={(e) => handleChange('birthday', e.target.value)}
            error={fieldErrors.birthday || getDateOfBirthError(data.birthday)}
          />
          <Input
            label="Age"
            type="number"
            value={data.age || ''}
            disabled
            placeholder="Auto-calculated"
          />
          <Select
            label="Gender" data-record-field="gender"
            required
            value={data.gender || ''}
            onChange={(e) => handleChange('gender', e.target.value)}
            options={[
              { value: 'Male', label: 'Male' },
              { value: 'Female', label: 'Female' },
            ]}
            error={fieldErrors.gender}
          />
          <Select
            label="Civil Status" data-record-field="civilStatus"
            required
            value={data.civilStatus || ''}
            onChange={(e) => handleChange('civilStatus', e.target.value)}
            options={[
              { value: 'Single', label: 'Single' },
              { value: 'Married', label: 'Married' },
              { value: 'Widowed', label: 'Widowed' },
              { value: 'Separated', label: 'Separated' },
            ]}
            error={fieldErrors.civilStatus}
          />
          <Input
            label="Nationality" data-record-field="nationality"
            required
            maxLength={personalInfoLimits.nationality}
            value={data.nationality || ''}
            onChange={(e) => handleChange('nationality', e.target.value)}
            placeholder="Enter nationality"
            error={fieldErrors.nationality}
          />
          <Input
            label="Religion" data-record-field="religion"
            maxLength={personalInfoLimits.religion}
            value={data.religion || ''}
            onChange={(e) => handleChange('religion', e.target.value)}
            placeholder="Enter religion"
          />
          <Input
            label="Personal Contact Number"
            type="tel"
            required
            reserveErrorSpace
            maxLength={personalInfoLimits.contactNumber}
            value={data.contactNumber || ''}
            onChange={(e) => handleChange('contactNumber', handlePhone(e.target.value))}
            placeholder="09XXXXXXXXX"
            className="mb-0"
            error={fieldErrors.contactNumber}
          />
        </div>
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
          <Input
            label="Present Address" data-record-field="address"
            required
            maxLength={personalInfoLimits.address}
            value={data.address || ''}
            onChange={(e) => handleChange('address', e.target.value)}
            placeholder="Enter current/present address"
            error={fieldErrors.address}
          />
          <Input
            label="Province Address" data-record-field="provinceAddress"
            maxLength={personalInfoLimits.provinceAddress}
            value={data.provinceAddress || ''}
            onChange={(e) => handleChange('provinceAddress', e.target.value)}
            placeholder="Enter province/permanent address"
            error={fieldErrors.provinceAddress}
          />
        </div>
      </div>

      {/* ── School Information Card ── */}
      <div className="form-section">
        <div className="flex items-center gap-3 mb-5 pb-4 border-b border-neutral-200">
          <span className="flex items-center justify-center w-10 h-10 rounded-lg bg-primary-100 text-primary-700">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
            </svg>
          </span>
          <h3 className="text-lg font-heading font-semibold text-secondary-900" style={{ margin: 0 }}>
            School Information
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2">
            <label className="form-label">
              Program <span className="text-red-500">*</span>
            </label>
            <div ref={programWrapperRef} className="relative">
              <input
                type="text"
                className={`w-full px-3 py-2 text-sm border rounded-lg transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent placeholder:text-neutral-400 ${fieldErrors.program ? 'border-red-400' : 'border-neutral-300'} ${data.programId ? 'bg-primary-50 border-primary-300' : 'bg-white'}`}
                placeholder="Type to search for your program..."
                data-record-field="programId" value={programInput}
                autoComplete="off"
                onFocus={() => setProgramFocused(true)}
                onChange={(e) => handleProgramInputChange(e.target.value)}
              />
              {data.programId && (
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-primary-600 font-medium pointer-events-none">✓</span>
              )}
              {programFocused && programInput.trim() && (
                <div className="absolute z-10 mt-1 w-full border border-neutral-200 rounded-lg bg-white shadow-md max-h-60 overflow-y-auto">
                  {programSearching && (
                    <div className="px-4 py-2 text-xs text-secondary-400 italic">Searching...</div>
                  )}
                  {!programSearching && programInput.trim().length > 0 && programInput.trim().length < 3 && (
                    <div className="px-3 py-2 text-xs text-secondary-500">Type at least 3 characters to search.</div>
                  )}
                  {!programSearching && programInput.trim().length >= 3 && programSuggestions.length === 0 && (
                    <div className="px-4 py-2 text-xs text-secondary-400 italic">No programs found.</div>
                  )}
                  {programSuggestions.slice(0, 5).map(item => (
                    <button
                      key={item.id}
                      type="button"
                      className="w-full text-left px-4 py-2 text-sm text-secondary-800 hover:bg-primary-50 focus:bg-primary-50 focus:outline-none first:rounded-t-lg last:rounded-b-lg border-b border-neutral-100 last:border-0"
                      onMouseDown={(e) => { e.preventDefault(); selectProgram(item); }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {fieldErrors.program && (
              <p className="mt-1 text-xs text-red-500">{fieldErrors.program}</p>
            )}
          </div>
          <Input
            label="Student Number" data-record-field="studentNumber"
            required
            maxLength={10}
            inputMode="numeric"
            pattern="[0-9]*"
            value={data.studentNumber || ''}
            onChange={(e) => handleChange('studentNumber', filterStudentNumber(e.target.value))}
            placeholder="Enter student number"
            error={fieldErrors.studentNumber}
          />
        </div>

        <div className="mt-2 grid grid-cols-1 gap-3">
          <Select
            label="Student Category" data-record-field="studentCategory"
            required
            value={data.studentCategory || ''}
            onChange={(e) => handleChange('studentCategory', e.target.value)}
            options={studentCategoryOptions}
            error={fieldErrors.studentCategory}
          />
        </div>
      </div>

      {/* ── Emergency Contacts Card ── */}
      <div className="form-section">
        <div className="flex items-center gap-2.5 mb-4 pb-3 border-b border-neutral-200">
          <span className="flex items-center justify-center w-9 h-9 rounded-lg bg-error-100 text-error-600 shrink-0">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </span>
          <h3 className="text-lg font-heading font-semibold text-secondary-900" style={{ margin: 0 }}>
            Emergency Contact
          </h3>
        </div>

        {[
          { title: 'Primary Emergency Contact', relationshipPlaceholder: 'e.g., Mother, Father' },
          { title: 'Secondary Emergency Contact', relationshipPlaceholder: 'e.g., Sibling, Guardian' },
        ].map((contactConfig, index) => (
          <div key={contactConfig.title} className={`border border-neutral-200 rounded-xl p-4 bg-white ${index === 0 ? 'mb-3' : ''}`}>
            <h5 className="font-semibold text-secondary-700 mb-2 text-xs uppercase tracking-wide">{contactConfig.title}</h5>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <Input
                label="Name"
                data-record-field={index === 0 ? 'emergencyContact1Name' : 'emergencyContact2Name'}
                required
                value={data.emergencyContacts[index]?.name || ''}
                onChange={(e) => handleEmergencyContactChange(index, 'name', e.target.value)}
                placeholder="Contact Name"
                error={index === 0 ? fieldErrors.emergencyContact1Name : fieldErrors.emergencyContact2Name}
              />
              <Input
                label="Relationship"
                data-record-field={index === 0 ? 'emergencyContact1Relationship' : 'emergencyContact2Relationship'}
                required
                value={data.emergencyContacts[index]?.relationship || ''}
                onChange={(e) => handleEmergencyContactChange(index, 'relationship', e.target.value)}
                placeholder={contactConfig.relationshipPlaceholder}
                error={index === 0 ? fieldErrors.emergencyContact1Relationship : fieldErrors.emergencyContact2Relationship}
              />
              <Input
                label="Contact Number" data-record-field="contactNumber"
                type="tel"
                required
                reserveErrorSpace
                maxLength={personalInfoLimits.contactNumber}
                value={data.emergencyContacts[index]?.contactNumber || ''}
                onChange={(e) => handleEmergencyContactChange(index, 'contactNumber', handlePhone(e.target.value))}
                placeholder="Contact Number"
                error={index === 0 ? fieldErrors.emergencyContact1ContactNumber : fieldErrors.emergencyContact2ContactNumber}
              />
            </div>
            <div className="mt-2">
              <Input
                label="Address"
                value={data.emergencyContacts[index]?.address || ''}
                onChange={(e) => handleEmergencyContactChange(index, 'address', e.target.value)}
                placeholder="Contact's home address"
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default PersonalInfoForm;
