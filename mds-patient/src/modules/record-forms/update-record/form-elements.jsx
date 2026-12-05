import FieldRequirement from '../field-requirement';
import React from 'react';
import RecordDisclosure from '../record-disclosure';

export const Input = ({ id, label, required, error, reserveErrorSpace = false, className = '', ...props }) => {
  const generatedId = React.useId();
  const controlId = id ?? generatedId;
  return (
    <div className="mb-2">
      {label && (
        <label htmlFor={controlId} className="block text-xs font-medium text-secondary-700 dark:text-neutral-300 mb-1">
          {label}
          <FieldRequirement required={required} />
        </label>
      )}
      <input
        className={`w-full px-3 py-2 text-sm text-secondary-800 bg-white border border-neutral-300 rounded-lg
                   transition-all duration-200
                   hover:border-primary-400
                   focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent
                   placeholder:text-neutral-400
                   dark:bg-neutral-800 dark:border-neutral-600 dark:text-white dark:placeholder:text-neutral-500
                   dark:hover:border-primary-500 dark:focus:border-primary-500
                   ${error ? 'border-error-500 focus:ring-error-500/20 focus:border-error-500' : ''}
                   ${className}`}
        id={controlId}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? controlId + '-error' : undefined}
        {...props}
      />
      {(error || reserveErrorSpace) && (
        <p id={controlId + '-error'} className={`m-0 mt-0.5 min-h-4 text-xs text-error-600 ${error ? '' : 'invisible'}`}>{error || ' '}</p>
      )}
    </div>
  );
};

export const Select = ({ id, label, required, error, options, className = '', ...props }) => {
  const generatedId = React.useId();
  const controlId = id ?? generatedId;
  return (
    <div className="mb-2">
      {label && (
        <label htmlFor={controlId} className="block text-xs font-medium text-secondary-700 dark:text-neutral-300 mb-1">
          {label}
          <FieldRequirement required={required} />
        </label>
      )}
      <select
        className={`w-full px-3 py-2 text-sm text-secondary-800 bg-white border border-neutral-300 rounded-lg
                   transition-all duration-200
                   hover:border-primary-400
                   focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent
                   dark:bg-neutral-800 dark:border-neutral-600 dark:text-white
                   dark:hover:border-primary-500 dark:focus:border-primary-500
                   ${error ? 'border-error-500 focus:ring-error-500/20 focus:border-error-500' : ''}
                   ${className}`}
        id={controlId}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? controlId + '-error' : undefined}
        {...props}
      >
        <option value="">Select...</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error && <p id={controlId + '-error'} className="m-0 mt-0.5 text-xs text-error-600">{error}</p>}
    </div>
  );
};

export const Checkbox = ({ label, checked, onChange, ...props }) => (
  <label className="flex items-center cursor-pointer group mb-2">
    <div className="relative">
      <input 
        type="checkbox" 
        className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0"
        checked={checked}
        onChange={onChange}
        {...props} 
      />
      <div className="w-5 h-5 border-2 border-solid border-neutral-300 bg-white dark:border-neutral-500 dark:bg-neutral-800 rounded-md
                     peer-checked:bg-primary-500 dark:peer-checked:bg-primary-500 dark:peer-checked:border-primary-500 peer-checked:border-primary-500
                     transition-all duration-200
                     group-hover:border-primary-400 peer-focus-visible:ring-2 peer-focus-visible:ring-primary-500">
      </div>
      <svg 
        className="absolute top-0.5 left-0.5 w-4 h-4 text-white opacity-0 peer-checked:opacity-100 transition-opacity"
        fill="none" 
        stroke="currentColor" 
        viewBox="0 0 24 24"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
      </svg>
    </div>
    {label && (
      <span className="ml-2.5 text-sm text-secondary-800 dark:text-neutral-200 group-hover:text-secondary-900 dark:group-hover:text-white">
        {label}
      </span>
    )}
  </label>
);

export const Textarea = ({ id, label, required, error, className = '', ...props }) => {
  const generatedId = React.useId();
  const controlId = id ?? generatedId;
  return (
    <div className="mb-4">
      {label && (
        <label htmlFor={controlId} className="block text-sm font-medium text-secondary-700 dark:text-neutral-300 mb-1.5">
          {label}
          <FieldRequirement required={required} />
        </label>
      )}
      <textarea
        id={controlId}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? controlId + '-error' : undefined}
        className={`w-full px-4 py-2.5 text-secondary-800 bg-white border border-neutral-300 rounded-lg
                 min-h-[100px] resize-y
                 transition-all duration-200
                 hover:border-primary-400
                 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent
                 placeholder:text-neutral-400
                 dark:bg-neutral-800 dark:border-neutral-600 dark:text-white dark:placeholder:text-neutral-500
                 dark:hover:border-primary-500 dark:focus:border-primary-500
                 ${error ? 'border-error-500 focus:ring-error-500/20 focus:border-error-500' : ''}
                 ${className}`}
        {...props}
      />
      {error && <p id={controlId + '-error'} className="m-0 mt-1.5 text-sm text-error-600">{error}</p>}
    </div>
  );
};

export const Button = ({ variant = 'primary', children, className = '', ...props }) => {
  const variants = {
    primary: `bg-primary-500 hover:bg-primary-600 text-white font-semibold 
              transition-all duration-200`,
    secondary: `bg-neutral-100 hover:bg-neutral-200 text-secondary-700 font-medium
               border border-neutral-300 hover:border-neutral-400
               dark:bg-neutral-700 dark:text-neutral-200 dark:border-neutral-600 dark:hover:bg-neutral-600
               transition-all duration-200`,
    outline: `bg-transparent border-2 border-primary-500 text-primary-600 font-semibold
             hover:bg-primary-50 hover:border-primary-600
             dark:hover:bg-primary-500/10
             transition-all duration-200`,
  };

  return (
    <button 
      className={`px-6 py-2.5 rounded-lg ${variants[variant]} ${className}`} 
      {...props}
    >
      {children}
    </button>
  );
};

// Accordion Section Component for collapsible sections
export const AccordionSection = ({
  id,
  title,
  icon,
  isOpen,
  onToggle,
  children
}) => (
  <div className={`overflow-hidden rounded-xl border border-solid transition-colors duration-200
                  ${isOpen
                    ? 'border-primary-400 dark:border-primary-500/70'
                    : 'border-neutral-200 hover:border-primary-300 dark:border-neutral-700 dark:hover:border-primary-500/50'}`}>
    <button
      type="button"
      aria-expanded={isOpen}
      data-record-accordion={id}
      onClick={() => onToggle(id)}
      className={`flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors duration-200
                 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500
                 ${isOpen
                   ? 'bg-primary-50 dark:bg-primary-500/10'
                   : 'bg-white hover:bg-neutral-50 dark:bg-neutral-900 dark:hover:bg-neutral-800'}`}
    >
      {/* Icons take the chip colour so every section looks the same */}
      <span aria-hidden="true" className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-colors [&>svg]:h-4 [&>svg]:w-4 [&>svg]:text-current
                  ${isOpen ? 'bg-primary-500 text-white' : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-300'}`}>
        {icon}
      </span>
      <span className="min-w-0 flex-1 text-sm font-semibold text-neutral-800 dark:text-neutral-100 sm:text-base">{title}</span>
      <svg
        aria-hidden="true"
        className={`h-5 w-5 shrink-0 transition-transform duration-300 ${isOpen ? 'rotate-180 text-primary-700 dark:text-primary-400' : 'text-neutral-400'}`}
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
      </svg>
    </button>
    <RecordDisclosure open={isOpen}>
      <div className="border-t border-solid border-neutral-100 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900 sm:p-5">
        {children}
      </div>
    </RecordDisclosure>
  </div>
);

// Title of a step section: solid icon tile + bold title (same look as the choice page)
const headerTones = {
  primary: 'bg-primary-500 text-white',
  red: 'bg-red-500 text-white',
  blue: 'bg-blue-600 text-white',
  green: 'bg-green-600 text-white',
};

export const StepSectionHeader = ({ icon, title, tone = 'primary' }) => (
  <div className="mb-4 flex items-center gap-3">
    <span aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl shadow-sm [&>svg]:h-5 [&>svg]:w-5 ${headerTones[tone]}`}>{icon}</span>
    <h3 className="m-0 text-lg font-semibold leading-tight text-neutral-800 dark:text-neutral-100 sm:text-xl">{title}</h3>
  </div>
);

// Tab Component
export const TabGroup = ({ tabs, activeTab, onTabChange }) => (
  <div role="tablist" aria-label="Medical history category" className="relative flex border-b border-neutral-200 dark:border-neutral-700 mb-6">
    <span aria-hidden="true" className="absolute bottom-0 h-0.5 rounded-full bg-primary-500 transition-transform duration-200 motion-reduce:transition-none" style={{ width: 104, transform: `translateX(${Math.max(0, tabs.findIndex(tab => tab.id === activeTab)) * 104}px)` }} />
    {tabs.map((tab) => (
      <button
        key={tab.id}
        type="button"
        role="tab"
        aria-selected={activeTab === tab.id}
        style={{ width: 104 }}
        onClick={() => onTabChange(tab.id)}
        className={`min-h-11 px-6 font-medium text-sm transition-colors duration-200 relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-inset
                   ${activeTab === tab.id 
                     ? 'text-primary-600 dark:text-primary-500' 
                     : 'text-neutral-500 dark:text-neutral-400 hover:text-primary-500'}`}
      >
        {tab.label}
      </button>
    ))}
  </div>
);

// Radio Button Component
export const RadioButton = ({ label, name, value, checked, onChange, ...props }) => (
  <label className="flex items-center gap-2 cursor-pointer group">
    <div className="relative flex-shrink-0">
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0"
        {...props}
      />
      <div className="w-4 h-4 rounded-full border-2 border-neutral-400 dark:border-neutral-500 bg-white dark:bg-neutral-800
                     peer-checked:border-primary-500 peer-checked:bg-primary-500 dark:peer-checked:border-primary-500 dark:peer-checked:bg-primary-500 transition-all duration-200
                     group-hover:border-primary-400 dark:group-hover:border-primary-400
                     peer-focus-visible:ring-2 peer-focus-visible:ring-primary-500" />
      <div className="absolute top-1 left-1 w-2 h-2 rounded-full bg-white opacity-0 peer-checked:opacity-100 transition-opacity" />
    </div>
    {label && (
      <span className="text-sm text-secondary-700 dark:text-neutral-300 group-hover:text-secondary-900 dark:group-hover:text-white">
        {label}
      </span>
    )}
  </label>
);
