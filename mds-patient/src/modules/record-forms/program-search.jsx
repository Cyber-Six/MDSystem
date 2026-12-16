import { useEffect, useId, useState } from 'react';
import { searchEmployeeCatalog, searchStudentProgram } from '@core/services/emr-service';

export default function ProgramSearch({ program, programId, onChange, error, kind = "program", label = "Program", required = true }) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const term = query.trim();
  const isStudentProgram = kind === "program";
  const minLength = isStudentProgram ? 3 : 0;
  const expanded = open && (isStudentProgram ? !programId && Boolean(term) : true);

  useEffect(() => {
    if (!open || term.length < minLength || (isStudentProgram && programId)) return;
    setSearching(true);
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const programs = await (kind === "program" ? searchStudentProgram(term) : searchEmployeeCatalog(kind, term));
        if (current) setResults(programs.slice(0, 5));
      } catch {
        if (current) setResults([]);
      } finally {
        if (current) setSearching(false);
      }
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [term, programId, kind, minLength, open, isStudentProgram]);

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function select(item) {
    setQuery('');
    setResults([]);
    setSearching(false);
    close();
    onChange(item);
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Enter' && expanded && results[active]) {
      event.preventDefault();
      select(results[active]);
    } else if (['ArrowDown', 'ArrowUp'].includes(event.key) && results.length) {
      event.preventDefault();
      setOpen(true);
      const next = event.key === 'ArrowDown'
        ? (active + 1) % results.length
        : (active <= 0 ? results.length - 1 : active - 1);
      setActive(next);
    }
  }

  useEffect(() => {
    if (expanded && active >= 0) document.getElementById(`${id}-option-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, expanded, id]);

  return (
    <div className="min-w-0">
      <label htmlFor={id} className="form-label">{label} {required && <span className="text-error-500">*</span>}</label>
      <div className="relative">
        <input
          id={id}
          type="text"
          className="form-input w-full"
          placeholder={`Search ${label.toLowerCase()}...`}
          data-record-field={kind === "program" ? "programId" : kind}
          role="combobox"
          aria-autocomplete="list"
          aria-required={required}
          aria-expanded={expanded}
          aria-controls={expanded ? `${id}-results` : undefined}
          aria-activedescendant={expanded && active >= 0 ? `${id}-option-${active}` : undefined}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          value={isStudentProgram ? (programId ? program || '' : query) : (open ? query : program || '')}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={close}
          onKeyDown={handleKeyDown}
          onChange={event => {
            const value = event.target.value;
            if (value.trim() !== term || programId) {
              setResults([]);
              setSearching(value.trim().length >= minLength);
              setActive(-1);
            }
            setQuery(value);
            setOpen(true);
            if (isStudentProgram) onChange(null);
          }}
        />
        {!isStudentProgram && !required && program && (
          <button type="button" className="absolute right-2 top-2 text-xs underline"
            aria-label={`Clear ${label.toLowerCase()}`} onClick={() => { onChange(null); setQuery(''); close(); }}>Clear</button>
        )}
        {expanded && (
<<<<<<< HEAD
          <div className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-neutral-200 bg-white shadow-md dark:border-neutral-600 dark:bg-neutral-900">
            <ul id={`${id}-results`} role="listbox" aria-label={label} className="m-0 list-none p-0">
=======
          <div className="form-picker-panel absolute z-20 mt-1 max-h-60 w-full overflow-y-auto">
            <ul id={`${id}-results`} role="listbox" aria-label="Programs" className="m-0 list-none p-0">
>>>>>>> 5cf3be22551356ef1c6b1b0c57b24a870d87b3f3
              {results.map((item, index) => (
                <li id={`${id}-option-${index}`} key={item.id} role="option" aria-selected={active === index}
                  className="form-picker-option cursor-pointer text-sm"
                  onPointerDown={event => event.preventDefault()}
                  onClick={() => select(item)}>
                  {item.label}
                </li>
              ))}
            </ul>
            {!results.length && (
              <p role="status" className="m-0 px-4 py-2 text-xs text-secondary-700 dark:text-neutral-200">
                {term.length < minLength ? 'Type at least 3 characters to search.' : searching ? 'Searching...' : 'No matches found.'}
              </p>
            )}
          </div>
        )}
      </div>
      {error && <p id={`${id}-error`} className="mt-1 text-xs text-error-600 dark:text-error-300">{error}</p>}
    </div>
  );
}
