import React from 'react';

const field = 'rounded-lg border border-neutral-300 bg-white px-3 py-2 dark:bg-neutral-900 dark:border-neutral-600';
const cronPresets = {
  '*/5 * * * *': 'Every five minutes',
  '*/15 * * * *': 'Every 15 minutes',
  '0 * * * *': 'Hourly',
  '0 6 * * *': 'Daily at 6 AM',
  '0 6 * * 1': 'Mondays at 6 AM',
};

const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = value => String(value).padStart(2, '0');

export function describePattern(pattern) {
  if (cronPresets[pattern]) return cronPresets[pattern];
  const [minute, hour, day, month, weekday] = pattern.split(' ');
  if (/^\*\/\d+$/.test(minute) && hour === '*' && day === '*' && month === '*' && weekday === '*')
    return `Every ${minute.slice(2)} minutes`;
  if (/^\d+$/.test(minute) && hour === '*' && day === '*' && month === '*' && weekday === '*')
    return `Every hour at minute ${pad(minute)}`;
  if (/^\d+$/.test(minute) && /^\d+$/.test(hour) && month === '*') {
    const time = `${pad(hour)}:${pad(minute)}`;
    if (day === '*' && weekday === '*') return `Every day at ${time}`;
    if (day === '*' && /^[0-6]$/.test(weekday)) return `Every ${weekdays[Number(weekday)]} at ${time}`;
    if (/^\d+$/.test(day) && weekday === '*') return `Day ${day} of every month at ${time}`;
  }
  return 'Custom schedule (existing timing preserved)';
}

export default function TimePattern({ pattern, onChange }) {
  const [minute, hour, day, month, weekday] = pattern.split(' ');
  let frequency = 'custom';
  if (month === '*' && day === '*' && weekday === '*' && hour === '*' && /^\*\/\d+$/.test(minute)) frequency = 'minutes';
  else if (month === '*' && day === '*' && weekday === '*' && hour === '*' && /^\d+$/.test(minute)) frequency = 'hourly';
  else if (month === '*' && /^\d+$/.test(hour) && /^\d+$/.test(minute)) {
    if (day === '*' && weekday === '*') frequency = 'daily';
    else if (day === '*' && /^[0-6]$/.test(weekday)) frequency = 'weekly';
    else if (/^\d+$/.test(day) && weekday === '*') frequency = 'monthly';
  }
  const time = /^\d+$/.test(hour) && /^\d+$/.test(minute) ? `${pad(hour)}:${pad(minute)}` : '06:00';
  function choose(value) {
    const defaults = { minutes: '*/15 * * * *', hourly: '0 * * * *', daily: '0 6 * * *',
      weekly: '0 6 * * 1', monthly: '0 6 1 * *' };
    onChange(defaults[value]);
  }
  function changeTime(value) {
    const [h, m] = value.split(':');
    onChange(`${Number(m)} ${Number(h)} ${day} * ${weekday}`);
  }
  return <div className="flex flex-wrap items-end gap-3">
    <label className="grid gap-1">Repeat
      <select className={field} value={frequency} onChange={e => choose(e.target.value)}>
        {frequency === 'custom' && <option value="custom">Existing custom schedule</option>}
        <option value="minutes">Every few minutes</option><option value="hourly">Every hour</option>
        <option value="daily">Every day</option><option value="weekly">Every week</option><option value="monthly">Every month</option>
      </select>
    </label>
    {frequency === 'minutes' && <label className="grid gap-1">Interval
      <select className={field} value={minute.slice(2)} onChange={e => onChange(`*/${e.target.value} * * * *`)}>
        {[1,2,3,4,5,6,10,12,15,20,30].map(n => <option key={n} value={n}>{n} minutes</option>)}
        {![1,2,3,4,5,6,10,12,15,20,30].includes(Number(minute.slice(2))) && <option value={minute.slice(2)}>{minute.slice(2)} minutes</option>}
      </select>
    </label>}
    {frequency === 'hourly' && <label className="grid gap-1">Minute of the hour
      <input className={field} type="number" min="0" max="59" required value={minute}
        onChange={e => { if (e.target.value !== '') onChange(`${e.target.value} * * * *`); }} />
    </label>}
    {['daily', 'weekly', 'monthly'].includes(frequency) && <>
      {frequency === 'weekly' && <label className="grid gap-1">Day
        <select className={field} value={weekday} onChange={e => onChange(`${minute} ${hour} * * ${e.target.value}`)}>
          {weekdays.map((name, index) => <option key={name} value={index}>{name}</option>)}
        </select>
      </label>}
      {frequency === 'monthly' && <label className="grid gap-1">Day of month
        <select className={field} value={day} onChange={e => onChange(`${minute} ${hour} ${e.target.value} * *`)}>
          {Array.from({ length: 31 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}
        </select>
      </label>}
      <label className="grid gap-1">Time (Manila)
        <input type="time" required className={field} value={time} onChange={e => { if (e.target.value) changeTime(e.target.value); }} />
      </label>
    </>}
    {frequency === 'custom' && <p className="text-xs">Existing timing is preserved. Choose a repeat option to change it.</p>}
  </div>;
}

