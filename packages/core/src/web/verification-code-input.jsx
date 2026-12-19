import { useEffect, useRef } from 'react';

const length = 6;

export default function VerificationCodeInput({ value, onChange, disabled, autoFocus, firstInputRef, id, lightSurface = false, light = false }) {
  const inputs = useRef([]);
  const pendingSubmit = useRef(null);
  const submitted = useRef(false);
  const wasDisabled = useRef(false);

  useEffect(() => {
    const form = inputs.current[0]?.form;
    if (!form) return;
    const markSubmitted = () => { submitted.current = true; };
    form.addEventListener('submit', markSubmitted);
    return () => form.removeEventListener('submit', markSubmitted);
  }, []);

  useEffect(() => {
    if (pendingSubmit.current === value && !disabled) {
      pendingSubmit.current = null;
      inputs.current[0]?.form?.requestSubmit();
    }
    if (wasDisabled.current && !disabled && submitted.current) {
      submitted.current = false;
      onChange('');
      inputs.current[0]?.focus();
    }
    wasDisabled.current = disabled;
  }, [value, disabled, onChange]);

  function insert(raw, index) {
    const digits = raw.replace(/\D/g, '').slice(0, length);
    if (!digits) return;
    // A complete code from the clipboard or keyboard suggestion replaces the
    // entire value, even when focus is in the middle of a partially typed code.
    const start = digits.length === length ? 0 : Math.min(index, value.length);
    const next = value.slice(0, start) + digits + value.slice(start + digits.length);
    const code = next.slice(0, length);
    if (digits.length === length) {
      if (code === value) inputs.current[0]?.form?.requestSubmit();
      else pendingSubmit.current = code;
    }
    onChange(code);
    inputs.current[Math.min(start + digits.length, length - 1)]?.focus();
  }

  function remove(index) {
    onChange(value.slice(0, index) + value.slice(index + 1));
    inputs.current[index]?.focus();
  }

  return (
    <div role="group" aria-label="Six-digit verification code" className="flex w-full items-center justify-between gap-1">
      {Array.from({ length }, (_, index) => (
        <input
          key={index}
          ref={(element) => {
            inputs.current[index] = element;
            if (index === 0 && firstInputRef) firstInputRef.current = element;
          }}
          id={index === 0 ? id : undefined}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          aria-label={`Verification code digit ${index + 1} of ${length}`}
          value={value[index] || ''}
          data-next-digit={index === value.length ? '' : undefined}
          onChange={(event) => {
            const entry = event.target.value;
            if (!entry) return remove(index);
            const typed = event.nativeEvent.inputType === 'insertText' && event.nativeEvent.data;
            insert(typed || entry, index);
          }}
          onPaste={(event) => {
            event.preventDefault();
            insert(event.clipboardData.getData('text'), index);
          }}
          onFocus={(event) => event.target.select()}
          onClick={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (event.key === 'Backspace') {
              event.preventDefault();
              remove(Math.max(0, Math.min(index, value.length - 1)));
            } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault();
              inputs.current[index + (event.key === 'ArrowLeft' ? -1 : 1)]?.focus();
            }
          }}
          autoFocus={autoFocus && index === 0}
          disabled={disabled}
          className={`h-12 w-12 min-w-0 px-0 text-center text-lg font-mono font-semibold bg-neutral-50 text-secondary-900 border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:opacity-50 ${lightSurface || light ? '' : 'dark:bg-neutral-900 dark:text-white dark:border-neutral-600'}`}
        />
      ))}
    </div>
  );
}
