const PREFIX = 'mds.staff.tutorial.v1.';
export const SKIP_ALL_TUTORIALS = 'tutorial/skip-all';

export function tutorialStorageKey(account) {
  return `${PREFIX}${account}`;
}

export function readProgress(account) {
  try {
    const stored = JSON.parse(localStorage.getItem(tutorialStorageKey(account)));
    return new Set(Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

export function saveProgress(account, progress) {
  // Merge with the latest stored acknowledgments from other tabs.
  const merged = new Set([...readProgress(account), ...progress]);
  try {
    localStorage.setItem(tutorialStorageKey(account), JSON.stringify([...merged]));
  } catch {
    // Keep this session usable when browser storage is unavailable.
  }
  return merged;
}
