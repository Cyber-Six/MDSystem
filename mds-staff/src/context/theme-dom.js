/**
 * Theme ↔ DOM plumbing, shared by the settings context and the Settings page's live
 * preview so the two can never disagree about what is on <html>.
 *
 * Kept out of settings-context.jsx on purpose: that file exports components, and mixing
 * component and non-component exports breaks React Fast Refresh.
 */

/**
 * The full settings object is namespaced per user behind a hashed localStorage key, which
 * the inline boot script in index.html cannot derive. Mirror just the theme choice to a
 * stable key so the first paint already matches the saved theme instead of defaulting to
 * the OS preference and then visibly flipping once React mounts.
 */
const THEME_MODE_MIRROR_KEY = 'staff_themeMode';

export function mirrorThemeMode(themeMode) {
  try {
    localStorage.setItem(THEME_MODE_MIRROR_KEY, themeMode);
  } catch {
    // storage full or blocked — the boot script falls back to the OS preference
  }
}

/** Resolve a themeMode ('light' | 'dark' | 'system') to a boolean. */
export function resolveIsDark(themeMode) {
  if (themeMode === 'dark') return true;
  if (themeMode === 'light') return false;
  return typeof window !== 'undefined'
    && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

// The most recently requested value. View-transition update callbacks run
// asynchronously, and a newer request skips an older in-flight transition, so every
// callback applies the LATEST request rather than its own captured argument. The final
// state is always the last call, whatever order the callbacks land in.
let requestedIsDark = null;

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Single source of truth for putting the theme on <html>.
 *
 * WHY NOT per-element CSS transitions (the previous approach): transitioning
 * background/color/border/shadow on every element makes the browser repaint the whole
 * page on every animation frame. On heavy pages (calendar, inventory tables, the blurred
 * announcement image) frames stretched past 100ms, so the 240ms fade showed only 2–3
 * frames — each a visibly half-switched page (light surfaces with dark-mode text, etc.).
 *
 * Instead the class flips ATOMICALLY — no element is ever in-between themes. Where the
 * View Transitions API exists, the flip is wrapped in one: the browser snapshots the old
 * and new page and cross-fades the two images on the compositor, which stays smooth even
 * while the main thread is busy. Elsewhere (or with reduced motion) it switches instantly.
 *
 * @param {boolean} isDark
 * @returns {() => void} cleanup (kept for effect-API compatibility; nothing to undo)
 */
export function applyThemeClass(isDark) {
  if (typeof document === 'undefined') return () => {};

  const root = document.documentElement;
  requestedIsDark = isDark;

  // Already showing this theme (e.g. first mount after the boot script, or a no-op
  // re-render): don't pay for a snapshot or play a fade over an unchanged page.
  if (root.classList.contains('dark') === isDark) return () => {};

  const flip = () => {
    // Suppress every element's own transitions for this single style pass, force the
    // pass, then re-enable. Values have already changed by then, so re-enabling starts
    // no fades. (Same technique as next-themes' disableTransitionOnChange.)
    root.classList.add('theme-no-transition');
    root.classList.toggle('dark', requestedIsDark);
    void window.getComputedStyle(document.body).color;
    window.setTimeout(() => root.classList.remove('theme-no-transition'), 0);
  };

  if (typeof document.startViewTransition === 'function' && !prefersReducedMotion()) {
    try {
      const transition = document.startViewTransition(flip);
      // A skipped/aborted transition rejects these; the flip itself still runs.
      transition.ready.catch(() => {});
      transition.finished.catch(() => {});
      return () => {};
    } catch {
      // Fall through to the instant switch.
    }
  }

  flip();
  return () => {};
}
