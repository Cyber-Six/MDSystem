import { applyThemeClass, mirrorThemeMode, resolveIsDark } from './theme-dom';

const root = () => document.documentElement;

beforeEach(() => {
  jest.useFakeTimers();
  root().className = '';
  delete document.startViewTransition;
  window.matchMedia = jest.fn().mockReturnValue({ matches: false });
  localStorage.clear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('applyThemeClass', () => {
  test('flips the dark class atomically when View Transitions are unavailable', () => {
    applyThemeClass(true);
    expect(root().classList.contains('dark')).toBe(true);
    applyThemeClass(false);
    expect(root().classList.contains('dark')).toBe(false);
  });

  test('suppresses element transitions only for the flip itself', () => {
    applyThemeClass(true);
    expect(root().classList.contains('theme-no-transition')).toBe(true);
    jest.runAllTimers();
    expect(root().classList.contains('theme-no-transition')).toBe(false);
  });

  test('does nothing when the page already shows the requested theme', () => {
    const startViewTransition = jest.fn();
    document.startViewTransition = startViewTransition;
    root().classList.add('dark');
    applyThemeClass(true);
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(root().classList.contains('theme-no-transition')).toBe(false);
  });

  test('ends on the LAST request when deferred transition callbacks overlap', () => {
    // Model the real API: the update callback runs later, not synchronously.
    const pending = [];
    document.startViewTransition = jest.fn((update) => {
      pending.push(update);
      return { ready: Promise.resolve(), finished: Promise.resolve() };
    });

    applyThemeClass(true);   // starts a transition; class not flipped yet
    applyThemeClass(false);  // user immediately goes back (e.g. leaving Settings unsaved)
    pending.forEach((update) => update());

    expect(root().classList.contains('dark')).toBe(false);
  });

  test('skips the cross-fade under prefers-reduced-motion', () => {
    const startViewTransition = jest.fn();
    document.startViewTransition = startViewTransition;
    window.matchMedia = jest.fn((q) => ({ matches: q.includes('reduce') }));
    applyThemeClass(true);
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(root().classList.contains('dark')).toBe(true);
  });
});

describe('resolveIsDark / mirrorThemeMode', () => {
  test('resolves explicit modes and follows the OS for system', () => {
    expect(resolveIsDark('dark')).toBe(true);
    expect(resolveIsDark('light')).toBe(false);
    window.matchMedia = jest.fn().mockReturnValue({ matches: true });
    expect(resolveIsDark('system')).toBe(true);
  });

  test('writes the key the index.html boot script reads', () => {
    mirrorThemeMode('dark');
    expect(localStorage.getItem('staff_themeMode')).toBe('dark');
  });
});
