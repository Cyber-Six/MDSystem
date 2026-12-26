import React, { useEffect, useState } from 'react';
import { usePermissions } from '../../../context/permissions-context';
import { axiosRequest } from '../../../packages-core-adapter';
import SegmentedTabs from '../../../components/ui/SegmentedTabs';
import { tutorialStep } from '../../../tutorial/tutorial-steps';
import { securityFindingDetails } from './security-finding-details';

const panel = 'rounded-xl border border-neutral-200 p-4 dark:border-neutral-700';
const muted = 'text-sm text-neutral-600 dark:text-neutral-400';
const button =
  'rounded-lg px-3 py-2 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-700 disabled:opacity-50';
const grid = 'grid gap-3 md:grid-cols-2 xl:grid-cols-3';
const when = (value) =>
  value
    ? new Date(value).toLocaleString('en-PH', {
        timeZone: 'Asia/Manila',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
      })
    : '—';
const sections = {
  overview: 'Overview',
  services: 'Services & Integrations',
  modules: 'Module Activity',
  errors: 'Errors',
  security: 'Security',
  environment: 'Environment',
};
const hints = {
  HTTP_FAILURE: ['High', 'Server failure', 'Check the affected API and its dependencies.'],
  GRAPHQL_FAILURE: ['High', 'GraphQL execution failed', 'Review the affected module and resolver logs.'],
  JOB_FAILURE: ['High', 'Job failed', 'Review execution history in System Schedules.'],
  DELIVERY_FAILURE: ['Medium', 'Delivery failed', 'Check the queue and delivery provider.'],
  CONNECTION_FAILURE: ['High', 'Connection failed', 'Check service availability and configuration.'],
  UNEXPECTED: ['High', 'Unexpected failure', 'Review the service logs at the time shown.'],
  DISCONNECTED: ['Medium', 'Connection interrupted', 'Review socket connectivity.'],
};
function Badge({ children }) {
  const color = ['Operational', 'Current', 'Configured', 'Recovered'].includes(children)
    ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
    : ['Unavailable', 'High', 'Critical', 'Invalid'].includes(children)
      ? 'bg-red-500/15 text-red-800 dark:text-red-300'
      : ['Warning', 'Medium', 'Degraded', 'Inconsistent', 'Missing'].includes(children)
        ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
        : children === 'Idle'
          ? 'bg-sky-500/15 text-sky-800 dark:text-sky-300'
          : 'bg-neutral-500/15';
  return (
    <span className={'inline-block rounded-full px-2.5 py-1 text-xs font-semibold ' + color}>{children}</span>
  );
}

function Overview({ data, history, select }) {
  const counts = Array.from(
    { length: 7 },
    (_, i) => data.trend?.find((row) => row.day === 6 - i)?.count || 0,
  );
  const cards = [
    ['Overall health', <Badge>{data.state}</Badge>, 'services'],
    [
      'Required services',
      data.total ? data.healthy + ' / ' + data.total + ' healthy' : 'Awaiting checks',
      'services',
    ],
  ];
  if (data.trend) cards.push(['Errors · 24 hours', counts[6], 'errors']);
  if (data.risks !== undefined) cards.push(['Security findings', data.risks, 'security']);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([label, value, target]) => (
          <button
            type="button"
            key={label}
            onClick={() => select(target)}
            className={panel + ' text-left hover:border-primary-500'}
          >
            <span className={muted}>{label}</span>
            <div className="mt-2 text-xl font-semibold">{value}</div>
          </button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <div className={panel}>
            <h4 className="font-semibold">Needs attention</h4>
            {!data.seen && <p className={muted}>Waiting for the first service report.</p>}
            {data.seen && !data.affected.length && (
              <p className={muted}>No service warnings in the latest report.</p>
            )}
            {data.affected.map((s) => (
              <p key={s.name} className="mt-2 flex justify-between">
                {s.name}
                <Badge>{s.state}</Badge>
              </p>
            ))}
          </div>
          <div className={panel}>
            <h4 className="font-semibold">Patient maintenance</h4>
            {!data.windows.length && <p className={muted}>No active or upcoming windows.</p>}
            {data.windows.map((w) => (
              <p key={w.start} className="mt-2">
                <Badge>{w.active ? 'Maintenance' : 'Upcoming'}</Badge> {when(w.start)} · {when(w.finish)}
              </p>
            ))}
          </div>
          {data.trend && (
            <div className={panel}>
              <h4 className="font-semibold">Errors · seven days</h4>
              <div className="mt-4 flex items-end gap-2">
                {counts.map((n, i) => (
                  <div key={i} className="flex-1 text-center text-xs">
                    {n}
                    <div
                      className="my-1 rounded-t bg-primary-500"
                      style={{ height: Math.max(2, (72 * n) / Math.max(1, ...counts)) }}
                    />
                    {i === 6 ? 'Last 24h' : '—' + (6 - i) + 'd'}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className={panel}>
          <h4 className="mb-2 font-semibold">Recent status changes</h4>
          {!history.length && <p className={muted}>No changes recorded.</p>}
          <div className="max-h-96 overflow-auto">
            {history.map((event, i) => (
              <div
                key={i}
                className="flex items-center justify-between gap-2 border-b border-neutral-500/20 py-2"
              >
                <div>
                  {event.service}
                  <div className={muted}>{when(event.seen)}</div>
                </div>
                <Badge>{event.state}</Badge>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

function Services({ data, history }) {
  const [selected, setSelected] = useState(null);
  const dialog = React.useRef(null);
  const service = data.items.find((item) => item.name === selected);
  const changes = history.filter((item) => item.service === selected);
  useEffect(() => {
    if (service && !dialog.current.open) dialog.current.showModal();
  }, [service]);

  return (
    <>
      <h4 className="font-semibold">Services and integrations</h4>
      {!data.items.length && <p role="status">Waiting for service reports.</p>}
      <p className={muted}>
        Last check {when(data.seen)}. Idle means no activity in the last 15 minutes. Unknown means a check is missing or inconclusive.
      </p>
      <div className={grid}>
        {data.items.map((s) => (
          <button type="button" key={s.name} onClick={() => setSelected(s.name)} aria-haspopup="dialog"
            className={panel + ' text-left hover:border-primary-500 focus-visible:ring-2 focus-visible:ring-primary-500'}>
            <span className="flex flex-wrap items-center justify-between gap-2">
              <strong>{s.name}</strong>
              <Badge>{s.state}</Badge>
            </span>
            <span className="mt-2 block text-sm">{s.detail}</span>
            <span className={muted + ' block'}>Last signal {when(s.seen)}</span>
          </button>
        ))}
      </div>
      {service && (
        <dialog ref={dialog} aria-labelledby="service-reading-title" onClose={() => setSelected(null)}
          onClick={(event) => {
            const modal = event.currentTarget;
            if (event.target !== modal) return;
            const { left, right, top, bottom } = modal.getBoundingClientRect();
            if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
              modal.close();
            }
          }}
          className="fixed inset-0 m-auto h-fit max-h-[85vh] w-[calc(100%-2rem)] max-w-xl overflow-auto rounded-xl bg-white p-5 text-neutral-900 shadow-xl backdrop:bg-black/60 dark:bg-neutral-900 dark:text-white">
          <header className="flex items-center justify-between gap-3">
            <h4 id="service-reading-title" className="text-xl font-semibold">{service.name}</h4>
            <button type="button" className={button} onClick={() => dialog.current.close()}>Close</button>
          </header>
          <Badge>{service.state}</Badge>
          <dl className="my-4 grid gap-3 sm:grid-cols-2">
            <div><dt className={muted}>Latest reading</dt><dd>{service.detail || 'No reading available'}</dd></div>
            <div><dt className={muted}>Last signal</dt><dd>{when(service.seen)}</dd></div>
            <div><dt className={muted}>Monitoring check</dt><dd>{when(data.seen)}</dd></div>
            <div><dt className={muted}>Service type</dt><dd>{service.optional ? 'Optional integration' : 'Required service'}</dd></div>
          </dl>
          <h5 className="font-semibold">Recent status changes</h5>
          {!changes.length && <p className={muted}>No changes in the recent history.</p>}
          <ul className="divide-y divide-neutral-500/20">
            {changes.map((entry) => <li key={entry.seen} className="flex flex-wrap justify-between gap-2 py-2">
              <Badge>{entry.state}</Badge><span className={muted}>{when(entry.seen)}</span>
            </li>)}
          </ul>
        </dialog>
      )}
    </>
  );
}

const activityColumns = [
  ['Module', (row) => row.name, (row) => row.name],
  ['Status', (row) => row.state, (row) => row.state],
  ['Operations', (row) => row.requests ?? 0, (row) => row.requests ?? 0],
  ['Failures', (row) => row.failures ?? 0, (row) => row.failures ?? 0],
  ['Error rate', (row) => row.requests ? row.rate + '%' : '—', (row) => row.requests ? row.rate : null],
  ['Mean time', (row) => row.latency == null ? '—' : row.latency + ' ms', (row) => row.latency],
  ['Last success', (row) => when(row.success), (row) => row.success ? Date.parse(row.success) : null],
  ['Last failure', (row) => when(row.error), (row) => row.error ? Date.parse(row.error) : null],
];

function ModuleActivity({ data }) {
  const [sort, setSort] = useState(null);
  const getSortValue = activityColumns.find(([label]) => label === sort?.label)?.[2];
  // Older reports omit the counts for modules with no matching operations.
  const rows = data.items.map((row) =>
    row.name === 'Chatbot' && !row.configurationChecked && ['Idle', 'Unknown'].includes(row.state)
      ? { ...row, state: 'Unknown' }
      : row.name !== 'Chatbot' && row.state === 'Unknown' && row.requests == null && row.rate === 0
      ? { ...row, state: 'Idle' }
      : row,
  );
  if (sort) rows.sort((left, right) => {
    const a = getSortValue(left);
    const b = getSortValue(right);
    const missingA = a == null || (typeof a === 'number' && !Number.isFinite(a));
    const missingB = b == null || (typeof b === 'number' && !Number.isFinite(b));
    if (missingA !== missingB) return missingA ? 1 : -1;
    if (missingA) return left.name.localeCompare(right.name);
    const comparison = typeof a === 'number' && typeof b === 'number'
      ? a - b : String(a).localeCompare(String(b), undefined, { sensitivity: 'base' });
    return comparison * (sort.direction === 'ascending' ? 1 : -1) || left.name.localeCompare(right.name);
  });

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="font-semibold">Module activity</h4>
          <p className={muted}>Operational means recent activity succeeded. Idle means no operations were recorded in this window. Not configured means the integration is disabled in the reported settings. Unknown means the available data is inconclusive.</p>
          <p className={muted}>{data.scheduled ? 'Scheduled snapshot' : 'Live summary'} · 15-minute window ending {when(data.seen)} · {rows.length} of {data.items.length} modules</p>
        </div>
      </div>
      <div className="overflow-auto">
        <table className="w-full whitespace-nowrap text-left text-sm">
          <thead>
            <tr>
              {activityColumns.map(([label]) => (
                <th scope="col" className="p-2" key={label} aria-sort={sort?.label === label ? sort.direction : 'none'}>
                  <button type="button" className="inline-flex items-center gap-1 rounded font-semibold hover:underline focus-visible:ring-2 focus-visible:ring-primary-500"
                    onClick={() => setSort((current) => {
                      if (current?.label !== label) return { label, direction: 'ascending' };
                      if (current.direction === 'ascending') return { label, direction: 'descending' };
                      return null;
                    })}>
                    {label} <span aria-hidden="true">{sort?.label === label ? (sort.direction === 'ascending' ? '▲' : '▼') : '↕'}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr className="border-t border-neutral-500/20 even:bg-neutral-50 dark:even:bg-neutral-800/60" key={row.name}>
                {activityColumns.map(([label, value]) => (
                  <td key={label} className="p-2 tabular-nums">
                    {label === 'Status' ? <Badge>{row.state}</Badge> : value(row)}
                  </td>
                ))}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={activityColumns.length} className="p-4 text-center">No module activity available.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Errors({ data, filters, setFilters }) {
  const fields = {
    days: ['1', '7', '30'],
    module: data.modules,
    source: data.sources,
    severity: ['High', 'Medium'],
    code: Object.keys(hints),
  };
  return (
    <>
      <div className="space-y-1">
        <h3 className="text-lg font-semibold">Error encounters</h3>
        <p className={muted}>Review recent errors and filter by service, module, severity, or category.</p>
      </div>
      <div className="grid gap-3 rounded-lg border border-neutral-300 p-4 dark:border-neutral-700 sm:grid-cols-2 lg:grid-cols-5">
        {Object.entries(fields).map(([key, values]) => (
          <label key={key} className="min-w-0 text-sm">
            <span className="block font-medium capitalize">{key === 'code' ? 'Category' : key === 'days' ? 'Time range' : key}</span>
            <select
              className="mt-1 w-full rounded-md border border-neutral-400 bg-white p-2 dark:border-neutral-600 dark:bg-neutral-900"
              value={filters[key] || ''}
              onChange={(e) => setFilters({ ...filters, [key]: e.target.value || undefined, offset: 0 })}
            >
              {key !== 'days' && <option value="">All</option>}
              {values.map((v) => (
                <option key={v} value={v}>
                  {key === 'days'
                    ? v === '1'
                      ? 'Last 24 hours'
                      : v + ' days'
                    : key === 'code'
                      ? hints[v][1]
                      : v}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {!data.items.length && (
        <div role="status" className="rounded-lg border border-neutral-300 px-4 py-10 text-center dark:border-neutral-700">
          <p className="font-semibold">No matching error encounters</p>
          <p className={muted + ' mt-1'}>Try a different time range or adjust the filters.</p>
          <button type="button" className={button + ' mt-3'} onClick={() => setFilters({ days: '1', offset: 0 })}>
            Reset filters
          </button>
        </div>
      )}
      {data.items.map((e) => {
        const [severity, title, action] = hints[e.code] || hints.UNEXPECTED;
        return (
          <details className={panel + ' my-3'} key={e.reference}>
            <summary className="cursor-pointer rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-yellow-500">
              <Badge>{severity}</Badge> <strong>{e.module}</strong> · {title} × {e.count}{' '}
              {e.recovered && <Badge>Recovered</Badge>}
              <p className={muted}>
                {e.source} · Last seen {when(e.last)}
              </p>
            </summary>
            <p className="my-2">{action}</p>
            <p className={muted}>
              First seen {when(e.first)} · {e.code}
            </p>
            <p className={muted + ' break-all'}>Latest group reference {e.reference}</p>
          </details>
        );
      })}
      <div className="flex items-center justify-between gap-3">
        {[-50, 50].map((delta) => (
          <button
            className={button + ' border border-neutral-300 dark:border-neutral-700'}
            key={delta}
            disabled={delta < 0 ? !filters.offset : !data.more}
            onClick={() => setFilters({ ...filters, offset: (filters.offset || 0) + delta })}
          >
            {delta < 0 ? 'Previous' : 'Next'}
          </button>
        ))}
      </div>
    </>
  );
}

const riskNames = {
  A01: 'Broken Access Control',
  A02: 'Security Misconfiguration',
  A06: 'Insecure Design',
  A07: 'Authentication Failures',
  A09: 'Security Logging and Alerting Failures',
  A10: 'Mishandling of Exceptional Conditions',
};

const securityTabs = [
  { key: 'configuration', label: 'Configuration Findings' },
  { key: 'runtime', label: 'Runtime Anomalies' },
];

function SecurityFindings({ items }) {
  const [tab, selectTab] = useState('configuration');
  const [selected, setSelected] = useState(null);
  const dialog = React.useRef(null);
  useEffect(() => {
    if (selected && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [selected]);
  const detailKey = selected?.title.replace(/^\d+ (access rejections|rate limits) in 24 hours$/, (_, signal) =>
    signal === 'access rejections' ? 'Access rejections' : 'Rate limits reached',
  );
  const details = detailKey && Object.hasOwn(securityFindingDetails, detailKey)
    ? securityFindingDetails[detailKey]
    : null;
  const visibleItems = items.filter((finding) => {
    const category = finding.category ?? (
      finding.evidence || /access rejections|rate limits|storage capacity|overdue cleanup|checks unavailable/i.test(finding.title)
        ? 'runtime'
        : 'configuration'
    );
    return category === tab;
  });
  return (
    <div className="space-y-4">
      <SegmentedTabs
        tabs={securityTabs}
        activeKey={tab}
        onChange={selectTab}
        ariaLabel="Security sections"
        size="md"
      />
      <p className={muted}>
        {tab === 'configuration'
          ? 'Findings from the settings reported by each process.'
          : 'Signals observed during operation. Review the evidence and context before treating a signal as an incident.'}
      </p>
      <div className={grid}>
        {!visibleItems.length && (
          <p>{tab === 'configuration' ? 'No configuration findings reported.' : 'No runtime anomalies reported.'}</p>
        )}
        {visibleItems.map((f, i) => (
          <button key={i} type="button" className="h-full cursor-pointer rounded-none border border-neutral-300 p-4 text-left hover:bg-neutral-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-yellow-500 dark:border-neutral-600"
            onClick={() => setSelected(f)}
          >
            <div className="flex flex-wrap items-center gap-2">
              <Badge>{f.severity}</Badge>
              {f.owasp && <span className={muted}>{f.owasp} · {riskNames[f.owasp]}</span>}
            </div>
            <h4 className="my-2 font-semibold">{f.title}</h4>
            {f.evidence && <p className="mb-2 text-sm tabular-nums">{f.evidence}</p>}
            <p>{f.action}</p>
            <p className={muted + ' mt-2'}>
              {f.source}{f.module && <> · {f.module}</>} · Last signal {when(f.seen)}
              {f.first && <> · First detected {when(f.first)}</>}
            </p>
          </button>
        ))}
      </div>
      <dialog ref={dialog} onClose={() => setSelected(null)} aria-labelledby="security-finding-title"
        onClick={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right ||
              event.clientY < bounds.top || event.clientY > bounds.bottom) {
            event.currentTarget.close();
          }
        }}
        className="fixed left-1/2 top-1/2 m-0 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-neutral-300 bg-white p-6 text-neutral-900 shadow-xl backdrop:bg-black/60 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white sm:p-8"
      >
        {selected && (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-neutral-200 pb-4 dark:border-neutral-700">
              <div className="space-y-2">
                <Badge>{selected.severity}</Badge>
                <h3 id="security-finding-title" className="text-xl font-semibold">{selected.title}</h3>
              </div>
              <form method="dialog"><button className={button} autoFocus>Close</button></form>
            </div>
            <p className={muted}>{selected.source}{selected.module && ' · ' + selected.module} · {when(selected.seen)}</p>
            {selected.evidence && <p>{selected.evidence}</p>}
            <section className="space-y-1 leading-relaxed">
              <h4 className="font-semibold">What it means</h4>
              <p>{details?.[0] ?? selected.title}</p>
            </section>
            <section className="space-y-1 leading-relaxed">
              <h4 className="font-semibold">Why it matters</h4>
              <p>{details?.[1] ?? 'Review the affected service and its recent activity to determine the impact.'}</p>
            </section>
            <section className="space-y-1 leading-relaxed">
              <h4 className="font-semibold">How to mitigate it</h4>
              <p>{details?.[2] ?? selected.action}</p>
            </section>
          </div>
        )}
      </dialog>
    </div>
  );
}

function Diagnostics({ section, items }) {
  if (section === 'security') return <SecurityFindings items={items} />;
  return (
    <>
      <p className={muted}>
        Settings reported at startup. Credential and connection rows show only whether a value was supplied. On (inactive) means a test flag is set outside test mode.
      </p>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {items.map((item) => (
          <div key={item.name} className={panel}>
            <header className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-semibold">{item.name}</h4><Badge>{item.state}</Badge>
            </header>
            <p className={muted}>{when(item.seen)}</p>
            {[...new Set(item.settings.map((s) => s.group))].map((group) => (
              <details key={group || 'summary'} open={!group || group === 'Feature and development flags'}>
                <summary className="cursor-pointer py-3 text-sm font-semibold">{group || 'Runtime settings'}</summary>
                {item.settings.filter((s) => s.group === group).map((s) => (
              <div
                className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 border-t border-neutral-500/20 py-2 text-sm sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_7rem] sm:items-center"
                key={s.name}
              >
                <span className={s.value == null ? 'break-all font-mono text-xs sm:col-span-2' : 'break-words'}>{s.name}</span>
                {s.value != null &&
                <strong className="col-start-1 row-start-2 min-w-0 break-words sm:col-start-2 sm:row-start-1">{s.value}</strong>
                }
                <span className="col-start-2 row-start-1 justify-self-end sm:col-start-3"><Badge>{s.inconsistent ? 'Inconsistent' : s.state}</Badge></span>
              </div>
                ))}
              </details>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

function StatusView({ tabs }) {
  const visibleTabs = React.useRef(tabs).current;
  const [section, select] = useState('overview');
  const [filters, setFilters] = useState({ days: '1', offset: 0 });
  const [result, setResult] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [failed, setFailed] = useState(false);
  const refreshSeconds = ['errors', 'security'].includes(section) ? 3 : section === 'overview' ? 10 : 30;
  useEffect(() => {
    let disposed = false,
      busy = false;
    const controller = new AbortController();
    async function load() {
      if (busy || document.hidden) return;
      busy = true;
      const get = async (key) =>
        (
          await axiosRequest.get('/system-status/' + key, {
            signal: controller.signal,
            params: key === 'errors' ? filters : undefined,
          })
        ).data;
      try {
        const [data, extra] = await Promise.all([
          get(section),
          ['overview', 'services'].includes(section) ? get('history') : null,
        ]);
        const listFields = section === 'overview'
          ? ['affected', 'windows']
          : section === 'errors' ? ['items', 'modules', 'sources'] : ['items'];
        if (
          !listFields.every((field) => Array.isArray(data?.[field])) ||
          (data.trend != null && !Array.isArray(data.trend)) ||
          (['overview', 'services'].includes(section) && !Array.isArray(extra?.items))
        ) {
          throw new Error('Unexpected system status response');
        }
        if (section === 'overview') {
          if (!visibleTabs.some((t) => t.key === 'errors')) delete data.trend;
          if (!visibleTabs.some((t) => t.key === 'security')) delete data.risks;
        }
        if (!disposed) {
          setResult({ data, extra: extra?.items, section, filters, time: new Date() });
          setFailed(false);
        }
      } catch {
        if (!disposed) {
          setResult(null);
          setFailed(true);
        }
      } finally {
        busy = false;
      }
    }
    load();
    const interval = setInterval(load, refreshSeconds * 1000);
    document.addEventListener('visibilitychange', load);
    return () => {
      disposed = true;
      controller.abort();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', load);
    };
  }, [section, filters, refresh, visibleTabs, refreshSeconds]);
  const ready = result?.section === section && result.filters === filters;
  return (
    <section
      aria-label="System Status"
      className="space-y-4"
      data-tutorial-view={'management-status-' + section}
    >
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-xl font-semibold">System Status</h3>
          <p className={muted}>
            Updated {ready ? when(result.time) : '—'} · Manila time · Refreshes every {refreshSeconds} seconds
          </p>
        </div>
        <button className={button} onClick={() => setRefresh((n) => n + 1)}>
          Refresh
        </button>
      </div>
      <SegmentedTabs
        tabs={tabs}
        activeKey={section}
        onChange={select}
        ariaLabel="System status sections"
        tutorial={tutorialStep(
          'sections',
          'System Status',
          'Check service availability and open the diagnostics available to your role.',
        )}
      />
      {failed ? (
        <p role="alert">Cannot load system status. Check your connection and access, then refresh.</p>
      ) : !ready ? (
        <p role="status">Checking status...</p>
      ) : section === 'overview' ? (
        <Overview data={result.data} history={result.extra} select={select} />
      ) : section === 'services' ? (
        <Services data={result.data} history={result.extra} />
      ) : section === 'modules' ? (
        <ModuleActivity data={result.data} />
      ) : section === 'errors' ? (
        <Errors data={result.data} filters={filters} setFilters={setFilters} />
      ) : (
        <Diagnostics section={section} items={result.data.items} />
      )}
    </section>
  );
}

export default function SystemStatus() {
  const { accountId, can } = usePermissions();
  if (!can('system_status_allow_view')) return null;
  const tabs = Object.entries(sections)
    .filter(([key]) => ['overview', 'services', 'modules'].includes(key) || can('system_status_allow_' + key))
    .map(([key, label]) => ({ key, label }));
  return <StatusView key={[accountId, ...tabs.map((t) => t.key)].join('-')} tabs={tabs} />;
}
