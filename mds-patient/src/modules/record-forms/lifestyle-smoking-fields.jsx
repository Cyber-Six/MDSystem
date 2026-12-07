import { useState } from 'react';
import { smokingFields, smokingValueError } from './record-detail-validation';

export default function LifestyleSmokingFields({ Input, data, onChange, showErrors }) {
  const [touched, setTouched] = useState({});
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {smokingFields.map(rule => (
        <Input
          key={rule.field}
          label={`${rule.label} (${rule.min}–${rule.max})`}
          data-record-field={rule.field}
          type="text"
          inputMode="numeric"
          value={data[rule.field] ?? ''}
          error={showErrors || touched[rule.field] ? smokingValueError(data[rule.field], rule) : undefined}
          onBlur={() => setTouched(previous => ({ ...previous, [rule.field]: true }))}
          onChange={event => onChange(rule.field, event.target.value)}
        />
      ))}
    </div>
  );
}
