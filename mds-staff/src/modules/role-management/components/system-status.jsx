import React, { useEffect, useState } from 'react';
import { usePermissions } from '../../../context/permissions-context';
import { axiosRequest } from '../../../packages-core-adapter';
import SegmentedTabs from '../../../components/ui/SegmentedTabs';
import { tutorialStep } from '../../../tutorial/tutorial-steps';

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
  services: 'Services & Modules',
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

function Services({ data, modules }) {
  return (
    <>
      <h4 className="font-semibold">Services and integrations</h4>
      {!data.items.length && <p role="status">Waiting for service reports.</p>}
      <p className={muted}>
        Last check {when(data.seen)}. Unknown means a check is missing, stale or has no recent activity.
      </p>
      <div className={grid}>
        {data.items.map((s) => (
          <div key={s.name} className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{s.name}</strong>
              <Badge>{s.state}</Badge>
            </div>
            <p className="mt-2 text-sm">{s.detail}</p>
            <p className={muted}>Last signal {when(s.seen)}</p>
          </div>
        ))}
      </div>
      <h4 className="font-semibold">Module activity · last 15 minutes</h4>
      <div className="overflow-auto">
        <table className="w-full whitespace-nowrap text-left text-sm">
          <thead>
            <tr>
              {[
                'Module',
                'Status',
                'Operations',
                'Failures',
                'Error rate',
                'Mean time',
                'Last success',
                'Last failure',
              ].map((t) => (
                <th className="p-2" key={t}>
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {modules.map((m) => (
              <tr className="border-t border-neutral-500/20" key={m.name}>
                {[
                  m.name,
                  <Badge>{m.state}</Badge>,
                  m.requests || 0,
                  m.failures || 0,
                  m.requests ? m.rate + '%' : '—',
                  m.latency ? m.latency + ' ms' : '—',
                  when(m.success),
                  when(m.error),
                ].map((v, i) => (
                  <td key={i} className="p-2">
                    {v}
                  </td>
                ))}
              </tr>
            ))}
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
      <div className="flex flex-wrap gap-3">
        {Object.entries(fields).map(([key, values]) => (
          <label key={key} className="text-sm">
            <span className="block capitalize">{key === 'code' ? 'Category' : key}</span>
            <select
              className="mt-1 rounded-md border border-neutral-400 bg-transparent p-2 dark:bg-neutral-900"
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
      {!data.items.length && <p className={muted}>No matching error encounters.</p>}
      {data.items.map((e) => {
        const [severity, title, action] = hints[e.code] || hints.UNEXPECTED;
        return (
          <details className={panel} key={e.reference}>
            <summary className="cursor-pointer">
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
      <div className="flex justify-between">
        {[-50, 50].map((delta) => (
          <button
            className={button}
            key={delta}
            disabled={delta < 0 ? !filters.offset : !data.more}
            onClick={() => setFilters({ ...filters, offset: filters.offset + delta })}
          >
            {delta < 0 ? 'Previous' : 'Next'}
          </button>
        ))}
      </div>
    </>
  );
}

function Diagnostics({ section, items }) {
  if (section === 'security')
    return (
      <div className={grid}>
        {!items.length && <p>No findings from the configured checks.</p>}
        {items.map((f, i) => (
          <div key={i} className={panel}>
            <Badge>{f.severity}</Badge>
            <h4 className="my-2 font-semibold">{f.title}</h4>
            <p>{f.action}</p>
            <p className={muted + ' mt-2'}>
              {f.source} · Checked {when(f.seen)}
              {f.first && <> · First detected {when(f.first)}</>}
            </p>
          </div>
        ))}
      </div>
    );
  return (
    <>
      <p className={muted}>
        Effective settings reported by each process. Credentials and connection details are excluded.
      </p>
      <div className="grid gap-4 xl:grid-cols-2">
        {items.map((item) => (
          <div key={item.name} className={panel}>
            <h4 className="font-semibold">
              {item.name} <Badge>{item.state}</Badge>
            </h4>
            <p className={muted}>{when(item.seen)}</p>
            {item.settings.map((s) => (
              <div
                className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-500/20 pt-3 text-sm"
                key={s.name}
              >
                <span>{s.name}</span>
                <strong>{s.value}</strong>
                <Badge>{s.inconsistent ? 'Inconsistent' : s.state}</Badge>
              </div>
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
          section === 'overview' ? get('history') : section === 'services' ? get('modules') : null,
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
    const interval = setInterval(load, 60000);
    document.addEventListener('visibilitychange', load);
    return () => {
      disposed = true;
      controller.abort();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', load);
    };
  }, [section, filters, refresh, visibleTabs]);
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
            Updated {ready ? when(result.time) : '—'} · Manila time · Refreshes every minute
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
        <Services data={result.data} modules={result.extra} />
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
    .filter(([key]) => ['overview', 'services'].includes(key) || can('system_status_allow_' + key))
    .map(([key, label]) => ({ key, label }));
  return <StatusView key={[accountId, ...tabs.map((t) => t.key)].join('-')} tabs={tabs} />;
}
