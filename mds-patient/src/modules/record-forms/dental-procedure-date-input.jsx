import { useId } from 'react';
import { getProcedureDatePayload } from './dental-procedure-date';

export default function DentalProcedureDateInput({ name, value, onChange, showError }) {
  const id = useId();
  const hasInvalidDate = !getProcedureDatePayload(value);
  const invalid = showError && hasInvalidDate;
  return (
    <div className="mt-3 flex min-w-0 flex-wrap gap-3" data-record-field="dentalProcedureDate" data-invalid={hasInvalidDate}>
      <label className="form-label min-w-0 flex-1">
        Month and year <span className="text-secondary-500 dark:text-neutral-400">Optional</span>
        <input type="month" aria-label={`${name} month and year`}
          aria-invalid={invalid || undefined} aria-describedby={invalid ? id : undefined}
          placeholder="YYYY-MM" className="form-input mt-1 w-full min-w-0"
          value={value?.month || ''} onChange={event => onChange({ ...value, month: event.target.value })} />
      </label>
      <label className="form-label w-24">
        Day <span className="text-secondary-500 dark:text-neutral-400">Optional</span>
        <input type="text" inputMode="numeric" maxLength={2} aria-label={`${name} day`}
          aria-describedby={invalid ? id : undefined}
          className="form-input mt-1 w-full min-w-0" value={value?.day || ''}
          onChange={event => onChange({ ...value, day: event.target.value.replace(/\D/g, '') })} />
      </label>
      {invalid && <p id={id} role="alert" className="w-full text-sm text-error-600">Enter a valid month and year, and a valid day if known.</p>}
    </div>
  );
}
