// Card around a checklist option. When it is checked, it is tinted and its
// detail fields (dates, dose, relationship…) open inside the same card.
export const optionCardClass = (selected) => `record-option rounded-xl border border-solid px-3 transition-colors ${
  selected
    ? 'border-primary-400 bg-primary-50 dark:border-primary-500/60 dark:bg-primary-500/10'
    : 'border-neutral-200 bg-white hover:border-primary-300 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:border-primary-500/50'
}`;
