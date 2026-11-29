import React, { useId, useRef } from 'react';
import { LockKeyhole, Pencil } from 'lucide-react';

export const hasReviewValue = (value) =>
  value != null && (typeof value !== 'string' || value.trim() !== '');

export const formatReviewDate = (value) => {
  if (!hasReviewValue(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
    : String(value);
};

export default function SectionWrapper({
  title,
  isLocked = false,
  children,
  isEditing = false,
  onToggleEdit,
  hasEdits = false,
  isPending = false,
}) {
  const headingId = useId();
  const sectionRef = useRef(null);
  const beginEditing = () => {
    onToggleEdit();
    if (isEditing) return;
    requestAnimationFrame(() => {
      const section = sectionRef.current;
      const field = section?.querySelector('.record-review-input');
      const scrollContainer = section?.closest('.overflow-y-auto');
      if (!field || !scrollContainer) return;
      const target = title === 'Medical Background' ? field : section;
      const offset = title === 'Medical Background' ? 32 : 16;
      const top = scrollContainer.scrollTop + target.getBoundingClientRect().top - scrollContainer.getBoundingClientRect().top - offset;
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      scrollContainer.scrollTo({ top: Math.max(0, top), behavior: reduceMotion ? 'auto' : 'smooth' });
      field.focus({ preventScroll: true });
    });
  };
  return (
    <section ref={sectionRef} data-review-section={title} aria-labelledby={headingId} className="record-review-card">
      <div className="record-review-card-header">
        <h3 id={headingId}>{title}</h3>
        {isLocked ? (
          <span className="flex items-center gap-1.5 text-xs text-secondary-600 dark:text-neutral-300">
            <LockKeyhole size={14} aria-hidden="true" />
            Restricted
          </span>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-x-2">
            {hasEdits && <span className="text-xs font-medium text-warning-700 dark:text-warning-300">Edits pending approval</span>}
            {isPending && onToggleEdit && (
              <button type="button" onClick={beginEditing} className="record-review-edit" aria-label={`${isEditing ? 'Done editing' : 'Edit'} ${title}`}>
                {!isEditing && <Pencil size={14} aria-hidden="true" />}
                {isEditing ? 'Done' : 'Edit'}
              </button>
            )}
          </div>
        )}
      </div>
      {!isLocked && (
        <div className="record-review-card-body">
          {isEditing && <p className="m-0 rounded-lg border border-primary-300 bg-primary-50 px-3 py-2 text-sm text-secondary-900 dark:border-primary-700 dark:bg-primary-900/20 dark:text-neutral-100">Edit the fields below. Changes are saved when you approve the record.</p>}
          {children}
          {isPending && onToggleEdit && isEditing && (
            <div className="flex justify-end">
              <button type="button" onClick={onToggleEdit} className="record-review-edit" aria-label={`Done editing ${title}`}>Done editing</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export const ReviewGroup = ({ title, children, ...props }) => (
  <div className="record-review-group" {...props}>
    <h4>{title}</h4>
    {children}
  </div>
);

const displayValue = (value) => typeof value === 'boolean' ? (value ? 'Yes' : 'No') : value;

const ReviewRow = ({ label, children }) => (
  <div className="record-review-row">
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

export const DataRow = ({ label, value, isEdited = false, originalValue }) => {
  if (!hasReviewValue(value) && !isEdited) return null;
  return (
    <ReviewRow label={label}>
      {isEdited && hasReviewValue(originalValue) && (
        <span className="mr-2 text-xs line-through text-secondary-500 dark:text-neutral-400">{displayValue(originalValue)}</span>
      )}
      {hasReviewValue(value) ? displayValue(value) : <span className="text-secondary-500 dark:text-neutral-400">Cleared</span>}
      {isEdited && <span className="ml-2 text-xs font-medium text-warning-700 dark:text-warning-300">(edited)</span>}
    </ReviewRow>
  );
};

export const ReviewNote = ({ label, value }) => hasReviewValue(value) && (
  <dl className="record-review-note">
    <dt>{label}</dt>
    <dd>{value}</dd>
  </dl>
);

export const ReviewChip = ({ tone, children, detail, ...props }) => (
  <span className="record-review-chip" data-tone={tone} {...props}>
    {children}
    {detail && <span className="record-review-chip-detail">{detail}</span>}
  </span>
);

export const EditableField = ({
  label,
  value,
  isEditing = false,
  onChange,
  type = 'text',
  placeholder,
  options,
  originalValue,
  maxLength,
}) => {
  const fieldId = useId();
  const isEdited = originalValue !== undefined && value !== originalValue;

  if (!isEditing) {
    const formatted = type === 'date' ? formatReviewDate(value) : value;
    const original = type === 'date' ? formatReviewDate(originalValue) : originalValue;
    return <DataRow label={label} value={formatted} isEdited={isEdited} originalValue={original} />;
  }

  const fieldProps = {
    id: fieldId,
    value: value ?? '',
    onChange: (event) => onChange?.(event.target.value),
    className: 'record-review-input',
  };

  return (
    <ReviewRow label={<label htmlFor={fieldId}>{label}</label>}>
      {isEdited && hasReviewValue(originalValue) && (
        <span className="mb-1 block text-xs line-through text-secondary-500 dark:text-neutral-400">
          Original: {displayValue(originalValue)}
        </span>
      )}
      {type === 'select' && options ? (
        <select {...fieldProps}>
          {!hasReviewValue(value) && <option value="" disabled>Select an option</option>}
          {options.map((option) => (
            <option key={option.value ?? option} value={option.value ?? option}>
              {option.label ?? option}
            </option>
          ))}
        </select>
      ) : type === 'textarea' ? (
        <textarea {...fieldProps} rows={2} placeholder={placeholder} />
      ) : (
        <input {...fieldProps} type={type} maxLength={maxLength} placeholder={placeholder} />
      )}
    </ReviewRow>
  );
};

export const SectionSkeleton = () => (
  <div aria-hidden="true" className="record-review-card motion-safe:animate-pulse">
    <div className="record-review-card-header">
      <div className="h-4 w-1/3 rounded bg-neutral-200 dark:bg-neutral-700" />
    </div>
    <div className="record-review-card-body">
      {[1, 2, 3].map((row) => (
        <div key={row} className="h-3 w-3/4 rounded bg-neutral-100 dark:bg-neutral-700/50" />
      ))}
    </div>
  </div>
);
