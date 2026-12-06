import React from 'react';
import CatalogActivityOverlay from './catalog-activity-overlay';

export default function ImmunizationSearch({ search, onSelect }) {
  const choose = item => {
    const selected = search.selectItem(item);
    if (selected) onSelect(selected);
  };
  return (
    <div className="mt-4">
      <label htmlFor="immunization-search" className="block text-sm font-medium text-secondary-700 dark:text-neutral-300 mb-1">Other vaccines (search or add):</label>
      <div ref={search.wrapperRef} className="relative">
        <CatalogActivityOverlay action={search.creating ? 'adding' : search.searching ? 'searching' : null} />
        <input id="immunization-search" type="text" autoComplete="off" value={search.input}
          onFocus={() => search.setFocused(true)} onChange={event => search.handleInputChange(event.target.value)}
          placeholder="Type at least 3 characters to search..."
          className="w-full px-3 py-2 border border-neutral-300 dark:border-neutral-600 rounded-lg text-sm bg-white dark:bg-neutral-800 text-secondary-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary-400" />
        {search.focused && search.input.trim().length >= 3 && (
          <div className="mt-1 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 shadow-sm max-h-60 overflow-y-auto">
            {search.suggestions.slice(0, 5).map(item => (
              <button key={item.id} type="button" onClick={() => choose(item)}
                className="w-full text-left px-4 py-2 text-sm text-secondary-800 dark:text-neutral-200 hover:bg-primary-50 dark:hover:bg-primary-500/10">
                {item.name}
              </button>
            ))}
            <button type="button" disabled={search.creating || search.searching || search.hasExactMatch}
              onClick={async () => { const item = await search.createItem(search.input.trim()); if (item) onSelect(item); }}
              className="w-full text-left px-4 py-2 text-sm text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-500/10 disabled:opacity-50">
              {search.creating ? 'Adding...' : search.searching ? 'Checking for existing options...' : search.hasExactMatch ? 'Already in the list. Select the matching option.' : `+ Add "${search.input.trim()}" as a new vaccine`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
