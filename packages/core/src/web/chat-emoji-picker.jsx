import React, { useEffect, useRef, useState } from 'react';
import { Smile } from 'lucide-react';

import { emojiGroups } from '../utils/chat-emoji';

export default function EmojiPicker({ disabled, inputRef, onChange }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);

  function insert(symbol) {
    const field = inputRef.current;
    if (!field || disabled) return;
    field.setRangeText(symbol, field.selectionStart, field.selectionEnd, 'end');
    onChange(field.value);
  }

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    const dismiss = event => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  return (
    <div ref={root} className="shrink-0"
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          setOpen(false);
          trigger.current.focus();
        }
      }}>
      <button ref={trigger} type="button" aria-label="Insert emoji" title="Insert emoji"
        aria-expanded={open} disabled={disabled} onClick={() => setOpen(value => !value)}
        className="rounded-full p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-primary-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-primary-400">
        <Smile size={20} />
      </button>
      {open && (
        <div role="group" aria-label="Emoji" className="absolute bottom-full left-3 z-30 max-h-[min(18rem,45dvh)] w-72 max-w-[calc(100%-1.5rem)] overflow-y-auto overscroll-contain rounded-xl border border-neutral-200 bg-white p-3 shadow-xl dark:border-neutral-700 dark:bg-neutral-900">
          {emojiGroups.map(([name, symbols]) => (
            <div key={name} className="mb-2 last:mb-0">
              <div className="mb-1 text-xs font-medium text-neutral-600 dark:text-neutral-300">{name}</div>
              <div className="grid grid-cols-6">
                {symbols.split(' ').map(symbol => (
                  <button key={symbol} type="button" onClick={() => insert(symbol)}
                    className="h-9 rounded-lg text-xl hover:bg-primary-500/15 focus-visible:ring-2 focus-visible:ring-primary-500">
                    {symbol}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
