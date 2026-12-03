import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarDays, ChevronRight, Clock, MessageCircle, Pill, ClipboardList } from 'lucide-react';
import { AnnouncementCarousel } from '../anouncement';
import { fetchPatientDashboardData } from './dashboard-service';

// ─── Helpers ──────────────────────────────────────────────────────────────────

// new Date() does not throw on bad input; it returns an Invalid Date
const toValidDate = (raw) => {
  if (!raw) return null;
  // Numeric strings are timestamps in milliseconds
  const d = new Date(typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw);
  return Number.isNaN(d.getTime()) ? null : d;
};

const fmtDate = (raw) => {
  const d = toValidDate(raw);
  if (!d) return '—';
  try {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '—';
  }
};

const fmtDay = (raw) => {
  const d = toValidDate(raw);
  return d ? d.getDate() : '—';
};

const fmtMonth = (raw) => {
  const d = toValidDate(raw);
  return d ? d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase() : '';
};

// Status pill helpers
const STATUS_META = {
  // Appointment
  Pending:            { label: 'Pending',             cls: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' },
  Scheduled:          { label: 'Scheduled',           cls: 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300' },
  InProgress:         { label: 'In Progress',         cls: 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300' },
  Rejected:           { label: 'Rejected',            cls: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300' },
  Completed:          { label: 'Completed',           cls: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300' },
  CancelledByPatient: { label: 'Cancelled',           cls: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300' },
  CancelledByMedical: { label: 'Cancelled',           cls: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300' },
  Expired:            { label: 'Expired',             cls: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300' },
  // Medicine / Record
  Approved:           { label: 'Approved',            cls: 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300' },
  Revision:           { label: 'Revision',            cls: 'bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300' },
  RevisionSubmitted:  { label: 'Rev. Submitted',      cls: 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300' },
  PendingVerification:{ label: 'Pending Verif.',      cls: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' },
  Cancelled:          { label: 'Cancelled',           cls: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300' },
  // Health chat
  Open:               { label: 'Open',                cls: 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300' },
  Ongoing:            { label: 'Ongoing',             cls: 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300' },
  Closed:             { label: 'Closed',              cls: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300' },
};

const StatusPill = ({ status }) => {
  const meta = STATUS_META[status] ?? { label: status, cls: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300' };
  return (
    <span className={`inline-flex shrink-0 items-center px-2.5 py-1 rounded-full text-[11px] font-semibold ${meta.cls}`}>
      {meta.label}
    </span>
  );
};

// Type dot colors
const TYPE_DOT = {
  Appointment:     'bg-primary-500',
  'Medicine Req.': 'bg-emerald-500',
  'Record Update': 'bg-orange-400',
  'Health Chat':   'bg-violet-500',
};

// ─── Data fetching ────────────────────────────────────────────────────────────

const fetchDashboardData = async () => {
  const result = await fetchPatientDashboardData();

  return {
    appointment: result?.appointment ?? null,
    medicineReqs: result?.medicineReqs ?? [],
    updateTicket: result?.updateTicket ?? null,
    chatData: result?.chatData ?? { chats: [], total: 0 },
  };
};

// ─── Sub-components ───────────────────────────────────────────────────────────

// Shared card + heading styles, so every section looks the same
const CARD = 'rounded-2xl bg-white dark:bg-neutral-900 border border-solid border-neutral-200 dark:border-neutral-700 overflow-hidden';
const CARD_HEADER = 'flex items-center justify-between gap-3 px-4 py-3 border-0 border-b border-solid border-neutral-200 dark:border-neutral-700';
const CARD_TITLE = 'm-0 text-base font-bold leading-tight text-neutral-800 dark:text-neutral-100';
const HEADER_LINK = 'inline-flex shrink-0 min-h-[32px] items-center text-xs font-semibold text-primary-600 dark:text-primary-400 hover:text-primary-500 dark:hover:text-primary-300 transition-colors';

// Card heading with a solid icon tile, like the other pages
const CardTitle = ({ icon: Icon, tone, children }) => (
  <div className="flex min-w-0 items-center gap-2.5">
    <span aria-hidden="true" className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white shadow-sm ${tone}`}>
      <Icon className="h-[18px] w-[18px]" />
    </span>
    <h2 className={CARD_TITLE}>{children}</h2>
  </div>
);

const SkeletonLine = ({ w = 'w-full', h = 'h-4' }) => (
  <div className={`${w} ${h} rounded bg-neutral-200 dark:bg-neutral-800 animate-pulse`} />
);

// Each summary card has its own colour (same solid style as the Record Update cards)
const STAT_TONES = {
  amber:  { card: 'border-amber-300 bg-amber-100 hover:border-amber-400 dark:border-amber-800 dark:bg-amber-950 dark:hover:border-amber-600', icon: 'bg-amber-500', label: 'text-amber-800 dark:text-amber-300' },
  blue:   { card: 'border-blue-300 bg-blue-100 hover:border-blue-400 dark:border-blue-800 dark:bg-blue-950 dark:hover:border-blue-600', icon: 'bg-blue-600', label: 'text-blue-800 dark:text-blue-300' },
  green:  { card: 'border-green-300 bg-green-100 hover:border-green-400 dark:border-green-800 dark:bg-green-950 dark:hover:border-green-600', icon: 'bg-green-600', label: 'text-green-800 dark:text-green-300' },
  purple: { card: 'border-purple-300 bg-purple-100 hover:border-purple-400 dark:border-purple-800 dark:bg-purple-950 dark:hover:border-purple-600', icon: 'bg-purple-600', label: 'text-purple-800 dark:text-purple-300' },
};

const StatItem = ({ label, value, detail, attention, loading, to, onClick, tone = 'amber', icon: Icon }) => {
  const highlight = attention && !loading;
  const t = STAT_TONES[tone];
  const cls = `block w-full min-w-0 rounded-xl border border-solid px-4 py-4 sm:py-5 text-left transition-colors ${t.card} ${loading ? 'animate-pulse' : ''}`;
  const body = (
    <>
      <span className="flex items-center gap-2.5">
        {Icon && (
          <span aria-hidden="true" className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white shadow-sm ${t.icon}`}>
            <Icon className="h-5 w-5" />
          </span>
        )}
        <span className={`min-w-0 flex-1 text-[11px] font-semibold uppercase tracking-wide leading-tight ${t.label}`}>{label}</span>
        {highlight && <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-red-500" />}
      </span>
      <span className="mt-3 block text-2xl sm:text-3xl font-bold leading-tight tabular-nums text-neutral-800 dark:text-white">
        {loading ? '—' : value}
      </span>
      <span className="mt-0.5 block truncate text-xs sm:text-sm text-neutral-600 dark:text-neutral-300">{loading ? ' ' : detail}</span>
    </>
  );
  return to
    ? <Link to={to} className={cls}>{body}</Link>
    : <button type="button" onClick={onClick} className={cls}>{body}</button>;
};

// One clickable line per request (opens the same page View did)
const RequestRow = ({ type, title, date, status, onView }) => (
  <li>
    <button
      type="button"
      onClick={onView}
      className="flex w-full min-h-[56px] items-center gap-3 px-4 py-2.5 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/60 active:bg-neutral-100 dark:active:bg-neutral-800 transition-colors"
    >
      <span className={`flex-shrink-0 w-2 h-2 rounded-full ${TYPE_DOT[type] ?? 'bg-neutral-400'}`} />
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">{title}</span>
        <span className="block text-xs text-neutral-400 dark:text-neutral-500 truncate">{type} · {date}</span>
      </span>
      <StatusPill status={status} />
      <ChevronRight aria-hidden="true" className="w-4 h-4 flex-shrink-0 text-neutral-300 dark:text-neutral-600" />
    </button>
  </li>
);

const AppointmentEntry = ({ appointment }) => {
  const dateRaw = appointment.scheduledDate || appointment.created_at;
  return (
    <Link to="/appointments" className="flex items-center gap-3 px-4 py-3 hover:bg-neutral-50 dark:hover:bg-neutral-800/60 active:bg-neutral-100 dark:active:bg-neutral-800 transition-colors">
      {/* date block */}
      <div className="flex-shrink-0 flex flex-col items-center justify-center w-12 h-12 rounded-lg bg-primary-500/15 border border-primary-500/30">
        <span className="text-lg font-bold text-primary-600 dark:text-primary-400 leading-none">{fmtDay(dateRaw)}</span>
        <span className="text-[9px] font-bold text-primary-600/70 dark:text-primary-500/70 uppercase tracking-wider leading-none mt-0.5">{fmtMonth(dateRaw)}</span>
      </div>
      <div className="flex-1 min-w-0">
        <p className="m-0 text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate">
          {appointment.schedulerLabel || appointment.purpose || 'Medical Appointment'}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-neutral-400 dark:text-neutral-500 capitalize">
          <span>{appointment.session ? `${appointment.session} session` : '—'}</span>
          <StatusPill status={appointment.status} />
        </div>
      </div>
    </Link>
  );
};

// ─── Main Component ───────────────────────────────────────────────────────────

const REQUEST_TABS = [
  { key: 'all',        label: 'All'            },
  { key: 'Appointment',  label: 'Appointments'   },
  { key: 'Medicine Req.', label: 'Med Requests'  },
  { key: 'Record Update', label: 'Record Update' },
];

const DashboardHome = ({ firstName }) => {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [requestTab, setRequestTab] = useState('all');

  useEffect(() => {
    let mounted = true;
    fetchDashboardData()
      .then((result) => { if (mounted) { setData(result); setLoading(false); } })
      .catch(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, []);

  // ── Derived values ──────────────────────────────────────────────────────────
  const appointment   = data?.appointment ?? null;
  const medicineReqs  = data?.medicineReqs ?? [];
  const updateTicket  = data?.updateTicket ?? null;
  const chatTotal     = data?.chatData?.total ?? 0;
  const chatChats     = data?.chatData?.chats ?? [];

  const ACTIVE_APPT_STATUSES   = new Set(['Pending', 'Scheduled', 'InProgress']);
  const ACTIVE_MED_STATUSES    = new Set(['Pending', 'InProgress', 'Revision', 'RevisionSubmitted']);
  const ACTIVE_RECORD_STATUSES = new Set(['Pending', 'InProgress', 'Revision', 'RevisionSubmitted']);

  const isActiveAppt = appointment && ACTIVE_APPT_STATUSES.has(appointment.status);

  // counts for stats bar
  const pendingCount = (isActiveAppt ? 1 : 0)
    + medicineReqs.filter(r => ACTIVE_MED_STATUSES.has(r.status)).length
    + (updateTicket && ACTIVE_RECORD_STATUSES.has(updateTicket.status) ? 1 : 0);

  const upcomingCount = appointment && appointment.status === 'Scheduled' ? 1 : 0;
  const medCount      = medicineReqs.length;
  const chatCount     = chatTotal;
  const activeMedCount = medicineReqs.filter(r => ACTIVE_MED_STATUSES.has(r.status)).length;
  const openChatCount  = chatChats.filter(c => c.status === 'Open' || c.status === 'Ongoing').length;

  // pending requests list
  const pendingList = [];
  if (appointment) {
    pendingList.push({
      key: 'appt',
      type: 'Appointment',
      title: appointment.schedulerLabel || appointment.purpose || 'Medical Appointment',
      date: fmtDate(appointment.scheduledDate || appointment.created_at),
      status: appointment.status,
      canCancel: ['Pending'].includes(appointment.status),
      onView: () => navigate('/appointments'),
      onCancel: () => navigate('/appointments'),
    });
  }
  medicineReqs.slice(0, 3).forEach((r) => {
    pendingList.push({
      key: `med-${r.id}`,
      type: 'Medicine Req.',
      title: r.purpose || 'Medicine Request',
      date: fmtDate(r.created_at),
      status: r.status,
      canCancel: false,
      onView: () => navigate('/medicine-request'),
      onCancel: null,
    });
  });
  if (updateTicket) {
    pendingList.push({
      key: 'record',
      type: 'Record Update',
      title: `Record Update (${updateTicket.scope ?? 'Both'})`,
      date: fmtDate(updateTicket.created_at),
      status: updateTicket.status === 'Pending' ? 'PendingVerification' : updateTicket.status,
      canCancel: false,
      onView: () => navigate('/record-update'),
      onCancel: null,
    });
  }

  // upcoming appointments (only scheduled)
  const upcomingAppts = appointment && appointment.status === 'Scheduled' ? [appointment] : [];

  // active health chats (open/ongoing)
  const activeChats = chatChats.filter(c => c.status === 'Open' || c.status === 'Ongoing').slice(0, 3);

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  const scrollToRequests = () => {
    document.getElementById('recent-requests')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const filteredRequests = requestTab === 'all' ? pendingList : pendingList.filter(r => r.type === requestTab);

  /*
    Layout: two columns on large screens. Below lg the column wrappers use
    `contents`, so the cards stack in the order that matters most on a phone:
    upcoming appointment → announcements → requests → chats.
  */
  return (
    <div className="space-y-4 sm:space-y-5">

      {/* ── Greeting ──────────────────────────────────────────────────────── */}
      <header>
        <h1 className="m-0 text-xl sm:text-2xl font-bold leading-tight text-neutral-900 dark:text-white">
          {firstName ? <>Hey, <span className="text-primary-500 dark:text-primary-400">{firstName}</span>!</> : 'Welcome back.'}
        </h1>
        <p className="m-0 mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">{today}</p>
      </header>

      {/* ── Stat cards ────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatItem label="Pending requests" value={pendingCount} detail={pendingCount > 0 ? 'Waiting' : 'Nothing waiting'} attention={pendingCount > 0} loading={loading} onClick={scrollToRequests} tone="amber" icon={Clock} />
        <StatItem label="Upcoming visits" value={upcomingCount} detail={upcomingCount > 0 ? 'Scheduled' : 'None scheduled'} loading={loading} to="/appointments" tone="blue" icon={CalendarDays} />
        <StatItem label="Medicine requests" value={medCount} detail={activeMedCount > 0 ? `${activeMedCount} in progress` : 'None in progress'} loading={loading} to="/medicine-request" tone="green" icon={Pill} />
        <StatItem label="Health chats" value={chatCount} detail={openChatCount > 0 ? `${openChatCount} open` : 'None open'} loading={loading} to="/health-chat" tone="purple" icon={MessageCircle} />
      </div>

      <div className="flex flex-col gap-4 sm:gap-5 lg:grid lg:grid-cols-3 lg:items-start">

        {/* ── Left column ───────────────────────────────────────────────────── */}
        <div className="contents lg:block lg:col-span-2 lg:space-y-5">

          {/* Announcements */}
          <div className="order-2 lg:order-none">
            <AnnouncementCarousel />
          </div>

          {/* Recent requests */}
          <section id="recent-requests" className={`${CARD} order-3 lg:order-none scroll-mt-4`}>
            <div className={CARD_HEADER}>
              <CardTitle icon={ClipboardList} tone="bg-primary-500">Recent Requests</CardTitle>
              <span className="text-xs text-neutral-400 dark:text-neutral-500">
                {loading ? '…' : `${filteredRequests.length} item${filteredRequests.length !== 1 ? 's' : ''}`}
              </span>
            </div>

            {/* Text tabs; scroll sideways on narrow screens instead of wrapping */}
            <div
              role="tablist"
              aria-label="Request type"
              className="flex gap-1 overflow-x-auto px-2 border-b border-neutral-200 dark:border-neutral-800 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {REQUEST_TABS.map(tab => {
                const count = tab.key === 'all'
                  ? pendingList.length
                  : pendingList.filter(r => r.type === tab.key).length;
                const active = requestTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setRequestTab(tab.key)}
                    className={`relative flex flex-shrink-0 min-h-[40px] items-center gap-1.5 px-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'text-primary-600 dark:text-primary-400'
                        : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200'
                    }`}
                  >
                    {tab.label}
                    {!loading && count > 0 && (
                      <span className={`inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full text-[10px] font-bold px-1 ${
                        active
                          ? 'bg-primary-500 text-white'
                          : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400'
                      }`}>{count}</span>
                    )}
                    {active && <span className="absolute bottom-0 left-1 right-1 h-0.5 bg-primary-500 rounded-full" />}
                  </button>
                );
              })}
            </div>

            {loading ? (
              <div className="space-y-4 px-4 py-4">
                {[1, 2, 3].map(i => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-2 h-2 rounded-full bg-neutral-200 dark:bg-neutral-800 animate-pulse" />
                    <div className="flex-1 space-y-1.5">
                      <SkeletonLine w="w-48" h="h-4" />
                      <SkeletonLine w="w-24" h="h-3" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredRequests.length === 0 ? (
              <p className="m-0 text-center text-neutral-400 dark:text-neutral-500 text-sm py-8">
                {requestTab === 'all' ? 'No recent requests' : `No ${REQUEST_TABS.find(t => t.key === requestTab)?.label ?? requestTab}`}
              </p>
            ) : (
              <ul className="m-0 p-0 list-none divide-y divide-neutral-100 dark:divide-neutral-800">
                {filteredRequests.map(({ key, ...item }) => <RequestRow key={key} {...item} />)}
              </ul>
            )}
          </section>
        </div>

        {/* ── Right column ──────────────────────────────────────────────────── */}
        <div className="contents lg:block lg:space-y-5">

          {/* Upcoming appointment */}
          <section className={`${CARD} order-1 lg:order-none`}>
            <div className={CARD_HEADER}>
              <CardTitle icon={CalendarDays} tone="bg-blue-600">Upcoming Appointment</CardTitle>
              <Link to="/appointments" className={HEADER_LINK}>View all</Link>
            </div>
            {loading ? (
              <div className="flex items-center gap-3 px-4 py-3">
                <div className="w-12 h-12 rounded-lg bg-neutral-200 dark:bg-neutral-800 animate-pulse flex-shrink-0" />
                <div className="flex-1 space-y-2">
                  <SkeletonLine w="w-40" h="h-4" />
                  <SkeletonLine w="w-24" h="h-3" />
                </div>
              </div>
            ) : upcomingAppts.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <p className="m-0 text-sm text-neutral-400 dark:text-neutral-500">No scheduled appointments</p>
                <Link
                  to="/appointments"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-primary-500 px-4 text-xs font-semibold text-white hover:bg-primary-600 active:bg-primary-700 transition-colors"
                >
                  <CalendarDays aria-hidden="true" className="w-3.5 h-3.5" />
                  {appointment ? 'View appointments' : 'Book appointment'}
                </Link>
              </div>
            ) : (
              upcomingAppts.map(appt => <AppointmentEntry key={appt.id} appointment={appt} />)
            )}
          </section>

          {/* Active health chats */}
          {(loading || activeChats.length > 0) && (
            <section className={`${CARD} order-4 lg:order-none`}>
              <div className={CARD_HEADER}>
                <CardTitle icon={MessageCircle} tone="bg-purple-600">Active Chats</CardTitle>
                <Link to="/health-chat" className={HEADER_LINK}>Open</Link>
              </div>
              {loading ? (
                <div className="space-y-4 px-4 py-4">
                  {[1, 2].map(i => (
                    <div key={i} className="flex items-center gap-3">
                      <div className="w-2 h-2 rounded-full bg-neutral-200 dark:bg-neutral-800 animate-pulse" />
                      <div className="flex-1 space-y-1.5">
                        <SkeletonLine w="w-32" h="h-3.5" />
                        <SkeletonLine w="w-20" h="h-3" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <ul className="m-0 p-0 list-none divide-y divide-neutral-100 dark:divide-neutral-800">
                  {activeChats.map(chat => (
                    <li key={chat.id}>
                      <Link
                        to="/health-chat"
                        className="flex min-h-[52px] items-center gap-3 px-4 py-2.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/60 active:bg-neutral-100 dark:active:bg-neutral-800 transition-colors"
                      >
                        <span className="flex-shrink-0 w-2 h-2 rounded-full bg-violet-500" />
                        <span className="flex-1 min-w-0 text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">{chat.purpose || 'Health Chat'}</span>
                        <StatusPill status={chat.status} />
                        <ChevronRight aria-hidden="true" className="w-4 h-4 flex-shrink-0 text-neutral-300 dark:text-neutral-600" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};

export default DashboardHome;
