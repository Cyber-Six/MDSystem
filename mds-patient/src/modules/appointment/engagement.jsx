import React, { useEffect, useRef, useState } from 'react';
import { engagementSession, responseLabels, visitLabel } from '@mdsystem/core/services/engagement';
import { axiosRequest } from '../../packages-core-adapter';

const choice = 'rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-600 dark:bg-neutral-800';
function Rating({ visit, topics, submit }) {
  const [topic, setTopic] = useState(topics[0]);
  const [rating, setRating] = useState(0);
  return <fieldset className="space-y-2 py-3">
    <legend className="text-sm font-semibold">{visitLabel(visit)} · {visit.source === 'ticket' ? 'Walk-in' : 'Appointment'} #{visit.id}</legend>
    <select className={choice} aria-label="Rate this aspect" value={topic} onChange={e => setTopic(e.target.value)}>
      {topics.map(t => <option key={t}>{t}</option>)}
    </select>
    <div className="flex flex-wrap gap-2">
      {[1,2,3,4,5].map(n => <button type="button" key={n} aria-label={n + ' out of 5'} aria-pressed={rating === n}
        className={choice + ' aria-pressed:!bg-primary-600 aria-pressed:text-white'} onClick={() => setRating(n)}>{n}</button>)}
      <button type="button" className="rounded-lg bg-primary-600 px-3 py-2 text-sm text-white disabled:opacity-50"
        disabled={!rating} onClick={() => submit(visit,rating,topic)}>Send rating</button>
    </div>
  </fieldset>;
}

export default function Engagement() {
  const [data, setData] = useState(null);
  const session = useRef(null);
  useEffect(() => {
    const active = engagementSession(axiosRequest,setData);
    session.current = active;
    active.refresh();
    window.addEventListener('focus',active.refresh);
    return () => { active.stop(); window.removeEventListener('focus',active.refresh); };
  }, []);
  if (!data || !(data.tasks.length || data.visits.length || data.error || data.notice)) return null;
  return (
    <fieldset disabled={data.busy} className="min-w-0 space-y-3 rounded-2xl border border-neutral-200 bg-white p-4 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">Follow-ups and feedback</h2>
        <button type="button" className={choice} onClick={session.current.refresh}>Refresh</button>
      </div>
      {data.notice && <p role="status">{data.notice}</p>}
      {data.error && <p role="alert">{data.error}</p>}
      {data.tasks.length > 0 && <p className="text-sm">A follow-up is a reminder. Book an appointment separately if needed. Contact requests go to the clinic team.</p>}
      {data.tasks.map(task => <article key={task.id} className="space-y-2 rounded-xl bg-primary-50 p-3 dark:bg-primary-950">
        <strong>{task.kind === 'Missed visit' ? 'Visit follow-up' : task.kind}</strong>
        <div className="text-sm">{visitLabel(task)} {task.contacted_at ? '· Clinic recorded contact' : task.response && '· ' + task.response}</div>
        <div className="flex flex-wrap gap-2">{data.responses.map(r =>
          <button type="button" key={r} className={choice + ' disabled:opacity-50'} disabled={task.response === r && !task.contacted_at}
            onClick={() => { if (r !== 'Declined' || window.confirm('Decline and close this follow-up?')) session.current.respond(task,r); }}>{responseLabels[r]}</button>)}</div>
      </article>)}
      {data.visits.length > 0 && <details>
        <summary className="cursor-pointer text-sm font-semibold">Rate a completed visit ({data.visits.length})</summary>
        <p className="text-xs">Optional · 1 is poor and 5 is excellent. One rating per visit. Staff see a summary by topic.</p>
        {data.visits.map(v => <Rating key={v.source + v.id} visit={v} topics={data.topics} submit={session.current.rate} />)}
      </details>}
    </fieldset>
  );
}
