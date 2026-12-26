import { useEffect, useState } from 'react';

const manilaDay = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Manila' });

export default function useManilaDay() {
  const [today, setToday] = useState(manilaDay);
  useEffect(() => {
    const update = () => setToday(manilaDay());
    const timer = setInterval(update, 30000);
    window.addEventListener('focus', update);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', update);
    };
  }, []);
  return today;
}
