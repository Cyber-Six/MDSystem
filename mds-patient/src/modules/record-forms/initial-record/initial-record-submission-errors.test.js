import { getInitialRecordMissingFieldError } from './initial-record-submission-errors';

test('identifies the old hospitalization constraint without asking for an optional date', () => {
  const message = 'null value in column "admissionDate" of relation "HospitalizationRecord" violates not-null constraint';
  expect(getInitialRecordMissingFieldError(message.toLowerCase(), 'A required field is missing.')).toBe(
    'A server issue prevented saving your record with a blank hospitalization admission date. Please try again later.',
  );
});

test('preserves the required-field message for unrelated constraints', () => {
  const message = 'null value in column "conditionId" of relation "HospitalizationRecord" violates not-null constraint';
  expect(getInitialRecordMissingFieldError(message.toLowerCase(), 'A required field is missing.')).toBe('A required field is missing.');
  expect(getInitialRecordMissingFieldError('unauthorized', 'A required field is missing.')).toBeNull();
});
