import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { installSelectEnhancer } from '@mdsystem/core/web/select-enhancer';

let container;
let root;
let uninstall;
let previousActEnvironment;

beforeEach(() => {
  previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  uninstall = installSelectEnhancer(document);
});

afterEach(async () => {
  uninstall();
  await act(async () => root.unmount());
  container.remove();
  globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
});

const render = (element) => act(async () => root.render(element));
const menu = () => document.querySelector('.app-select-menu');
const items = () => Array.from(document.querySelectorAll('.app-select-option'));
const itemTexts = () => items().map((item) => item.textContent);
const mouseDown = (element) => act(async () => {
  element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
});
const click = (element) => act(async () => {
  element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
});
const key = (element, name, init = {}) => act(async () => {
  element.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));
});

function Controlled({ onChange }) {
  const [value, setValue] = useState('All');
  return <label>Scope
    <select aria-label="Scope" value={value} onChange={(event) => { onChange(event.target.value); setValue(event.target.value); }}>
      <option value="All">All scopes</option>
      <option value="Medical">Medical</option>
      <option value="Dental">Dental</option>
      <option value="Both">Both</option>
    </select>
  </label>;
}

test('replaces the OS popup with the themed menu and keeps the native select', async () => {
  await render(<Controlled onChange={() => {}} />);
  const select = container.querySelector('select');
  const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
  await act(async () => select.dispatchEvent(event));
  expect(event.defaultPrevented).toBe(true);
  expect(menu()).not.toBeNull();
  expect(menu().getAttribute('role')).toBe('listbox');
  expect(menu().hasAttribute('aria-label')).toBe(false); // keeps getByLabel('Scope') unambiguous
  expect(select.getAttribute('aria-controls')).toBe(menu().id);
  expect(itemTexts()).toEqual(['All scopes', 'Medical', 'Dental', 'Both']);
  expect(items()[0].getAttribute('aria-selected')).toBe('true');
  expect(select.getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(select);
  expect(container.querySelectorAll('select')).toHaveLength(1);
});

test('picking an item fires React onChange with the same value a native pick would', async () => {
  const onChange = jest.fn();
  await render(<Controlled onChange={onChange} />);
  const select = container.querySelector('select');
  await mouseDown(select);
  await click(items()[2]);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith('Dental');
  expect(select.value).toBe('Dental');
  expect(menu()).toBeNull();
  expect(select.hasAttribute('aria-expanded')).toBe(false);
  expect(document.activeElement).toBe(select);

  await mouseDown(select);
  expect(items()[2].getAttribute('aria-selected')).toBe('true');
  await click(items()[2]);
  expect(onChange).toHaveBeenCalledTimes(1); // re-picking the current value does not fire change
});

test('a controlled select whose parent rejects the change keeps its controlled value', async () => {
  const onChange = jest.fn();
  await render(<select aria-label="Fixed" value="a" onChange={onChange}>
    <option value="a">A</option><option value="b">B</option>
  </select>);
  const select = container.querySelector('select');
  await mouseDown(select);
  await click(items()[1]);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(select.value).toBe('a');
});

test('uncontrolled selects in forms still submit the picked value', async () => {
  await render(<form><select name="category" defaultValue="">
    <option value="" disabled hidden>Choose a category</option>
    <option value="tablet">Tablet</option>
    <option value="syrup">Syrup</option>
  </select></form>);
  const select = container.querySelector('select');
  const form = container.querySelector('form');
  await mouseDown(select);
  expect(itemTexts()).toEqual(['Tablet', 'Syrup']); // hidden placeholder is not offered
  await click(items()[1]);
  expect(new FormData(form).get('category')).toBe('syrup');
});

test('optgroups are shown as headers and disabled options cannot be picked', async () => {
  const onChange = jest.fn();
  await render(<select aria-label="Item" defaultValue="p" onChange={(event) => onChange(event.target.value)}>
    <optgroup label="Medicine"><option value="p">Paracetamol</option><option value="x" disabled>Out of stock</option></optgroup>
    <optgroup label="Supplies"><option value="g">Gauze</option></optgroup>
  </select>);
  const select = container.querySelector('select');
  await mouseDown(select);
  expect(Array.from(document.querySelectorAll('.app-select-group')).map((el) => el.textContent)).toEqual(['Medicine', 'Supplies']);
  expect(items()[1].getAttribute('aria-disabled')).toBe('true');
  await click(items()[1]);
  expect(onChange).not.toHaveBeenCalled();
  expect(menu()).not.toBeNull();
  await key(select, 'ArrowDown'); // skips the disabled option
  await key(select, 'Enter');
  expect(onChange).toHaveBeenCalledWith('g');
});

test('keyboard: Space opens, arrows/Home/End/type-ahead move, Enter picks, Esc closes without bubbling', async () => {
  const onChange = jest.fn();
  const onModalKey = jest.fn();
  await render(<div onKeyDown={(event) => onModalKey(event.key)}><Controlled onChange={onChange} /></div>);
  const select = container.querySelector('select');
  select.focus();

  await key(select, ' ');
  expect(menu()).not.toBeNull();
  await key(select, 'End');
  expect(items()[3].hasAttribute('data-active')).toBe(true);
  await key(select, 'Home');
  expect(items()[0].hasAttribute('data-active')).toBe(true);
  await key(select, 'd');
  expect(items()[2].hasAttribute('data-active')).toBe(true);
  await key(select, 'ArrowUp');
  expect(items()[1].hasAttribute('data-active')).toBe(true);
  await key(select, 'Escape');
  expect(menu()).toBeNull();
  expect(onModalKey).not.toHaveBeenCalledWith('Escape'); // Esc closed the menu, not the parent modal
  expect(onChange).not.toHaveBeenCalled();

  await key(select, 'ArrowDown', { altKey: true });
  await key(select, 'ArrowDown');
  await key(select, 'Enter');
  expect(onChange).toHaveBeenCalledWith('Medical');
});

test('closes on outside click and when the select loses focus; menu clicks do not reach outside handlers', async () => {
  const outside = jest.fn();
  document.addEventListener('mousedown', outside);
  await render(<><Controlled onChange={() => {}} /><button type="button">Elsewhere</button></>);
  const select = container.querySelector('select');
  await mouseDown(select);
  outside.mockClear();
  await mouseDown(items()[1]);
  expect(outside).not.toHaveBeenCalled();
  expect(menu()).not.toBeNull();
  await mouseDown(container.querySelector('button'));
  expect(menu()).toBeNull();

  await mouseDown(select);
  await act(async () => select.blur());
  expect(menu()).toBeNull();
  document.removeEventListener('mousedown', outside);
});

test('clicking the open select again closes the menu', async () => {
  await render(<Controlled onChange={() => {}} />);
  const select = container.querySelector('select');
  await mouseDown(select);
  await mouseDown(select);
  expect(menu()).toBeNull();
});

test('keeps the listbox within its modal and focuses the original field on Escape', async () => {
  await render(<div role="dialog" aria-label="Record" data-select-menu-host="">
    <section><Controlled onChange={() => {}} /></section>
  </div>);
  const select = container.querySelector('select');
  await mouseDown(select);
  expect(menu().parentElement).toBe(container.querySelector('[role="dialog"]'));
  await key(select, 'Escape');
  expect(menu()).toBeNull();
  expect(document.activeElement).toBe(select);
});

test('closes when the available choices change and reopens with the current selection', async () => {
  const renderChoices = (choices, value) => render(
    <select value={value} onChange={() => {}}>
      {choices.map(choice => <option key={choice}>{choice}</option>)}
    </select>
  );
  await renderChoices(['A', 'B'], 'A');
  const select = container.querySelector('select');
  await mouseDown(select);
  await renderChoices(['A', 'C'], 'C');
  expect(menu()).toBeNull();
  await mouseDown(select);
  expect(itemTexts()).toEqual(['A', 'C']);
  expect(items()[1].getAttribute('aria-selected')).toBe('true');
});

test('leaves multiple, sized, disabled and opted-out selects fully native', async () => {
  await render(<>
    <select multiple aria-label="multi"><option>a</option></select>
    <select size={3} aria-label="sized"><option>a</option></select>
    <select disabled aria-label="disabled"><option>a</option></select>
    <fieldset disabled><select aria-label="disabled by fieldset"><option>a</option></select></fieldset>
    <dialog open><select aria-label="native dialog"><option>a</option></select></dialog>
    <select data-native-select aria-label="opt-out"><option>a</option></select>
  </>);
  for (const select of container.querySelectorAll('select')) {
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    await act(async () => select.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(false);
    expect(menu()).toBeNull();
  }
});

test('touch input keeps the native mobile picker', async () => {
  await render(<Controlled onChange={() => {}} />);
  const select = container.querySelector('select');
  const pointer = new Event('pointerdown', { bubbles: true });
  pointer.pointerType = 'touch';
  await act(async () => select.dispatchEvent(pointer));
  const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
  await act(async () => select.dispatchEvent(event));
  expect(event.defaultPrevented).toBe(false);
  expect(menu()).toBeNull();
});

test.each(['touch', 'pen'])('enhances %s only on a completed activation when enabled', async (pointerType) => {
  uninstall();
  uninstall = installSelectEnhancer(document, { enhanceTouch: true });
  const onChange = jest.fn();
  await render(<Controlled onChange={onChange} />);
  const select = container.querySelector('select');
  const pointerDown = async () => {
    const pointer = new Event('pointerdown', { bubbles: true, cancelable: true });
    pointer.pointerType = pointerType;
    await act(async () => select.dispatchEvent(pointer));
    expect(pointer.defaultPrevented).toBe(false);
  };
  const tap = async () => {
    await pointerDown();
    const mouse = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    await act(async () => select.dispatchEvent(mouse));
    expect(mouse.defaultPrevented).toBe(true);
    const activation = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    await act(async () => select.dispatchEvent(activation));
    expect(activation.defaultPrevented).toBe(true);
  };

  await pointerDown();
  expect(menu()).toBeNull();
  await tap();
  expect(menu().hasAttribute('data-direct-input')).toBe(true);
  await tap();
  expect(menu()).toBeNull();
  await tap();
  await click(items()[2]);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(select.value).toBe('Dental');
});

test('direct value changes (tests, Playwright selectOption) still work untouched', async () => {
  const onChange = jest.fn();
  await render(<Controlled onChange={onChange} />);
  const select = container.querySelector('select');
  await act(async () => {
    select.value = 'Both';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(onChange).toHaveBeenCalledWith('Both');
  expect(menu()).toBeNull();
});

test('uninstall restores fully native behaviour', async () => {
  uninstall();
  await render(<Controlled onChange={() => {}} />);
  const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
  await act(async () => container.querySelector('select').dispatchEvent(event));
  expect(event.defaultPrevented).toBe(false);
  uninstall = installSelectEnhancer(document);
});
