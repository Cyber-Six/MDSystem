import { useEffect, useState } from 'react';

const MAX_CACHED_IMAGES = 60;
const IDLE_TTL_MS = 30 * 60 * 1000;

export function createAnnouncementImageCache(axiosRequest) {
  const entries = new Map();

  function evict(path, entry) {
    URL.revokeObjectURL(entry.src);
    entries.delete(path);
  }

  function prune() {
    const now = Date.now();
    for (const [path, entry] of entries) {
      if (entry.users === 0 && entry.src && (entry.expiresAt <= now || entries.size > MAX_CACHED_IMAGES)) {
        evict(path, entry);
      }
    }
  }

  return {
    acquire(path) {
      prune();
      let entry = entries.get(path);
      if (!entry) {
        entry = { users: 0, src: null, expiresAt: Infinity };
        entries.set(path, entry);
        entry.ready = axiosRequest.get(path, { responseType: 'blob' }).then(({ data }) => {
          entry.src = URL.createObjectURL(data);
          prune();
          return entry.src;
        }).catch(error => {
          entries.delete(path);
          throw error;
        });
      }
      entry.users += 1;

      return {
        ready: entry.ready,
        release() {
          entry.users -= 1;
          if (entry.users === 0 && entries.get(path) === entry) {
            entry.expiresAt = Date.now() + IDLE_TTL_MS;
            entries.delete(path);
            entries.set(path, entry);
            prune();
          }
        },
      };
    },
  };
}

export default function AuthenticatedAnnouncementImage({ cache, path, hidden = false, fallback = null, ...imageProps }) {
  const [hasBeenShown, setHasBeenShown] = useState(!hidden);
  const [image, setImage] = useState(null);
  const normalizedPath = typeof path === 'string' ? path.trim() : '';

  if (!hidden && !hasBeenShown) setHasBeenShown(true);
  const shouldLoad = Boolean(normalizedPath) && hasBeenShown;

  useEffect(() => {
    if (!shouldLoad) return;

    const { ready, release } = cache.acquire(normalizedPath);
    let cancelled = false;
    ready.then(src => {
      if (!cancelled) setImage({ path: normalizedPath, src });
    }).catch(() => {
      if (!cancelled) setImage(null);
    });

    return () => {
      cancelled = true;
      release();
    };
  }, [cache, normalizedPath, shouldLoad]);

  if (!normalizedPath) return hidden ? null : fallback;
  return (
    <img
      {...imageProps}
      src={image?.path === normalizedPath ? image.src : undefined}
      hidden={hidden}
      loading="lazy"
      decoding="async"
    />
  );
}
