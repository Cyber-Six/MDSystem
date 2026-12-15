import { useEffect, useState } from 'react';

export function useRecaptchaRequired(request, siteKey) {
  const [required, setRequired] = useState(Boolean(siteKey));

  useEffect(() => {
    if (!siteKey) return;
    const controller = new AbortController();
    async function loadStatus() {
      try {
        const { data } = await request.get('/auth/captcha/status', { signal: controller.signal });
        if (!controller.signal.aborted && typeof data?.required === 'boolean') {
          setRequired(data.required);
        }
      } catch {
        // Keep the configured challenge if the status request fails.
      }
    }
    void loadStatus();
    return () => controller.abort();
  }, [request, siteKey]);

  return required;
}
