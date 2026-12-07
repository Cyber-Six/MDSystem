import { useId } from 'react';
import { applianceArches, applianceArchError } from './record-detail-validation';

export default function ApplianceArchOptions({ appliance, arch, onChange, showError }) {
  const id = useId();
  if (appliance.archable === false) return null;
  const invalid = !applianceArches.includes(arch);
  return (
    <fieldset className="dental-option-details min-w-0" data-record-field="applianceArch" data-invalid={invalid || undefined}
      aria-describedby={showError && invalid ? id : undefined}>
      <legend className="text-xs font-semibold">
        {appliance.name} location <span className="text-error-600" aria-hidden="true">*</span>
      </legend>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {applianceArches.map(location => (
          <label key={location} className="flex items-center gap-1 text-sm">
            <input type="radio" name={id} value={location} checked={arch === location}
              aria-required="true" aria-invalid={showError && invalid || undefined}
              onChange={() => onChange(location)} className="form-checkbox" />
            {location}
          </label>
        ))}
      </div>
      {showError && invalid && <p id={id} className="mt-1 text-xs text-error-600 dark:text-error-300">{applianceArchError}</p>}
    </fieldset>
  );
}
