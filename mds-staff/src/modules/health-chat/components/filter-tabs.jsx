import React, { useEffect, useRef, useState } from 'react';
import { Check, Search, SlidersHorizontal, X } from 'lucide-react';
import { useHealthChat } from '../context/health-chat-store';

const DEFAULT_FILTER = 'active,archive,pending';

const OPTIONS = [
  { value: 'active,pending', label: 'Open', hint: 'Active and pending' },
  { value: 'active', label: 'Active' },
  { value: 'pending', label: 'Pending' },
  { value: 'archive', label: 'Archive' },
  { value: 'active,archive,pending', label: 'All' },
];

const FilterTabs = () => {
  const { selectedFilters, updateSelectedFilters, searchTerm, setSearchTerm } = useHealthChat();
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);
  const buttonRef = useRef(null);

  const statusKey = [...selectedFilters].sort().join(',');
  const current = OPTIONS.find(option => option.value === statusKey);
  const isFiltered = statusKey !== DEFAULT_FILTER;
  const currentLabel = current?.label || 'Custom';

  // Close on outside click or Escape; focus the first item when opened
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!menuRef.current?.contains(event.target) && !buttonRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    menuRef.current?.querySelector('[aria-checked="true"]')?.focus();
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const choose = (value) => {
    updateSelectedFilters(value.split(','));
    setOpen(false);
    buttonRef.current?.focus();
  };

  const handleMenuKeyDown = (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = [...menuRef.current.querySelectorAll('[role="menuitemradio"]')];
    const index = items.indexOf(document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    items[(index + step + items.length) % items.length]?.focus();
  };

  return (
    <div className="flex-shrink-0 border-b border-neutral-200 dark:border-neutral-700">
      <div className="px-4 pt-4 pb-3 flex items-center gap-2">
        {/* Search */}
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400 dark:text-neutral-500" />
          <input
            type="text"
            aria-label="Search conversations"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search conversations"
            title="Search by name, email, or student/employee ID"
            className="w-full pl-8 pr-7 py-2 text-xs rounded-lg transition-all duration-150
                       bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700
                       text-secondary-800 dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500
                       focus:outline-none focus:border-primary-500 dark:focus:border-primary-400 focus:ring-2 focus:ring-primary-500/20"
          />
          {searchTerm && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchTerm('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded transition-colors text-neutral-400 dark:text-neutral-500 hover:text-neutral-600 dark:hover:text-neutral-300"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Filter button + popover */}
        <div className="relative flex-shrink-0">
          <button
            ref={buttonRef}
            type="button"
            aria-label={`Filter conversations. Showing: ${currentLabel}`}
            aria-haspopup="menu"
            aria-expanded={open}
            title={`Showing: ${currentLabel}`}
            onClick={() => setOpen(value => !value)}
            className={`relative w-9 h-9 flex items-center justify-center rounded-lg border transition-colors duration-150
                        focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500
                        ${isFiltered || open
                          ? 'bg-primary-500/15 border-primary-500 text-primary-600 dark:text-primary-400'
                          : 'bg-neutral-100 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200'
                        }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            {isFiltered && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-primary-500 border-2 border-white dark:border-neutral-900" />
            )}
          </button>

          {open && (
            <div
              ref={menuRef}
              role="menu"
              aria-label="Conversation status"
              onKeyDown={handleMenuKeyDown}
              className="absolute right-0 top-full mt-1.5 z-30 w-44 py-1 rounded-lg shadow-lg border
                         bg-white dark:bg-neutral-800 border-neutral-200 dark:border-neutral-600"
            >
              {OPTIONS.map(option => {
                const selected = option.value === statusKey;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => choose(option.value)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs
                                focus:outline-none focus-visible:bg-neutral-100 dark:focus-visible:bg-neutral-700
                                hover:bg-neutral-100 dark:hover:bg-neutral-700
                                ${selected ? 'font-semibold text-primary-600 dark:text-primary-400' : 'text-neutral-700 dark:text-neutral-200'}`}
                  >
                    <span>
                      {option.label}
                      {option.hint && <span className="ml-1 font-normal text-neutral-400 dark:text-neutral-500">· {option.hint}</span>}
                    </span>
                    {selected && <Check className="w-3.5 h-3.5 flex-shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Only shown when a non-default filter is on */}
      {isFiltered && (
        <div className="px-4 pb-3 -mt-1 flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
          <span>Showing</span>
          <button
            type="button"
            aria-label={`Clear ${currentLabel} filter`}
            onClick={() => updateSelectedFilters(DEFAULT_FILTER.split(','))}
            className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-full font-semibold
                       bg-primary-500/15 text-primary-700 dark:text-primary-400 hover:bg-primary-500/25 transition-colors
                       focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            {currentLabel}
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
};

export default FilterTabs;
