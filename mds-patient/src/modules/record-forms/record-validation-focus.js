const targets = [
  [/first emergency contact name/i, 'emergencyContact1Name'],
  [/second emergency contact name/i, 'emergencyContact2Name'],
  [/first emergency contact relationship/i, 'emergencyContact1Relationship'],
  [/second emergency contact relationship/i, 'emergencyContact2Relationship'],
  [/first emergency contact number/i, 'emergencyContact1ContactNumber'],
  [/second emergency contact number/i, 'emergencyContact2ContactNumber'],
  [/additional emergency contact name/i, 'emergencyContact2Name'],
  [/additional emergency contact relationship/i, 'emergencyContact2Relationship'],
  [/additional emergency contact number/i, 'emergencyContact2ContactNumber'],
  [/additional emergency contact address/i, 'emergencyContact2Address'],
  [/emergency contact name/i, 'emergencyContact1Name'],
  [/emergency contact relationship/i, 'emergencyContact1Relationship'],
  [/emergency contact number/i, 'emergencyContact1ContactNumber'],
  [/emergency contact address/i, 'emergencyContact1Address'],
  [/surname|last name/i, 'surname'],
  [/first name|given name/i, 'firstName'],
  [/birth/i, 'birthday'],
  [/gender/i, 'gender'],
  [/civil status/i, 'civilStatus'],
  [/nationality/i, 'nationality'],
  [/contact number/i, 'contactNumber'],
  [/present address/i, 'address'],
  [/address is required/i, 'address'],
  [/campus branch/i, 'branch'],
  [/program/i, 'programId'],
  [/student number/i, 'studentNumber'],
  [/student category/i, 'studentCategory'],
  [/employee (?:id|number)/i, 'employeeId'],
  [/department/i, 'department'],
  [/specify.*employment category/i, 'employmentCategoryOther'],
  [/employment category/i, 'employmentCategory'],
  [/position/i, 'position'],
  [/severity|selected allergies/i, 'allergySeverity'],
  [/admission date/i, 'admissionDate'],
  [/hospitalization question/i, 'hasHospitalization'],
  [/operation date|date of operation/i, 'operationDate'],
  [/surgery.*question|operation question/i, 'hasOperation'],
  [/eye grade|number from -9999/i, 'visionGrade'],
  [/lifestyle|smoker|alcohol drinker/i, 'lifestyle'],
  [/medication/i, 'medications'],
  [/family.*(relationship|condition)/i, 'familyConditions'],
  [/visited a dentist|first time dentist/i, 'firstTimeDentist'],
  [/last dental cleaning/i, 'lastDentalCleaning'],
  [/intra.oral appliance/i, 'hasIntraOralAppliance'],
  [/month and year|date of procedure|selected dental procedure/i, 'dentalProcedureDate'],
  [/upper teeth/i, 'upperTeethPhoto'],
  [/lower teeth/i, 'lowerTeethPhoto'],
  [/dental photo/i, 'photos'],
  [/menstrual period/i, 'lastMenstrualPeriod'],
  [/certification|confirm it/i, 'verified'],
];

const sections = {
  allergySeverity: ['allergies', '[data-invalid-allergy-severity="true"]'],
  admissionDate: ['hospitalizations', '[data-missing-record-detail="hospitalization"]'],
  operationDate: ['operations,surgeries', '[data-record-field="operationDate"]'],
  hasHospitalization: ['hospitalizations'],
  hasOperation: ['operations,surgeries'],
  visionGrade: ['visual', '.visual-acuity-fields input[aria-invalid="true"], .visual-acuity-fields input'],
  smokerSticksPerDay: ['lifestyle'],
  smokerYears: ['lifestyle'],
  applianceArch: ['appliances', '[data-record-field="applianceArch"][data-invalid="true"]'],
  lifestyle: ['lifestyle', '[name="smoker"], [name="alcoholDrinker"]'],
  medications: ['medications'],
  firstTimeDentist: ['visits'],
  lastDentalCleaning: ['visits'],
  hasIntraOralAppliance: ['appliances'],
  dentalProcedureDate: ['procedures', '[data-record-field="dentalProcedureDate"][data-invalid="true"]'],
  upperTeethPhoto: ['photos'],
  lowerTeethPhoto: ['photos'],
  photos: ['photos'],
  familyConditions: ['medical-history'],
};

export function recordValidationTarget(issue) {
  return issue.field || targets.find(([pattern]) => pattern.test(issue.message))?.[1];
}

export function revealRecordValidationError(rootRef, issue) {
  const field = recordValidationTarget(issue);
  const [accordionIds, specificSelector] = sections[field] || [];
  const fieldSelector = '[data-record-field="' + field + '"], [name="' + field + '"]';
  requestAnimationFrame(() => {
    const root = rootRef.current;
    if (!root) return;
    const accordion = accordionIds?.split(',').map(id => root.querySelector('[data-record-accordion="' + id + '"]')).find(Boolean);
    if (accordion?.getAttribute('aria-expanded') === 'false') accordion.click();
    if (field === 'familyConditions') {
      const tab = root.querySelector('[role="tab"][data-record-tab="family"]');
      if (tab?.getAttribute('aria-selected') === 'false') tab.click();
    }

    function focusField(attempt = 0) {
      if (!root.isConnected) return;
      const candidates = [...root.querySelectorAll(specificSelector || fieldSelector)];
      const target =
        candidates.find(node => !node.closest('[inert]') && !node.matches(':disabled')) ??
        candidates[0] ?? accordion ?? root.querySelector('[data-record-validation-summary]');
      const inert = target?.closest('[inert]');
      if (inert && attempt < 4) {
        const toggle = inert.previousElementSibling;
        if (toggle?.matches('button[aria-expanded="false"]')) toggle.click();
        requestAnimationFrame(() => focusField(attempt + 1));
        return;
      }
      if (!target || inert) return;
      root.querySelector('.record-validation-target')?.classList.remove('record-validation-target');
      const control = target.matches('input:not([type="file"]), select, textarea, button, [tabindex]')
        ? target
        : target.querySelector('input:not([type="file"]):not([type="hidden"]), select, textarea, button') || target;
      if (!control.matches('input, select, textarea, button, [tabindex]')) control.tabIndex = -1;
      control.classList.add('record-validation-target');
      control.addEventListener('input', () => control.classList.remove('record-validation-target'), { once: true });
      control.scrollIntoView?.({ block: 'center', behavior: 'instant' });
      control.focus({ preventScroll: true });
    }
    requestAnimationFrame(() => focusField());
  });
}
