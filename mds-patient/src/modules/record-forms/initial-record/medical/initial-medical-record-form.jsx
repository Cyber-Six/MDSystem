import { recordValidationTarget, revealRecordValidationError } from '../../record-validation-focus';
import { getProcedureDatePayload } from '../../dental-procedure-date';
import { getMedicalBackgroundErrors } from '../medical-background-validation';
import { initialVisualGradesValid } from '../../visual-grade-validation';
import { getDateOfBirthError, getPersonalInfoLengthErrors } from '@mdsystem/core/validation/personal-info';
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import ProgressStepper from './progress-stepper';
import PersonalInfoForm from './personal-info';
import MedicalHistoryForm from './medical-history';
import MedicalBackgroundForm from './medical-background';
import DentalHistoryForm from './dental-history';
import OBGYNEForm from './obygyne';
import ReviewForm from './review-form';
import { collectUnresolvedCatalogSelections } from '../review-components';
import { Button } from './form-elements';
import ValidationWarningModal from '@core/components/modals/validation-warning-modal';
import { createInitialMedicalRecord, fetchAllCatalogs } from '@core/services/emr-service';
import { sanitizeFormData, logDataStructure } from '@core/utils/data-transformer';
import { clearRecordFormDraft, readRecordFormDraft, restoreInitialVisionDraft, saveRecordFormDraft } from '../../record-form-draft-storage';

/**
 * Initial Medical Record Form Component
 * Can be used as a standalone page or within a modal
 * 
 * @param {Object} props
 * @param {Function} props.onComplete - Optional callback when form is successfully submitted
 * @param {boolean} props.isModal - Whether the form is displayed in a modal (affects styling)
 */
const InitialMedicalRecordForm = ({ onComplete, isModal = false, revisionData = null, isRevision = false, staffNote = null, onProgressChange }) => {
  const navigate = useNavigate();
  const formContentRef = useRef(null);
  const draftFlow = isRevision ? 'initial-student-revision' : 'initial-student';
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

  // Catalog data fetched from the backend to populate form options dynamically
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
        // Keep entries created while the initial catalog request was in flight.
        // Otherwise a late response can remove their labels and block Review.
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
        console.warn('[Initial Record Form] Catalog fetch failed:', err.message);
        setCatalogs((prev) => ({ ...prev, catalogsLoading: false, catalogsError: err.message }));
      });
  }, []);

  // When revision pre-fill data arrives, merge it into the form state
  useEffect(() => {
    if (!revisionData || cachedDraft?.data?.formData) return;
    console.log('[Initial Record Form] Applying revision pre-fill data...');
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

  console.log('[Initial Medical Record Form] Component rendered, current step:', currentStep);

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
      provinceAddress: '',
      contactNumber: '',
      program: '',
      programId: '',
      studentNumber: '',
      studentCategory: '',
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
      // Immunizations — keys are vaccine catalog IDs
      immunizations: {},
      immunizationDates: {},
      // Allergies — keys are allergen catalog IDs
      hasAllergies: '',
      allergies: {},
      allergyOther: '',
      // Hospitalizations — keys are hospitalization condition catalog IDs
      hasHospitalization: '',
      hospitalizationConditions: {},
      hospitalizationDates: {},
      hospitalizationNotes: '',
      // Operations — keys are operation procedure catalog IDs
      hasOperation: '',
      operationConditions: {},
      operationDates: {},
      operationNotes: '',
      // Medications — keys are medication catalog IDs
      hasMedications: '',
      selectedMedications: {},
      medicationReason: '',
      medicationNotes: '',
      // Lifestyle
      smoker: 'no',
      smokerSticksPerDay: '',
      smokerYears: '',
      alcoholDrinker: 'no',
      alcoholFrequency: '',
      vaper: 'no',
      vapeType: '',
      vapeFrequency: '',
      yearsVaping: null,
      // Visual Acuity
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
      dysmenorrhea: ''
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
    console.log('[Initial Medical Record Form] Personal info updated:', data);
    setFormData({ ...formData, personalInfo: data });
  };

  const handleMedicalHistoryChange = (data) => {
    setDraftDirty(true);
    console.log('[Initial Medical Record Form] Medical history updated:', data);
    setFormData({ ...formData, medicalHistory: data });
  };

  const handleMedicalBackgroundChange = (data) => {
    setDraftDirty(true);
    console.log('[Initial Medical Record Form] Medical background updated:', data);
    setFormData({ ...formData, medicalBackground: data });
  };

  const handleDentalHistoryChange = (data) => {
    setDraftDirty(true);
    if (data.upperTeethPhoto && data.lowerTeethPhoto) setNeedsPhotoReupload(false);
    console.log('[Initial Medical Record Form] Dental history updated:', data);
    setFormData({ ...formData, dentalHistory: data });
  };

  const handleOBGYNEChange = (data) => {
    setDraftDirty(true);
    console.log('[Initial Medical Record Form] OB-GYNE updated:', data);
    setFormData({ ...formData, obgyne: data });
  };

  const handleCertificationChange = (data) => {
    setDraftDirty(true);
    console.log('[Initial Medical Record Form] Certification updated:', data);
    setFormData({ ...formData, certification: data });
  };

  /**
   * Validates a Philippine phone number.
   * Accepts:
   *   - Local mobile/landline starting with 0  → 0XXXXXXXXXX  (11 digits)
   *   - With country code prefix               → +63XXXXXXXXXX (13 chars) or 63XXXXXXXXXX (12 digits)
   */
  const isValidPhilippinePhone = (raw) => {
    const stripped = raw.replace(/[\s\-().]/g, '');
    return /^0\d{10}$/.test(stripped) ||
           /^\+63\d{10}$/.test(stripped) ||
           /^63\d{10}$/.test(stripped);
  };

  // Comprehensive form validation - returns array of { section, sectionIndex, message }
  const validateAllFields = (data) => {
    const errors = [];
    if (!initialVisualGradesValid(data.medicalBackground)) errors.push({ section: 'Medical Background', sectionIndex: 2, message: 'Enter a number from -9999 to 9999 or a ratio with parts from 1 to 9999.' });
    const pi = data.personalInfo || {};
    for (const issue of getPersonalInfoLengthErrors(pi, { isEmployee: false })) {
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
    else if (!isValidPhilippinePhone(pi.contactNumber.trim())) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Contact number must be a valid Philippine number (e.g. 09171234567 or +639171234567)' });
    if (!pi.address?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Present address is required' });
    if (!pi.programId) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Program is required — please select one from the search results' });
    if (!pi.studentNumber?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Student number is required' });
    else if (!/^[0-9]+$/.test(pi.studentNumber.trim()) || Number(pi.studentNumber.trim()) > 2147483647) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Student number must contain digits only and be between 0 and 2147483647' });
    if (!pi.studentCategory) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Student category is required' });

    // Emergency contacts
    const c1 = pi.emergencyContacts?.[0];
    const c2 = pi.emergencyContacts?.[1];
    if (!c1?.name?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'First emergency contact name is required' });
    if (!c1?.relationship?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'First emergency contact relationship is required' });
    if (!c1?.contactNumber?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'First emergency contact number is required' });
    else if (!isValidPhilippinePhone(c1.contactNumber.trim())) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'First emergency contact number must be a valid Philippine number (e.g. 09171234567)' });
    if (!c2?.name?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Second emergency contact name is required' });
    if (!c2?.relationship?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Second emergency contact relationship is required' });
    if (!c2?.contactNumber?.trim()) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Second emergency contact number is required' });
    else if (!isValidPhilippinePhone(c2.contactNumber.trim())) errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Second emergency contact number must be a valid Philippine number (e.g. 09171234567)' });

    // ---- Medical Background (Step 2) ----
    const mb = data.medicalBackground || {};
    errors.push(...getMedicalBackgroundErrors(mb));
    if (!mb.hasHospitalization) errors.push({ section: 'Medical Background', sectionIndex: 2, message: 'Hospitalization question is required (Yes/No)' });
    if (!mb.hasOperation) errors.push({ section: 'Medical Background', sectionIndex: 2, message: 'Surgery/Operation question is required (Yes/No)' });

    // ---- Dental History (Step 3) ----
    const dh = data.dentalHistory || {};
    if (!dh.firstTimeDentist) errors.push({ section: 'Dental History', sectionIndex: 3, message: 'First time dentist question is required' });
    if (Object.entries(dh.selectedDentalProcedures || {}).some(([id, checked]) => checked && !getProcedureDatePayload(dh.procedureDates?.[id]))) {
      errors.push({ section: 'Dental History', sectionIndex: 3, message: 'Enter the month and year for each selected dental procedure.' });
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
   * Converts a backend/network error into a list of { section, sectionIndex, message }
   * objects suitable for the ValidationWarningModal.
   */
  const parseSubmissionError = (error) => {
    const errors = [];

    // Collect all GraphQL error messages (may be multiple)
    const gqlMessages = (
      error.graphQLErrors ??
      error.response?.data?.errors ??
      []
    ).map(e => e?.message).filter(Boolean);

    if (gqlMessages.length > 0) {
      gqlMessages.forEach(msg => {
        const lower = msg.toLowerCase();

        // Enum / invalid value errors — find the bad field and point to its section
        if (lower.includes('invalid input value for enum') || lower.includes('invalid value')) {
          if (lower.includes('sex') || lower.includes('gender')) {
            errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Gender contains an invalid value. Please re-select your gender.' });
          } else if (lower.includes('civil_status') || lower.includes('civilstatus')) {
            errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Civil status contains an invalid value. Please re-select your civil status.' });
          } else if (lower.includes('branch') || lower.includes('identifier')) {
            errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Student/employee number contains an invalid value. Please check and re-enter it.' });
          } else if (lower.includes('year') || lower.includes('program')) {
            errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'Program or year level contains an invalid value. Please re-select.' });
          } else if (lower.includes('updatescope') || lower.includes('scope')) {
            errors.push({ section: 'Submission Error', sectionIndex: null, message: 'Submission configuration error. Please refresh the page and try again.' });
          } else {
            errors.push({ section: 'Submission Error', sectionIndex: null, message: `One or more fields contain an invalid value: ${msg}` });
          }

        // Not-null / missing required field constraint
        } else if (lower.includes('null value') || lower.includes('not-null') || lower.includes('violates not-null')) {
          errors.push({ section: 'Submission Error', sectionIndex: null, message: 'A required field is missing. Please review all sections and ensure nothing is left blank.' });

        // Unique constraint (duplicate record)
        } else if (lower.includes('unique constraint') || lower.includes('duplicate')) {
          errors.push({ section: 'Submission Error', sectionIndex: null, message: 'This record already exists. Your medical record may have already been submitted.' });

        // Stale / in-progress ticket — must appear before the date check because
        // "update" contains "date" as a substring and would otherwise be misclassified.
        } else if (lower.includes('already in progress') || lower.includes('cannot cancel update ticket')) {
          errors.push({ section: 'Submission Error', sectionIndex: null, message: 'A previous submission is still being processed. Please wait a moment and try again.' });

        // Date / type conversion — use word boundary to avoid matching "update", "candidate", etc.
        } else if (lower.includes('invalid input syntax') || /\bdate\b/.test(lower) || /\btimestamp\b/.test(lower)) {
          errors.push({ section: 'Personal Information', sectionIndex: 0, message: 'A date field contains an invalid value. Please re-enter your date of birth or other date fields.' });

        // Auth errors
        } else if (lower.includes('unauthorized') || error.status === 401 || error.response?.status === 401) {
          errors.push({ section: 'Submission Error', sectionIndex: null, message: 'Your session has expired. Please log out and log back in, then try again.' });

        // Skip raw generic backend messages that give no useful guidance to the user
        } else if (lower === 'database error' || lower.startsWith('database error') || lower.includes('internal server error')) {
          // Suppress — a more specific error from the same batch will already be shown
        // Passthrough — show the server message directly only when it is genuinely useful
        } else {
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

    // If all messages were suppressed (e.g. only a raw "Database error" was returned)
    // but we do have more specific entries, that's fine. If errors is still empty, add a fallback.
    if (errors.length === 0) {
      errors.push({ section: 'Submission Error', sectionIndex: null, message: 'Your submission could not be completed. Please review your inputs and try again.' });
    }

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
        if (msg.includes('first name')) errors.firstName = err.message;
        if (msg.includes('birthday') || msg.includes('date of birth')) errors.birthday = err.message;
        if (msg.includes('gender') && !msg.includes('emergency')) errors.gender = err.message;
        if (msg.includes('civil status')) errors.civilStatus = err.message;
        if (msg.includes('nationality')) errors.nationality = err.message;
        if (msg.includes('contact number') && !msg.includes('emergency')) errors.contactNumber = err.message;
        if (msg.includes('present address')) errors.address = err.message;
        if (msg.includes('province address')) errors.provinceAddress = err.message;
        if (msg.includes('program')) errors.program = err.message;
        if (msg.includes('student number')) errors.studentNumber = err.message;
        if (msg.includes('student category')) errors.studentCategory = err.message;
        if (msg.includes('first emergency contact name')) errors.emergencyContact1Name = err.message;
        if (msg.includes('first emergency contact relationship')) errors.emergencyContact1Relationship = err.message;
        if (msg.includes('first emergency contact number')) errors.emergencyContact1ContactNumber = err.message;
        if (msg.includes('second emergency contact name')) errors.emergencyContact2Name = err.message;
        if (msg.includes('second emergency contact relationship')) errors.emergencyContact2Relationship = err.message;
        if (msg.includes('second emergency contact number')) errors.emergencyContact2ContactNumber = err.message;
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

  // Static form - no validation blocking navigation, only on submit
  const validateStep = (step) => {
    const backgroundErrors = step === 2 ? getMedicalBackgroundErrors(formData.medicalBackground) : [];
    if (step === 2) {
    }
    if (backgroundErrors.length) {
      showRecordErrors(backgroundErrors);
      return false;
    }
    if (step === 2 && !initialVisualGradesValid(formData.medicalBackground)) {
      showRecordErrors([{ section: 'Medical Background', sectionIndex: 2, message: 'Enter a number from -9999 to 9999 or a ratio with parts from 1 to 9999.' }]);
      return false;
    }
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
    console.log('[Initial Medical Record Form] Next button clicked, moving from step', currentStep);

    // Clear field errors when navigating to a different step
    setFieldErrors({});

    if (validateStep(currentStep)) {
      if (formContentRef.current) formContentRef.current.scrollTop = 0;
      // Skip OB-GYNE step if gender is not Female
      if (currentStep === 3 && formData.personalInfo.gender !== 'Female') {
        console.log('[Initial Medical Record Form] Skipping OB-GYNE step (not female)');
        setCurrentStep(5); // Skip to Review
      } else {
        setCurrentStep(currentStep + 1);
      }
    }
  };

  const handleBack = () => {
    console.log('[Initial Medical Record Form] Back button clicked, moving from step', currentStep);

    // Clear field errors when navigating to a different step
    setFieldErrors({});
    if (formContentRef.current) formContentRef.current.scrollTop = 0;

    // Skip OB-GYNE step when going back if gender is not Female
    if (currentStep === 5 && formData.personalInfo.gender !== 'Female') {
      console.log('[Initial Medical Record Form] Skipping OB-GYNE step when going back (not female)');
      setCurrentStep(3); // Go back to Dental History
    } else {
      setCurrentStep(currentStep - 1);
    }
  };

  const handleEdit = (stepIndex) => {
    console.log('[Initial Medical Record Form] Edit requested for step:', stepIndex);
    setCurrentStep(stepIndex);
    if (formContentRef.current) formContentRef.current.scrollTop = 0;
  };

  const handleSubmit = async () => {
    console.log('[Initial Medical Record Form] Submit button clicked');
    console.log('[Initial Medical Record Form] Form data:', formData);
    
    // Log the complete data structure for debugging
    logDataStructure(formData, 'Raw Form Data');
    
    // Sanitize the data
    const sanitizedData = sanitizeFormData(formData);
    logDataStructure(sanitizedData, 'Sanitized Form Data');

    const unresolvedChoices = collectUnresolvedCatalogSelections(sanitizedData, catalogs);
    if (unresolvedChoices.length > 0) {
      setCurrentStep(5);
      return;
    }
    
    // Run comprehensive validation
    const errors = validateAllFields(sanitizedData);
    
    if (errors.length > 0) {
      console.warn('[Initial Medical Record Form] Validation errors:', errors);
      showRecordErrors(errors);
      return;
    }
    
    console.log('[Initial Medical Record Form] All validations passed');
    setIsSubmitting(true);
    
    try {
      console.log('[Initial Medical Record Form] Submitting to backend...');
      
      // Submit to backend via GraphQL service
      const result = await createInitialMedicalRecord(sanitizedData, { isRevision, catalogs: catalogs.catalogsLoading || catalogs.catalogsError ? null : catalogs });
      
      console.log('[Initial Medical Record Form] Submission successful!', result);
      clearRecordFormDraft(draftFlow);
      setSubmittedRecord(result);
      setShowSuccessModal(true);
      
    } catch (error) {
      console.error('[Initial Medical Record Form] Submission error:', error);
      
      const parsedErrors = parseSubmissionError(error);
      setDbErrors(parsedErrors);
      setShowDbErrorModal(true);
    } finally {
      setIsSubmitting(false);
      console.log('[Initial Medical Record Form] Submission process completed');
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
          <PersonalInfoForm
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
          <OBGYNEForm
            data={formData.obgyne}
            onChange={handleOBGYNEChange}
            fieldErrors={fieldErrors}
            onClearFieldError={clearFieldError}
          />
        );
      case 5:
        return (
          <ReviewForm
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
    <div className={`record-form-ui ${
      isModal
        ? 'flex-1 flex flex-col min-h-0'
        : 'min-h-screen bg-primary-50/40 dark:bg-neutral-950 py-6 px-4'
    }`}>

      {/* Scrollable content area */}
      <div ref={formContentRef} className={`${
        isModal
          ? 'flex-1 overflow-y-auto min-h-0 bg-primary-50/40 dark:bg-neutral-950 p-4 sm:p-5'
          : ''
      }`}>
        <div className="max-w-5xl mx-auto w-full">
          {/* Header - Only show in standalone mode, modal has its own header */}
          {!isModal && (
            <div className="text-center mb-8">
              <h1 className="text-3xl md:text-4xl font-heading font-bold text-secondary-900 dark:text-primary-100 mb-2">
                Initial Medical Record
              </h1>
              <p className="text-secondary-600 dark:text-neutral-300">
                Please complete your medical information to access the system
              </p>
            </div>
          )}

          {/* Progress Stepper */}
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

          {/* Form Content */}
          <div className="mb-6">
            {validationNotice?.sectionIndex === currentStep && (
              <p role="alert" tabIndex={-1} data-record-validation-summary className="mb-3 text-sm font-semibold text-error-600 dark:text-error-400">
                {validationNotice.message}
              </p>
            )}
            {renderStepContent()}
          </div>

          {/* Nav buttons - standalone mode only */}
          {!isModal && (
            <div className="bg-white dark:bg-neutral-800 rounded-2xl px-4 py-3 sm:px-6 sm:py-4 shadow-sm border border-primary-200 dark:border-neutral-700">
              <div className="flex justify-between items-center">
                {renderNavButtons()}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Nav bar - modal mode only, fixed outside scroll area */}
      {isModal && (
        <div className="record-form-footer shrink-0 border-t border-primary-200 dark:border-primary-800 bg-white dark:bg-neutral-900 px-4 py-3 sm:px-6">
          <div className="max-w-5xl mx-auto bg-white dark:bg-neutral-800 rounded-2xl px-4 py-3 sm:px-6 sm:py-4 shadow-md border border-primary-200 dark:border-neutral-700">
            <div className="flex justify-between items-center">
              {renderNavButtons()}
            </div>
          </div>
        </div>
      )}

      {/* Validation Warning Modal */}
      <ValidationWarningModal
        isOpen={showValidationModal}
        currentStep={currentStep}
        onClose={() => {
          setShowValidationModal(false);
          setFieldErrors({});
        }}
        errors={validationErrors}
        onGoToSection={(stepIndex) => {
          const issues = validationErrors.filter(error => error.sectionIndex === stepIndex);
          setShowValidationModal(false);
          if (issues.some(recordValidationTarget)) showRecordErrors(issues.filter(recordValidationTarget));
          else setCurrentStep(stepIndex);
        }}
      />

      {/* Database / Submission Error Modal */}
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

export default InitialMedicalRecordForm;
