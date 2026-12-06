import React from 'react';

const DEFAULT_VISIBLE_COUNT = 12;

export function OptionListSummary({ count, initialCount = DEFAULT_VISIBLE_COUNT }) {
  if (count <= initialCount) return null;
  return (
    <div className="mt-3 flex items-center gap-3 text-sm">
      <span className="text-secondary-500 dark:text-neutral-400">
        Showing the first {initialCount} of {count}. Use the search below to find another option.
      </span>
    </div>
  );
}

export default function ExpandableOptionList({ items = [], renderItem, className = 'space-y-2', initialCount = DEFAULT_VISIBLE_COUNT, isSelected, showSummary = true }) {
  const orderedItems = isSelected ? [...items].sort((a, b) => Number(isSelected(b)) - Number(isSelected(a))) : items;
  const visibleItems = orderedItems.slice(0, initialCount);

  return (
    <>
      <div className={className}>{visibleItems.map(renderItem)}</div>
      {showSummary && <OptionListSummary count={items.length} initialCount={initialCount} />}
    </>
  );
}
