export function getInitialRecordMissingFieldError(message, requiredFieldMessage) {
  if (message.includes('null value in column "admissiondate" of relation "hospitalizationrecord" violates not-null constraint')) {
    return 'A server issue prevented saving your record with a blank hospitalization admission date. Please try again later.';
  }
  if (message.includes('null value') || message.includes('not-null')) return requiredFieldMessage;
  return null;
}
