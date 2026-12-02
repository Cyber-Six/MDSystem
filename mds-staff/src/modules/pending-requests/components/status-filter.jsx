import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ListFilter } from 'lucide-react';
import {
  DEFAULT_REQUEST_STATUSES, sameStatuses, STATUS_GROUPS, STATUS_OPTIONS, STATUS_PRESETS,
} from './request-list-utils';
import './requests.css';

const ALL_STATUSES = STATUS_OPTIONS.map(({ value }) => value);
const labelOf = (status) => STATUS_OPTIONS.find((option) => option.value === status)?.label || status;

// Compact, fixed-size trigger text so the toolbar never changes width with the selection.
function getTriggerText(value) {
  if (value.length === ALL_STATUSES.length) return 'All statuses';
  if (!value.length) return 'No statuses';
  const preset = STATUS_PRESETS.find((item) => sameStatuses(item.statuses, value));
  if (preset) return preset.label;
  const ordered = STATUS_GROUPS.flatMap((group) => group.statuses).filter((status) => value.includes(status));
  const first = labelOf(ordered[0] ?? value[0]);
  return value.length === 1 ? first : `${first} +${value.length - 1}`;
}

export default function StatusFilter({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const pickerRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event) => {
      if (!pickerRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const triggerText = useMemo(() => getTriggerText(value), [value]);
  const fullList = useMemo(() => value.map(labelOf).join(', '), [value]);
  const allSelected = value.length === ALL_STATUSES.length;

  const toggle = (status) => {
    if (value.includes(status)) {
      if (value.length > 1) onChange(value.filter((item) => item !== status));
    } else onChange([...value, status]);
  };

  return <div className="request-status-picker" ref={pickerRef}>
    <span className="request-picker-label">Status</span>
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary aria-label={`Statuses: ${fullList}`} title={fullList}>
        <ListFilter size={16} aria-hidden="true" />
        <span>{triggerText}</span>
        <span className="request-status-count">{value.length}</span>
        <ChevronDown size={15} className="request-picker-chevron" aria-hidden="true" />
      </summary>
      {open && <div className="request-status-menu" aria-label="Filter by status">
        <div className="request-status-menu-heading">
          <span>Show requests with</span>
          {allSelected
            ? <button type="button" onClick={() => onChange(DEFAULT_REQUEST_STATUSES)}>Reset</button>
            : <button type="button" onClick={() => onChange(ALL_STATUSES)}>Select all</button>}
        </div>
        <div className="request-status-presets" role="group" aria-label="Quick filters">
          {STATUS_PRESETS.map((preset) => {
            const active = sameStatuses(preset.statuses, value);
            return <button key={preset.key} type="button" aria-pressed={active}
              className="request-status-preset" onClick={() => onChange(preset.statuses)}>{preset.label}</button>;
          })}
        </div>
        {STATUS_GROUPS.map((group) => <div key={group.label} className="request-status-group" role="group" aria-label={group.label}>
          <p className="request-status-group-label">{group.label}</p>
          {group.statuses.map((status) => {
            const checked = value.includes(status);
            return <label key={status} className="request-status-option">
              <input type="checkbox" checked={checked} onChange={() => toggle(status)} />
              <span className="request-checkbox" aria-hidden="true">{checked && <Check size={13} />}</span>
              <span>{labelOf(status)}</span>
            </label>;
          })}
        </div>)}
        <p className="request-status-hint">Choose one or more statuses.</p>
      </div>}
    </details>
  </div>;
}
