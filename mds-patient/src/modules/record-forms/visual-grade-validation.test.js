import { isValidVisualGrade } from './visual-grade-validation';

test.each(['350', '-2.00', '0', '20/20', '20/800', 'N/A'])('accepts %s', value => {
  expect(isValidVisualGrade(value)).toBe(true);
});
test.each(['3009991231231221', '-3213122120', '20/15660', '20/0', 'hello world'])('rejects %s', value => {
  expect(isValidVisualGrade(value)).toBe(false);
});
