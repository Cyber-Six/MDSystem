import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { axiosRequest } from '../packages-core-adapter';
import { usePermissions } from '../context/permissions-context';

const field =
  'rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-600 dark:bg-neutral-800';
const button =
  'rounded-md bg-primary-500 px-3 py-2 text-xs font-semibold text-neutral-900 hover:bg-primary-600 disabled:opacity-50';
const row =
  'flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 py-3 dark:border-neutral-700';
const stamp = (value) =>
  value ? new Date(value).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) : 'No record';
const rules = {
  Visit: ['Unfinished prior-day ticket', '/appointments'],
  Inventory: ['Transaction quantity differs from linked units', '/inventory'],
  Document: ['Active issued document missing stored original', '/search'],
};

function Quality({ data, save, page, setPage }) {
  return (
    <>
      <div className={row}>
        <span>Last scan · {stamp(data.history[0]?.scanned)}</span>
        <button className={button} onClick={() => save({ action: 'scan' })}>
          Run scan
        </button>
      </div>
      {!data.history.length ? (
        <p>Run a scan to check visits, medicine transactions and issued documents.</p>
      ) : (
        <h3 className="mt-4 text-base font-semibold">{data.history[0].total} open findings</h3>
      )}
      {data.findings.map((item) => {
        const [title, path] = rules[item.rule];
        return (
          <div key={item.rule + item.source_id} className={row}>
            <div>
              <strong>
                {item.rule} #{item.source_id}
              </strong>{' '}
              · {title}
              <div className="text-xs text-secondary-500 dark:text-neutral-400">
                Detected {stamp(item.detected)} · {item.owner ? 'Staff #' + item.owner : 'Unassigned'}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Link
                className="underline"
                to={path}
                state={item.rule === 'Visit' ? { section: 'clinic' } : undefined}
              >
                Open workspace
              </Link>
              {(!item.owner || item.mine) && (
                <button
                  className={field}
                  onClick={() =>
                    save({
                      action: item.mine ? 'release' : 'claim',
                      rule: item.rule,
                      id: item.source_id,
                    })
                  }
                >
                  {item.mine ? 'Release' : 'Assign to me'}
                </button>
              )}
            </div>
          </div>
        );
      })}
      {(page > 0 || data.more) && (
        <div className={row}>
          <button className={field} disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          Page {page + 1}
          <button className={field} disabled={!data.more} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      )}
      {data.history.length > 0 && (
        <details className="mt-4">
          <summary>Scan history</summary>
          {data.history.map((run) => (
            <div className={row} key={run.scanned}>
              {stamp(run.scanned)} · {run.total} findings
            </div>
          ))}
        </details>
      )}
    </>
  );
}

function Targets({ data, save }) {
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        save({
          action: 'targets',
          revision: data.revision,
          wait: Number(values.get('wait')),
          chat: Number(values.get('chat')),
        });
      }}
    >
      <p>
        Targets use elapsed minutes, including hours outside clinic shifts. They apply to the selected
        reporting period.
      </p>
      {['wait', 'chat'].map((key) => (
        <label key={key} className={row}>
          {key === 'wait' ? 'Queue entry to first call' : 'Urgent chat to acknowledgement'}
          <input
            className={field}
            type="number"
            min="1"
            max="1440"
            required
            name={key}
            defaultValue={data[key + '_minutes']}
          />
        </label>
      ))}
      <button className={button}>Save targets</button>
    </form>
  );
}

function Performance({ data }) {
  if (!data.length) return <p>No service events in this period.</p>;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {data.map((item) => (
        <section
          key={item.service}
          className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-600"
        >
          <h3 className="text-base font-semibold">
            {item.service === 'Queue' ? 'Time to first call' : 'Urgent chat acknowledgement'}
          </h3>
          <div className="mt-4 text-2xl font-semibold">
            {item.median == null ? 'Pending' : item.median + ' min'}
          </div>
          <p className="text-xs">
            Median · {item.measured} of {item.total} events measured
          </p>
          <div className={row}>
            95th percentile <strong>{item.p95 == null ? '—' : item.p95 + ' min'}</strong>
          </div>
          <div className={row}>
            {item.target ? 'Within ' + item.target + ' min' : 'Target unset'}
            {item.target && (
              <strong>
                {item.within} of {item.measured}
              </strong>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

function Reviews({ data, save }) {
  return data.length ? (
    data.map((person) => (
      <details key={person.id} className="border-b border-neutral-200 py-3 dark:border-neutral-600">
        <summary className="cursor-pointer">
          Staff #{person.id} · {person.designation} · {person.is_active ? 'Active' : 'Inactive'} ·{' '}
          {JSON.stringify(person.previous) !== JSON.stringify(person.grants) ? 'Review due' : person.decision}
        </summary>
        <p>
          Authenticator ? {person.authenticator ? 'Enabled' : 'Not enabled'} ? Last successful sign-in ?{' '}
          {stamp(person.last_login)}
        </p>
        <p>Last review · {stamp(person.reviewed)}</p>
        <ul className="my-3 max-h-60 overflow-auto text-xs">
          {person.grants.map(([role, branch], i) => (
            <li key={i}>
              {role} · {branch}
            </li>
          ))}
        </ul>
        {!person.self && (
          <div className="flex gap-2">
            {['Confirmed', 'Review required'].map((decision) => (
              <button
                className={field}
                key={decision}
                onClick={() =>
                  save({
                    action: 'review',
                    staff: person.id,
                    grants: person.grants,
                    decision,
                  })
                }
              >
                {decision}
              </button>
            ))}
          </div>
        )}
      </details>
    ))
  ) : (
    <p>No accounts in this scope.</p>
  );
}

function Recovery({ data, save }) {
  return (
    <>
      <h3 className="text-base font-semibold">Operator verification log</h3>
      <form
        className={row}
        onSubmit={(event) => {
          event.preventDefault();
          const values = Object.fromEntries(new FormData(event.currentTarget));
          save({
            action: 'recovery',
            ...values,
            occurred: new Date(values.occurred + ':00+08:00').toISOString(),
          });
        }}
      >
        <select aria-label="Check" name="kind" className={field}>
          {['Backup', 'Restore drill', 'Integrity check'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <label>
          Manila time <input required name="occurred" type="datetime-local" className={field} />
        </label>
        <select aria-label="Result" name="result" required className={field}>
          <option value="">Result</option>
          <option>Passed</option>
          <option>Failed</option>
        </select>
        <button className={button}>Record check</button>
      </form>
      {data.map((item, i) => (
        <div className={row} key={i}>
          {item.action} · {stamp(item.occurred)} <strong>{item.result}</strong>
        </div>
      ))}
      {!data.length && <p>No checks recorded for this campus.</p>}
    </>
  );
}

function Integrations({ data, campus }) {
  const [summary, setSummary] = useState(null);
  async function compare(event) {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get('identifiers').trim();
    const values = text.split(/[\s,]+/);
    if (values.length > 500 || values.some((id) => !/^\d+$/.test(id))) {
      setSummary('Enter up to 500 numeric identifiers.');
      return;
    }
    try {
      const { data: result } = await axiosRequest.post('/operations/compare', {
        campus,
        identifiers: values.map(Number),
      });
      setSummary(
        [
          result.matched + ' matched',
          result.missing + ' absent',
          result.ambiguous + ' ambiguous',
          result.duplicates + ' repeated inputs',
        ].join(' / '),
      );
    } catch {
      setSummary('Comparison failed. Check the identifiers and retry.');
    }
  }
  return (
    <>
      <form className="mb-6 space-y-3" onSubmit={compare}>
        <label className="block">
          Directory comparison for {campus}
          <textarea
            className={field + ' mt-2 block w-full'}
            name="identifiers"
            rows={3}
            required
            placeholder="Up to 500 numeric identifiers, separated by commas or spaces"
            onChange={() => setSummary(null)}
          />
        </label>
        <button className={button}>Compare without importing</button>
        {summary && <p role="status">{summary}</p>}
      </form>
      <h3 className="text-base font-semibold">MDSoc · System-wide</h3>
      <dl>
        {Object.entries({
          'Latest audit record': stamp(data.last_audit),
          Collection: data.enabled ? 'Enabled' : 'Disabled',
          Heartbeat: stamp(data.heartbeat),
          'Last delivery': stamp(data.delivered_at),
          Pending: data.pending,
          'Consecutive failures': data.failures,
          Expired: data.expired,
          Overwritten: data.overwritten,
          'Missing sources': data.missing,
        }).map(([name, value]) => (
          <div key={name} className={row}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

const views = {
  quality: Quality,
  targets: Targets,
  reviews: Reviews,
  performance: Performance,
  recovery: Recovery,
  integrations: Integrations,
};

export default function Operations({ section }) {
  const { branch } = usePermissions();
  const [selected, setSelected] = useState('Manila');
  const campus = branch === 'Both' ? selected : branch;
  const [days, setDays] = useState(30);
  return (
    <div className="rounded-lg bg-white p-4 text-sm text-secondary-800 dark:bg-neutral-800 dark:text-neutral-100">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label>
          Campus{' '}
          <select
            className={field}
            value={campus || ''}
            disabled={branch !== 'Both'}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="Manila">Manila</option>
            <option value="QuezonCity">Quezon City</option>
          </select>
        </label>
        {section === 'performance' && (
          <select
            aria-label="Period"
            className={field}
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
          >
            {[7, 30, 90].map((n) => (
              <option value={n} key={n}>
                Last {n} days
              </option>
            ))}
          </select>
        )}
      </div>
      {campus && (
        <Workspace key={[campus, section, days].join('-')} campus={campus} section={section} days={days} />
      )}
    </div>
  );
}

function Workspace({ campus, section, days }) {
  const [data, setData] = useState(null);
  const [page, setPage] = useState(0);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const View = views[section];
  useEffect(() => {
    let active = true;
    setData(null);
    setError('');
    const path = section === 'performance' ? '/operations/performance' : '/operations/management';
    axiosRequest
      .get(path, { params: { campus, section, days, page } })
      .then((response) => {
        if (active) setData(response.data);
      })
      .catch(() => {
        if (active) setError('Unable to load this workspace. Check access or retry.');
      });
    return () => {
      active = false;
    };
  }, [campus, section, days, page, version]);

  async function save(input) {
    if (busy) return;
    setBusy(true);
    try {
      await axiosRequest.post('/operations/management', { campus, ...input });
      if (input.action === 'scan') setPage(0);
      setVersion((v) => v + 1);
    } catch (err) {
      setError(err.response?.data?.error || 'Could not save. Refresh and retry.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {error && <p role="alert">{error}</p>}
      {data ? (
        <fieldset disabled={busy} className="min-w-0 border-0 p-0">
          <View page={page} setPage={setPage} data={data} campus={campus} save={save} />
        </fieldset>
      ) : (
        !error && <p role="status">Loading…</p>
      )}
      <button className="mt-4 text-xs underline" disabled={busy} onClick={() => setVersion((v) => v + 1)}>
        Refresh
      </button>
    </>
  );
}
