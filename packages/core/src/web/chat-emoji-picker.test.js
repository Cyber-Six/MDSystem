import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import EmojiPicker from './chat-emoji-picker';

test('inserts multiple emoji at the caret, dismisses on Escape and respects disabled input', () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const select = jest.fn();
  try {
    const inputRef = { current: document.createElement('textarea') };
    inputRef.current.value = 'Good day';
    inputRef.current.setSelectionRange(4, 4);
    act(() => root.render(<EmojiPicker inputRef={inputRef} onChange={select} />));
    const trigger = host.querySelector('button');
    act(() => trigger.click());
    const heart = [...host.querySelectorAll('button')].find(button => button.textContent === '❤️');
    act(() => heart.click());
    expect(select).toHaveBeenCalledWith('Good❤️ day');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    act(() => heart.click());
    expect(select).toHaveBeenLastCalledWith('Good❤️❤️ day');
    expect(inputRef.current.selectionStart).toBe(8);
    act(() => trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(document.activeElement).toBe(trigger);
    expect(host.querySelector('[role="group"]')).toBeNull();
    act(() => root.render(<EmojiPicker disabled inputRef={inputRef} onChange={select} />));
    expect(trigger.disabled).toBe(true);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
