import { useCallback, useEffect, useRef, useState } from 'react';

export function useRecaptcha(siteKey, step) {
  const container = useRef(null);
  const widgetId = useRef(null);
  const [token, setToken] = useState('');
  const [unavailable, setUnavailable] = useState(false);

  const reset = useCallback(() => {
    setToken('');
    if (widgetId.current !== null) {
      try { window.grecaptcha.reset(widgetId.current); }
      catch { setUnavailable(true); }
    }
  }, []);

  useEffect(() => {
    setToken('');
    setUnavailable(Boolean(step && !siteKey));
    if (!step || !siteKey || !container.current) return;

    const element = container.current;
    const target = document.createElement('div');
    element.appendChild(target);
    let active = true;
    const render = () => {
      if (typeof window.grecaptcha?.render !== 'function') return;
      window.clearInterval(timer);
      window.clearTimeout(timeout);
      try {
        widgetId.current = window.grecaptcha.render(target, {
          sitekey: siteKey,
          size: element.clientWidth < 304 ? 'compact' : 'normal',
          callback: (value) => { if (active) setToken(value); },
          'expired-callback': () => { if (active) setToken(''); },
          'error-callback': () => {
            if (active) {
              setToken('');
              setUnavailable(true);
            }
          },
        });
      } catch {
        setUnavailable(true);
      }
    };
    const timer = window.setInterval(render, 100);
    const timeout = window.setTimeout(() => {
      window.clearInterval(timer);
      setUnavailable(true);
    }, 10000);
    render();

    return () => {
      active = false;
      window.clearInterval(timer);
      window.clearTimeout(timeout);
      widgetId.current = null;
      target.remove();
    };
  }, [siteKey, step]);

  return { container, token, reset, unavailable };
}
