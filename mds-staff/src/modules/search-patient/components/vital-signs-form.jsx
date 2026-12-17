import React, { useRef, useState } from 'react';
import { tutorialStep } from '../../../tutorial/tutorial-steps';
import { staffUpdateVitalSigns } from '../../pending-requests/patient-record-service';
import PatientSectionCard from './section-card';

function InputField({ label, value, onChange, placeholder, type = 'text', step, required = false }) {
  return (
    <label className="block">
      <span className="text-[11px] font-medium uppercase tracking-wide text-secondary-500 dark:text-neutral-400">{label}</span>
      <input
        type={type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        step={step}
        aria-required={required || undefined}
        className="mt-1 w-full rounded-md border border-neutral-200 dark:border-neutral-600 bg-white dark:bg-neutral-800 px-2.5 py-2 text-sm text-secondary-800 dark:text-neutral-200 placeholder:text-secondary-300 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-primary-300"
      />
    </label>
  );
}

function VitalGrid({ record }) {
  const bmi = record.height_cm && record.weight_kg
    ? (record.weight_kg / ((record.height_cm / 100) ** 2)).toFixed(1)
    : null;
  const items = [
    { label: 'Height',      value: record.height_cm != null   ? `${record.height_cm} cm` : null },
    { label: 'Weight',      value: record.weight_kg != null   ? `${record.weight_kg} kg` : null },
    { label: 'BMI',         value: bmi },
    { label: 'Blood Press', value: record.blood_pressure || null },
    { label: 'Heart Rate',  value: record.heart_rate != null  ? `${record.heart_rate} bpm` : null },
    { label: 'Temp',        value: record.temperature != null ? `${record.temperature} °C` : null },
  ];
  return (
    <div className="grid grid-cols-3 md:grid-cols-6 divide-x divide-neutral-200 dark:divide-neutral-700 border-t border-neutral-100 dark:border-neutral-700/60">
      {items.map(({ label, value }) => (
        <div key={label} className="px-2 py-2 text-center">
          <p className="text-[10px] text-secondary-400 dark:text-neutral-500 mb-1" style={{ lineHeight: 1.2, margin: 0 }}>{label}</p>
          {value
            ? <p className="text-sm font-semibold text-secondary-800 dark:text-white" style={{ lineHeight: 1.2, margin: 0 }}>{value}</p>
            : <p className="text-xs text-secondary-300 dark:text-neutral-600" style={{ lineHeight: 1.2, margin: 0 }}>—</p>
          }
        </div>
      ))}
    </div>
  );
}

export function VitalSignsReading({ record }) {
  return (
    <div className="space-y-2">
      <VitalGrid record={record} />
      {record.notes && (
        <div className="pt-1">
          <p className="text-[10px] font-semibold text-secondary-400 dark:text-neutral-500 uppercase tracking-wider mb-0.5" style={{ lineHeight: 1.2 }}>Notes</p>
          <p className="text-xs text-secondary-700 dark:text-neutral-300" style={{ lineHeight: 1.3 }}>{record.notes}</p>
        </div>
      )}
    </div>
  );
}

const INITIAL_FORM = {
  height_cm: '',
  weight_kg: '',
  blood_pressure: '',
  heart_rate: '',
  temperature: '',
  notes: '',
};

export default function VitalSignsForm({
  patientId, disabled = false, showSavedReading = false, onVitalsCreated, onSavingChange,
}) {
  const [form, setForm] = useState(INITIAL_FORM);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [savedReading, setSavedReading] = useState(null);
  const savingRef = useRef(false);

  const handleChange = (field) => (event) => {
    const value = event.target.value;
    setForm((previous) => ({ ...previous, [field]: value }));
    setSaveError(null);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (savingRef.current || disabled) return;

    const input = {
      height_cm: form.height_cm === '' ? null : Number(form.height_cm),
      weight_kg: form.weight_kg === '' ? null : Number(form.weight_kg),
      blood_pressure: form.blood_pressure.trim(),
      heart_rate: form.heart_rate === '' ? null : Number(form.heart_rate),
      temperature: form.temperature === '' ? null : Number(form.temperature),
      notes: form.notes.trim() || null,
    };
    if (!input.blood_pressure || !Number.isInteger(input.heart_rate)) {
      setSaveError('Please fill in all required fields (Blood Pressure and Heart Rate).');
      return;
    }

    savingRef.current = true;
    setSaving(true);
    onSavingChange?.(true);
    setSaveError(null);

    try {
      const reading = await staffUpdateVitalSigns(patientId, input);
      if (!reading?.id) throw new Error('The server did not return the saved vital signs.');
      setSavedReading(reading);
      setForm(INITIAL_FORM);
      setShowForm(false);
    } catch (error) {
      setSaveError(error?.response?.data?.errors?.[0]?.message || error?.message || 'Failed to create vital signs.');
      return;
    } finally {
      savingRef.current = false;
      setSaving(false);
      onSavingChange?.(false);
    }
    onVitalsCreated?.();
  };

  return (
    <PatientSectionCard
      title="Vital Signs Form"
      right={
        !showForm ? (
          <button
            type="button"
            onClick={() => { setShowForm(true); setSaveError(null); }}
            disabled={disabled}
            aria-expanded={false}
            className="px-3 py-1.5 text-xs font-medium bg-primary-500 hover:bg-primary-600 text-white rounded-md transition-colors disabled:opacity-50"
          >
            Create
          </button>
        ) : (
          <button
            type="button"
            onClick={() => { setShowForm(false); setSaveError(null); }}
            disabled={saving}
            aria-expanded={true}
            className="px-3 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-md transition-colors disabled:opacity-50"
          >
            Close
          </button>
        )
      }
    >
      {!showForm && !savedReading && (
        <p className="text-xs text-secondary-500 dark:text-neutral-400">
          Click Create to open the vital signs form.
        </p>
      )}

      {!showForm && savedReading && (
        <div className="space-y-2">
          <div role="status" className="px-3 py-2 rounded-md bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 text-sm text-green-700 dark:text-green-400">
            Vital signs recorded successfully.
          </div>
          {showSavedReading && <VitalSignsReading record={savedReading} />}
        </div>
      )}

      {showForm && (
        <form data-tutorial-view="record-vital-signs-form" onSubmit={handleSubmit}>
          <fieldset disabled={saving || disabled} className="min-w-0 space-y-4">
            <div {...tutorialStep("measurements", "Enter measurements", "Check the units and enter the readings you collected. Review the measurements and any notes before saving.")} className="grid grid-cols-2 md:grid-cols-3 gap-3">
              <InputField label="Height (cm)" value={form.height_cm} onChange={handleChange('height_cm')} placeholder="e.g. 170" type="number" step="0.1" />
              <InputField label="Weight (kg)" value={form.weight_kg} onChange={handleChange('weight_kg')} placeholder="e.g. 65" type="number" step="0.1" />
              <InputField label="Blood Pressure *" value={form.blood_pressure} onChange={handleChange('blood_pressure')} placeholder="e.g. 120/80" required />
              <InputField label="Heart Rate (bpm) *" value={form.heart_rate} onChange={handleChange('heart_rate')} placeholder="e.g. 72" type="number" required />
              <InputField label="Temperature (°C)" value={form.temperature} onChange={handleChange('temperature')} placeholder="e.g. 36.5" type="number" step="0.1" />
            </div>

            <label className="block">
              <span className="text-[11px] font-medium uppercase tracking-wide text-secondary-500 dark:text-neutral-400">Notes</span>
              <textarea
                rows={2}
                value={form.notes}
                onChange={handleChange('notes')}
                placeholder="Optional notes..."
                className="mt-1 w-full rounded-md border border-neutral-200 dark:border-neutral-600 bg-white dark:bg-neutral-800 px-2.5 py-2 text-sm text-secondary-800 dark:text-neutral-200 placeholder:text-secondary-300 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-primary-300"
              />
            </label>

            {saveError && (
              <div role="alert" className="px-3 py-2 rounded-md bg-error-50 dark:bg-error-900/20 border border-error-200 dark:border-error-800 text-sm text-error-700 dark:text-error-400">
                {saveError}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-md text-sm font-medium text-white bg-primary-600 hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {saving ? 'Saving…' : 'Save Vital Signs'}
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </PatientSectionCard>
  );
}
