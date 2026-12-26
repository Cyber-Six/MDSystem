import React, { useEffect, useState } from 'react';

const activityColors = {
  active: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  pending: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  done: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  attention: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
};

export default function PatientActivity({ items }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const next = Math.min(...items.map(item => Date.parse(item.expiresAt)).filter(time => time > now));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(2147483647, Math.max(0, next - Date.now())));
    return () => clearTimeout(timer);
  }, [items, now]);

  return items.map(({ module, tone, label, expiresAt }) => {
    if (expiresAt && Date.parse(expiresAt) <= now) return null;
    return (
      <span key={module} title={expiresAt ? 'Shown until ' + new Date(expiresAt).toLocaleString() : 'Current status'}
        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${activityColors[tone]}`}>
        {label}
      </span>
    );
  });
}
