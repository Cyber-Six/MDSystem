import { useCallback, useEffect, useState } from 'react';

export function useResendCooldown() {
  const [availableAt, setAvailableAt] = useState(0);
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const startCooldown = useCallback((seconds: unknown, minimum = 0) => {
    const duration = Math.max(minimum, typeof seconds === 'number' && Number.isFinite(seconds) ? seconds : 0);
    setAvailableAt(Date.now() + duration * 1000);
    setSecondsRemaining(Math.ceil(duration));
  }, []);
  useEffect(() => {
    if (!availableAt) return;
    const update = () => {
      const remaining = Math.max(0, Math.ceil((availableAt - Date.now()) / 1000));
      setSecondsRemaining(remaining);
      if (!remaining) setAvailableAt(0);
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [availableAt]);
  return { secondsRemaining, startCooldown };
}
