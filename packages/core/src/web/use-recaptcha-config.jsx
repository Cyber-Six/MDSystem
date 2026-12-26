import { useEffect, useState } from 'react';

export function useRecaptchaConfig(request, buildSiteKey) {
  const [status, setStatus] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    async function loadStatus() {
      try {
        const { data } = await request.get('/auth/captcha/status', { signal: controller.signal });
        if (!controller.signal.aborted && typeof data?.required === 'boolean') {
          setStatus(data);
        }
      } catch {
        // Keep the configured challenge if the status request fails.
      }
    }
    void loadStatus();
    return () => controller.abort();
  }, [request]);

  return {
    required: status?.required ?? Boolean(buildSiteKey),
    siteKey: status?.siteKey || buildSiteKey,
  };
}
