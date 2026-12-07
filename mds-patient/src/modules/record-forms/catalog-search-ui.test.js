import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import MedicalBackgroundForm from './initial-record/medical/medical-background';
import MedicalHistoryStep from './update-record/medical-history-step';
import MedicalHistoryForm from './initial-record/medical/medical-history';
import DentalHistoryForm from './initial-record/medical/dental-history';
import { fetchAllMedicalCatalogs } from './update-record/medical-history-service';
import * as service from '@core/services/emr-service';
import { revealRecordValidationError } from './record-validation-focus';

jest.mock('@core/services/emr-service', () => ({
  searchDomainCatalog: jest.fn(async () => [{ id: '13', name: 'Hepatitis' }]),
  createDomainCatalog: jest.fn(), searchImmunizationCatalog: jest.fn(async () => []),
  createImmunizationCatalog: jest.fn(), searchAllergenCatalogByName: jest.fn(async () => [{ id: '7', allergen: 'Bleach', type: 'Chemical' }]),
  createAllergenCatalogEntry: jest.fn(),
}), { virtual: true });
jest.mock('./update-record/medical-history-service', () => ({ fetchAllMedicalCatalogs: jest.fn() }));
jest.mock('../../context/use-banner.js', () => ({ useBanner: () => ({ clearAllBanners: jest.fn() }) }));
jest.mock('../../packages-core-adapter', () => ({
  axiosRequest: { get: jest.fn(async () => ({ data: {} })) },
}));

let root, container;
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  fetchAllMedicalCatalogs.mockResolvedValue({ medicalConditions: [], hospitalizations: [{ id: '13', name: 'Hepatitis' }], operations: [], immunizations: [], visualAcuity: [], medications: [], allergens: [{ id: '7', allergen: 'Bleach', type: 'Chemical' }] });
});
afterEach(() => { act(() => root.unmount()); container.remove(); delete globalThis.IS_REACT_ACT_ENVIRONMENT; });
function Initial() {
  const [data, onChange] = useState({ hasAllergies: 'Yes', hasHospitalization: 'Yes', allergies: {} });
  const hospitalizations = [...Array.from({ length: 12 }, (_, i) => ({ id: String(100 + i), name: `Synthetic ${i}` })), { id: '13', name: 'Hepatitis' }];
  return <MedicalBackgroundForm data={data} onChange={onChange} hospitalizationCatalog={hospitalizations} allergenCatalog={[{ id: '7', allergen: 'Bleach', type: 'Chemical' }]} />;
}
function Update() {
  const [data, onChange] = useState({ hasAllergies: 'yes', selectedAllergies: [], selfConditions: {}, familyConditions: {} });
  return <MedicalHistoryStep formData={data} onChange={onChange} />;
}
function InitialHistory() {
  const [data, onChange] = useState({ self: {}, family: {}, familyWhoHasIt: {} });
  return <MedicalHistoryForm data={data} onChange={onChange} medicalConditionCatalog={[{ id: '1', name: 'Heart Condition' }, { id: '2', name: 'N/A' }]} />;
}
function LongHistory() {
  const [data, onChange] = useState({ self: {}, family: {}, familyWhoHasIt: {} });
  const catalog = Array.from({ length: 18 }, (_, index) => ({ id: String(index + 1), name: `Condition ${index + 1}` }));
  return <MedicalHistoryForm data={data} onChange={onChange} medicalConditionCatalog={catalog} />;
}
function ImmunizationInitial() {
  const [data, onChange] = useState({ immunizations: {} });
  const catalog = Array.from({ length: 13 }, (_, index) => ({ id: String(index + 1), name: `Vaccine ${index + 1}` }));
  return <MedicalBackgroundForm data={data} onChange={onChange} immunizationCatalog={catalog} />;
}
const click = element => act(() => element.dispatchEvent(new MouseEvent('click', { bubbles: true })));
function type(input, text) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  });
}

test('initial medical history displays N/A as a card and blocks placeholder conditions in both tabs', async () => {
  await act(async () => root.render(<InitialHistory />));
  const disclosure = container.querySelector('[data-record-accordion="medical-history"]');
  if (disclosure.getAttribute('aria-expanded') === 'false') click(disclosure);
  for (const tab of ['Yourself', 'Family']) {
    click([...container.querySelectorAll('[role="tab"]')].find(button => button.textContent.trim() === tab));
    const panel = container.querySelector('[role="tabpanel"]');
    const checkbox = [...panel.querySelectorAll('label')].find(label => label.textContent.includes('N/A — no applicable conditions'));
    expect(checkbox.parentElement.className).toContain('border');
    const labels = [...panel.querySelectorAll('label')].map(label => label.textContent.trim());
    expect(labels.indexOf('N/A — no applicable conditions')).toBeGreaterThan(labels.indexOf('Heart Condition'));
    expect([...panel.querySelectorAll('label')].filter(label => label.textContent.trim() === 'N/A')).toHaveLength(0);
    const input = panel.querySelector('input[type="text"]');
    type(input, 'not applicable');
    expect(panel.textContent).toContain('Select the N/A option above instead.');
    expect([...panel.querySelectorAll('button')].some(button => button.textContent.includes('Add "not applicable"'))).toBe(false);
  }
  expect(service.createDomainCatalog).not.toHaveBeenCalled();
});

test('initial medical history starts open on a phone and remains collapsible', async () => {
  const previous = window.matchMedia;
  window.matchMedia = () => ({ matches: false });
  try {
    await act(async () => root.render(<InitialHistory />));
    const disclosure = container.querySelector('[data-record-accordion="medical-history"]');
    expect(disclosure.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('[role="tab"]').textContent).toContain('Yourself');
    click(disclosure);
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    click(disclosure);
    expect(disclosure.getAttribute('aria-expanded')).toBe('true');
  } finally {
    window.matchMedia = previous;
  }
});

test('dental procedures can be collapsed without losing selected entries', async () => {
  await act(async () => root.render(<DentalHistoryForm data={{ selectedDentalProcedures: { 1: true }, procedureDates: {}, intraOralAppliances: {} }} onChange={jest.fn()} dentalProcedureCatalog={[{ id: '1', name: 'Synthetic procedure' }]} />));
  const toggle = container.querySelector('[data-record-accordion="procedures"]');
  const checkbox = [...container.querySelectorAll('label')].find(label => label.textContent.includes('Synthetic procedure')).querySelector('input');
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(checkbox.checked).toBe(true);
  click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(checkbox.closest('[inert]')).not.toBeNull();
  click(toggle);
  expect(checkbox.closest('[inert]')).toBeNull();
  expect(checkbox.checked).toBe(true);
});

test('the list summary follows N/A in both medical history tabs', async () => {
  await act(async () => root.render(<LongHistory />));
  for (const tab of ['Yourself', 'Family']) {
    click([...container.querySelectorAll('[role="tab"]')].find(button => button.textContent.trim() === tab));
    const panel = container.querySelector('[role="tabpanel"]');
    expect(panel.textContent.indexOf('Condition 12')).toBeLessThan(panel.textContent.indexOf('N/A — no applicable conditions'));
    expect(panel.textContent.indexOf('N/A — no applicable conditions')).toBeLessThan(panel.textContent.indexOf('Showing the first 12 of 18'));
  }
});

test.each([['initial', ImmunizationInitial], ['update', Update]])('%s immunization search selects existing and adds missing vaccines', async (_, Component) => {
  service.searchDomainCatalog.mockImplementation(async (domain, query) => domain === 'Immunization' && query === 'Vaccine 13' ? [{ id: '13', name: 'Vaccine 13' }] : []);
  service.createDomainCatalog.mockResolvedValue([{ id: '99', name: 'Synthetic vaccine' }]);
  await act(async () => root.render(<Component />));
  const section = [...container.querySelectorAll('button')].find(button => /^(Immunization & Vaccines|Immunization History)$/.test(button.textContent.trim()));
  if (section.getAttribute('aria-expanded') === 'false') click(section);
  const input = container.querySelector('#immunization-search');
  expect(input).toBeTruthy();
  type(input, 'Vaccine 13');
  await act(async () => new Promise(resolve => setTimeout(resolve, 350)));
  click([...container.querySelectorAll('button')].find(button => button.textContent.trim() === 'Vaccine 13'));
  expect([...container.querySelectorAll('label')].find(label => label.textContent.trim() === 'Vaccine 13')?.querySelector('input')?.checked).toBe(true);
  type(input, 'Synthetic vaccine');
  await act(async () => new Promise(resolve => setTimeout(resolve, 350)));
  await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent.includes('as a new vaccine')).click());
  expect(service.createDomainCatalog).toHaveBeenCalledWith('Immunization', 'Synthetic vaccine');
  expect([...container.querySelectorAll('label')].find(label => label.textContent.trim() === 'Synthetic vaccine')?.querySelector('input')?.checked).toBe(true);
});

test.each([['initial/revision', Initial], ['update', Update]])('%s: existing allergen blocks Add, selects and deselects consistently', async (_, Component) => {
  await act(async () => root.render(<Component />));
  const allergyButton = [...container.querySelectorAll('button')].find(button => /^(History of Allergies|Allergies)$/.test(button.textContent.trim()));
  expect(allergyButton).toBeTruthy();
  if (allergyButton.getAttribute('aria-expanded') === 'false') click(allergyButton);
  const input = [...container.querySelectorAll('input[type="text"]')].find(input => input.parentElement.textContent.includes('Other Allergens') || input.parentElement.parentElement.textContent.includes('Other Allergens'));
  expect(input).toBeTruthy();
  type(input, 'Bleach');
  const add = [...container.querySelectorAll('button')].find(button => button.textContent.includes('Already in the list'));
  expect(add).toBeTruthy();
  expect(add.disabled).toBe(true);
  const result = [...container.querySelectorAll('button')].find(button => button.textContent.includes('Bleach') && button.textContent.includes('Chemical'));
  click(result);
  const checkbox = [...container.querySelectorAll('label')].find(label => label.textContent.trim() === 'Bleach')?.querySelector('input');
  expect(checkbox?.checked).toBe(true);
  const groupToggle = container.querySelector('.allergy-option-group > button');
  expect(groupToggle.textContent).toContain('1 selected');
  click(groupToggle);
  expect(groupToggle.getAttribute('aria-expanded')).toBe('true');
  expect(container.querySelector('.allergy-option-group .record-disclosure').hasAttribute('inert')).toBe(false);
  click(checkbox);
  expect(groupToggle.textContent).toContain('0 selected');
  click(groupToggle);
  expect(groupToggle.getAttribute('aria-expanded')).toBe('false');
  expect(container.querySelector('.allergy-option-group .record-disclosure').hasAttribute('inert')).toBe(true);
  type(input, 'Bleach');
  expect([...container.querySelectorAll('button')].find(button => button.textContent.includes('Already in the list')).disabled).toBe(true);
  expect(service.createAllergenCatalogEntry).not.toHaveBeenCalled();
});

test('hospitalization search: existing result beyond the first 12 can be selected into the main list', async () => {
  await act(async () => root.render(<Initial />));
  click([...container.querySelectorAll('input[type="checkbox"]')].find(checkbox => checkbox.parentElement.textContent.trim() === 'Synthetic 0'));
  const input = [...container.querySelectorAll('input[type="text"]')].find(input => input.parentElement.textContent.includes('Other Hospitalizations') || input.parentElement.parentElement.textContent.includes('Other Hospitalizations'));
  expect(input).toBeTruthy();
  type(input, 'Hepatitis');
  const add = [...container.querySelectorAll('button')].find(button => button.textContent.includes('Already in the list'));
  expect(add.disabled).toBe(true);
  const result = [...container.querySelectorAll('button')].find(button => button.textContent.trim() === 'Hepatitis');
  click(result);
  const checkbox = [...container.querySelectorAll('label')].find(label => label.textContent.trim() === 'Hepatitis')?.querySelector('input');
  expect(checkbox?.checked).toBe(true);
  const admissionLabels = [...container.querySelectorAll('label')].filter(label =>
    label.textContent.includes('Admission Date:') && !label.closest('[inert]'));
  expect(admissionLabels).toHaveLength(2);
  for (const label of admissionLabels) {
    expect(label.textContent).toContain('Optional');
    expect(label.control.hasAttribute('aria-required')).toBe(false);
  }
  expect(service.createDomainCatalog).not.toHaveBeenCalled();
});

test.each([false, true])('initial form opens all background sections except immunizations (wide viewport: %s)', async (matches) => {
  const previous = window.matchMedia;
  window.matchMedia = () => ({ matches });
  try {
    await act(async () => root.render(<Initial />));
    const accordions = [...container.querySelectorAll('[data-record-accordion]')];
    expect(accordions).toHaveLength(7);
    for (const button of accordions) {
      expect(button.getAttribute('aria-expanded')).toBe(String(button.dataset.recordAccordion !== 'immunizations'));
    }
    const immunizations = container.querySelector('[data-record-accordion="immunizations"]');
    const hospitalizations = container.querySelector('[data-record-accordion="hospitalizations"]');
    const allergies = container.querySelector('[data-record-accordion="allergies"]');
    click(immunizations);
    click(hospitalizations);
    expect(immunizations.getAttribute('aria-expanded')).toBe('true');
    expect(hospitalizations.getAttribute('aria-expanded')).toBe('false');
    expect(allergies.getAttribute('aria-expanded')).toBe('true');

    const frames = [];
    const scheduler = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => frames.push(callback));
    try {
      revealRecordValidationError({ current: container }, { message: 'Please answer the hospitalization question.' });
      while (frames.length) act(() => frames.shift()());
      expect(hospitalizations.getAttribute('aria-expanded')).toBe('true');
      expect(document.activeElement.name).toBe('hasHospitalization');
      expect(immunizations.getAttribute('aria-expanded')).toBe('true');
    } finally {
      scheduler.mockRestore();
    }
  } finally {
    window.matchMedia = previous;
  }
});

test('update form starts the medical sections collapsed on a phone and keeps the selected section open', async () => {
  const previous = window.matchMedia;
  window.matchMedia = () => ({ matches: false });
  try {
    await act(async () => root.render(<Update />));
    const accordions = [...container.querySelectorAll('[data-record-accordion]')];
    expect(accordions.length).toBeGreaterThan(1);
    expect(accordions.every(button => button.getAttribute('aria-expanded') === 'false')).toBe(true);
    click(accordions[0]);
    await act(async () => root.render(<Update />));
    expect(accordions[0].getAttribute('aria-expanded')).toBe('true');
  } finally {
    window.matchMedia = previous;
  }
});
