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
export default function FilterDropdown({ label, value, options, onChange, dotClassName }) {
  const [menuPosition, setMenuPosition] = useState(null);
  const [active, setActive] = useState(0);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const menuId = useId();
  const open = menuPosition !== null;
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));

  const openMenu = () => {
    const rect = buttonRef.current.getBoundingClientRect();
    setActive(selectedIndex);
    // Right edges line up, since these pills sit at the right of their row
    setMenuPosition({ top: rect.bottom + 4, right: window.innerWidth - rect.right, minWidth: rect.width });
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
    if (open) menuRef.current?.children[active]?.focus({ preventScroll: true });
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
    } else if (event.key === 'Tab') {
      closeMenu();
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? closeMenu() : openMenu())}
        className={`inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-solid bg-neutral-50 px-2.5 text-xs focus-visible:border-primary-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:bg-neutral-700 ${
          open ? 'border-primary-500 ring-1 ring-primary-500' : 'border-neutral-200 dark:border-neutral-600'
        }`}
      >
        {dotClassName && <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClassName}`} />}
        <span className="font-medium text-secondary-500 dark:text-neutral-400">{label}</span>
        <span className="text-secondary-800 dark:text-white">{options[selectedIndex]?.label}</span>
        <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-secondary-400 dark:text-neutral-400" />
      </button>

      {open && createPortal(
        <div ref={menuRef} id={menuId} role="listbox" aria-label={label} className="app-select-menu text-xs" style={menuPosition} onKeyDown={onMenuKeyDown}>
          {options.map((option, index) => (
            <div
              key={option.value}
              role="option"
              tabIndex={-1}
              aria-selected={option.value === value}
              data-active={index === active ? '' : undefined}
              className="app-select-option focus:outline-none"
              onMouseMove={() => setActive(index)}
              onClick={() => choose(option)}
            >
              <span>{option.label}</span>
              {option.value === value && <Check aria-hidden="true" size={14} strokeWidth={2.5} />}
            </div>
          ))}
        </div>,
        document.body
      )}
    </>
  );
}
