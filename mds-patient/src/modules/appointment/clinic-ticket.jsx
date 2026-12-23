import React, { useEffect, useState } from 'react';
import { watchClinicQueue, queueMessage } from '@mdsystem/core/services/clinic-queue';
import { axiosRequest } from '../../packages-core-adapter';

export default function ClinicTicket({ subscribe }) {
  const [visit, setVisit] = useState(null);
  const [offline, setOffline] = useState(false);
  useEffect(() => watchClinicQueue({
    subscribe,
    load: async () => (await axiosRequest.get('/clinic-queue/mine')).data,
    receive: data => { setVisit(data.visit); setOffline(false); },
    failed: () => setOffline(true),
  }).stop, [subscribe]);
  if (!visit && !offline) return null;
  return (
    <section role="status" className="rounded-2xl border border-primary-200 bg-primary-50 p-4 text-primary-900 dark:border-primary-700 dark:bg-primary-950 dark:text-primary-100">
      {offline ? 'Live queue unavailable. Check with the clinic desk.' : <>
        <div className="text-sm font-semibold">{visit.clinic} · {visit.lane} queue</div>
        <strong className="text-3xl tabular-nums">{visit.ticket}</strong>
        <p className="m-0 text-sm">{queueMessage(visit)}</p>
      </>}
    </section>
  );
}
