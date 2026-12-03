export const isValidVisualGrade = (value) => {
  if (value == null || String(value).trim() === '') return true;
  const text = String(value).trim();
  if (text === 'N/A') return true;
  if (text.length > 32) return false;
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return Math.abs(Number(text)) <= 9999;
  const ratio = /^(\d+)\/(\d+)$/.exec(text);
  return !!ratio && Number(ratio[1]) > 0 && Number(ratio[1]) <= 9999 && Number(ratio[2]) > 0 && Number(ratio[2]) <= 9999;
};

export const initialVisualGradesValid = (data = {}) => {
  return (!data.eyeglasses || [data.gradeODEyeglasses, data.gradeOSEyeglasses].every(isValidVisualGrade)) &&
    (!data.contactLenses || [data.gradeODContactLenses, data.gradeOSContactLenses].every(isValidVisualGrade));
};
