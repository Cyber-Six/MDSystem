import { initialVisualGradesValid, isValidVisualGrade } from '../visual-grade-validation';

const metadataPrefix = 'VA_META::';
const isMetadata = value => typeof value === 'string' && value.startsWith(metadataPrefix);

export function readUpdateVision(profile, catalog = []) {
  const acuity = profile?.acuity;
  const notes = [acuity?.notes, profile?.notes];
  let metadata;
  try {
    const encoded = notes.find(isMetadata);
    if (encoded) metadata = JSON.parse(encoded.slice(metadataPrefix.length));
  } catch {
    // Older records can still be read from their typed acuity and eye fields.
  }
  const code = catalog.find(item => String(item.id) === String(acuity?.acuityId))?.code;
  const structured = metadata?.version === 2 && metadata.grades;
  const eyeglasses = structured ? metadata.eyeglasses === true : code === 'GLASSES';
  const contactLenses = structured ? metadata.contactLenses === true : code === 'CONTACTS';
  const legacyPair = { os: acuity?.left_eye ?? '', od: acuity?.right_eye ?? '' };
  const legacy = acuity && !structured && !eyeglasses && !contactLenses
    ? { ...legacyPair, acuityId: acuity.acuityId }
    : null;
  return {
    vision: {
      eyeglasses, contactLenses, legacy,
      grades: {
        eyeglasses: structured ? metadata.grades.eyeglasses : eyeglasses ? legacyPair : {},
        contactLenses: structured ? metadata.grades.contactLenses : contactLenses ? legacyPair : {},
      },
    },
    visualAcuityCatalog: catalog,
    visualAcuityNotes: metadata?.patientNote ?? notes.find(note =>
      typeof note === 'string' && note.trim() && !isMetadata(note) &&
      !/^Eyeglasses: (Yes|No), Contact Lenses: (Yes|No)$/.test(note)
    ) ?? '',
  };
}

export function getUpdateVisionFields({ vision }) {
  const { eyeglasses = false, contactLenses = false, grades } = vision || {};
  const glasses = grades?.eyeglasses;
  const contacts = grades?.contactLenses;
  const single = eyeglasses ? glasses : contacts;
  return {
    eyeglasses, contactLenses,
    gradeOS: single?.os ?? '', gradeOD: single?.od ?? '',
    gradeOSEyeglasses: glasses?.os ?? '', gradeODEyeglasses: glasses?.od ?? '',
    gradeOSContactLenses: contacts?.os ?? '', gradeODContactLenses: contacts?.od ?? '',
  };
}

export function restoreUpdateVisionDraft(defaults, draft) {
  const formData = { ...defaults, ...draft };
  if (draft.vision || !defaults.visualAcuityCatalog ||
      !['visualAcuity', 'leftEye', 'rightEye', 'acuityId'].some(field => Object.hasOwn(draft, field))) {
    return formData;
  }
  if (formData.visualAcuity === 'no') {
    return { ...formData, vision: { eyeglasses: false, contactLenses: false, grades: {} } };
  }
  const acuity = { acuityId: formData.acuityId, left_eye: formData.leftEye, right_eye: formData.rightEye };
  const { vision } = readUpdateVision({ acuity }, defaults.visualAcuityCatalog);
  if (defaults.vision && (vision.eyeglasses || vision.contactLenses)) {
    const kind = vision.eyeglasses ? 'eyeglasses' : 'contactLenses';
    return {
      ...formData,
      vision: {
        ...defaults.vision,
        [kind]: true,
        legacy: null,
        grades: { ...defaults.vision.grades, [kind]: vision.grades[kind] },
      },
    };
  }
  return { ...formData, vision };
}

export function changeUpdateVisionField(formData, field, value) {
  const vision = formData.vision || { eyeglasses: false, contactLenses: false, grades: {} };
  if (field === 'eyeglasses' || field === 'contactLenses') {
    return { ...formData, vision: { ...vision, [field]: value, legacy: null } };
  }
  const kind = field.endsWith('Eyeglasses') || (!field.endsWith('ContactLenses') && vision.eyeglasses)
    ? 'eyeglasses' : 'contactLenses';
  const eye = field.startsWith('gradeOS') ? 'os' : 'od';
  const grades = { ...vision.grades, [kind]: { ...vision.grades?.[kind], [eye]: value } };
  return { ...formData, vision: { ...vision, grades } };
}

export function updateVisionGradesValid(formData) {
  if (!formData.vision) {
    return formData.visualAcuity !== 'yes' ||
      [formData.leftEye, formData.rightEye].every(isValidVisualGrade);
  }
  const { legacy } = formData.vision;
  return legacy ? [legacy.os, legacy.od].every(isValidVisualGrade)
    : initialVisualGradesValid(getUpdateVisionFields(formData));
}

export function buildUpdateVisionInput(formData) {
  const patientNote = formData.visualAcuityNotes || null;
  const { vision } = formData;
  let acuity = null;
  if (vision?.eyeglasses || vision?.contactLenses) {
    const { eyeglasses, contactLenses } = vision;
    const grades = {
      eyeglasses: eyeglasses ? vision.grades?.eyeglasses || {} : {},
      contactLenses: contactLenses ? vision.grades?.contactLenses || {} : {},
    };
    const code = eyeglasses ? 'GLASSES' : 'CONTACTS';
    const id = formData.visualAcuityCatalog?.find(item => item.code === code && item.isValid !== false)?.id;
    if (!id) throw new Error('Visual acuity options are unavailable. Reload the form before submitting.');
    const pair = eyeglasses ? grades.eyeglasses : grades.contactLenses;
    acuity = {
      acuityId: id,
      left_eye: String(pair.os ?? '').trim() || 'N/A',
      right_eye: String(pair.od ?? '').trim() || 'N/A',
      notes: metadataPrefix + JSON.stringify({ version: 2, eyeglasses, contactLenses, grades, patientNote }),
    };
  } else {
    const legacy = vision ? vision.legacy : formData.visualAcuity === 'yes'
      ? { acuityId: formData.acuityId, os: formData.leftEye, od: formData.rightEye } : null;
    if (legacy?.acuityId) acuity = {
      acuityId: legacy.acuityId, left_eye: legacy.os || 'N/A', right_eye: legacy.od || 'N/A', notes: patientNote,
    };
  }
  if (acuity) acuity.recorded_at = new Date().toISOString().split('T')[0];
  return { notes: patientNote, acuity };
}
