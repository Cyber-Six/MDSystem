import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

/**
 * Labelled filter pill with a themed menu.
 *
 * Unlike a native <select> restyled by utils/select-enhancer.js, the menu is the
 * same for mouse, touch and keyboard. It reuses the enhancer's menu styles.
 * It is portalled to <body> so cards with overflow-hidden can't clip it.
 */
export default function FilterDropdown({ label, value, options, onChange, disabled = false, dotClassName, compactBlue = false }) {
  const [menuPosition, setMenuPosition] = useState(null);
  const [active, setActive] = useState(0);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const search = useRef({ text: "", time: 0 });
  const menuId = useId();
  const open = !disabled && menuPosition !== null;
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));

  const openMenu = () => {
    const rect = buttonRef.current.getBoundingClientRect();
    search.current.text = '';
    setActive(selectedIndex);
    const below = window.innerHeight - rect.bottom - 12;
    const above = rect.top - 12;
    const flip = below < 200 && above > below;
    const width = Math.min(window.innerWidth - 16, Math.max(184, rect.width));
    setMenuPosition({
      ...(flip ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      width,
      maxHeight: Math.min(320, flip ? above : below),
    });
  };

  const closeMenu = (restoreFocus = true) => {
    setMenuPosition(null);
    if (restoreFocus) buttonRef.current?.focus({ preventScroll: true });
  };

  const choose = (option) => {
    closeMenu();
    if (option.value !== value) onChange(option.value);
  };

  useEffect(() => {
    if (!open) return undefined;
    const isInside = (target) => menuRef.current?.contains(target) || buttonRef.current?.contains(target);
    const onPointerDown = (event) => { if (!isInside(event.target)) setMenuPosition(null); };
    // The menu is fixed to the viewport, so close it rather than let it drift
    const onScroll = (event) => { if (!menuRef.current?.contains(event.target)) setMenuPosition(null); };
    const onResize = () => setMenuPosition(null);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const item = menuRef.current?.children[active];
    item?.focus({ preventScroll: true });
    item?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  const onMenuKeyDown = (event) => {
    const last = options.length - 1;
    const moves = { ArrowDown: Math.min(last, active + 1), ArrowUp: Math.max(0, active - 1), Home: 0, End: last };
    if (event.key in moves) {
      event.preventDefault();
      setActive(moves[event.key]);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(options[active]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
    } else if (compactBlue && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      const prefix = now - search.current.time < 700 ? search.current.text : '';
      search.current = { text: prefix + event.key.toLowerCase(), time: now };
      const match = options.findIndex(option => option.label.toLowerCase().startsWith(search.current.text));
      if (match >= 0) setActive(match);
    } else if (event.key === 'Tab') {
      closeMenu();
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            openMenu();
          }
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? closeMenu() : openMenu())}
        className={`inline-flex max-w-full ${compactBlue ? 'h-8 w-full rounded-md text-xs hover:border-navigation focus-visible:!border-navigation focus-visible:!ring-navigation' : 'h-7 rounded-md text-xs'} cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 items-center gap-1.5 whitespace-nowrap border border-solid bg-neutral-50 px-2.5 focus-visible:border-primary-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:bg-neutral-700 ${
          open ? (compactBlue ? 'border-navigation ring-1 ring-navigation' : 'border-primary-500 ring-1 ring-primary-500') : 'border-neutral-200 dark:border-neutral-600'
        }`}
      >
        {dotClassName && <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClassName}`} />}
        <span className="shrink-0 font-medium text-secondary-500 dark:text-neutral-400">{label}</span>
        <span className={`truncate text-secondary-800 dark:text-white ${compactBlue ? 'ml-auto' : 'max-w-[14rem]'}`}>{options[selectedIndex]?.label}</span>
        <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-secondary-400 dark:text-neutral-400" />
      </button>

      {open && createPortal(
        <div ref={menuRef} id={menuId} role="listbox" aria-label={label} className={compactBlue ? "app-select-menu staff-workspace text-xs" : "app-select-menu text-xs"} style={menuPosition} onKeyDown={onMenuKeyDown}>
          {options.map((option, index) => (
            <div
              key={option.value}
              role="option"
              tabIndex={-1}
              aria-selected={option.value === value}
              data-active={index === active ? '' : undefined}
              className={`app-select-option focus:outline-none ${compactBlue ? 'min-h-8 aria-selected:!bg-navigation-soft aria-selected:!text-navigation-ink dark:aria-selected:!bg-sky-500/20 dark:aria-selected:!text-sky-200' : ''}`}
              onMouseMove={() => setActive(index)}
              onClick={() => choose(option)}
            >
              <span>{option.label}</span>
              {option.value === value && <Check className={compactBlue ? "!text-navigation dark:!text-sky-300" : undefined} aria-hidden="true" size={14} strokeWidth={2.5} />}
            </div>
          ))}
        </div>,
        document.body
      )}
    </>
  );
}
