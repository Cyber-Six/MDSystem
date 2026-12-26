import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React from 'react';

const SearchBar = ({ searchTerm, onSearchTermChange, isLoading, resultCount, onKeyDown, inputRef }) => {
  return (
    <div className="bg-white dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700 px-3 py-2">
      <div className="flex flex-col gap-2">
        {/* Input — same look as the Record Requests search field */}
        <div className="flex-1 relative">
          {isLoading ? (
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-primary-500 flex items-center justify-center">
              <span className="animate-spin w-3.5 h-3.5 rounded-full border-2 border-current/20 border-t-current block" />
            </span>
          ) : (
            <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-secondary-400 dark:text-neutral-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          )}
          <input
            {...tutorialStep("search", "Find a patient", "Search by name, school or employee ID, or email. Choose a result to open the patient record.")}
            ref={inputRef}
            type="text"
            value={searchTerm}
            onChange={(e) => onSearchTermChange(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search by name in any order, student or employee ID, or email…"
            name="patient-search-input"
            autoComplete="new-password"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            inputMode="search"
            data-lpignore="true"
            className="w-full pl-8 pr-3 py-1 text-xs border border-neutral-200 dark:border-neutral-600 rounded-md bg-neutral-50 dark:bg-neutral-700 text-secondary-800 dark:text-white placeholder-secondary-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-1 focus:ring-primary-500 focus:border-primary-500"
          />
        </div>
      </div>

      {/* Hint */}
      <div className="mt-1.5 flex items-center gap-2">
        {searchTerm.trim().length > 0 && searchTerm.trim().length < 2 && (
          <p className="text-xs text-secondary-400 dark:text-neutral-500">Type at least 2 characters to search…</p>
        )}
        {resultCount > 0 && !isLoading && (
          <p className="text-xs text-secondary-400 dark:text-neutral-500">
            {resultCount} result{resultCount !== 1 ? 's' : ''} · ↑↓ to navigate · Enter to select
          </p>
        )}
      </div>
    </div>
  );
};

export default SearchBar;
