import { tutorialStep } from '../../tutorial/tutorial-steps';
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { axiosRequest } from '../../packages-core-adapter';
import { GQL_FULL_RECORD, GQL_PERSONAL_PROFILE, MOCK_PATIENT_RECORDS, STATUS_BANNER } from './patient-record-data';
import * as consultationService from './consultation-service';
import { ENUM_TO_CODE } from './components/tooth-chart-constants';
import { fetchPatientMedicineRequests } from '../medical-inventory/medicine-request-service';
import PatientInitialBadge from './components/patient-initial-badge';
import { SUPERIOR_DETAILS_DENIED_CUE } from './superior-access';

const GQL_PATIENT_ACCESS_PROBE = `
  query GetPatientAccessProbe($userId: ID!) {
    getPatientBasicInfo(userId: $userId) {
      id
      identifier
      branch
      first_name
      last_name
      middle_name
      suffix
      profile_type
      access_denied
    }
  }
`;

const GQL_BASIC_RECORD_FALLBACK = `
  query GetPatientBasicRecordFallback($userId: ID!) {
    getPatientBasicInfo(userId: $userId) {
      id
      identifier
      branch
      sex
      first_name
      last_name
      middle_name
      suffix
      profile_type
      program
      year
      department
      role
      position
      employmentCategoryOther
      latest_ticket_id
      latest_status
      latest_scope
      latest_updated_at
      medical_status
      appointment_status
      medicine_status
      healthchat_status
      document_status
      access_denied
    }
    getUserUpdateTicket(userId: $userId) {
      id
      patientId
      status
      scope
      dentalRecordId
    }
  }
`;

const PatientPersonalInfoTab = lazy(() => import('./components/personal-info-tab'));
const PatientPersonalRecordHistoryTab = lazy(() => import('./components/personal-record-history-tab'));
const PatientMedicalRecordTab = lazy(() => import('./components/medical-record-tab'));
const PatientDentalRecordTab = lazy(() => import('./components/dental-record-tab'));
const PatientConsultationTab = lazy(() => import('./components/consultation-tab'));
const PatientConsultationHistoryTab = lazy(() => import('./components/consultation-history-tab'));
const PatientAppointmentsTab = lazy(() => import('./components/appointments-tab'));
const PatientMedicineRequestsTab = lazy(() => import('./components/medicine-requests-tab'));
const PatientDocumentsTab = lazy(() => import('./components/documents-tab'));
const PatientObgyneTab = lazy(() => import('./components/obgyne-tab'));
const PatientDentalGradeHistoryTab = lazy(() => import('./components/dental-grade-history-tab'));
const PatientMedicalRecordHistoryTab = lazy(() => import('./components/medical-record-history-tab'));
const VitalSignsTab = lazy(() => import('./components/vital-signs-tab'));
const DentalGradingTab = lazy(() => import('./components/dental-grading-tab'));

const recordTabGuide = {
  personal: ['Personal information', 'Check demographic and contact details in Personal Record. Open History to see earlier submissions.'],
  medical: ['Medical record', 'Review medical history and open Vital Signs if your account can record a new measurement.'],
  dental: ['Dental record', 'Review the current chart, its history, and any grading tools available to you.'],
  consultation: ['Consultations', 'Open past visits in History or start a new consultation if you have editing access.'],
  appointments: ['Appointment history', 'Use this tab to check visits scheduled for this patient and open an appointment for more detail.'],
  medicines: ['Medicine requests', 'Check the medicines requested for this patient and the status of each request.'],
  documents: ['Patient documents', 'Use this tab to find uploaded documents and any document management or generation tools available to your role.'],
  obgyne: ['OB-GYN record', 'Review the patient’s recorded OB-GYN history in this tab.'],
  'personal-info': ['Current personal record', 'Review the patient’s current profile and contact details.'],
  'personal-record-history': ['Personal record history', 'Open a submitted version to see how the patient’s profile changed.'],
  'medical-record': ['Current medical record', 'Review the latest available medical history and health information.'],
  'medical-record-history': ['Medical record history', 'Review earlier medical record submissions and compare them with the current record.'],
  'vital-signs': ['Vital signs', 'Open this view to review past measurements or enter a new set of vital signs.'],
  'dental-record': ['Current dental record', 'Review the current dental chart and associated record information.'],
  'dental-grade-history': ['Dental grading history', 'Review prior dental grades and chart entries.'],
  'dental-grading': ['Dental grading', 'Open this workspace to record a new dental assessment.'],
  'consultation-form': ['New consultation', 'Use this form to record observations, diagnosis, and treatment for the visit.'],
  'consultation-history': ['Consultation history', 'Open a previous visit to review observations, diagnoses, or prescriptions.'],
};

function LoadingBlock({ label }) {
  return (
    <div className="p-6 text-center">
      <svg className="animate-spin mx-auto w-6 h-6 text-primary-500 mb-2" fill="none" viewBox="0 0 24 24">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
      </svg>
      <p className="text-xs text-secondary-500 dark:text-neutral-400">{label}</p>
    </div>
  );
}

function toDisplayPatient(patientId, data, mockPatient, profileData, vitalsData) {
  if (mockPatient) {
    return {
      ...mockPatient,
      moduleStatuses: mockPatient.moduleStatuses || {},
    };
  }

  const basicInfo = data?.getPatientBasicInfo;
  const profile = profileData?.getUserPersonalRecord || null;
  const updateTicket = data?.getUserUpdateTicket || null;
  const vitalSigns = vitalsData?.[0] || null;
  const medicalHistory = data?.getUserMedicalHistory?.[0] || null;
  const allergyData = data?.getUserAllergyProfile?.[0] || null;
  const immunizationData = data?.getUserImmunizationProfile?.[0] || null;
  const lifestyleData = data?.getUserLifestyle?.[0] || null;
  const obgynData = data?.getUserObgynHistory?.[0] || null;
  const emergencyData = data?.getUserEmergencyContact?.[0] || null;
  const medicationData = data?.getUserMedicationProfile?.[0] || null;
  const dentalHistory = (data?.getUserDentalHistory || []).find(r => r.status === 'Approved') || null;
  const applianceData = (data?.getUserOralApplianceProfile || []).find(r => r.status === 'Approved') || null;
  const procedureData = (data?.getUserDentalProcedureProfile || []).find(r => r.status === 'Approved') || null;
  const dentalPhotoData = (data?.getUserDentalPhotoRecord || []).find(r => r.status === 'Approved') || null;

  // Find the latest approved-visit submission timestamp so we can detect a stale
  // dental grade (one the staff created for a previous visit but never updated for
  // the newly-approved submission).
  const _latestApprovedVisitTs = [
    dentalHistory?.created_at,
    applianceData?.created_at,
    procedureData?.created_at,
    dentalPhotoData?.created_at,
  ].filter(Boolean).reduce((max, ts) => (new Date(ts) > new Date(max) ? ts : max), null);

  // Use the same offset logic as the Dental Record History sub-tab: skip standalone
  // grades (created from the Dental Grading tab) so the Dental Record tab always
  // displays the most recent visit-linked dental record, not a standalone grade.
  const _allDentalRecords = data?.getUserDentalRecord || [];
  const _dentalVisitMaxCount = Math.max(
    (data?.getUserDentalHistory || []).filter(r => r.status === 'Approved').length,
    (data?.getUserDentalProcedureProfile || []).filter(r => r.status === 'Approved').length,
    (data?.getUserOralApplianceProfile || []).filter(r => r.status === 'Approved').length,
    (data?.getUserDentalPhotoRecord || []).filter(r => r.status === 'Approved').length,
  );
  const _dentalOffset = Math.max(0, _allDentalRecords.length - _dentalVisitMaxCount);
  const linkedDentalRecord = updateTicket?.dentalRecordId
    ? _allDentalRecords.find((record) => String(record.id) === String(updateTicket.dentalRecordId)) || null
    : null;
  const _candidateDentalRecord = linkedDentalRecord || _allDentalRecords[_dentalOffset] || _allDentalRecords[0] || null;
  // If the candidate dental grade was created BEFORE the most recent approved visit
  // submission, the staff hasn't graded this new record yet — don't show stale data.
  const dentalRecord = (_candidateDentalRecord && _latestApprovedVisitTs &&
    new Date(_candidateDentalRecord.created_at) < new Date(_latestApprovedVisitTs))
    ? null
    : _candidateDentalRecord;
  const visionData = data?.getUserVisualAcuityProfile?.[0] || null;
  const hospData = data?.getUserHospitalizationProfile?.[0] || null;
  const opData = data?.getUserOperationProfile?.[0] || null;

  // Build catalog lookup maps (id → name/allergen)
  const allergenMap = {};
  (data?.allergenCatalogs || []).forEach((c) => { allergenMap[c.id] = c; });

  const conditionMap = {};
  (data?.conditionCatalogs || []).forEach((c) => { conditionMap[c.id] = c.name; });

  const immunizationMap = {};
  (data?.immunizationCatalogs || []).forEach((c) => { immunizationMap[c.id] = c.name; });

  const operationMap = {};
  (data?.operationCatalogs || []).forEach((c) => { operationMap[c.id] = c.name; });

  const hospitalizationMap = {};
  (data?.hospitalizationCatalogs || []).forEach((c) => { hospitalizationMap[c.id] = c.name; });

  const dentalProcedureMap = {};
  (data?.dentalProcedureCatalogs || []).forEach((c) => { dentalProcedureMap[c.id] = c.name; });

  const medicationMap = {};
  (data?.medicationCatalogs || []).forEach((c) => { medicationMap[c.id] = c.name; });

  const applianceTagMap = {};
  (data?.oralApplianceCatalogs || []).forEach((c) => { applianceTagMap[c.id] = c.name; });

  const oralFindingCatalogs = data?.oralFindingCatalogs || [];

  // Resolve allergies by type
  const allergyList = allergyData?.allergies || [];
  const drugAllergies  = allergyList.filter((a) => allergenMap[a.allergenCatalogId]?.type === 'Drug').map((a) => allergenMap[a.allergenCatalogId]?.allergen || `#${a.allergenCatalogId}`);
  const foodAllergies  = allergyList.filter((a) => allergenMap[a.allergenCatalogId]?.type === 'Food').map((a) => allergenMap[a.allergenCatalogId]?.allergen || `#${a.allergenCatalogId}`);
  const otherAllergies = allergyList.filter((a) => {
    const t = allergenMap[a.allergenCatalogId]?.type;
    return t && t !== 'Drug' && t !== 'Food';
  }).map((a) => allergenMap[a.allergenCatalogId]?.allergen || `#${a.allergenCatalogId}`);

  // Format date_of_birth → readable date + age
  let birthDate = '';
  let age = '';
  if (profile?.date_of_birth) {
    const dob = new Date(profile.date_of_birth);
    birthDate = dob.toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: 'numeric' });
    const today = new Date();
    age = String(today.getFullYear() - dob.getFullYear() - (today < new Date(today.getFullYear(), dob.getMonth(), dob.getDate()) ? 1 : 0));
  }

  const employmentCategoryByRole = {
    NonStaff: 'Teaching',
    NonStaffOfficer: 'Teaching (Officer)',
    Staff: 'Non-Teaching',
    StaffOfficer: 'Non-Teaching (Officer)',
  };

  return {
    id: patientId || '',
    name: (`${basicInfo?.first_name || profile?.first_name || ''} ${basicInfo?.last_name || profile?.last_name || ''}`).trim(),
    email: profile?.email || '',
    program: basicInfo?.program || basicInfo?.department || '',
    year: basicInfo?.year || basicInfo?.role || '',
    department: basicInfo?.department || '',
    semester: '',
    status: updateTicket?.status || basicInfo?.latest_status || '',
    credentialStatus: basicInfo?.credentials_status || '',
    type: basicInfo?.profile_type || 'Student',
    moduleStatuses: {
      medical_status: basicInfo?.medical_status || null,
      appointment_status: basicInfo?.appointment_status || null,
      medicine_status: basicInfo?.medicine_status || null,
      healthchat_status: basicInfo?.healthchat_status || null,
      document_status: basicInfo?.document_status || null,
    },
    avatar: null,
    personal: {
      firstName: basicInfo?.first_name || profile?.first_name || '',
      middleName: basicInfo?.middle_name || profile?.middle_name || '',
      lastName: basicInfo?.last_name || profile?.last_name || '',
      suffix: basicInfo?.suffix || profile?.suffix || '',
      birthDate,
      age,
      sex: profile?.sex || basicInfo?.sex || '',
      civilStatus: profile?.civil_status || '',
      nationality: profile?.nationality || '',
      religion: profile?.religion || '',
      presentAddress: profile?.present_address || '',
      provinceAddress: profile?.province_address || '',
      contactNumber: profile?.contactNumber || '',
      studentNumber: basicInfo?.identifier || '',
      studentCategory: '',
      lastSchoolAttended: '',
      drugTestDone: '',
      employeeNumber: basicInfo?.identifier || '',
      position: basicInfo?.position || basicInfo?.role || '',
      employmentCategory: basicInfo?.role === 'Other'
        ? (basicInfo?.employmentCategoryOther || '')
        : (employmentCategoryByRole[basicInfo?.role] || basicInfo?.role || ''),
      employmentStatus: '',
      branch: basicInfo?.branch || '',
    },
    emergencyContacts: {
      first: {
        name: emergencyData?.firstContact?.contactName || '',
        relationship: emergencyData?.firstContact?.relationship || '',
        contact: emergencyData?.firstContact?.contactNumber || '',
        address: emergencyData?.firstContact?.address || '',
      },
      second: {
        name: emergencyData?.secondContact?.contactName || '',
        relationship: emergencyData?.secondContact?.relationship || '',
        contact: emergencyData?.secondContact?.contactNumber || '',
        address: emergencyData?.secondContact?.address || '',
      },
    },
    medicalHistory: {
      self: (medicalHistory?.conditions || [])
        .filter((c) => !c.relationship || c.relationship === 'self')
        .map((c) => c.description || conditionMap[c.conditionId] || `Condition #${c.conditionId}`),
      family: (medicalHistory?.conditions || [])
        .filter((c) => c.relationship && c.relationship !== 'self')
        .map((c) => ({
          name: c.description || conditionMap[c.conditionId] || `Condition #${c.conditionId}`,
          relationship: c.relationship,
        })),
    },
    medical: {
      vitalSigns: {
        height: vitalSigns?.height_cm || '',
        weight: vitalSigns?.weight_kg || '',
        bmi: vitalSigns?.height_cm && vitalSigns?.weight_kg ? (vitalSigns.weight_kg / ((vitalSigns.height_cm / 100) ** 2)).toFixed(1) : '',
        bp: vitalSigns?.blood_pressure || '',
        heartRate: vitalSigns?.heart_rate || '',
        temperature: vitalSigns?.temperature || '',
        lastChecked: vitalSigns?.created_at ? new Date(vitalSigns.created_at).toLocaleDateString('en-PH') : '',
      },
      bloodType: '',
      allergies: {
        drug:  drugAllergies.join(', ')  || '',
        food:  foodAllergies.join(', ')  || '',
        other: otherAllergies.join(', ') || '',
      },
      allergiesList: allergyList.map((a) => ({
        name: allergenMap[a.allergenCatalogId]?.allergen || `Allergen #${a.allergenCatalogId}`,
        type: allergenMap[a.allergenCatalogId]?.type || 'Uncategorized',
        severity: a.severity || '',
        status: a.status || '',
      })),
      conditions: [],
      medications: (medicationData?.medications || []).map((m) => ({
        name: medicationMap[m.medicineId] || `Medicine #${m.medicineId}`,
        description: m.description || '',
      })),
      immunizations: (immunizationData?.immunizations || []).map((i) => ({
        name: immunizationMap[i.vaccineTypeId] || `Vaccine #${i.vaccineTypeId}`,
        date: i.immunizationDate ? new Date(i.immunizationDate).toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: 'numeric' }) : '',
        doseNumber: i.doseNumber || '',
      })),
      hospitalizations: (hospData?.hospitalizations || []).map((h) => ({
        condition: hospitalizationMap[h.conditionId] || `Condition #${h.conditionId}`,
        admittedDate: h.admissionDate ? new Date(h.admissionDate).toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: 'numeric' }) : '',
        dischargedDate: h.dischargeDate ? new Date(h.dischargeDate).toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: 'numeric' }) : 'Ongoing',
      })),
      operations: (opData?.operations || []).map((o) => ({
        procedure: operationMap[o.procedureId] || `Procedure #${o.procedureId}`,
        date: o.operationDate ? new Date(o.operationDate).toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: 'numeric' }) : '',
      })),
      lifestyle: {
        smoker: lifestyleData?.smoker ? 'Yes' : lifestyleData?.smoker === false ? 'No' : '',
        cigarettesPerDay: lifestyleData?.numberOfCigarettesPerDay ?? '',
        yearsSmoked: lifestyleData?.yearsSmoked ?? '',
        alcoholConsumer: lifestyleData?.alcoholConsumer ? 'Yes' : lifestyleData?.alcoholConsumer === false ? 'No' : '',
        alcoholFrequency: lifestyleData?.frequencyOfAlcoholConsumption ?? '',
        vaper: lifestyleData?.vapeUser ? 'Yes' : lifestyleData?.vapeUser === false ? 'No' : '',
        vapeType: lifestyleData?.vapeType ?? '',
        vapeFrequency: lifestyleData?.vapeFrequency ?? '',
        notes: lifestyleData?.notes || '',
      },
      vision: {
        gradeOD: visionData?.acuity?.right_eye || '',
        gradeOS: visionData?.acuity?.left_eye || '',
        lastExam: visionData?.acuity?.recorded_at ? new Date(visionData.acuity.recorded_at).toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: 'numeric' }) : '',
      },
    },
    dental: (() => {
      const procedureRecords = procedureData?.procedures || [];
      const allAppliances = applianceData?.appliances || [];
      const toothStates = {};
      (dentalRecord?.ToothPlacements || []).forEach((tp) => { toothStates[tp.toothIndex] = ENUM_TO_CODE[tp.legend] ?? tp.legend; });
      return {
        seenByDentist: dentalHistory?.seenByDentist ? 'No' : dentalHistory?.seenByDentist === false ? 'Yes' : '',
        firstTimeDentist: dentalHistory?.seenByDentist === false ? 'Yes (first time)' : dentalHistory?.seenByDentist ? 'No' : '',
        lastConsultation: dentalHistory?.lastVisitDate ? new Date(dentalHistory.lastVisitDate).toLocaleDateString('en-PH') : '',
        lastCleaning: dentalHistory?.lastDentalCleaning || '',
        procedures: procedureRecords.map((p) => ({
          name: dentalProcedureMap[p.procedureTypeId] || `Procedure #${p.procedureTypeId}`,
          date: p.procedureDate ? new Date(p.procedureDate).toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: 'numeric' }) : '',
        })),
        appliances: allAppliances.map((a) => ({
          name: applianceTagMap[a.tagId] || `Appliance #${a.tagId}`,
          status: a.status || '',
          dateIssued: a.dateIssued ? new Date(a.dateIssued).toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: 'numeric' }) : '',
          arch: a.arch || '',
        })),
        photoUpper: dentalPhotoData?.upperTeeth || null,
        photoLower: dentalPhotoData?.lowerTeeth || null,
        toothExtraction: procedureRecords.filter((p) => dentalProcedureMap[p.procedureTypeId] === 'Tooth Extraction').length > 0 ? String(procedureRecords.filter((p) => dentalProcedureMap[p.procedureTypeId] === 'Tooth Extraction').length) : '',
        dentalFilling: procedureRecords.filter((p) => dentalProcedureMap[p.procedureTypeId] === 'Dental Filling').length > 0 ? String(procedureRecords.filter((p) => dentalProcedureMap[p.procedureTypeId] === 'Dental Filling').length) : '',
        hasAppliance: allAppliances.filter((a) => a.status !== 'Removed' && a.status !== 'removed').length > 0 ? `Yes (${allAppliances.find((a) => a.status !== 'Removed' && a.status !== 'removed')?.arch || 'N/A'})` : '',
        applianceType: allAppliances.find((a) => a.status !== 'Removed' && a.status !== 'removed')?.arch || null,
        oralFindings: [],
        treatments: [],
        toothChart: { missing: [], filled: [], decayed: [], notes: dentalRecord?.notes || '', states: toothStates },
        oralFindingCatalogs,
        latestOralFindings: (dentalRecord?.oralFindings || []).map((f) => ({ oralFindingId: f.oralFindingId, status: f.status })),
        dentalRecordId: dentalRecord?.id || null,
      };
    })(),
    obgyne: {
      lastMenstrualPeriod: obgynData?.lastMenstrualPeriod ? new Date(obgynData.lastMenstrualPeriod).toLocaleDateString('en-PH') : '',
      menstruationDuration: '',
      dysmenorrhea: obgynData?.hasDysmenorrhea ? 'Yes' : obgynData?.hasDysmenorrhea === false ? 'No' : '',
    },
    history: {
      consultations: [],
      appointments: [],
      pastAppointments: [],
      medicineRequests: [],
      updateRequests: [],
    },
  };
}

const normalizeMedicineRequestStatus = (status) => {
  if (status === 'Completed' || status === 'Dispensed') return 'Dispensed';
  if (status === 'Rejected' || status === 'Cancelled' || status === 'Expired' || status === 'Approved' || status === 'Pending') return status;
  return status || 'Unknown';
};

const formatMedicineRequestDate = (dateValue) => {
  if (!dateValue) return '';
  try {
    const date = new Date(dateValue);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '';
  }
};

const mapMedicineRequestsForDisplay = (requests = []) => {
  return requests.map((req) => {
    const items = Array.isArray(req?.items) ? req.items : [];
    const medicineNames = items
      .map((item) => item?.itemName || item?.item_name || (item?.medicineId ? `Medicine #${item.medicineId}` : null))
      .filter(Boolean);

    const totalQuantity = items.reduce((sum, item) => sum + Number(item?.quantity || 0), 0);
    const normalizedStatus = normalizeMedicineRequestStatus(req?.status);

    return {
      id: req?.id ? `#${req.id}` : '',
      requestId: req?.id,
      medicine: medicineNames.length > 0 ? medicineNames.join(', ') : 'Medicine request',
      quantity: totalQuantity || 0,
      reason: req?.purpose || '',
      notes: req?.notes || '',
      prescribedBy: req?.approved_by ? `Staff #${req.approved_by}` : '',
      date: formatMedicineRequestDate(req?.created_at),
      dispensedDate: '',
      status: normalizedStatus,
      backendStatus: req?.status || 'Pending',
      location: req?.location || '',
    };
  });
};

const MODULE_STATUS_BADGE_CONFIG = Object.freeze({
  medical_status: {
    pending: { label: 'Pending Medical', cls: 'bg-error-100 dark:bg-error-900/30 text-error-700 dark:text-error-400' },
    approved: { label: 'Medical Approved', cls: 'bg-success-100 dark:bg-success-900/30 text-success-700 dark:text-success-400' },
    completed: { label: 'Medical Completed', cls: 'bg-success-100 dark:bg-success-900/30 text-success-700 dark:text-success-400' },
  },
  appointment_status: {
    scheduled: { label: 'Appointment Scheduled', cls: 'bg-accent-100 dark:bg-accent-900/30 text-accent-700 dark:text-accent-400' },
    pending: { label: 'Appointment Pending', cls: 'bg-warning-100 dark:bg-warning-900/30 text-warning-700 dark:text-warning-400' },
    completed: { label: 'Appointment Completed', cls: 'bg-success-100 dark:bg-success-900/30 text-success-700 dark:text-success-400' },
  },
  medicine_status: {
    pending: { label: 'Medicine Request Pending', cls: 'bg-warning-100 dark:bg-warning-900/30 text-warning-700 dark:text-warning-400' },
    approved: { label: 'Medicine Request Approved', cls: 'bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400' },
    dispensed: { label: 'Medicine Dispensed', cls: 'bg-success-100 dark:bg-success-900/30 text-success-700 dark:text-success-400' },
  },
  healthchat_status: {
    active: { label: 'HealthChat Active', cls: 'bg-success-100 dark:bg-success-900/30 text-success-700 dark:text-success-400' },
    inactive: { label: 'HealthChat Inactive', cls: 'bg-neutral-100 dark:bg-neutral-700 text-neutral-500 dark:text-neutral-400' },
  },
  document_status: {
    submitted: { label: 'Document Submitted', cls: 'bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400' },
    pending: { label: 'Document Pending', cls: 'bg-warning-100 dark:bg-warning-900/30 text-warning-700 dark:text-warning-400' },
    approved: { label: 'Document Approved', cls: 'bg-success-100 dark:bg-success-900/30 text-success-700 dark:text-success-400' },
  },
});

const MODULE_STATUS_ORDER = ['medical_status', 'appointment_status', 'medicine_status', 'healthchat_status', 'document_status'];

function buildModuleStatusTags(moduleStatuses) {
  return MODULE_STATUS_ORDER
    .map((statusKey) => {
      const rawValue = moduleStatuses?.[statusKey];
      const normalizedValue = typeof rawValue === 'string' ? rawValue.toLowerCase() : '';
      const config = MODULE_STATUS_BADGE_CONFIG[statusKey]?.[normalizedValue];
      return config ? { id: statusKey, ...config } : null;
    })
    .filter(Boolean);
}

// ── Helper: Get icon and color for each tab category ──────────────────────────
const TAB_CONFIG = {
  personal: { color: 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-900 dark:text-yellow-200', category: 'Profile' },
  medical: { color: 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-900 dark:text-yellow-200', category: 'Medical' },
  dental: { color: 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-900 dark:text-yellow-200', category: 'Dental' },
  consultation: { color: 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-900 dark:text-yellow-200', category: 'Consultation' },
  obgyne: { color: 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-900 dark:text-yellow-200', category: 'OB-GYN' },
  appointments: { color: 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-900 dark:text-yellow-200', category: 'Schedule' },
  medicines: { color: 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-900 dark:text-yellow-200', category: 'Medicines' },
  documents: { color: 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-900 dark:text-yellow-200', category: 'Documents' },
};

// ── Helper: Get active sub-tab label ──────────────────────────────────────────
const getActiveSubTabLabel = (mainTab, subTabState) => {
  const subTabMap = {
    personal: { 'personal-info': 'Personal Record', 'personal-record-history': 'History' },
    medical: { 'medical-record': 'Medical Record', 'medical-record-history': 'History', 'vital-signs': 'Vital Signs' },
    dental: { 'dental-record': 'Dental Record', 'dental-grade-history': 'History', 'dental-grading': 'Grading' },
    consultation: { 'consultation-form': 'New Form', 'consultation-history': 'History' },
  };
  return subTabMap[mainTab]?.[subTabState] || '';
};

const DEFAULT_TAB_PERMISSIONS = Object.freeze({
  profile_allow_view: true,
  emr_allow_view: true,
  emr_allow_set_vital_sign: false,
  emr_allow_set_dental_record: false,
  consultation_allow_view: true,
  consultation_allow_edit: false,
  appointment_allow_view_records: true,
  inventory_allow_manage_requests: true,
  document_allow_view: true,
  document_allow_manage: false,
  document_allow_generate: false,
});

export default function PatientRecordView({ patientId, initialTab: initialTabProp, embedded = false, onBack, permissions = null }) {
  const [searchParams] = useSearchParams();
  const initialTab = initialTabProp || searchParams.get('tab') || 'personal';
  const [activeTab, setActiveTab] = useState(initialTab);
  const [personalSubTab, setPersonalSubTab] = useState('personal-info');
  const [medicalSubTab, setMedicalSubTab] = useState('medical-record');
  const [dentalSubTab, setDentalSubTab] = useState('dental-record');
  const [consultationSubTab, setConsultationSubTab] = useState('consultation-form');
  const [isLoading, setIsLoading] = useState(true);
  const tabsRef = useRef(null);
  const [loadError, setLoadError] = useState(null);
  const [recordWarnings, setRecordWarnings] = useState([]);
  const [recordData, setRecordData] = useState(null);
  const [profileData, setProfileData] = useState(null);
  const [vitalsData, setVitalsData] = useState(null);
  const [consultations, setConsultations] = useState([]);
  const [medicineRequests, setMedicineRequests] = useState(() => []);
  const [isLoadingMedicineRequests, setIsLoadingMedicineRequests] = useState(false);
  const [medicineRequestsError, setMedicineRequestsError] = useState('');
  const [medicineRequestsHasMore, setMedicineRequestsHasMore] = useState(false);
  const [medicineRequestsOffset, setMedicineRequestsOffset] = useState(0);
  const medicineRequestsFetchIdRef = useRef(0);

  // ── Keyboard navigation for tabs (Arrow keys) ────────────────────────────────
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || !tabsRef.current) return;
      if (!tabsRef.current.contains(document.activeElement)) return;
      e.preventDefault();
      const buttons = Array.from(tabsRef.current.querySelectorAll('button[data-tab-id]'));
      if (buttons.length === 0) return;
      const currentIdx = buttons.findIndex(b => b.getAttribute('data-tab-id') === activeTab);
      if (currentIdx === -1) return;
      const nextIdx = e.key === 'ArrowRight' ? (currentIdx + 1) % buttons.length : (currentIdx - 1 + buttons.length) % buttons.length;
      const nextTabId = buttons[nextIdx].getAttribute('data-tab-id');
      setActiveTab(nextTabId);
      buttons[nextIdx].focus();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab]);

  const isMockPatient = String(patientId || '').startsWith('mock-');
  const mockPatient = isMockPatient ? MOCK_PATIENT_RECORDS[String(patientId)] : null;
  const isAccessDenied = !isMockPatient && Boolean(recordData?.getPatientBasicInfo?.access_denied);

  const tabPermissions = useMemo(() => ({
    ...DEFAULT_TAB_PERMISSIONS,
    ...(permissions || {}),
  }), [permissions]);

  const canViewPersonal = Boolean(tabPermissions.profile_allow_view);
  const canViewMedical = Boolean(tabPermissions.emr_allow_view);
  const canSetVitalSigns = Boolean(tabPermissions.emr_allow_set_vital_sign);
  const canSetDentalRecord = Boolean(tabPermissions.emr_allow_set_dental_record);
  const canViewConsultation = Boolean(tabPermissions.consultation_allow_view);
  const canEditConsultation = Boolean(tabPermissions.consultation_allow_edit);
  const canViewAppointments = Boolean(tabPermissions.appointment_allow_view_records);
  const canManageAppointments = Boolean(tabPermissions.appointment_allow_approval);
  const canViewMedicineRequests = Boolean(tabPermissions.inventory_allow_manage_requests);
  const canViewDocuments = Boolean(tabPermissions.document_allow_view);
  const canManageDocuments = Boolean(tabPermissions.document_allow_manage);
  const canGenerateDocuments = Boolean(tabPermissions.document_allow_generate);
  const hasAnyTabPermission = canViewPersonal
    || canViewMedical
    || canViewConsultation
    || canViewAppointments
    || canViewMedicineRequests
    || canViewDocuments;

  useEffect(() => {
    const requestedTab = initialTab || 'personal';

    // Keep backward compatibility for old links/tabs that still use `history`.
    if (requestedTab === 'history') {
      setActiveTab('consultation');
      setConsultationSubTab('consultation-history');
      return;
    }

    // Keep backward compatibility for old links/tabs that still use `vital-signs`.
    if (requestedTab === 'vital-signs') {
      setActiveTab('medical');
      setMedicalSubTab(canSetVitalSigns ? 'vital-signs' : 'medical-record');
      return;
    }

    setActiveTab(requestedTab);

    if (requestedTab === 'medical') {
      setMedicalSubTab('medical-record');
    }

    if (requestedTab === 'consultation') {
      setConsultationSubTab(canEditConsultation ? 'consultation-form' : 'consultation-history');
    }
  }, [initialTab, canSetVitalSigns, canEditConsultation]);

  useEffect(() => {
    if (!canSetVitalSigns && medicalSubTab === 'vital-signs') {
      setMedicalSubTab('medical-record');
    }
  }, [canSetVitalSigns, medicalSubTab]);

  useEffect(() => {
    if (!canSetDentalRecord && dentalSubTab === 'dental-grading') {
      setDentalSubTab('dental-record');
    }
  }, [canSetDentalRecord, dentalSubTab]);

  useEffect(() => {
    if (!canEditConsultation && consultationSubTab === 'consultation-form') {
      setConsultationSubTab('consultation-history');
    }
  }, [canEditConsultation, consultationSubTab]);

  useEffect(() => {
    if (!patientId) return;
    let cancelled = false;

    setIsLoading(true);
    setLoadError(null);
    setRecordWarnings([]);

    if (!hasAnyTabPermission) {
      setRecordData(null);
      setProfileData(null);
      setVitalsData(null);
      setConsultations([]);
      setMedicineRequests([]);
      setMedicineRequestsError('');
      setIsLoading(false);
      return () => {
        cancelled = true;
      };
    }

    if (isMockPatient) {
      if (!mockPatient) setLoadError('Mock patient not found.');
      setRecordData(null);
      setIsLoading(false);
      return () => {
        cancelled = true;
      };
    }

    const shouldLoadFullEmrRecord = canViewMedical;
    const shouldLoadStaffVitals = canViewMedical || canSetVitalSigns;
    const shouldLoadStaffDentalDetails = canSetDentalRecord;

    const loadRecord = async () => {
      try {
        // Preflight access check: do not expand restricted Superior records.
        const { data: accessProbeResp } = await axiosRequest.post('/emr/medical', {
          query: GQL_PATIENT_ACCESS_PROBE,
          variables: { userId: patientId },
        });

        if (cancelled) return;

        const accessProbe = accessProbeResp?.data?.getPatientBasicInfo;
        if (!accessProbe) {
          throw new Error(accessProbeResp?.errors?.[0]?.message || 'Patient not found');
        }

        if (accessProbe.access_denied) {
          setRecordData({ getPatientBasicInfo: accessProbe, getUserUpdateTicket: null });
          setProfileData(null);
          setVitalsData(null);
          setLoadError(SUPERIOR_DETAILS_DENIED_CUE);
          return;
        }

        // Load only the record slices needed by currently-allowed tabs.
        const [emrResult, profileResult, vitalsResult, staffDentalResult] = await Promise.allSettled([
          axiosRequest.post('/emr/medical', {
            query: shouldLoadFullEmrRecord ? GQL_FULL_RECORD : GQL_BASIC_RECORD_FALLBACK,
            variables: { userId: patientId },
          }),
          canViewPersonal
            ? axiosRequest.post('/profile/medical', {
              query: GQL_PERSONAL_PROFILE,
              variables: { userId: patientId },
            })
            : Promise.resolve(null),
          shouldLoadStaffVitals
            ? axiosRequest.post('/staff/emr', {
              query: `query GetVitals($patientId: ID!) {
                getPatientVitalSigns(patientId: $patientId, limit: 1) {
                  id height_cm weight_kg blood_pressure heart_rate temperature notes created_at
                }
              }`,
              variables: { patientId },
            })
            : Promise.resolve(null),
          shouldLoadStaffDentalDetails
            ? axiosRequest.post('/staff/emr', {
              query: `query GetStaffDentalData($patientId: ID!) {
                getPatientDentalRecord(patientId: $patientId, limit: 50) {
                  id notes created_at
                  ToothPlacements { id toothIndex legend }
                  oralFindings { oralFindingId status }
                }
                getOralFindingCatalogs { id name }
              }`,
              variables: { patientId },
            })
            : Promise.resolve(null),
        ]);

        if (cancelled) return;

        // Extract EMR payload — also handle partial 4xx responses with embedded GraphQL data
        const emrResponse = emrResult.status === 'fulfilled'
          ? emrResult.value.data
          : emrResult.reason?.response?.data;

        const payload = emrResponse?.data;
        if (!payload?.getPatientBasicInfo) {
          throw new Error(emrResponse?.errors?.[0]?.message || 'Patient not found');
        }

        // Merge dental record and oral finding catalogs from /staff/emr into the payload
        if (shouldLoadStaffDentalDetails && staffDentalResult.status === 'fulfilled' && staffDentalResult.value) {
          const staffDentalData = staffDentalResult.value.data?.data;
          if (staffDentalData?.getPatientDentalRecord) {
            payload.getUserDentalRecord = staffDentalData.getPatientDentalRecord;
          }
          if (staffDentalData?.getOralFindingCatalogs) {
            payload.oralFindingCatalogs = staffDentalData.getOralFindingCatalogs;
          }
        }

        setRecordData(payload);

        const warnings = [];
        if (emrResult.status === 'rejected' || emrResponse?.errors?.length) warnings.push('Some medical or dental history could not be loaded.');
        if (canViewPersonal && profileResult.status === 'rejected') warnings.push('Personal profile details could not be loaded.');
        if (shouldLoadStaffVitals && (vitalsResult.status === 'rejected' || vitalsResult.value?.data?.errors?.length)) warnings.push('Vital signs could not be loaded.');
        if (shouldLoadStaffDentalDetails && (staffDentalResult.status === 'rejected' || staffDentalResult.value?.data?.errors?.length)) warnings.push('Dental grading details could not be loaded.');
        setRecordWarnings(warnings);

        // Personal profile is optional — set if available
        if (canViewPersonal && profileResult.status === 'fulfilled' && profileResult.value) {
          setProfileData(profileResult.value.data?.data || null);
        } else if (!canViewPersonal) {
          setProfileData(null);
        } else {
          const profilePartial = profileResult.reason?.response?.data?.data;
          setProfileData(profilePartial || null);
        }

        // VitalSigns is optional — set if available (fetched from /staff/emr)
        if (shouldLoadStaffVitals && vitalsResult.status === 'fulfilled' && vitalsResult.value) {
          setVitalsData(vitalsResult.value.data?.data?.getPatientVitalSigns || null);
        } else if (!shouldLoadStaffVitals) {
          setVitalsData(null);
        } else {
          console.warn('[PatientRecordView] VitalSigns fetch failed:', vitalsResult.reason?.message);
          setVitalsData(null);
        }
      } catch (err) {
        if (cancelled) return;

        // Fallback: some users have incomplete medical sections that make the
        // full compound query fail; still load basic profile info for viewing.
        try {
          const { data: fallbackResp } = await axiosRequest.post('/emr/medical', {
            query: GQL_BASIC_RECORD_FALLBACK,
            variables: { userId: patientId },
          });

          if (cancelled) return;

          const fallbackPayload = fallbackResp?.data;
          if (!fallbackPayload?.getPatientBasicInfo) {
            throw new Error(fallbackResp?.errors?.[0]?.message || 'Patient not found');
          }

          setRecordData(fallbackPayload);
          setRecordWarnings(['The full patient record could not be loaded. Some sections may be missing.']);
          setLoadError(fallbackPayload.getPatientBasicInfo?.access_denied ? SUPERIOR_DETAILS_DENIED_CUE : null);
        } catch (fallbackErr) {
          const fallbackPartial = fallbackErr?.response?.data?.data;
          if (fallbackPartial?.getPatientBasicInfo) {
            setRecordData(fallbackPartial);
            setLoadError(fallbackPartial.getPatientBasicInfo?.access_denied ? SUPERIOR_DETAILS_DENIED_CUE : null);
            return;
          }
          if (!cancelled) {
            setLoadError(fallbackErr?.message || err?.message || 'Failed to load patient.');
          }
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    loadRecord();

    return () => {
      cancelled = true;
    };
  }, [
    patientId,
    isMockPatient,
    mockPatient,
    hasAnyTabPermission,
    canViewPersonal,
    canViewMedical,
    canSetVitalSigns,
    canSetDentalRecord,
  ]);

  const loadMedicineRequests = useCallback(async (offset = 0, append = false) => {
    const fetchId = ++medicineRequestsFetchIdRef.current;

    if (!canViewMedicineRequests) {
      setMedicineRequests([]);
      setMedicineRequestsError('');
      setIsLoadingMedicineRequests(false);
      return;
    }

    if (isLoading) {
      return;
    }

    if (!patientId) {
      setMedicineRequests([]);
      setMedicineRequestsError('');
      return;
    }

    if (isAccessDenied) {
      setMedicineRequests([]);
      setMedicineRequestsError('');
      setIsLoadingMedicineRequests(false);
      return;
    }

    if (isMockPatient) {
      setMedicineRequests(mockPatient?.history?.medicineRequests || []);
      setMedicineRequestsError('');
      setIsLoadingMedicineRequests(false);
      return;
    }

    setIsLoadingMedicineRequests(true);
    setMedicineRequestsError('');
    try {
      const data = await fetchPatientMedicineRequests(String(patientId), offset, 100);
      if (fetchId !== medicineRequestsFetchIdRef.current) return;
      const page = mapMedicineRequestsForDisplay(data);
      setMedicineRequests((current) => append ? [...current, ...page] : page);
      setMedicineRequestsOffset(offset + page.length);
      setMedicineRequestsHasMore(page.length === 100);
    } catch (err) {
      if (fetchId !== medicineRequestsFetchIdRef.current) return;
      if (!append) {
        setMedicineRequests([]);
        setMedicineRequestsHasMore(false);
      }
      setMedicineRequestsError(err.message || 'Failed to load medicine requests.');
    } finally {
      if (fetchId === medicineRequestsFetchIdRef.current) {
        setIsLoadingMedicineRequests(false);
      }
    }
  }, [patientId, isMockPatient, mockPatient, isAccessDenied, isLoading, canViewMedicineRequests]);

  useEffect(() => {
    if (canViewMedicineRequests && activeTab === 'medicines') {
      loadMedicineRequests();
    }
  }, [activeTab, loadMedicineRequests, canViewMedicineRequests]);

  const patient = useMemo(() => {
    const basePatient = toDisplayPatient(patientId, recordData, mockPatient, profileData, vitalsData);
    const baseHistory = basePatient?.history || {};
    return {
      ...basePatient,
      history: {
        ...baseHistory,
        medicineRequests,
      },
    };
  }, [patientId, recordData, mockPatient, profileData, vitalsData, medicineRequests]);

  const tabs = useMemo(() => {
    const visibleTabs = [];

    if (canViewPersonal) {
      visibleTabs.push({ id: 'personal', label: 'Personal Info' });
    }

    if (canViewMedical) {
      visibleTabs.push({ id: 'medical', label: 'Medical Info' });
      visibleTabs.push({ id: 'dental', label: 'Dental Info' });
    }

    if (canViewConsultation) {
      visibleTabs.push({ id: 'consultation', label: 'Consultation' });
    }

    // OB-GYN is a medical section, so it follows EMR visibility.
    if (canViewMedical && patient?.personal?.sex === 'Female') {
      visibleTabs.push({ id: 'obgyne', label: 'OB-GYN' });
    }

    if (canViewAppointments) {
      visibleTabs.push({ id: 'appointments', label: 'Appointments' });
    }

    if (canViewMedicineRequests) {
      visibleTabs.push({ id: 'medicines', label: 'Medicine Requests' });
    }

    if (canViewDocuments) {
      visibleTabs.push({ id: 'documents', label: 'Documents' });
    }

    return visibleTabs;
  }, [
    canViewPersonal,
    canViewMedical,
    canViewConsultation,
    canViewAppointments,
    canViewMedicineRequests,
    canViewDocuments,
    patient?.personal?.sex,
  ]);

  useEffect(() => {
    if (tabs.length === 0) return;

    const isCurrentTabVisible = tabs.some((tab) => tab.id === activeTab);
    if (!isCurrentTabVisible) {
      setActiveTab(tabs[0].id);
    }
  }, [tabs, activeTab]);

  // Fetch consultations from backend on page load
  useEffect(() => {
    if (isLoading) return;

    if (!canViewConsultation) {
      setConsultations([]);
      return;
    }

    if (!patientId || isMockPatient || isAccessDenied) {
      setConsultations(mockPatient?.history?.consultations || []);
      return;
    }

    let cancelled = false;

    const fetchConsultations = async () => {
      try {
        const consultationsWithDetails = await consultationService.getCachedConsultationsWithDetails(patientId);

        if (!cancelled) {
          setConsultations(consultationsWithDetails);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Error fetching consultations:', err);
          setConsultations([]);
        }
      }
    };

    fetchConsultations();

    return () => {
      cancelled = true;
    };
  }, [patientId, isMockPatient, mockPatient, isAccessDenied, isLoading, canViewConsultation]);

  const handleRefreshConsultations = async () => {
    try {
      if (!canViewConsultation || isMockPatient || isAccessDenied) {
        // For mock patients, no need to refresh from backend
        return;
      }

      // Clear cache to ensure fresh data, then fetch updated consultations
      consultationService.clearConsultationCache(patientId);
      const consultationsWithDetails = await consultationService.getCachedConsultationsWithDetails(patientId);
      setConsultations(consultationsWithDetails);
    } catch (err) {
      console.error('Error refreshing consultations:', err);
      // Don't show alert for refresh errors, just log them
    }
  };

  const handleSaveConsultation = async (entry) => {
    if (!canViewConsultation) return;

    if (isMockPatient) {
      // For mock patients, just add to local state
      const now = new Date();
      const newEntry = {
        id: `CONS-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`,
        type: entry?.type || 'Medical',
        date: now.toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: 'numeric' }),
        time: now.toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' }),
        diagnosis: entry?.diagnosis || 'General consultation',
        diagnoses: Array.isArray(entry?.diagnoses) ? entry.diagnoses : [],
        doctor: 'Clinic Staff', // Default doctor value
        treatment: entry?.treatment || '',
        notes: entry?.notes || '',
      };

      setConsultations((prev) => [newEntry, ...prev]);
      // Stay on consultation tab instead of redirecting to history
      return { ok: true };
    }

    // Save to backend using the consultation service
    try {
      if (!entry?.backendPayload) {
        console.error('No backend payload provided');
        return { ok: false, message: 'Consultation payload is missing. Please try again.' };
      }

      const { consultationInput, consultationOutcomeInput, vitalSignsData, dentalGradingData } = entry.backendPayload;

      // Use the service to create and submit consultation
      await consultationService.createAndSubmitConsultation(
        consultationInput,
        consultationOutcomeInput,
        'Completed',
        vitalSignsData,
        dentalGradingData,
      );

      // Fetch updated consultations from backend using the service
      consultationService.clearConsultationCache(patientId); // Clear cache for fresh data
      try {
        const consultationsWithDetails = await consultationService.getCachedConsultationsWithDetails(patientId);
        setConsultations(consultationsWithDetails);
      } catch (refreshErr) {
        setRecordWarnings((warnings) => [...warnings, 'The consultation was saved, but the history could not be refreshed.']);
        console.warn('Consultation saved but history refresh failed:', refreshErr?.message);
      }
      // Stay on consultation tab instead of redirecting to history
      return { ok: true };
    } catch (err) {
      console.error('Error saving consultation:', err);
      return { ok: false, message: err?.message || 'Failed to save consultation. Please try again.' };
    }
  };

  if (isLoading) return <LoadingBlock label="Loading patient record..." />;

  if (!isMockPatient && (loadError || !recordData?.getPatientBasicInfo)) {
    return (
      <div className="space-y-3">
        {!embedded && (
          <Link to="/search" className="inline-flex items-center gap-1 text-sm text-secondary-600 dark:text-neutral-400 hover:text-secondary-800 dark:hover:text-white">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
            Back to Search
          </Link>
        )}
        <div className="bg-error-50 dark:bg-error-900/20 border border-error-200 dark:border-error-800 rounded-lg p-4 text-center">
          <p className="text-sm font-medium text-error-700 dark:text-error-400">{loadError || 'Patient not found.'}</p>
          <p className="text-xs text-error-500 dark:text-error-500 mt-1">ID: {patientId}</p>
        </div>
      </div>
    );
  }

  if (tabs.length === 0) {
    return (
      <div className="space-y-3">
        {!embedded && (
          <Link to="/search" className="inline-flex items-center gap-1 text-sm text-secondary-600 dark:text-neutral-400 hover:text-secondary-800 dark:hover:text-white">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
            Back to Search
          </Link>
        )}
        <div className="bg-warning-50 dark:bg-warning-900/20 border border-warning-200 dark:border-warning-800 rounded-lg p-4 text-center">
          <p className="text-sm font-medium text-warning-700 dark:text-warning-400">No patient record tabs are enabled for your account.</p>
          <p className="text-xs text-warning-600 dark:text-warning-500 mt-1">Contact an administrator to request access.</p>
        </div>
      </div>
    );
  }

  const ticketStatus = (recordData?.getUserUpdateTicket?.status || patient.status || null);
  const bannerCfg = ticketStatus ? STATUS_BANNER[ticketStatus] : null;

  const initials = (patient.name || '--')
    .split(' ')
    .map((p) => p[0] || '')
    .join('')
    .slice(0, 2)
    .toUpperCase();

  // Keep header tags deterministic by relying on API-provided status flags only.
  const moduleStatusTags = buildModuleStatusTags(patient.moduleStatuses);

  const viewId = {
    personal: personalSubTab,
    medical: medicalSubTab,
    dental: dentalSubTab,
    consultation: consultationSubTab,
  }[activeTab] || activeTab;
  const viewGuide = recordTabGuide[viewId];

  const renderTab = () => {
    switch (activeTab) {
      case 'personal':
        return personalSubTab === 'personal-info'
          ? <PatientPersonalInfoTab patient={patient} />
          : <PatientPersonalRecordHistoryTab patient={patient} />;
      case 'medical':
        return medicalSubTab === 'medical-record'
          ? <PatientMedicalRecordTab patient={patient} />
          : medicalSubTab === 'medical-record-history'
            ? <PatientMedicalRecordHistoryTab patient={patient} />
            : <VitalSignsTab patient={patient} />;
      case 'dental':
        return dentalSubTab === 'dental-record'
          ? <PatientDentalRecordTab patient={patient} canSetDentalRecord={canSetDentalRecord} />
          : dentalSubTab === 'dental-grade-history'
            ? <PatientDentalGradeHistoryTab patient={patient} canSetDentalRecord={canSetDentalRecord} />
            : <DentalGradingTab patient={patient} />;
      case 'consultation':
        return consultationSubTab === 'consultation-form' && canEditConsultation ? (
          <PatientConsultationTab
            patient={patient}
            consultations={consultations}
            onSaveConsultation={handleSaveConsultation}
            canSetVitalSigns={canSetVitalSigns}
            canSetDentalRecord={canSetDentalRecord}
          />
        ) : (
          <PatientConsultationHistoryTab
            patient={patient}
            consultations={consultations}
            onRefreshConsultations={handleRefreshConsultations}
            canEditConsultation={canEditConsultation}
            canGenerateDocuments={canGenerateDocuments}
          />
        );
      case 'appointments':
        return <PatientAppointmentsTab patient={patient} canManageAppointments={canManageAppointments} />;
      case 'medicines':
        return (
          <PatientMedicineRequestsTab
            patient={patient}
            requests={medicineRequests}
            isLoading={isLoadingMedicineRequests}
            error={medicineRequestsError}
            onRefresh={loadMedicineRequests}
            hasMore={medicineRequestsHasMore}
            onLoadMore={() => loadMedicineRequests(medicineRequestsOffset, true)}
          />
        );
      case 'documents':
        return <PatientDocumentsTab patient={patient} canManageDocuments={canManageDocuments} />;
      case 'obgyne':
        return <PatientObgyneTab patient={patient} />;
      default:
        return null;
    }
  };

  return (
    <div data-tutorial-page={embedded ? undefined : "patient"} data-tutorial-view="patient-record" className="space-y-3">
      {recordWarnings.length > 0 && (
        <div role="status" className="rounded-md border border-warning-200 dark:border-warning-800 bg-warning-50 dark:bg-warning-900/20 px-3 py-2 text-sm text-warning-800 dark:text-warning-300">
          {recordWarnings.join(' ')}
        </div>
      )}
      {!embedded && (
        <Link to="/search" className="inline-flex items-center gap-1 text-sm text-secondary-600 dark:text-neutral-400 hover:text-secondary-800 dark:hover:text-white transition-colors">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
          Back to Search
        </Link>
      )}

      {embedded && onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-neutral-100 dark:bg-neutral-700/50 text-secondary-700 dark:text-neutral-300 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-700"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
          Change selected patient
        </button>
      )}

      {bannerCfg && (
        <div className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium ${bannerCfg.cls}`}>
          <svg className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span>{bannerCfg.label}</span>
        </div>
      )}

      <section {...tutorialStep("summary", "Patient summary", "Verify the patient’s identity and check the status badges before opening or changing clinical information.")} className="bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700 p-3 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <PatientInitialBadge initials={initials} size="lg" />
            <div className="min-w-0 flex flex-col gap-0.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 style={{ lineHeight: 1.2, margin: 0 }} className="text-sm font-bold text-secondary-900 dark:text-white truncate">{patient.name || 'Unknown Patient'}</h2>
                {moduleStatusTags.map((tag) => (
                  <span
                    key={tag.id}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${tag.cls}`}
                  >
                    {tag.label}
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {patient.personal?.studentNumber || patient.personal?.employeeNumber || patient.id ? (
                  <span className="text-xs font-mono text-secondary-500 dark:text-neutral-400">
                    {patient.personal?.studentNumber || patient.personal?.employeeNumber || patient.id}
                  </span>
                ) : null}
                {(patient.program || patient.department) && (
                  <span className="text-xs text-secondary-500 dark:text-neutral-400 truncate">
                    {patient.program || patient.department}{patient.year ? ` · ${patient.year}` : ''}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-neutral-100 dark:bg-neutral-700 text-secondary-600 dark:text-neutral-300">{patient.type}</span>
                {['InProgress', 'Pending', 'Revision', 'RevisionSubmitted'].includes(patient.status) && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-success-100 dark:bg-success-900/30 text-success-700 dark:text-success-400">{patient.status}</span>
                )}
                {isMockPatient && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300">Mock Mode</span>
                )}
              </div>
            </div>
          </div>

          {!embedded && (
            <div className="hidden sm:flex gap-2">
              <button className="px-3 py-1.5 text-xs font-medium text-secondary-700 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-700 border border-neutral-200 dark:border-neutral-600 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-600">Print</button>
              <button className="px-3 py-1.5 text-xs font-medium text-white bg-primary-500 hover:bg-primary-600 rounded-md">Edit Record</button>
            </div>
          )}
        </div>
      </section>

      <section className="bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700 overflow-hidden">
        {/* ── Main Tab Bar ──────────────────────────────────────────────────────── */}
        <div {...tutorialStep("tabs", "Patient record sections", "Switch between the patient’s permitted record sections using these tabs. Some sections also have history and entry tabs.")} className="px-3 py-3 border-b border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 overflow-x-auto">
          <div className="flex gap-1.5 min-w-max" role="tablist" ref={tabsRef}>
            {tabs.map((tab) => {
              return (
                <button
                  key={tab.id}
                  data-tab-id={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  aria-controls={`tabpanel-${tab.id}`}
                  className={`px-4 py-2 text-sm font-semibold rounded-md transition-all duration-200 whitespace-nowrap ${
                    activeTab === tab.id
                      ? 'bg-yellow-400 dark:bg-yellow-500 text-white shadow-sm'
                      : 'bg-neutral-100 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-600'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* ── Breadcrumb Navigation ─────────────────────────────────────────────── */}
        {['personal', 'medical', 'dental', 'consultation'].includes(activeTab) && (
          <div className="px-4 py-2.5 border-b border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800/50">
            <div className="flex items-center gap-2 text-sm text-neutral-800 dark:text-white">
              <span className="font-semibold">{TAB_CONFIG[activeTab]?.category}</span>
              <span className="text-neutral-300 dark:text-neutral-600">›</span>
              <span className="text-neutral-700 dark:text-neutral-100">{getActiveSubTabLabel(activeTab, 
                activeTab === 'personal' ? personalSubTab : 
                activeTab === 'medical' ? medicalSubTab : 
                activeTab === 'dental' ? dentalSubTab : 
                consultationSubTab)}</span>
            </div>
          </div>
        )}

        {/* ── Sub-Tabs (Nested View) ────────────────────────────────────────────── */}
        {activeTab === 'personal' && (
          <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800/50">
            <div className="flex gap-2 flex-wrap">
              {[
                { id: 'personal-info', label: 'Personal Record' },
                { id: 'personal-record-history', label: 'History' },
              ].map((sub) => (
                <button
                  key={sub.id}
                  onClick={() => setPersonalSubTab(sub.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all duration-150 ${
                    personalSubTab === sub.id
                      ? 'bg-yellow-400 dark:bg-yellow-500 text-white'
                      : 'bg-neutral-200 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-100 hover:bg-neutral-300 dark:hover:bg-neutral-600'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'medical' && (
          <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800/50">
            <div className="flex gap-2 flex-wrap">
              {[
                { id: 'medical-record', label: 'Medical Record' },
                { id: 'medical-record-history', label: 'History' },
                ...(canSetVitalSigns ? [{ id: 'vital-signs', label: 'Vital Signs' }] : []),
              ].map((sub) => (
                <button
                  key={sub.id}
                  onClick={() => setMedicalSubTab(sub.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all duration-150 ${
                    medicalSubTab === sub.id
                      ? 'bg-yellow-400 dark:bg-yellow-500 text-white'
                      : 'bg-neutral-200 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-100 hover:bg-neutral-300 dark:hover:bg-neutral-600'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'dental' && (
          <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800/50">
            <div className="flex gap-2 flex-wrap">
              {[
                { id: 'dental-record', label: 'Dental Record' },
                { id: 'dental-grade-history', label: 'History' },
                ...(canSetDentalRecord ? [{ id: 'dental-grading', label: 'Grading' }] : []),
              ].map((sub) => (
                <button
                  key={sub.id}
                  onClick={() => setDentalSubTab(sub.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all duration-150 ${
                    dentalSubTab === sub.id
                      ? 'bg-yellow-400 dark:bg-yellow-500 text-white'
                      : 'bg-neutral-200 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-100 hover:bg-neutral-300 dark:hover:bg-neutral-600'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'consultation' && (
          <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800/50">
            <div className="flex gap-2 flex-wrap">
              {[
                ...(canEditConsultation ? [{ id: 'consultation-form', label: 'New Consultation' }] : []),
                { id: 'consultation-history', label: 'History' },
              ].map((sub) => (
                <button
                  key={sub.id}
                  onClick={() => setConsultationSubTab(sub.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all duration-150 ${
                    consultationSubTab === sub.id
                      ? 'bg-yellow-400 dark:bg-yellow-500 text-white'
                      : 'bg-neutral-200 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-100 hover:bg-neutral-300 dark:hover:bg-neutral-600'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ── Tab Content ───────────────────────────────────────────────────────── */}
        <div className="p-4" id={`tabpanel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
          <Suspense fallback={<LoadingBlock label="Loading tab content..." />}>
            <div data-tutorial-view={`patient-record-${viewId}`}>
              <div {...(viewGuide ? tutorialStep('overview', ...viewGuide) : {})}>
                {renderTab()}
              </div>
            </div>
          </Suspense>
        </div>
      </section>
    </div>
  );
}
