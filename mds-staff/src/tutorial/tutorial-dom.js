const STEP = '[data-tutorial-step]';
const VIEW = '[data-tutorial-view]';
const DIALOG = 'dialog[open], [data-tutorial-dialog], [aria-modal="true"]';

export function tutorialModule(pathname) {
  if (pathname.replace(/\/+$/, '') === '/settings/roles') return 'roles';
  return pathname.split('/')[1] || 'dashboard';
}

export function isTutorialTargetVisible(element) {
  if (!element?.isConnected || !element.getClientRects().length) return false;
  if (element.closest('[hidden], [aria-hidden="true"]')) return false;
  if (getComputedStyle(element).visibility !== 'visible') return false;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.left < window.innerWidth;
}

export function readTutorialViews(module) {
  const shell = document.getElementById('root');
  if (!shell) return { ready: false, views: [] };

  const page = shell.querySelector(`[data-tutorial-page="${CSS.escape(module)}"]`);
  if (!page || !isTutorialTargetVisible(page)) return { ready: false, views: [] };

  const dialogs = [...document.querySelectorAll(DIALOG)].filter(
    (dialog) => !dialog.closest('[data-tutorial-overlay]') && isTutorialTargetVisible(dialog),
  );
  const dialog = dialogs.at(-1);
  if (dialog && !dialog.matches(VIEW)) return { ready: true, blocked: true, views: [] };
  const shellViews = module === 'dashboard' ? [...shell.querySelectorAll('[data-tutorial-shell]')] : [];
  const surface = dialog || page;
  const roots = [...(dialog ? [] : shellViews), surface, ...surface.querySelectorAll(VIEW)];
  const views = roots.filter((root) => root.matches(VIEW)).map((root) => {
    const id = root.dataset.tutorialView;
    const steps = [root, ...root.querySelectorAll(STEP)].filter(
      (element) => element.matches(STEP) && element.closest(VIEW) === root && isTutorialTargetVisible(element),
    ).map((element) => ({
      id: `${id}/${element.dataset.tutorialStep}`,
      title: element.dataset.tutorialTitle,
      description: element.dataset.tutorialDescription,
      element,
    }));
    return { id, steps: [...new Map(steps.map((step) => [step.id, step])).values()] };
  }).filter((view) => view.steps.length > 0);
  return { ready: true, blocked: Boolean(dialog), views };
}

export function sameTutorialViews(previous, next) {
  return previous.ready === next.ready && previous.blocked === next.blocked
    && previous.views.length === next.views.length
    && previous.views.every((view, index) => {
      const other = next.views[index];
      return view.id === other.id && view.steps.length === other.steps.length
        && view.steps.every((step, i) => {
          const match = other.steps[i];
          return step.id === match.id && step.element === match.element
            && step.title === match.title && step.description === match.description;
        });
    });
}
