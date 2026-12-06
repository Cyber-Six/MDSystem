import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import VerificationCodeInput from './verification-code-input';

let host, root, boxes;
const digits = () => boxes.map((box) => box.value).join('');

function type(index, raw, inputType = 'insertReplacementText', data = null) {
  const box = boxes[index];
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, raw);
    box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType, data }));
  });
}

function paste(index, text) {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } });
  act(() => boxes[index].dispatchEvent(event));
  expect(event.defaultPrevented).toBe(true);
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  function Form() {
    const [code, setCode] = useState('');
    return <VerificationCodeInput value={code} onChange={setCode} />;
  }
  act(() => root.render(<Form />));
  boxes = [...host.querySelectorAll('input')];
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test('offers autofill on the first digit and distributes a replacement at any position', () => {
  expect(boxes[0].autocomplete).toBe('one-time-code');
  expect(boxes[0].hasAttribute('maxlength')).toBe(false);
  type(0, '001234');
  expect(digits()).toBe('001234');
  type(4, '987650');
  expect(digits()).toBe('987650');
});

test('offers a light appearance for verification screens with a light background', () => {
  act(() => root.render(<VerificationCodeInput value="" onChange={() => {}} light />));
  const input = host.querySelector('input');
  expect(input.className).toContain('bg-neutral-50');
  expect(input.className).not.toContain('dark:bg-neutral-900');
});

test('replaces a partial entry with a pasted code including separators and a leading zero', () => {
  type(0, '2', 'insertText', '2');
  type(1, '4', 'insertText', '4');
  expect(document.activeElement).toBe(boxes[2]);
  paste(2, '012 345');
  expect(digits()).toBe('012345');
  paste(0, 'abc');
  expect(digits()).toBe('012345');
});

test('supports correcting individual digits and backspace in the first empty box', () => {
  paste(0, '123');
  type(1, '27', 'insertText', '7');
  expect(digits()).toBe('173');
  act(() => boxes[3].dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true })));
  expect(digits()).toBe('17');
});


test('submits a pasted or autofilled code and clears it after a failed request', () => {
  const submit = jest.fn((event) => event.preventDefault());
  let finish;
  function Form() {
    const [code, setCode] = useState('');
    const [loading, setLoading] = useState(false);
    finish = () => setLoading(false);
    return <form onSubmit={(event) => { submit(event); setLoading(true); }}>
      <VerificationCodeInput value={code} onChange={setCode} disabled={loading} />
    </form>;
  }
  act(() => root.render(<Form />));
  boxes = [...host.querySelectorAll('input')];
  paste(0, '012345');
  expect(submit).toHaveBeenCalledTimes(1);
  expect(digits()).toBe('012345');
  act(() => finish());
  expect(digits()).toBe('');
  expect(document.activeElement).toBe(boxes[0]);
  type(0, '987654');
  expect(submit).toHaveBeenCalledTimes(2);
  expect(digits()).toBe('987654');
});

test('does not auto-submit a partially pasted or manually typed code', () => {
  const submit = jest.fn((event) => event.preventDefault());
  function Form() {
    const [code, setCode] = useState('');
    return <form onSubmit={submit}><VerificationCodeInput value={code} onChange={setCode} /></form>;
  }
  act(() => root.render(<Form />));
  boxes = [...host.querySelectorAll('input')];
  paste(0, '123');
  type(3, '4', 'insertText', '4');
  type(4, '5', 'insertText', '5');
  type(5, '6', 'insertText', '6');
  expect(digits()).toBe('123456');
  expect(submit).not.toHaveBeenCalled();
});
