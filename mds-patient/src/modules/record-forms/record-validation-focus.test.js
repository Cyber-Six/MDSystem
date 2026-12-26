import { recordValidationTarget, revealRecordValidationError } from './record-validation-focus';

test('opens the hospital section before focusing an unanswered hospitalization question', () => {
  const root = document.body.appendChild(document.createElement('div'));
  root.innerHTML = '<button data-record-accordion="hospitalizations" aria-expanded="false">Hospitalizations</button>'
    + '<section data-record-field="hasHospitalization" inert><input type="radio" name="hasHospitalization"></section>';
  const toggle = root.querySelector('button');
  const input = root.querySelector('input');
  toggle.addEventListener('click', () => {
    toggle.setAttribute('aria-expanded', 'true');
    root.querySelector('section').removeAttribute('inert');
  });

  const frames = [];
  const scheduler = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => frames.push(callback));
  try {
    revealRecordValidationError({ current: root }, { message: 'Hospitalization question is required.' });
    while (frames.length) frames.shift()();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(input);
    expect(input.classList.contains('record-validation-target')).toBe(true);
  } finally {
    scheduler.mockRestore();
    root.remove();
  }
});

test('opens collapsed dental procedures before focusing the missing date', () => {
  const root = document.body.appendChild(document.createElement('div'));
  root.innerHTML = '<button data-record-accordion="procedures" aria-expanded="false">Dental Procedures</button>'
    + '<section inert><input data-record-field="dentalProcedureDate" data-invalid="true"></section>';
  const toggle = root.querySelector('button');
  const input = root.querySelector('input');
  toggle.addEventListener('click', () => { toggle.setAttribute('aria-expanded', 'true'); root.querySelector('section').removeAttribute('inert'); });
  const frames = [];
  const scheduler = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => frames.push(callback));
  try {
    revealRecordValidationError({ current: root }, { message: 'Enter the month and year for each selected dental procedure.' });
    while (frames.length) frames.shift()();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(input);
  } finally {
    scheduler.mockRestore(); root.remove();
  }
});

test.each([
  ['Please upload a photo of your lower teeth.', 'lowerTeethPhoto'],
  ['Enter the month and year for each selected dental procedure.', 'dentalProcedureDate'],
  ['Review the complete record and confirm it before submitting.', 'verified'],
])('maps %s to %s', (message, field) => {
  expect(recordValidationTarget({ message })).toBe(field);
});
