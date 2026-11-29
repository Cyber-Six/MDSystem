import React from 'react';
import { Search, X } from 'lucide-react';
import { useHealthChat } from '../context/health-chat-context';

const FilterTabs = () => {
  const { selectedFilters, updateSelectedFilters, searchTerm, setSearchTerm } = useHealthChat();

  const statusKey = [...selectedFilters].sort().join(',');
  const options = [
    { value: 'active,pending', label: 'Active and pending' },
    { value: 'active,archive,pending', label: 'All conversations' },
    { value: 'active', label: 'Active' },
    { value: 'pending', label: 'Pending' },
    { value: 'archive', label: 'Archive' },
  ];

  return (
    <div className="flex-shrink-0 border-b border-neutral-200 dark:border-neutral-700">
      {/* Search */}
      <div className="px-4 pt-4 pb-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400 dark:text-neutral-500" />
          <input
            type="text"
            aria-label="Search conversations"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by name, email, or student/employee ID…"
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
      </div>

      <div className="px-4 pb-4 min-w-0">
        <label htmlFor="conversation-status" className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-2">Conversation status</label>
        <select
          id="conversation-status"
          value={statusKey}
          onChange={(event) => updateSelectedFilters(event.target.value.split(','))}
          className="w-full min-h-10 rounded-lg border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-800 px-3 text-sm text-neutral-800 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
        >
          {!options.some(option => option.value === statusKey) && <option value={statusKey}>Custom selection</option>}
          {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>
    </div>
  );
};

export default FilterTabs;
