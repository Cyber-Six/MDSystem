import { axiosRequest } from '../../packages-core-adapter';
import AccountAvatar from '../../components/profile/account-avatar';
import { tutorialStep } from '../../tutorial/tutorial-steps';
import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronRight, Files, Lock, Megaphone, Package, PackageCheck, Search, Stethoscope } from 'lucide-react';
import './dashboard-home.css';
import ModuleHeader from '../../components/ui/ModuleHeader';
import { fetchActiveAnnouncements } from '../anouncement/announcement-service';
import { formatAnnouncementDate, getAnnouncementTimeZone } from '../anouncement/timezoneUtils';
import AnnouncementModal from '../anouncement/components/announcement-modal';
import AuthenticatedAnnouncementImage from '../anouncement/components/authenticated-announcement-image';
import { fetchDashboardStats } from './dashboard-service';
import { usePermissions } from '../../context/permissions-context';

const DEFAULT_STATS = {
  pendingRequests: null,
  pendingBreakdown: { emr: 0, appointments: 0, medicine: 0 },
  todayAppointments: null,
  todayRemaining: null,
  activeConsultations: null,
  lowStockItems: null,
};

const MAX_DASHBOARD_ANNOUNCEMENTS = 4;

/* ── Shared tokens: same values as Inventory / Record Requests / Announcements ── */
const cardClass = 'min-w-0 rounded-lg border border-neutral-200 bg-white shadow-sm dark:shadow-none dark:border-neutral-700 dark:bg-neutral-800';
const mutedClass = 'text-secondary-500 dark:text-neutral-400';
const sectionLabelClass = 'm-0 text-[11px] font-semibold uppercase tracking-wide text-secondary-800 dark:text-neutral-400';
const linkClass = 'rounded text-xs font-medium text-[#12618a] hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 dark:text-primary-400';
const rowClass = 'flex items-center justify-between gap-2 px-3 py-2 transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary-500 dark:hover:bg-neutral-700/30';
const emptyRowClass = `px-3 py-4 text-center text-xs ${mutedClass}`;

/* Keep each category's color on its icon in both themes. */
const tileTints = {
  amber: { icon: Files, badge: 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300' },
  blue: { icon: CalendarDays, badge: 'bg-blue-100 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300' },
  purple: { icon: Stethoscope, badge: 'bg-purple-100 text-purple-700 dark:bg-purple-400/15 dark:text-purple-300' },
  green: { icon: PackageCheck, badge: 'bg-green-100 text-green-700 dark:bg-green-400/15 dark:text-green-300' },
  red: { icon: Package, badge: 'bg-red-100 text-red-700 dark:bg-red-400/15 dark:text-red-300' },
};

/* The dot and number color change only when a tile needs attention. */
const attentionTones = {
  warning: { dot: 'bg-warning-500', text: 'text-warning-600 dark:text-warning-400' },
  error: { dot: 'bg-error-500', text: 'text-error-600 dark:text-error-400' },
};

const branchLabels = { Manila: 'Manila', QuezonCity: 'Quezon City' };
const locationLabels = { Manila: 'Manila', QuezonCity: 'Quezon City' };

const normalizeStats = (incoming) => {
  const source = incoming && typeof incoming === 'object' ? incoming : {};
  const breakdown = source.pendingBreakdown && typeof source.pendingBreakdown === 'object'
    ? source.pendingBreakdown
    : { emr: 0, appointments: 0, medicine: 0 };

  return {
    pendingRequests: source.pendingRequests !== null ? Number(source.pendingRequests) : null,
    pendingBreakdown: {
      emr: Number(breakdown.emr) || 0,
      appointments: Number(breakdown.appointments) || 0,
      medicine: Number(breakdown.medicine) || 0,
    },
    todayAppointments: source.todayAppointments !== null ? Number(source.todayAppointments) : null,
    todayRemaining: source.todayRemaining !== null ? Number(source.todayRemaining) : null,
    activeConsultations: source.activeConsultations !== null ? Number(source.activeConsultations) : null,
    lowStockItems: source.lowStockItems !== null ? Number(source.lowStockItems) : null,
  };
};

const formatShortDate = (value) => {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleDateString();
};


/* ── Card with an uppercase header and an optional link, like the module list cards ── */
function Panel({ title, linkTo, linkLabel, tutorial, children }) {
  return (
    <section className={cardClass} aria-label={title}>
      <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-3 py-2 dark:border-neutral-700">
        <h2 {...tutorial} className={sectionLabelClass}>{title}</h2>
        {linkTo && <Link to={linkTo} className={linkClass}>{linkLabel}</Link>}
      </div>
      {children}
    </section>
  );
}

/* ── Compact list of active announcements (replaces the full-width carousel) ── */
function DashboardAnnouncements() {
  const [announcements, setAnnouncements] = useState(null);
  const [hasError, setHasError] = useState(false);
  const [selected, setSelected] = useState(null);
  const clientTimeZone = getAnnouncementTimeZone();

  useEffect(() => {
    let active = true;
    fetchActiveAnnouncements().then(
      (data) => { if (active) setAnnouncements(Array.isArray(data) ? data : []); },
      () => { if (active) { setAnnouncements([]); setHasError(true); } },
    );
    return () => { active = false; };
  }, []);

  const shown = (announcements ?? []).slice(0, MAX_DASHBOARD_ANNOUNCEMENTS);
  const hiddenCount = (announcements?.length ?? 0) - shown.length;

  return (
    <Panel title="Announcements" linkTo="/announcements" linkLabel="Manage">
      {announcements === null ? (
        <p className={`m-0 ${emptyRowClass}`}>Loading…</p>
      ) : hasError ? (
        <p className={`m-0 ${emptyRowClass}`}>Could not load announcements.</p>
      ) : shown.length === 0 ? (
        <p className={`m-0 ${emptyRowClass}`}>No active announcements</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-neutral-100 p-0 dark:divide-neutral-700/60">
          {shown.map((announcement) => (
            <li key={announcement.id}>
              <button type="button" onClick={() => setSelected(announcement)} className={`${rowClass} w-full cursor-pointer justify-start text-left`}>
                <span className="relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-md bg-neutral-100 text-secondary-400 dark:bg-neutral-700 dark:text-neutral-500">
                  <Megaphone aria-hidden="true" className="h-4 w-4" />
                  {announcement.pubmat && (
                    <AuthenticatedAnnouncementImage
                      path={`/media/record/announcement/${announcement.pubmat}`}
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-secondary-800 dark:text-white">{announcement.label}</span>
                  <span className={`block truncate text-xs ${mutedClass}`}>
                    {locationLabels[announcement.location] ?? 'All branches'}
                    {' · '}
                    {formatAnnouncementDate(announcement.created_at, clientTimeZone) || '—'}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {hiddenCount > 0 && (
        <div className="border-t border-neutral-200 px-3 py-1.5 text-[10px] text-secondary-400 dark:border-neutral-700 dark:text-neutral-500">
          +{hiddenCount} more active
        </div>
      )}
      <AnnouncementModal announcement={selected} onClose={() => setSelected(null)} />
    </Panel>
  );
}

/**
 * Staff Dashboard Home Page
 * Dynamically fetches and displays key metrics, recent patients, and pending requests.
 */
const StaffDashboard = () => {
  const { hasPermission, hasSearchPatientAccess, isAdmin, modules, branch, isLoading: permLoading } = usePermissions();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [stats, setStats] = useState(DEFAULT_STATS);
  const [tomorrowAvailability, setTomorrowAvailability] = useState({});
  const [recentPatients, setRecentPatients] = useState([]);
  const [pendingRequests, setPendingRequests] = useState([]);
  const [canViewPatients, setCanViewPatients] = useState(false);
  const [canViewRequests, setCanViewRequests] = useState(false);
  const [canViewAvailability, setCanViewAvailability] = useState(false);

  // ── Permission-gated section flags (sourced from usePermissions / module map) ─
  const showAnnouncements = isAdmin || hasPermission('announcements');
  const canSearchPatient  = hasSearchPatientAccess;

  const [work, setWork] = useState({});
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const { data } = await axiosRequest.get('/operations/actions');
        if (active) setWork(data || {});
      } catch {
        if (active) setWork({ unavailable: true });
      }
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    return () => { active = false; clearInterval(timer); };
  }, [branch]);

  const loadDashboard = useCallback(async () => {
    try {
      setError(null);
      const data = await fetchDashboardStats();
      setStats(normalizeStats(data));
      // tomorrowAvailability is now an array, convert to object for backwards compatibility
      const tomorrowObj = {};
      if (Array.isArray(data?.tomorrowAvailability)) {
        for (const slot of data.tomorrowAvailability) {
          tomorrowObj[slot.label] = { open: slot.open, total: slot.total };
        }
      }
      setTomorrowAvailability(tomorrowObj);
      // Track permissions by checking if data was returned
      const hasRecentPatients = data?.recentPatients !== null;
      const hasRequests = data?.recentRequests !== null;
      const hasAvailability = data?.tomorrowAvailability !== null;
      setCanViewPatients(hasRecentPatients);
      setCanViewRequests(hasRequests);
      setCanViewAvailability(hasAvailability);
      setRecentPatients(Array.isArray(data?.recentPatients) ? data.recentPatients : []);
      setPendingRequests(Array.isArray(data?.recentRequests) ? data.recentRequests : []);
    } catch (err) {
      console.error('Failed to load dashboard stats:', err);
      setStats(DEFAULT_STATS);
      setTomorrowAvailability({});
      setRecentPatients([]);
      setPendingRequests([]);
      setCanViewPatients(false);
      setCanViewRequests(false);
      setCanViewAvailability(false);
      setError('Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
    // Refresh dashboard stats every 60 seconds
    const interval = setInterval(loadDashboard, 60_000);
    return () => clearInterval(interval);
  }, [loadDashboard]);

  const { pendingBreakdown } = stats;
  const actions = [
    { label: 'Urgent chats awaiting acknowledgement', count: work.urgent, to: '/health-chat' },
    { label: 'Patients waiting today', count: work.waiting, to: '/appointments', section: 'clinic' },
    { label: 'Follow-ups due or overdue', count: work.due, to: '/appointments', section: 'engagement' },
    { label: 'Medical records awaiting review', count: pendingBreakdown.emr, to: '/pending' },
    { label: 'Appointments awaiting approval', count: pendingBreakdown.appointments, to: '/appointments', section: 'queue' },
    { label: 'Medicine requests awaiting review', count: pendingBreakdown.medicine, to: '/inventory', section: 'dispense' },
  ].filter(({ count }) => count > 0);
  const showActions = stats.pendingRequests !== null || actions.length > 0 || work.unavailable;
  const statCards = [
    stats.todayAppointments !== null && {
      label: "Today's appointments",
      tint: 'blue',
      tutorial: tutorialStep("appointments", "Today’s appointments", "Open the appointment queue to review today’s bookings."),
      value: stats.todayAppointments,
      detail: `${stats.todayRemaining ?? 0} remaining`,
      link: '/appointments',
    },
    stats.activeConsultations !== null && {
      label: 'Active consultations',
      tint: 'purple',
      value: stats.activeConsultations,
      detail: stats.activeConsultations > 0 ? 'In progress' : 'None in progress',
    },
    stats.lowStockItems !== null && {
      label: 'Low stock items',
      tint: stats.lowStockItems > 0 ? 'red' : 'green',
      value: stats.lowStockItems,
      detail: stats.lowStockItems > 0 ? 'Needs restocking' : 'All stocked',
      tone: stats.lowStockItems > 0 ? 'error' : null,
      link: '/inventory',
    },
  ].filter(Boolean); // Remove cards the user doesn't have permission for

  // Show empty state only after both loading phases complete and nothing is visible
  // Distinguish: zero permissions assigned vs. has permissions but none show dashboard widgets
  const hasNoPermissionsAtAll = !isAdmin && modules !== null && Object.values(modules).every(v => !v);

  const hasMainColumn = canViewRequests || canViewPatients;
  const hasSideColumn = showAnnouncements || canViewAvailability;
  const hasAnyContent = showActions || statCards.length > 0 || hasMainColumn || hasSideColumn;
  const showEmpty = !loading && !permLoading && !hasAnyContent;

  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const branchLabel = branchLabels[branch];

  return (
    <div {...(!loading && !error ? { "data-tutorial-page": "dashboard", "data-tutorial-view": "dashboard" } : {})} className="staff-dashboard flex w-full flex-col gap-3">
      <ModuleHeader
        title="Dashboard"
        description={branchLabel ? `${today} · ${branchLabel}` : today}
        actions={canSearchPatient && (
          <Link
            {...tutorialStep("quick-actions", "Search patient", "Open patient search to find a record by name or ID.")}
            to="/search"
            className="inline-flex h-7 items-center gap-1 rounded-md bg-primary-500 px-2.5 text-xs font-medium text-neutral-900 hover:text-neutral-900 transition-colors hover:bg-primary-600 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 focus-visible:ring-offset-1"
          >
            <Search aria-hidden="true" className="h-3.5 w-3.5" />
            Search patient
          </Link>
        )}
      />

      {/* Error banner */}
      {error && (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-lg border border-error-200 bg-error-50 px-3 py-2 dark:border-error-800 dark:bg-error-900/20">
          <span className="text-xs text-error-700 dark:text-error-400">{error}</span>
          <button type="button" onClick={loadDashboard} className="cursor-pointer text-xs font-semibold text-error-600 underline hover:text-error-800 dark:text-error-400 dark:hover:text-error-300">
            Retry
          </button>
        </div>
      )}

      {showActions && (
        <Panel title="Action Center">
          {work.unavailable && <p role="status" className="p-2 text-xs">Chat, waiting room and follow-up counts unavailable.</p>}
          {actions.length === 0 ? !work.unavailable && <p className="m-0 px-3 py-2 text-xs text-secondary-500 dark:text-neutral-400">No requests awaiting your review.</p> : (
            <ul className="m-0 divide-y divide-neutral-200 p-0 dark:divide-neutral-700">
              {actions.map(({ label, count, to, section }) => (
                <li key={label} className="list-none">
                  <Link to={to} state={section ? { section } : undefined} className="flex items-center justify-between gap-3 rounded px-2 py-2 text-sm text-secondary-800 hover:bg-neutral-100 focus-visible:outline-primary-500 dark:text-neutral-200 dark:hover:bg-neutral-700">
                    {label}
                    <span className="rounded bg-warning-100 px-2 py-0.5 text-xs font-semibold text-warning-800 dark:bg-warning-900/40 dark:text-warning-200">{count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {/* Stat tiles */}
      {statCards.length > 0 && (
        <div {...tutorialStep("summary", "Dashboard summary", "Use these counts to check work at a glance. Select a linked card to open the workspace behind it.")} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {statCards.map((stat) => {
            const Card = stat.link ? Link : 'div';
            const cardProps = stat.link ? { to: stat.link } : {};
            const tone = stat.tone && !loading ? attentionTones[stat.tone] : null;
            const { icon: Icon, badge } = tileTints[stat.tint];
            return (
              <Card
                {...stat.tutorial}
                key={stat.label}
                {...cardProps}
                className={`${cardClass} block px-4 py-3.5 ${stat.link ? 'transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500' : ''} ${loading ? 'animate-pulse' : ''}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-secondary-600 dark:text-neutral-300">{stat.label}</span>
                  <Icon aria-hidden="true" className={`ml-auto hidden h-7 w-7 shrink-0 rounded-lg p-1.5 sm:block ${badge}`} />
                  {tone && <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} />}
                </span>
                <span className={`mt-1.5 block text-2xl font-bold leading-tight tabular-nums ${tone ? tone.text : 'text-secondary-800 dark:text-white'}`}>
                  {loading || stat.value === null ? '—' : stat.value}
                </span>
                <span className="block truncate text-[13px] text-secondary-600 dark:text-neutral-300">{loading ? ' ' : stat.detail}</span>
              </Card>
            );
          })}
        </div>
      )}

      {/* Work (main) + reference (side) columns */}
      {(hasMainColumn || hasSideColumn) && (
        <div className={`grid items-start gap-3 ${hasMainColumn && hasSideColumn ? 'lg:grid-cols-3' : ''}`}>
          {hasMainColumn && (
            <div className={`flex min-w-0 flex-col gap-3 ${hasSideColumn ? 'lg:col-span-2' : ''}`}>
              {canViewRequests && (
                <Panel tutorial={tutorialStep("pending", "Pending requests", "Check outstanding record submissions here and open the full queue to review them.")} title="Pending requests" linkTo="/pending" linkLabel="View all">
                  {loading ? (
                    <p className={`m-0 ${emptyRowClass}`}>Loading…</p>
                  ) : pendingRequests.length === 0 ? (
                    <p className={`m-0 ${emptyRowClass}`}>No pending requests</p>
                  ) : (
                    <ul className="m-0 list-none divide-y divide-neutral-100 p-0 dark:divide-neutral-700/60">
                      {pendingRequests.map((request) => (
                        <li key={request.id}>
                          <Link to={request.type === 'Appointment' ? '/appointments' : '/pending'} className={rowClass}>
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-semibold text-secondary-800 dark:text-white">{request.name}</span>
                              <span className={`block truncate text-xs ${mutedClass}`}>{request.type} · {formatShortDate(request.submitted)}</span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              <span className="rounded-full bg-warning-100 px-2 py-0.5 text-[10px] font-semibold leading-none text-warning-700 dark:bg-warning-900/30 dark:text-warning-400">
                                {request.status}
                              </span>
                              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 text-secondary-400 dark:text-neutral-500" />
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              )}

              {canViewPatients && (
                <Panel tutorial={tutorialStep("recent-patients", "Recent patients", "Open a recent patient record here or choose View all to search the patient directory.")} title="Recent patients" linkTo="/search" linkLabel="View all">
                  {loading ? (
                    <p className={`m-0 ${emptyRowClass}`}>Loading…</p>
                  ) : recentPatients.length === 0 ? (
                    <p className={`m-0 ${emptyRowClass}`}>No recent patients</p>
                  ) : (
                    <ul className="m-0 list-none divide-y divide-neutral-100 p-0 dark:divide-neutral-700/60">
                      {recentPatients.map((patient) => (
                        <li key={patient.id}>
                          <Link to={`/patient/${patient.id}`} className={rowClass}>
                            <span className="flex min-w-0 items-center gap-2">
                              <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary-100 text-[10px] font-semibold text-primary-950 dark:bg-primary-500/15 dark:text-primary-300">
                                <AccountAvatar userId={patient.id} />
                              </span>
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-semibold text-secondary-800 dark:text-white">{patient.name}</span>
                                <span className={`block truncate text-xs ${mutedClass}`}>
                                  {[patient.identifier, patient.program].filter(Boolean).join(' · ') || '—'}
                                </span>
                              </span>
                            </span>
                            <span className={`shrink-0 whitespace-nowrap text-xs ${mutedClass}`}>{formatShortDate(patient.lastVisit)}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              )}
            </div>
          )}

          {hasSideColumn && (
            <div className="flex min-w-0 flex-col gap-3">
              {showAnnouncements && <DashboardAnnouncements />}

              {canViewAvailability && (
                <Panel tutorial={tutorialStep("availability", "Tomorrow’s availability", "Check the next day’s configured schedules and choose Manage Slots to change clinic availability.")} title="Tomorrow's availability" linkTo="/appointments" linkLabel="Manage slots">
                  {Object.keys(tomorrowAvailability).length === 0 ? (
                    <p className={`m-0 ${emptyRowClass}`}>{loading ? 'Loading…' : 'No schedulers configured'}</p>
                  ) : (
                    <ul className="m-0 list-none space-y-2.5 px-3 py-2.5">
                      {Object.entries(tomorrowAvailability).map(([label, data]) => {
                        const total = Number(data.total) || 0;
                        const booked = Math.max(total - (Number(data.open) || 0), 0);
                        const pct = total > 0 ? (booked / total) * 100 : 0;
                        return (
                          <li key={label}>
                            <div className="flex items-baseline justify-between gap-2 text-xs">
                              <span className="min-w-0 truncate text-secondary-700 dark:text-neutral-200" title={label}>{label}</span>
                              <span className={`shrink-0 tabular-nums ${mutedClass}`}>
                                {loading ? '—' : <><span className="font-semibold text-secondary-800 dark:text-white">{booked}</span> / {total} booked</>}
                              </span>
                            </div>
                            <div
                              role="progressbar"
                              aria-label={`${label} booked`}
                              aria-valuemin={0}
                              aria-valuemax={total}
                              aria-valuenow={booked}
                              className="mt-1 h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700"
                            >
                              <div className="h-full rounded-full bg-[#5999b4] dark:bg-primary-500" style={{ width: `${pct}%` }} />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Panel>
              )}
            </div>
          )}
        </div>
      )}

      {/* Empty dashboard — shown when the user has no dashboard-visible module permissions */}
      {showEmpty && (
        <div className={`${cardClass} flex flex-col items-center justify-center gap-2 px-6 py-12 text-center`}>
          <Lock aria-hidden="true" className="h-7 w-7 text-secondary-300 dark:text-neutral-600" />
          <h2 className="m-0 text-sm font-semibold text-secondary-800 dark:text-white">
            {hasNoPermissionsAtAll ? 'No permissions assigned' : 'No dashboard widgets'}
          </h2>
          <p className={`m-0 max-w-sm text-xs ${mutedClass}`}>
            {hasNoPermissionsAtAll
              ? 'Your account has no module permissions yet. Please contact your administrator to be assigned the appropriate permissions.'
              : "Your assigned modules don't include any dashboard overview panels. Use the sidebar to navigate to the modules you have access to."}
          </p>
        </div>
      )}
    </div>
  );
};

export default StaffDashboard;
