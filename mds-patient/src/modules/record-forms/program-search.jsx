import { axiosRequest } from '../../packages-core-adapter';
import { useEffect, useId, useState } from 'react';
import { Search } from 'lucide-react';
import { searchEmployeeCatalog, searchStudentProgram } from '../../services/emr-service';

export default function ProgramSearch({ program, programId, onChange, error, kind = "program", label = "Program", required = true }) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const [requests, setRequests] = useState([]);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const term = query.trim();
  const fieldName = label.toLowerCase();
  const isStudentProgram = kind === "program";
  const minLength = isStudentProgram ? 3 : 0;
  const expanded = open && (isStudentProgram ? !programId && Boolean(term) : true);

  const catalog = kind + 's';
  useEffect(() => {
    if (!open) return;
    let current = true;
    axiosRequest.get('/documents/catalog-requests').then(({ data }) => {
      if (current) setRequests(data.requests || []);
    }).catch(() => {
      // History is supplementary. A failed lookup should not block a new request.
    });
    return () => { current = false; };
  }, [open]);

  async function requestEntry() {
    setSending(true);
    try {
      await axiosRequest.post('/documents/catalog-requests', { kind: catalog, name: term });
      setNotice('Request submitted. Select the approved entry after review.');
      close();
    } catch (err) {
      setNotice(err.response?.data?.message || 'Could not send the request. Try again.');
    } finally { setSending(false); }
  }

  useEffect(() => {
    if (!open || term.length < minLength || (isStudentProgram && programId)) return;
    setFailed(false);
    setSearching(true);
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const programs = await (kind === "program" ? searchStudentProgram(term) : searchEmployeeCatalog(kind, term));
        if (current) setResults(programs.slice(0, 5));
      } catch {
        if (current) { setResults([]); setFailed(true); }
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
        <Search aria-hidden="true" className="pointer-events-none absolute top-4 left-3 size-4 text-neutral-600 dark:text-neutral-300" />
        <input
          id={id}
          type="text"
          className="form-input w-full !pl-9"
          placeholder={`Type to search for your ${fieldName}...`}
          data-record-field={kind === "program" ? "programId" : kind}
          role="combobox"
          aria-autocomplete="list"
          aria-required={required}
          aria-expanded={expanded}
          aria-controls={expanded ? `${id}-results` : undefined}
          aria-activedescendant={expanded && active >= 0 ? `${id}-option-${active}` : undefined}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={`${id}-help${error ? ` ${id}-error` : ''}`}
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
            setNotice('');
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
          <div className={results.length ? "form-picker-panel absolute z-20 mt-1 max-h-60 w-full overflow-y-auto" : "mt-1"}>
            <ul id={`${id}-results`} role="listbox" aria-label={label} className="m-0 list-none p-0">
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
                {term.length < minLength ? 'Type at least 3 characters to search.' : searching ? 'Searching...' : failed ? 'Search unavailable. Try again.' : 'No matches found.'}
              </p>
            )}
          </div>
        )}
      </div>
      <p id={`${id}-help`} className="mt-1 mb-0 text-xs text-secondary-700 dark:text-neutral-200">
        If your {fieldName} isn’t listed, please contact the clinic staff for assistance.
      </p>
      {term && !searching && !failed && term.length >= minLength && !results.length && !notice &&
        <button type="button" disabled={sending || term.length > (isStudentProgram ? 100 : 50)}
          className="mt-2 min-h-11 text-sm font-medium underline" onClick={requestEntry}>
          {sending ? 'Sending...' : 'Request missing ' + kind + ' "' + term + '"'}
        </button>}
      {notice && <p role="status" className="mt-1 text-sm">{notice}</p>}
      {requests.filter(r => r.kind === catalog).slice(0, 3).map((r, index) =>
        <p key={index} className="mt-1 text-xs dark:text-neutral-300">{r.source_name} ({r.state}){r.target_name && ' - Select ' + r.target_name}</p>)}
      {error && <p id={`${id}-error`} className="mt-1 text-xs text-error-600 dark:text-error-300">{error}</p>}
    </div>
  );
}
