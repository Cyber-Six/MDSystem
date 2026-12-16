import { usePatientRefresh } from '../../components/layout/patient-refresh';
import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarDays, Check, ChevronDown, ChevronRight, Clock, ListFilter, MessageCircle, Pill, ClipboardList } from 'lucide-react';
import { AnnouncementCarousel } from '../anouncement';
import { fetchPatientDashboardData } from './dashboard-service';
import { getRequestedDocuments } from '../../services/documents-service';
import { getUpdateTicketStatus } from '../record-forms/update-record/update-record-service';
import { usePatientNotifications } from '../notification/notification-context';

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
  DocumentPending:    { label: 'Under review',        cls: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' },
  Scheduled:          { label: 'Scheduled',           cls: 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300' },
  InProgress:         { label: 'In Progress',         cls: 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300' },
  Rejected:           { label: 'Rejected',            cls: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300' },
  Completed:          { label: 'Completed',           cls: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300' },
  CancelledByPatient: { label: 'Cancelled',           cls: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300' },
  CancelledByMedical: { label: 'Cancelled',           cls: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300' },
  Expired:            { label: 'Expired',             cls: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300' },
  // Medicine / Record
  Approved:           { label: 'Approved',            cls: 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300' },
  Revision:           { label: 'Revision',            cls: 'bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300' },
  RevisionSubmitted:  { label: 'Rev. Submitted',      cls: 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300' },
  PendingVerification:{ label: 'Pending Verif.',      cls: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' },
  Cancelled:          { label: 'Cancelled',           cls: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300' },
  // Health chat
  Open:               { label: 'Pending',             cls: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' },
  Ongoing:            { label: 'Active',              cls: 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300' },
  Closed:             { label: 'Closed',              cls: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300' },
};

const StatusPill = ({ status }) => {
  const meta = STATUS_META[status] ?? { label: status, cls: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300' };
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
  Document: 'bg-blue-500',
};

// ─── Data fetching ────────────────────────────────────────────────────────────

const fetchDashboardData = async () => {
  const [result, documents, tickets] = await Promise.all([fetchPatientDashboardData(), getRequestedDocuments(), getUpdateTicketStatus({ strict: true, all: true })]);

  return {
    appointment: result?.appointment ?? null,
    medicineReqs: result?.medicineReqs ?? [],
    updateTicket: result?.updateTicket ?? null,
    chatData: result?.chatData ?? { chats: [], total: 0 },
    documents,
    tickets: Array.isArray(tickets) ? tickets : [],
  };
};

// ─── Sub-components ───────────────────────────────────────────────────────────

// Shared card + heading styles, so every section looks the same
const CARD = 'rounded-2xl bg-white dark:bg-neutral-800 border border-solid border-neutral-200 dark:border-neutral-700 overflow-hidden';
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
  <div className={`${w} ${h} rounded bg-neutral-200 dark:bg-neutral-700 animate-pulse`} />
);

// Each summary card has its own colour (same solid style as the Record Update cards)
const STAT_TONES = {
  amber:  { card: 'border-amber-300 bg-amber-100 hover:border-amber-400 dark:border-neutral-600 dark:bg-neutral-800 dark:hover:border-primary-400', icon: 'bg-amber-500', label: 'text-amber-800 dark:text-amber-300' },
  blue:   { card: 'border-blue-300 bg-blue-100 hover:border-blue-400 dark:border-neutral-600 dark:bg-neutral-800 dark:hover:border-primary-400', icon: 'bg-blue-600', label: 'text-blue-800 dark:text-blue-300' },
  green:  { card: 'border-green-300 bg-green-100 hover:border-green-400 dark:border-neutral-600 dark:bg-neutral-800 dark:hover:border-primary-400', icon: 'bg-green-600', label: 'text-green-800 dark:text-green-300' },
  purple: { card: 'border-purple-300 bg-purple-100 hover:border-purple-400 dark:border-neutral-600 dark:bg-neutral-800 dark:hover:border-primary-400', icon: 'bg-purple-600', label: 'text-purple-800 dark:text-purple-300' },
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
      className="flex w-full min-h-[56px] items-center gap-3 px-4 py-2.5 text-left hover:bg-neutral-50 dark:hover:bg-neutral-600/60 active:bg-neutral-100 dark:active:bg-neutral-800 transition-colors"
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
    <Link to="/appointments" className="flex items-center gap-3 px-4 py-3 hover:bg-neutral-50 dark:hover:bg-neutral-600/60 active:bg-neutral-100 dark:active:bg-neutral-800 transition-colors">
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
  { key: 'Health Chat', label: 'Health Chats' },
  { key: 'Document', label: 'Documents' },
];

/** Phone-only replacement for the request tabs, so no option is cut off. */
function RequestDropdown({ options, value, countFor, onChange }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const current = options.find((o) => o.key === value) || options[0];

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const badge = (key, active) => {
    const count = countFor(key);
    if (!count) return null;
    return (
      <span className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold ${
        active ? 'bg-primary-500 text-white dark:text-neutral-900' : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-700 dark:text-neutral-400'
      }`}>{count}</span>
    );
  };

  return (
    <div ref={rootRef} className="relative shrink-0 sm:hidden">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Request type: ${current.label}`}
        onClick={() => setOpen((v) => !v)}
        className={`flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-solid bg-white px-2.5 text-xs transition-colors dark:bg-neutral-800 ${
          open ? 'border-primary-500 ring-2 ring-primary-500/20' : 'border-neutral-300 dark:border-neutral-600'
        }`}
      >
        <ListFilter aria-hidden="true" className="h-4 w-4 shrink-0 text-primary-500" />
        <span className="font-semibold text-neutral-800 dark:text-neutral-100">{current.label}</span>
        {badge(current.key, true)}
        <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 text-neutral-500 transition-transform dark:text-neutral-400 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <ul
          role="listbox"
          aria-label="Request type"
          className="absolute right-0 top-full z-30 m-0 mt-2 w-48 list-none space-y-0.5 rounded-xl border border-solid border-neutral-200 bg-white p-1.5 shadow-xl dark:border-neutral-700 dark:bg-neutral-800"
        >
          {options.map(({ key, label }) => {
            const selected = key === value;
            return (
              <li key={key} role="option" aria-selected={selected}>
                <button
                  type="button"
                  onClick={() => { onChange(key); setOpen(false); }}
                  className={`flex min-h-[40px] w-full cursor-pointer items-center gap-2 rounded-lg border-0 px-3 text-left text-sm transition-colors ${
                    selected
                      ? 'bg-neutral-100 font-semibold text-neutral-800 dark:bg-neutral-700 dark:text-neutral-100'
                      : 'bg-transparent text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-600'
                  }`}
                >
                  {label}
                  {badge(key, false)}
                  <Check aria-hidden="true" className={`ml-auto h-4 w-4 shrink-0 text-primary-500 ${selected ? '' : 'invisible'}`} strokeWidth={3} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}


const DashboardHome = ({ firstName }) => {
  const navigate = useNavigate();
  const { subscribe } = usePatientNotifications();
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

  usePatientRefresh(async () => setData(await fetchDashboardData()));

  useEffect(() => {
    let active = true;
    const refresh = () => { fetchDashboardData().then(result => { if (active) setData(result); }).catch(() => {}); };
    const events = ['appointment:responded', 'appointment:attendance-recorded', 'medicine:request:approved', 'medicine:request:rejected', 'medicine:request:cancelled', 'medicine:request:pending', 'medicine:request:dispensed', 'healthchat:ticket-approved', 'healthchat:ticket-rejected', 'healthchat:ticket-closed', 'document:requested', 'document:approved', 'document:rejected', 'document:cancelled', 'document:archived', 'record:statusInvalidated'];
    const unsubscribers = events.map(event => subscribe(event, refresh));
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => { active = false; unsubscribers.forEach(unsubscribe => unsubscribe()); window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [subscribe]);

  // ── Derived values ──────────────────────────────────────────────────────────
  const appointment   = data?.appointment ?? null;
  const medicineReqs  = data?.medicineReqs ?? [];
  const documents     = data?.documents ?? [];
  const tickets       = data?.tickets ?? [];
  const chatChats     = data?.chatData?.chats ?? [];

  const ACTIVE_MED_STATUSES    = new Set(['Pending', 'InProgress', 'Revision', 'RevisionSubmitted']);
  const ACTIVE_RECORD_STATUSES = new Set(['Pending', 'InProgress', 'Revision', 'RevisionSubmitted']);

  const isActiveAppt = appointment && appointment.status === 'Pending';

  // counts for stats bar
  const pendingCount = (isActiveAppt ? 1 : 0)
    + medicineReqs.filter(r => ACTIVE_MED_STATUSES.has(r.status)).length
    + tickets.filter(ticket => ACTIVE_RECORD_STATUSES.has(ticket.status)).length
    + chatChats.filter(chat => chat.status === 'Open').length
    + documents.filter(doc => ['Requested', 'Pending'].includes(doc.submission?.status)).length;

  const upcomingCount = appointment && appointment.status === 'Scheduled' ? 1 : 0;
  const activeMedCount = medicineReqs.filter(r => ACTIVE_MED_STATUSES.has(r.status)).length;
  const openChatCount  = chatChats.filter(c => c.status === 'Open' || c.status === 'Ongoing').length;
  const medCount = activeMedCount;
  const chatCount = openChatCount;

  // pending requests list
  const pendingList = [];
  if (appointment && ['Pending', 'Scheduled', 'InProgress'].includes(appointment.status)) {
    pendingList.push({
      key: 'appt',
      sortDate: appointment.created_at,
      type: 'Appointment',
      title: appointment.schedulerLabel || appointment.purpose || 'Medical Appointment',
      date: fmtDate(appointment.scheduledDate || appointment.created_at),
      status: appointment.status,
      canCancel: ['Pending'].includes(appointment.status),
      onView: () => navigate('/appointments'),
      onCancel: () => navigate('/appointments'),
    });
  }
  medicineReqs.filter(request => ACTIVE_MED_STATUSES.has(request.status)).slice(0, 1).forEach((r) => {
    pendingList.push({
      key: `med-${r.id}`,
      sortDate: r.created_at,
      type: 'Medicine Req.',
      title: r.purpose || 'Medicine Request',
      date: fmtDate(r.created_at),
      status: r.status,
      canCancel: false,
      onView: () => navigate('/medicine-request'),
      onCancel: null,
    });
  });
  const displayedTickets = tickets.filter(ticket => ACTIVE_RECORD_STATUSES.has(ticket.status));
  displayedTickets.slice(0, 1).forEach(ticket => {
    pendingList.push({
      key: `record-${ticket.id}`,
      sortDate: ticket.created_at,
      type: 'Record Update',
      title: `Record Update (${ticket.scope ?? 'Both'})`,
      date: fmtDate(ticket.created_at),
      status: ticket.status === 'Pending' ? 'PendingVerification' : ticket.status,
      canCancel: false,
      onView: () => navigate('/record-update'),
      onCancel: null,
    });
  });
  chatChats.filter(chat => ['Open', 'Ongoing'].includes(chat.status)).slice(0, 1).forEach(chat => pendingList.push({ key: `chat-${chat.id}`, sortDate: chat.session_start, type: 'Health Chat', title: chat.purpose || 'Health Chat', date: fmtDate(chat.session_start), status: chat.status, onView: () => navigate('/health-chat') }));
  const activeDocuments = documents.filter(doc => ['Requested', 'Pending'].includes(doc.submission?.status)).sort((a, b) => (toValidDate(b.submission.submittedAt)?.getTime() || 0) - (toValidDate(a.submission.submittedAt)?.getTime() || 0) || Number(b.submission.id) - Number(a.submission.id));
  ['Requested', 'Pending'].forEach(status => {
    const doc = activeDocuments.find(item => item.submission.status === status);
    if (doc) pendingList.push({ key: `document-${doc.submission.id}`, sortDate: doc.submission.submittedAt, type: 'Document', title: doc.label, date: fmtDate(doc.submission.submittedAt), status: status === 'Pending' ? 'DocumentPending' : status, onView: () => navigate('/my-documents') });
  });
  pendingList.sort((a, b) => (toValidDate(b.sortDate)?.getTime() || 0) - (toValidDate(a.sortDate)?.getTime() || 0));

  // upcoming appointments (only scheduled)
  const upcomingAppts = appointment && appointment.status === 'Scheduled' ? [appointment] : [];

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  const scrollToRequests = () => {
    document.getElementById('recent-requests')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const filteredRequests = requestTab === 'all' ? pendingList : pendingList.filter(r => r.type === requestTab);

  /*
    Layout: two columns on large screens. Below lg the column wrappers use
    `contents`, so the cards stack in the order that matters most on a phone:
    upcoming appointment → announcements → requests.
  */
  // Side cards only appear when they have something to show (skeletons while loading).
  const showAppointment = loading || upcomingAppts.length > 0;
  const hasSideColumn = showAppointment;

  if (!loading && !data) {
    return <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
      <p className="m-0">Your dashboard could not be loaded.</p>
      <button type="button" className="mt-3 rounded-full bg-primary-500 px-4 py-2 font-semibold text-neutral-900" onClick={() => { setLoading(true); fetchDashboardData().then(setData).finally(() => setLoading(false)).catch(() => {}); }}>Try again</button>
    </div>;
  }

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
        <div className={`contents lg:block lg:space-y-5 ${hasSideColumn ? 'lg:col-span-2' : 'lg:col-span-3'}`}>

          {/* Announcements */}
          <div className="order-2 lg:order-none">
            <AnnouncementCarousel />
          </div>

          {/* Recent requests */}
          <section id="recent-requests" className={`${CARD} order-3 lg:order-none scroll-mt-4 max-sm:overflow-visible`}>
            <div className={CARD_HEADER}>
              <CardTitle icon={ClipboardList} tone="bg-primary-500">Recent Requests</CardTitle>
              <span className="hidden sm:inline text-xs text-neutral-400 dark:text-neutral-500">
                {loading ? '…' : `${filteredRequests.length} item${filteredRequests.length !== 1 ? 's' : ''}`}
              </span>
              <RequestDropdown
                options={REQUEST_TABS}
                value={requestTab}
                onChange={setRequestTab}
                countFor={(key) => {
                  if (loading) return 0;
                  return key === 'all' ? pendingList.length : pendingList.filter(r => r.type === key).length;
                }}
              />
            </div>

            {/* Text tabs on wider screens; phones use the dropdown in the header */}
            <div
              role="tablist"
              aria-label="Request type"
              className="hidden sm:flex gap-1 overflow-x-auto px-2 border-b border-neutral-200 dark:border-neutral-700 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
                          ? 'bg-primary-500 text-white dark:text-neutral-900'
                          : 'bg-neutral-100 dark:bg-neutral-700 text-neutral-500 dark:text-neutral-400'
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
                    <div className="w-2 h-2 rounded-full bg-neutral-200 dark:bg-neutral-700 animate-pulse" />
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
              <ul className="m-0 p-0 list-none divide-y divide-neutral-100 dark:divide-neutral-700">
                {filteredRequests.map(({ key, ...item }) => <RequestRow key={key} {...item} />)}
              </ul>
            )}
          </section>
        </div>

        {/* ── Right column ──────────────────────────────────────────────────── */}
        {hasSideColumn && (
        <div className="contents lg:block lg:space-y-5">

          {/* Upcoming appointment */}
          {showAppointment && (
          <section className={`${CARD} order-1 lg:order-none`}>
            <div className={CARD_HEADER}>
              <CardTitle icon={CalendarDays} tone="bg-blue-600">Upcoming Appointment</CardTitle>
              <Link to="/appointments" className={HEADER_LINK}>View all</Link>
            </div>
            {loading ? (
              <div className="flex items-center gap-3 px-4 py-3">
                <div className="w-12 h-12 rounded-lg bg-neutral-200 dark:bg-neutral-700 animate-pulse flex-shrink-0" />
                <div className="flex-1 space-y-2">
                  <SkeletonLine w="w-40" h="h-4" />
                  <SkeletonLine w="w-24" h="h-3" />
                </div>
              </div>
            ) : (
              upcomingAppts.map(appt => <AppointmentEntry key={appt.id} appointment={appt} />)
            )}
          </section>
          )}

        </div>
        )}
      </div>
    </div>
  );
};

export default DashboardHome;
