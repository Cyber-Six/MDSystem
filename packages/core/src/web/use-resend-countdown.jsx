import { useEffect, useState } from 'react';

export function useResendCountdown() {
  const [deadline, setDeadline] = useState(0);
  const [secondsRemaining, setSecondsRemaining] = useState(0);

  useEffect(() => {
    if (!deadline) return;
    const update = () => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsRemaining(seconds);
      if (!seconds) setDeadline(0);
    };
    const timer = window.setInterval(update, 250);
    update();
    return () => window.clearInterval(timer);
  }, [deadline]);

  function startCountdown(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    setSecondsRemaining(Math.ceil(seconds));
    setDeadline(Date.now() + seconds * 1000);
  }

  return { secondsRemaining, startCountdown };
}
