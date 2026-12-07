import { getInitialApplianceArchErrors } from '../../record-detail-validation';
import { getInitialRecordMissingFieldError } from '../initial-record-submission-errors';
import { recordValidationTarget, revealRecordValidationError } from '../../record-validation-focus';
import { getProcedureDatePayload, PROCEDURE_DATE_ERROR } from '../../dental-procedure-date';
import { getMedicalBackgroundErrors } from '../medical-background-validation';
import { initialVisualGradesValid } from '../../visual-grade-validation';
import { getDateOfBirthError, getPersonalInfoLengthErrors } from '@mdsystem/core/validation/personal-info';
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import ProgressStepper from '../medical/progress-stepper';
import EmployeePersonalInfoForm from './personal-info';
import MedicalHistoryForm from '../medical/medical-history';
import MedicalBackgroundForm from '../medical/medical-background';
import DentalHistoryForm from '../medical/dental-history';
import EmployeeOBGYNEForm from './obygyne';
import EmployeeReviewForm from './review-form';
import { collectUnresolvedCatalogSelections } from '../review-components';
import { Button } from '../medical/form-elements';
import ValidationWarningModal from '@core/components/modals/validation-warning-modal';
import { createInitialEmployeeRecord, fetchAllCatalogs } from '@core/services/emr-service';
import { sanitizeFormData } from '@core/utils/data-transformer';
import { clearRecordFormDraft, readRecordFormDraft, restoreInitialVisionDraft, saveRecordFormDraft } from '../../record-form-draft-storage';

/**
 * Initial Employee Medical Record Form Component
 * Mirrors the student initial record form but with employee-specific fields
 * 
 * @param {Object} props
 * @param {Function} props.onComplete - Optional callback when form is successfully submitted
 * @param {boolean} props.isModal - Whether the form is displayed in a modal
 */
const InitialEmployeeRecordForm = ({ onComplete, isModal = false, revisionData = null, isRevision = false, onProgressChange }) => {
  const navigate = useNavigate();
  const formContentRef = useRef(null);
  const draftFlow = isRevision ? 'initial-employee-revision' : 'initial-employee';
  const [cachedDraft] = useState(() => readRecordFormDraft(draftFlow));
  const [currentStep, setCurrentStep] = useState(() => Number.isInteger(cachedDraft?.data?.currentStep) ? Math.max(0, Math.min(cachedDraft.data.currentStep, 5)) : 0);
  const [draftReady, setDraftReady] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const [draftDirty, setDraftDirty] = useState(Boolean(cachedDraft?.data?.formData || revisionData));
  const [needsPhotoReupload, setNeedsPhotoReupload] = useState(Boolean(cachedDraft?.data?.requiresPhotoReupload));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationErrors, setValidationErrors] = useState([]);
  const [fieldErrors, setFieldErrors] = useState({});
  const [validationNotice, setValidationNotice] = useState(null);
  const [showValidationModal, setShowValidationModal] = useState(false);
  const [dbErrors, setDbErrors] = useState([]);
  const [showDbErrorModal, setShowDbErrorModal] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [submittedRecord, setSubmittedRecord] = useState(null);

  // Catalog data fetched from the backend
  const [catalogs, setCatalogs] = useState({
    medicalConditionCatalog: [],
    hospitalizationCatalog: [],
    operationCatalog: [],
    medicationCatalog: [],
    immunizationCatalog: [],
    allergenCatalog: [],
    oralApplianceCatalog: [],
    dentalProcedureCatalog: [],
    catalogsLoading: true,
    catalogsError: null,
  });
  const handleCatalogItemSelected = (key, item) => setCatalogs((previous) => ({
    ...previous,
    [key]: (previous[key] || []).some((entry) => String(entry.id) === String(item.id))
      ? previous[key]
      : [...(previous[key] || []), item],
  }));

  useEffect(() => {
    fetchAllCatalogs()
      .then((cats) => setCatalogs((previous) => {
        // Preserve custom entries added before the initial catalog request resolves.
        const merged = { ...cats };
        for (const key of Object.keys(cats)) {
          if (!Array.isArray(cats[key]) || !Array.isArray(previous[key])) continue;
          const byId = new Map(cats[key].map((item) => [String(item.id), item]));
          previous[key].forEach((item) => byId.set(String(item.id), item));
          merged[key] = Array.from(byId.values());
        }
        return { ...merged, catalogsLoading: false, catalogsError: null };
      }))
      .catch((err) => {
        console.warn('[Employee Record Form] Catalog fetch failed:', err.message);
        setCatalogs((prev) => ({ ...prev, catalogsLoading: false, catalogsError: err.message }));
      });
  }, []);

  // When revision pre-fill data arrives, merge it into the form state
  useEffect(() => {
    if (!revisionData || cachedDraft?.data?.formData) return;
    console.log('[Employee Record Form] Applying revision pre-fill data...');
    setDraftDirty(true);
    setFormData((prev) => ({
      ...prev,
      personalInfo:      { ...prev.personalInfo,      ...revisionData.personalInfo },
      medicalHistory:    { ...prev.medicalHistory,    ...revisionData.medicalHistory },
      medicalBackground: { ...prev.medicalBackground, ...revisionData.medicalBackground },
      dentalHistory:     { ...prev.dentalHistory,     ...revisionData.dentalHistory },
      ...(revisionData.obgyne ? { obgyne: { ...prev.obgyne, ...revisionData.obgyne } } : {}),
    }));
  }, [revisionData]);

  const steps = ['Personal Info', 'Medical History', 'Medical Background', 'Dental History', 'OB-GYNE', 'Review'];

  // Initialize form data state
  const [formData, setFormData] = useState({
    personalInfo: {
      surname: '',
      firstName: '',
      middleName: '',
      suffix: '',
      birthday: '',
      age: '',
      gender: '',
      civilStatus: '',
      nationality: '',
      religion: '',
      address: '',
      contactNumber: '',
      activeEmail: '',
      // Employee-specific fields
      employeeId: '',
      department: '',
      employmentCategory: '',
      employmentCategoryOther: '',
      employmentStatus: '',
      position: '',
      branch: '',
      emergencyContacts: [
        { name: '', relationship: '', contactNumber: '', address: '' },
        { name: '', relationship: '', contactNumber: '', address: '' }
      ]
    },
    medicalHistory: {
      self: {},
      family: {}
    },
    medicalBackground: {
      immunizations: {},
      immunizationDates: {},
      hasAllergies: '',
      allergies: {},
      allergyOther: '',
      hasHospitalization: '',
      hospitalizationConditions: {},
      hospitalizationDates: {},
      hospitalizationNotes: '',
      hasOperation: '',
      operationConditions: {},
      operationDates: {},
      operationNotes: '',
      hasMedications: '',
      selectedMedications: {},
      medicationReason: '',
      medicationNotes: '',
      smoker: 'no',
      smokerSticksPerDay: '',
      smokerYears: '',
      alcoholDrinker: 'no',
      alcoholFrequency: '',
      vaper: 'no',
      vapeType: '',
      vapeFrequency: '',
      eyeglasses: false,
      contactLenses: false,
      gradeODEyeglasses: '',
      gradeOSEyeglasses: '',
      gradeODContactLenses: '',
      gradeOSContactLenses: '',
      visualAcuityDate: '',
    },
    dentalHistory: {
      firstTimeDentist: '',
      lastDentalConsultation: '',
      lastDentalCleaning: '',
      hasIntraOralAppliance: '',
      intraOralAppliances: {},
      applianceLocation: '',
      selectedDentalProcedures: {},
      upperTeethPhoto: null,
      lowerTeethPhoto: null
    },
    obgyne: {
      lastMenstrualPeriod: '',
      menstruationDuration: '',
      dysmenorrhea: 'No'
    },
    certification: {
      verified: false,
      fullName: '',
      signature: '',
      date: ''
    }
  });

  useEffect(() => {
    const savedData = cachedDraft?.data?.formData;
    if (savedData && typeof savedData === 'object') {
      setFormData((previous) => {
        const restored = { ...previous };
        for (const section of ['personalInfo', 'medicalHistory', 'medicalBackground', 'dentalHistory', 'obgyne', 'certification']) {
          const savedSection = savedData[section];
          if (savedSection && typeof savedSection === 'object' && !Array.isArray(savedSection)) {
            const sectionData = section === 'medicalBackground' ? restoreInitialVisionDraft(savedSection) : savedSection;
            restored[section] = { ...previous[section], ...sectionData };
          }
        }
        restored.dentalHistory = { ...restored.dentalHistory, upperTeethPhoto: null, lowerTeethPhoto: null };
        restored.certification = { ...restored.certification, verified: false, signature: '', date: '' };
        return restored;
      });
      setDraftRestored(true);
      setNeedsPhotoReupload(Boolean(cachedDraft.data.requiresPhotoReupload));
    }
    setDraftReady(true);
  }, []);

  useEffect(() => {
    if (!draftReady || !draftDirty) return;
    const dentalHistory = formData.dentalHistory || {};
    const photoReminder = needsPhotoReupload || Boolean(dentalHistory.upperTeethPhoto || dentalHistory.lowerTeethPhoto);
    const persistedFormData = {
      ...formData,
      dentalHistory: { ...dentalHistory, upperTeethPhoto: null, lowerTeethPhoto: null },
      certification: { ...formData.certification, verified: false, signature: '', date: '' },
    };
    saveRecordFormDraft(draftFlow, { formData: persistedFormData, currentStep, requiresPhotoReupload: photoReminder });
  }, [draftFlow, draftReady, draftDirty, formData, currentStep, needsPhotoReupload]);

  const handlePersonalInfoChange = (data) => {
    setDraftDirty(true);
    setFormData({ ...formData, personalInfo: data });
  };

  const handleMedicalHistoryChange = (data) => {
    setDraftDirty(true);
    setFormData({ ...formData, medicalHistory: data });
  };

  const handleMedicalBackgroundChange = (data) => {
    setDraftDirty(true);
    setFormData({ ...formData, medicalBackground: data });
  };

  const handleDentalHistoryChange = (data) => {
    setDraftDirty(true);
    if (data.upperTeethPhoto && data.lowerTeethPhoto) setNeedsPhotoReupload(false);
    setFormData({ ...formData, dentalHistory: data });
  };

  const handleOBGYNEChange = (data) => {
    setDraftDirty(true);
    setFormData({ ...formData, obgyne: data });
  };

  const handleCertificationChange = (data) => {
    setDraftDirty(true);
    setFormData({ ...formData, certification: data });
  };

  /**
   * Validates a Philippine phone number.
   */
  const isValidPhilippinePhone = (raw) => {
    const stripped = raw.replace(/[\s\-().]/g, '');
    return /^0\d{10}$/.test(stripped) ||
           /^\+63\d{10}$/.test(stripped) ||
           /^63\d{10}$/.test(stripped);
  };

  // Comprehensive form validation
  const validateAllFields = (data) => {
    const errors = [];
    if (!initialVisualGradesValid(data.medicalBackground)) errors.push({ section: 'Medical Background', sectionIndex: 2, message: 'Enter a number from -9999 to 9999 or a ratio with parts from 1 to 9999.' });
    const pi = data.personalInfo || {};
    for (const issue of getPersonalInfoLengthErrors(pi, { isEmployee: true })) {
      errors.push({ section: 'Personal Information', sectionIndex: 0, ...issue });
    }

    // ---- Personal Information (Step 0) ----
    if (!pi.surname?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Surname is required' });
    if (!pi.firstName?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'First name is required' });
    if (!pi.birthday) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Birthday is required' });
    else if (getDateOfBirthError(pi.birthday)) errors.push({ section: 'Personal Information', sectionIndex: 0, message: getDateOfBirthError(pi.birthday) });
    if (!pi.gender) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Gender is required' });
    if (!pi.civilStatus) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Civil status is required' });
    if (!pi.nationality?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Nationality is required' });
    if (!pi.contactNumber?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Contact number is required' });
    else if (!isValidPhilippinePhone(pi.contactNumber.trim())) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Contact number must be a valid Philippine number (e.g. 09171234567)' });
    if (!pi.address?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Address is required' });
    if (!pi.employeeId?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Employee ID number is required' });
    else if (!/^[0-9]+$/.test(pi.employeeId.trim()) || Number(pi.employeeId.trim()) > 2147483647) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Employee ID number must contain digits only and be between 0 and 2147483647' });
    if (!pi.department?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Department is required' });
    if (!pi.employmentCategory) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Employment category is required' });
    if (pi.employmentCategory === 'Other' && !pi.employmentCategoryOther?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Please specify your employment category' });
    if (!pi.branch) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Campus branch is required' });

    // Emergency contacts — first contact required, second is optional
    const c1 = pi.emergencyContacts?.[0];
    const c2 = pi.emergencyContacts?.[1];
    if (!c1?.name?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Emergency contact name is required' });
    if (!c1?.relationship?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Emergency contact relationship is required' });
    if (!c1?.address?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Emergency contact address is required' });
    if (!c1?.contactNumber?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Emergency contact number is required' });
    else if (!isValidPhilippinePhone(c1.contactNumber.trim())) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Emergency contact number must be a valid Philippine number' });
    // Second contact: only validate if any field is partially filled
    const c2HasAny = c2?.name?.trim() || c2?.relationship?.trim() || c2?.address?.trim() || c2?.contactNumber?.trim();
    if (c2HasAny) {
      if (!c2?.name?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Additional emergency contact name is required if adding a second contact' });
      if (!c2?.relationship?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Additional emergency contact relationship is required' });
      if (!c2?.address?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Additional emergency contact address is required' });
      if (!c2?.contactNumber?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Additional emergency contact number is required' });
      else if (!isValidPhilippinePhone(c2.contactNumber.trim())) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Additional emergency contact number must be a valid Philippine number' });
    }

    // ---- Medical Background (Step 2) ----
    const mb = data.medicalBackground || {};
    errors.push(...getMedicalBackgroundErrors(mb));
    if (!mb.hasHospitalization) errors.push({ section: 'Medical Background', sectionIndex: 2, message: 'Hospitalization question is required (Yes/No)' });
    if (!mb.hasOperation) errors.push({ section: 'Medical Background', sectionIndex: 2, message: 'Surgery/Operation question is required (Yes/No)' });

    // ---- Dental History (Step 3) ----
    const dh = data.dentalHistory || {};
    errors.push(...getInitialApplianceArchErrors(dh, catalogs.oralApplianceCatalog).map(issue => ({
      ...issue, section: 'Dental History', sectionIndex: 3,
    })));
    if (!dh.firstTimeDentist) errors.push({ section: 'Dental History', sectionIndex: 3, message: 'First time dentist question is required' });
    if (Object.entries(dh.selectedDentalProcedures || {}).some(([id, checked]) => checked && !getProcedureDatePayload(dh.procedureDates?.[id]))) {
      errors.push({ section: 'Dental History', sectionIndex: 3, field: 'dentalProcedureDate', message: PROCEDURE_DATE_ERROR });
    }
    if (!dh.lastDentalCleaning) errors.push({ section: 'Dental History', sectionIndex: 3, message: 'Last dental cleaning is required' });
    if (!dh.hasIntraOralAppliance) errors.push({ section: 'Dental History', sectionIndex: 3, message: 'Intra-oral appliance question is required (Yes/No)' });
    if (!dh.upperTeethPhoto) errors.push({ section: 'Dental History', sectionIndex: 3, message: 'Upper teeth photo is required' });
    if (!dh.lowerTeethPhoto) errors.push({ section: 'Dental History', sectionIndex: 3, message: 'Lower teeth photo is required' });

    // ---- OB-GYNE (Step 4, female only) ----
    if (pi.gender === 'Female') {
      const ob = data.obgyne || {};
      if (!ob.lastMenstrualPeriod) errors.push({ section: 'OB-GYNE', sectionIndex: 4, message: 'Last menstrual period date is required' });
    }

    // ---- Certification (Review step) ----
    const cert = data.certification || {};
    if (!cert.verified) errors.push({ section: 'Certification', sectionIndex: 5, message: 'You must verify the certification checkbox' });

    return errors;
  };

  /**
   * Maps validation error messages to field-level errors for a specific step
   */
  const extractFieldErrorsForStep = (stepIndex, validationErrors) => {
    const stepErrors = validationErrors.filter(err => err.sectionIndex === stepIndex);
    const errors = {};

    stepErrors.forEach(err => {
      if (err.field) errors[err.field] = err.message;
      const msg = err.message.toLowerCase();

      // Personal Information (Step 0)
      if (stepIndex === 0) {
        if (msg.includes('surname')) errors.surname = err.message;
        if (msg.includes('first name') || msg.includes('given name')) errors.firstName = err.message;
        if (msg.includes('birthday') || msg.includes('date of birth')) errors.birthday = err.message;
        if (msg.includes('gender') && !msg.includes('emergency')) errors.gender = err.message;
        if (msg.includes('civil status')) errors.civilStatus = err.message;
        if (msg.includes('nationality')) errors.nationality = err.message;
        if (msg.includes('contact number') && !msg.includes('emergency')) errors.contactNumber = err.message;
        if (msg.includes('address') && !msg.includes('emergency')) errors.address = err.message;
        if (msg.includes('employee id')) errors.employeeId = err.message;
        if (msg.includes('department')) errors.department = err.message;
        if (msg.includes('employment category') && !msg.includes('specify')) errors.employmentCategory = err.message;
        if (msg.includes('specify') && msg.includes('employment category')) errors.employmentCategoryOther = err.message;
        if (msg.includes('campus branch') || msg.includes('branch')) errors.branch = err.message;
        if (msg.includes('emergency contact name') && !msg.includes('additional')) errors.emergencyContact1Name = err.message;
        if (msg.includes('emergency contact relationship') && !msg.includes('additional')) errors.emergencyContact1Relationship = err.message;
        if (msg.includes('emergency contact address') && !msg.includes('additional')) errors.emergencyContact1Address = err.message;
        if (msg.includes('emergency contact number') && !msg.includes('additional')) errors.emergencyContact1ContactNumber = err.message;
        if (msg.includes('additional emergency contact name')) errors.emergencyContact2Name = err.message;
        if (msg.includes('additional emergency contact relationship')) errors.emergencyContact2Relationship = err.message;
        if (msg.includes('additional emergency contact address')) errors.emergencyContact2Address = err.message;
        if (msg.includes('additional emergency contact number')) errors.emergencyContact2ContactNumber = err.message;
      }

      // Medical Background (Step 2)
      if (stepIndex === 2) {
        if (msg.includes('hospitalization question')) errors.hasHospitalization = err.message;
        if (msg.includes('surgery') || msg.includes('operation question')) errors.hasOperation = err.message;
      }

      // Dental History (Step 3)
      if (stepIndex === 3) {
        if (msg.includes('first time dentist')) errors.firstTimeDentist = err.message;
        if (msg.includes('selected dental procedure')) errors.dentalProcedureDate = err.message;
        if (msg.includes('last dental cleaning')) errors.lastDentalCleaning = err.message;
        if (msg.includes('intra-oral appliance')) errors.hasIntraOralAppliance = err.message;
        if (msg.includes('upper teeth photo')) errors.upperTeethPhoto = err.message;
        if (msg.includes('lower teeth photo')) errors.lowerTeethPhoto = err.message;
      }

      // OB-GYNE (Step 4)
      if (stepIndex === 4) {
        if (msg.includes('last menstrual period')) errors.lastMenstrualPeriod = err.message;
      }

      // Certification (Step 5)
      if (stepIndex === 5) {
        if (msg.includes('certification')) errors.verified = err.message;
      }
    });

    return errors;
  };

  /**
   * Converts a backend/network error into a list of error objects
   */
  const parseSubmissionError = (error) => {
    const errors = [];
    const gqlMessages = (
      error.graphQLErrors ??
      error.response?.data?.errors ??
      []
    ).map(e => e?.message).filter(Boolean);

    if (gqlMessages.length > 0) {
      gqlMessages.forEach(msg => {
        const lower = msg.toLowerCase();
        const missingFieldError = getInitialRecordMissingFieldError(lower, 'A required field is missing. Please review all sections.');
        if (lower.includes('invalid input value for enum') || lower.includes('invalid value')) {
          if (lower.includes('sex') || lower.includes('gender')) {
            errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Gender contains an invalid value. Please re-select your gender.' });
          } else if (lower.includes('civil_status') || lower.includes('civilstatus')) {
            errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Civil status contains an invalid value. Please re-select your civil status.' });
          } else if (lower.includes('role') || lower.includes('department')) {
            errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Employment information contains an invalid value. Please re-check.' });
          } else {
            errors.push({ section: 'Submission Error', sectionIndex: null, message: `One or more fields contain an invalid value: ${msg}` });
          }
        } else if (missingFieldError) {
          errors.push({ section: 'Submission Error', sectionIndex: null, message: missingFieldError });
        } else if (lower.includes('unique constraint') || lower.includes('duplicate')) {
          errors.push({ section: 'Submission Error', sectionIndex: null, message: 'This record already exists. Your medical record may have already been submitted.' });
        } else if (lower.includes('unauthorized') || error.status === 401 || error.response?.status === 401) {
          errors.push({ section: 'Submission Error', sectionIndex: null, message: 'Your session has expired. Please log out and log back in, then try again.' });
        } else if (!(lower === 'database error' || lower.startsWith('database error') || lower.includes('internal server error'))) {
          errors.push({ section: 'Submission Error', sectionIndex: null, message: msg });
        }
      });
    } else if (error.response?.status === 401) {
      errors.push({ section: 'Submission Error', sectionIndex: null, message: 'Your session has expired. Please log out and log back in, then try again.' });
    } else if (error.response?.status === 403) {
      errors.push({ section: 'Submission Error', sectionIndex: null, message: 'Access denied. You may not have permission to submit this form.' });
    } else if (error.response?.status >= 500) {
      errors.push({ section: 'Submission Error', sectionIndex: null, message: 'The server encountered an unexpected error. Please try again in a moment.' });
    } else if (error.message) {
      errors.push({ section: 'Submission Error', sectionIndex: null, message: error.message });
    } else {
      errors.push({ section: 'Submission Error', sectionIndex: null, message: 'An unexpected error occurred. Please check your inputs and try again.' });
    }

    if (errors.length === 0) {
      errors.push({ section: 'Submission Error', sectionIndex: null, message: 'Your submission could not be completed. Please review your inputs and try again.' });
    }

    return errors;
  };

  const showRecordErrors = (errors) => {
    const ordered = [...errors].sort((a, b) => (a.sectionIndex ?? Infinity) - (b.sectionIndex ?? Infinity));
    const first = ordered[0];
    setValidationErrors(ordered);
    if (first?.sectionIndex == null || first.sectionIndex < 0 || !recordValidationTarget(first)) {
      setShowValidationModal(true);
      return;
    }
    setCurrentStep(first.sectionIndex);
    setFieldErrors(extractFieldErrorsForStep(first.sectionIndex, errors));
    setValidationNotice(first);
    setShowValidationModal(false);
    revealRecordValidationError(formContentRef, first);
  };

  const validateStep = (step) => {
    const stepErrors = validateAllFields(formData).filter(issue => issue.sectionIndex === step);
    if (stepErrors.length) {
      showRecordErrors(stepErrors);
      return false;
    }
    setValidationErrors([]);
    setValidationNotice(null);
    return true;
  };

  // Clear a specific field's error when user starts typing
  const clearFieldError = (fieldName) => {
    setValidationNotice(current => current && recordValidationTarget(current) === fieldName ? null : current);
    setFieldErrors((prev) => {
      const updated = { ...prev };
      delete updated[fieldName];
      return updated;
    });
  };

  const handleNext = () => {
    // Clear field errors when navigating to a different step
    setFieldErrors({});

    if (validateStep(currentStep)) {
      if (formContentRef.current) formContentRef.current.scrollTop = 0;
      // Skip OB-GYNE step if gender is not Female
      if (currentStep === 3 && formData.personalInfo.gender !== 'Female') {
        setCurrentStep(5); // Skip to Review
      } else {
        setCurrentStep(currentStep + 1);
      }
    }
  };

  const handleBack = () => {
    // Clear field errors when navigating to a different step
    setFieldErrors({});
    if (formContentRef.current) formContentRef.current.scrollTop = 0;

    if (currentStep === 5 && formData.personalInfo.gender !== 'Female') {
      setCurrentStep(3);
    } else {
      setCurrentStep(currentStep - 1);
    }
  };

  const handleEdit = (stepIndex) => {
    setCurrentStep(stepIndex);
    if (formContentRef.current) formContentRef.current.scrollTop = 0;
  };

  const handleSubmit = async () => {
    console.log('[Employee Record Form] Submit button clicked');
    
    const sanitizedData = sanitizeFormData(formData);

    const unresolvedChoices = collectUnresolvedCatalogSelections(sanitizedData, catalogs);
    if (unresolvedChoices.length > 0) {
      setCurrentStep(5);
      return;
    }
    
    const errors = validateAllFields(sanitizedData);
    
    if (errors.length > 0) {
      console.warn('[Employee Record Form] Validation errors:', errors);
      showRecordErrors(errors);
      return;
    }
    
    setIsSubmitting(true);
    
    try {
      console.log('[Employee Record Form] Submitting to backend...');
      const result = await createInitialEmployeeRecord(sanitizedData, { isRevision, catalogs: catalogs.catalogsLoading || catalogs.catalogsError ? null : catalogs });
      console.log('[Employee Record Form] Submission successful!', result);
      clearRecordFormDraft(draftFlow);
      setSubmittedRecord(result);
      setShowSuccessModal(true);
    } catch (error) {
      console.error('[Employee Record Form] Submission error:', error);
      const parsedErrors = parseSubmissionError(error);
      setDbErrors(parsedErrors);
      setShowDbErrorModal(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSuccessAcknowledge = () => {
    const result = submittedRecord;
    setShowSuccessModal(false);
    setSubmittedRecord(null);

    if (onComplete) {
      onComplete(result);
    } else {
      navigate('/dashboard');
    }
  };

  const renderStepContent = () => {
    switch (currentStep) {
      case 0:
        return (
          <EmployeePersonalInfoForm
            data={formData.personalInfo}
            onChange={handlePersonalInfoChange}
            fieldErrors={fieldErrors}
            onClearFieldError={clearFieldError}
          />
        );
      case 1:
        return (
          <MedicalHistoryForm
            data={formData.medicalHistory}
            onChange={handleMedicalHistoryChange}
            medicalConditionCatalog={catalogs.medicalConditionCatalog}
            catalogsLoading={catalogs.catalogsLoading}
            onCatalogItemSelected={(item) => handleCatalogItemSelected('medicalConditionCatalog', item)}
          />
        );
      case 2:
        return (
          <MedicalBackgroundForm
            data={formData.medicalBackground}
            onChange={handleMedicalBackgroundChange}
            immunizationCatalog={catalogs.immunizationCatalog}
            allergenCatalog={catalogs.allergenCatalog}
            hospitalizationCatalog={catalogs.hospitalizationCatalog}
            operationCatalog={catalogs.operationCatalog}
            medicationCatalog={catalogs.medicationCatalog}
            catalogsLoading={catalogs.catalogsLoading}
            fieldErrors={fieldErrors}
            onClearFieldError={clearFieldError}
            onCatalogItemSelected={handleCatalogItemSelected}
          />
        );
      case 3:
        return (
          <DentalHistoryForm
            data={formData.dentalHistory}
            onChange={handleDentalHistoryChange}
            oralApplianceCatalog={catalogs.oralApplianceCatalog}
            onCatalogItemSelected={(item) => handleCatalogItemSelected('oralApplianceCatalog', item)}
            dentalProcedureCatalog={catalogs.dentalProcedureCatalog}
            catalogsLoading={catalogs.catalogsLoading}
            fieldErrors={fieldErrors}
            onClearFieldError={clearFieldError}
          />
        );
      case 4:
        return (
          <EmployeeOBGYNEForm
            data={formData.obgyne}
            onChange={handleOBGYNEChange}
            fieldErrors={fieldErrors}
            onClearFieldError={clearFieldError}
          />
        );
      case 5:
        return (
          <EmployeeReviewForm
            formData={formData}
            onEdit={handleEdit}
            certification={formData.certification}
            onCertificationChange={handleCertificationChange}
            catalogs={catalogs}
            fieldErrors={fieldErrors}
            onClearFieldError={clearFieldError}
          />
        );
      default:
        return null;
    }
  };

  const renderNavButtons = () => (
    <>
      <Button
        variant="outline"
        onClick={handleBack}
        disabled={currentStep === 0}
      >
        <svg className="w-4 h-4 mr-1 sm:mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
        </svg>
        Back
      </Button>

      <div className="text-xs sm:text-sm text-neutral-500">
        Step {formData.personalInfo.gender !== 'Female' && currentStep >= 5 ? currentStep : currentStep + 1} of {formData.personalInfo.gender !== 'Female' ? steps.length - 1 : steps.length}
      </div>

      {currentStep < steps.length - 1 ? (
        <Button
          variant="primary"
          onClick={handleNext}
        >
          Next
          <svg className="w-4 h-4 ml-1 sm:ml-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </Button>
      ) : (
        <Button
          variant="primary"
          onClick={handleSubmit}
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <>
              <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              Submitting...
            </>
          ) : (
            <>
              Submit
              <svg className="w-5 h-5 ml-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </>
          )}
        </Button>
      )}
    </>
  );

  return (
    <div className={`record-form-ui ${validationErrors.some(issue => issue.sectionIndex === currentStep) ? 'validation-attempted' : ''} ${
      isModal
        ? 'flex-1 flex flex-col min-h-0'
        : 'min-h-screen bg-primary-50/40 dark:bg-neutral-950 py-6 px-4'
    }`}>

      <div ref={formContentRef} className={`${
        isModal
          ? 'flex-1 overflow-y-auto min-h-0 bg-primary-50/40 dark:bg-neutral-950 p-4 sm:p-5'
          : ''
      }`}>
        <div className="max-w-5xl mx-auto w-full">
          {!isModal && (
            <div className="text-center mb-8">
              <h1 className="text-3xl md:text-4xl font-heading font-bold text-secondary-900 dark:text-primary-100 mb-2">
                Initial Medical Record (Employee)
              </h1>
              <p className="text-secondary-600 dark:text-neutral-300">
                Please complete your medical information to access the system
              </p>
            </div>
          )}

          <ProgressStepper
            scrollContainerRef={formContentRef}
            onProgressChange={onProgressChange}
            hideVisual={isModal}
            currentStep={
              formData.personalInfo.gender !== 'Female' && currentStep >= 5
                ? currentStep - 1
                : currentStep
            }
            steps={formData.personalInfo.gender !== 'Female'
              ? steps.filter((_, idx) => idx !== 4)
              : steps
            }
          />
          {draftRestored && (
            <p role="status" className="-mt-3 mb-4 text-sm text-secondary-600 dark:text-neutral-300">
              <strong className="text-primary-700 dark:text-primary-300">Saved draft restored.</strong> Your entries were recovered from this browser tab.
              {needsPhotoReupload && <span className="block mt-1">Please upload your dental photos again and reconfirm the certification before submitting.</span>}
            </p>
          )}

          <div className="mb-6">
            {validationNotice?.sectionIndex === currentStep && (
              <p role="alert" tabIndex={-1} data-record-validation-summary className="mb-3 text-sm font-semibold text-error-600 dark:text-error-400">
                {validationNotice.message}
              </p>
            )}
            {renderStepContent()}
          </div>

          {!isModal && (
            <div className="bg-white dark:bg-neutral-800 rounded-2xl px-4 py-3 sm:px-6 sm:py-4 shadow-sm border border-primary-200 dark:border-neutral-700">
              <div className="flex justify-between items-center">
                {renderNavButtons()}
              </div>
            </div>
          )}
        </div>
      </div>

      {isModal && (
        <div className="record-form-footer shrink-0 border-t border-primary-200 dark:border-primary-800 bg-white dark:bg-neutral-900 px-4 py-3 sm:px-6">
          <div className="max-w-5xl mx-auto bg-white dark:bg-neutral-800 rounded-2xl px-4 py-3 sm:px-6 sm:py-4 shadow-md border border-primary-200 dark:border-neutral-700">
            <div className="flex justify-between items-center">
              {renderNavButtons()}
            </div>
          </div>
        </div>
      )}

      <ValidationWarningModal
        isOpen={showValidationModal}
        currentStep={currentStep}
        onClose={() => {
          setShowValidationModal(false);
          setFieldErrors({});
        }}
        errors={validationErrors}
        onGoToSection={(stepIndex) => {
          // Close the modal first
          setShowValidationModal(false);
          // Navigate to the step
          setCurrentStep(stepIndex);
          // Extract field-level errors for this step
          const errors = extractFieldErrorsForStep(stepIndex, validationErrors);
          setFieldErrors(errors);
          // Scroll to appropriate position
          setTimeout(() => {
            // For Review page with certification error, scroll to bottom to show checkbox
            if (stepIndex === 5 && errors.verified) {
              formContentRef.current?.scrollTo({ top: formContentRef.current.scrollHeight, behavior: 'smooth' });
            } else {
              // For all other pages, scroll to top
              formContentRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }, 100);
        }}
      />

      <ValidationWarningModal
        isOpen={showDbErrorModal}
        onClose={() => setShowDbErrorModal(false)}
        errors={dbErrors}
        onGoToSection={(stepIndex) => { setCurrentStep(stepIndex); setShowDbErrorModal(false); }}
        variant="error"
        title="Submission Failed"
        subtitle="The server rejected your submission. Please fix the issue below and try again."
      />

      {showSuccessModal && (
        <div className="fixed inset-0 z-[10001] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={handleSuccessAcknowledge} />
          <div className="relative bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl w-full max-w-md">
            <div className="flex items-start gap-3 p-6 border-b border-neutral-200 dark:border-neutral-700">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <div>
                <h3 className="text-lg font-semibold text-secondary-900 dark:text-white">Submission Successful</h3>
                <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
                  Medical record submitted successfully. You can now access the system.
                </p>
              </div>
            </div>
            <div className="p-6 flex justify-end">
              <button
                onClick={handleSuccessAcknowledge}
                className="px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InitialEmployeeRecordForm;
