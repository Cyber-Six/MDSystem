import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { watchClinicQueue } from '@mdsystem/core/services/clinic-queue';
import { axiosRequest } from '../../../packages-core-adapter';

const field = 'min-w-0 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm dark:bg-neutral-800 dark:border-neutral-600';
const button = 'rounded-lg px-3 py-2 text-sm font-semibold bg-primary-600 hover:bg-primary-700 text-white disabled:opacity-50';
const labels = { Called: 'Call', Skipped: 'Skip', Triage: 'Start triage', Consultation: 'Start consultation',
  Dispensing: 'Send to dispensing', Completed: 'Finish queue visit', Cancelled: 'Cancel ticket' };
const clinicName = value => value === 'QuezonCity' ? 'Quezon City' : value;
const time = value => new Date(value).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });

export default function ClinicQueue({ arrival, subscribe }) {
  const [config, setConfig] = useState(null);
  const [clinic, setClinic] = useState('');
  const [lane, setLane] = useState('Medical');
  const [day, setDay] = useState('');
  const [identifier, setIdentifier] = useState(arrival?.patientIdentifier ?? '');
  const [slot, setSlot] = useState(arrival?.id ?? null);
  const [priority, setPriority] = useState(false);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [display, setDisplay] = useState(null);
  const [history, setHistory] = useState(false);
  const watcher = useRef(null);

  // Project only ticket numbers. Staff notifications stay on the operator's screen.
  function openDisplay() {
    const popup = window.open('', '_blank', 'popup,width=1024,height=720');
    if (!popup) { setError('Allow the waiting room window in your browser and try again.'); return; }
    popup.opener = null;
    popup.document.title = 'Clinic queue';
    popup.document.body.style.cssText = 'background:#063a39;color:white;font-family:system-ui;text-align:center;margin:0';
    setDisplay(popup);
  }

  useEffect(() => {
    if (!display) return;
    const closed = () => setDisplay(null);
    const close = () => display.close();
    display.addEventListener('pagehide', closed);
    window.addEventListener('pagehide', close);
    return () => {
      display.removeEventListener('pagehide', closed);
      window.removeEventListener('pagehide', close);
      close();
    };
  }, [display]);

  useEffect(() => {
    let live = true;
    axiosRequest.get('/clinic-queue/config').then(({ data }) => {
      if (!live) return;
      setConfig(data);
      setClinic(data.clinics.includes(arrival?.location) ? arrival.location : data.clinics[0] || '');
    }).catch(() => { if (live) setError('Unable to load clinic access. Reopen the tab to retry.'); });
    return () => { live = false; };
  }, [arrival]);

  useEffect(() => {
    if (!clinic) return;
    setReady(false);
    setRows([]);
    setError('');
    setNotice('');
    watcher.current = watchClinicQueue({
      refreshMs: config.refreshMs, subscribe,
      load: async () => (await axiosRequest.get('/clinic-queue', { params: { clinic, lane, day: day || undefined } })).data,
      receive: tickets => { setRows(tickets); setReady(true); },
      failed: () => { setReady(false); setRows([]); setError('Board unavailable. Check permissions or refresh.'); },
    });
    return watcher.current.stop;
  }, [config, clinic, lane, day, subscribe]);

  async function submit(action, payload) {
    if (busy || !ready || day) return;
    if (payload.state === 'Cancelled' && !window.confirm('Cancel this queue ticket? The appointment will stay unchanged.')) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const { data } = await axiosRequest.post('/clinic-queue/' + action, { clinic, lane, ...payload });
      setNotice(data.ticket + ' · ' + data.state);
      if (action === 'issue') { setIdentifier(''); setSlot(null); setPriority(false); }
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to update the queue. Check the board before retrying.');
    } finally {
      setBusy(false);
      watcher.current?.refresh();
    }
  }

  if (!clinic) return <p role="status" className="p-4">{error || (config ? 'No clinic queues available for this account.' : 'Loading clinics…')}</p>;
  const waiting = rows.filter(r => r.state === 'Waiting');
  const called = rows.filter(r => r.state === 'Called').sort((a,b) => Date.parse(b.updated) - Date.parse(a.updated));
  const waits = rows.filter(r => r.wait !== null);
  const average = waits.length ? Math.round(waits.reduce((sum,r) => sum + r.wait, 0) / waits.length) + ' min' : '—';
  const visible = day || history ? rows : rows.filter(row => row.actions.length);
  const projection = display && !display.closed && createPortal(
    <main style={{ padding: '8vh 4vw' }}>
      <h1 style={{ fontSize: 'clamp(24px,4vw,60px)' }}>{clinicName(clinic)} ? {lane}</h1>
      <p style={{ fontSize: '2rem' }}>Now calling</p>
      <div aria-live="polite" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center',
        gap: '3vw', fontSize: 'clamp(60px,12vw,200px)', fontWeight: 700 }}>
        {ready ? called.length ? called.map(r => <span key={r.id}>{r.ticket}</span>) : '?' : 'Reconnecting?'}
      </div>
      <p style={{ fontSize: '1.5rem' }}>Please go to the clinic desk when your number appears.</p>
    </main>, display.document.body
  );
  return (
    <section className="space-y-4 py-4 text-neutral-900 dark:text-neutral-100">
      {projection}
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-semibold">Clinic
          <select className={field} disabled={busy || !!display || Boolean(slot && arrival?.location)} value={clinic} onChange={e => setClinic(e.target.value)}>
            {config.clinics.map(c => <option key={c} value={c}>{clinicName(c)}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold">Service
          <select className={field} disabled={busy || !!display} value={lane} onChange={e => setLane(e.target.value)}>
            {config.lanes.map(l => <option key={l}>{l}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold">History · Manila date
          <input type="date" className={field} disabled={busy || !!display} value={day} onChange={e => setDay(e.target.value)} />
        </label>
        {day ? <button className={button} onClick={() => setDay('')}>Back to live queue</button>
          : display ? <button className={field} onClick={() => setDisplay(null)}>Exit display</button>
          : <button className={field} disabled={busy || !ready} onClick={openDisplay}>Waiting room display</button>}
        <button className={field} onClick={() => { setError(''); watcher.current.refresh(); }}>Refresh</button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['Waiting', waiting.length], ['Called', called.length], ['Completed', rows.filter(r => r.state === 'Completed').length], ['Avg. to first call', average]].map(([label,value]) =>
          <div key={label} className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-700">
            <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">{label}</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{ready ? value : '—'}</div>
          </div>)}
      </div>
      {!day && <form className="flex flex-wrap items-center gap-3 rounded-xl bg-primary-50 p-4 dark:bg-primary-950"
        onSubmit={e => { e.preventDefault(); submit('issue', { identifier: Number(identifier), priority, slot: slot ? Number(slot) : null }); }}>
        <strong>{slot ? 'Appointment #' + slot : 'Walk-in'}</strong>
        <input className={field} aria-label="Student or employee ID" placeholder="Student or employee ID" inputMode="numeric"
          required pattern="[0-9]{1,10}" disabled={busy || Boolean(slot)} value={identifier} onChange={e => setIdentifier(e.target.value)} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={busy} checked={priority} onChange={e => setPriority(e.target.checked)} />Priority</label>
        <button className={button} disabled={!ready || busy || !identifier}>Issue ticket</button>
        {slot && <button type="button" disabled={busy} className={field} onClick={() => { setSlot(null); setIdentifier(''); setPriority(false); }}>Clear booking</button>}
        {!slot && <p className="m-0 w-full text-xs">For booked visits, record attendance and open the in-progress appointment to add it here.</p>}
      </form>}
      {error && <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-300">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span role="status" className="font-semibold">{notice || (day ? 'Daily history' : 'Live queue')}</span>
        {!day && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={history} onChange={e => setHistory(e.target.checked)} />Include closed tickets</label>}
      </div>
      <div className="divide-y divide-neutral-200 dark:divide-neutral-700">
        {visible.map(r => <article key={r.id} className="flex flex-wrap items-center gap-3 py-3">
          <strong className="min-w-20 text-xl tabular-nums">{r.ticket}</strong>
          <div className="mr-auto text-sm">
            <div className="font-semibold">{r.state}{r.priority && <span className="ml-2 rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-900">Priority</span>}</div>
            <div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{r.booked ? 'Appointment' : 'Walk-in'} · {time(r.entered)}</div>
          </div>
          {!day && r.actions.map(state => <button key={state} className={state === 'Called' ? button : field} disabled={busy || !ready}
            onClick={() => submit('transition', { id: r.id, version: r.version, state })}>
            {state === 'Called' && r.state !== 'Waiting' ? 'Recall' : labels[state]}
          </button>)}
        </article>)}
        {!visible.length && <p className="py-8 text-center text-sm">{ready ? 'No tickets in this view.' : 'Waiting for the board…'}</p>}
      </div>
    </section>
  );
}
