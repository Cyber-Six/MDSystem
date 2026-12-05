import React, { createContext, useContext, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { usePermissions } from '../context/permissions-context';
import TutorialOverlay from './TutorialOverlay';
import { readProgress, saveProgress, tutorialStorageKey, SKIP_ALL_TUTORIALS } from './progress';
import { readTutorialViews, sameTutorialViews, tutorialModule } from './tutorial-dom';

const TutorialContext = createContext(null);

const welcome = {
  id: 'welcome',
  steps: [{
    id: 'welcome/start',
    title: 'Welcome to MDSystem',
    description: 'Take a short walkthrough as you open each staff workspace. To revisit a guide, open your profile menu and choose Show Tuitorial.',
  }],
};

export function useTutorial() {
  return useContext(TutorialContext);
}

export default function TutorialProvider({ children }) {
  const { pathname } = useLocation();
  const { accountId, verifiedAccount, isLoading, error, canAccessRoute } = usePermissions();
  const enabled = verifiedAccount && !isLoading && !error && canAccessRoute(pathname);

  return (
    <TutorialSession
      account={accountId}
      module={enabled ? tutorialModule(pathname) : null}
      pathname={pathname}
    >
      {children}
    </TutorialSession>
  );
}

function TutorialSession({ account, module, pathname, children }) {
  const [saved, setSaved] = useState(() => ({ account, ids: readProgress(account) }));
  const progress = saved.account === account ? saved.ids : readProgress(account);
  const [snapshot, setSnapshot] = useState({ ready: false, views: [] });
  const [run, setRun] = useState(null);
  const [replay, setReplay] = useState(null);

  useEffect(() => {
    if (!account || !module) return;
    let frame;
    const update = () => {
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        const next = { account, pathname, ...readTutorialViews(module) };
        setSnapshot((previous) => previous.account === account && previous.pathname === pathname && sameTutorialViews(previous, next)
          ? previous : next);
      });
    };

    const observer = new MutationObserver((mutations) => {
      if (mutations.some(({ target }) => !target.closest?.('[data-tutorial-overlay]'))) update();
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-hidden', 'aria-modal',
        'data-tutorial-step', 'data-tutorial-title', 'data-tutorial-description',
        'data-tutorial-page', 'data-tutorial-view', 'data-tutorial-dialog'],
    });
    window.addEventListener('resize', update);
    document.addEventListener('transitionend', update);
    update();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', update);
      document.removeEventListener('transitionend', update);
    };
  }, [account, module, pathname]);

  useEffect(() => {
    if (!account) return;
    const sync = (event) => {
      if (event.key === tutorialStorageKey(account) || event.key === null) {
        setSaved({ account, ids: readProgress(account) });
        setRun((current) => current?.replay ? current : null);
      }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [account]);

  useEffect(() => {
    if (replay && (replay.module !== module || replay.account !== account)) setReplay(null);
  }, [account, module, replay]);

  const ready = account && module && snapshot.ready && snapshot.account === account && snapshot.pathname === pathname;
  const views = ready ? snapshot.views : [];
  const automatic = !progress.has(SKIP_ALL_TUTORIALS);
  const showWelcome = ready && automatic && !snapshot.blocked && !progress.has(welcome.steps[0].id);
  const currentReplay = replay?.module === module && replay.account === account ? replay : null;
  const candidates = showWelcome ? [welcome] : automatic || currentReplay ? views : [];
  const matchesSession = run?.pathname === pathname && run.account === account
    && (!showWelcome || run.view === welcome.id) && run.replay === currentReplay?.token;
  const active = matchesSession
    ? candidates.find((view) => view.id === run.view && view.steps.some((entry) => entry.id === run.current))
    : null;
  const steps = active?.steps.filter((step) => run.ids.includes(step.id)) ?? [];
  const index = steps.findIndex((step) => step.id === run?.current);
  const step = steps[index];
  const stepId = step?.id;
  const activeSteps = active?.steps;

  useEffect(() => {
    if (!ready || step) return;
    const seen = showWelcome ? progress : currentReplay?.seen ?? progress;
    const view = candidates.find((item) => item.steps.some((entry) => !seen.has(entry.id)));
    if (!view) {
      if (run) setRun(null);
      return;
    }
    const unseen = view.steps.filter((entry) => !seen.has(entry.id));
    setRun({
      pathname,
      account,
      view: view.id,
      ids: unseen.map((entry) => entry.id),
      current: unseen[0].id,
      replay: currentReplay?.token,
    });
  }, [account, candidates, currentReplay, pathname, progress, ready, run, showWelcome, step]);

  function acknowledge(ids) {
    const updated = new Set([...progress, ...ids]);
    setSaved({ account, ids: saveProgress(account, updated) });
    if (currentReplay && !showWelcome) {
      setReplay({ ...currentReplay, seen: new Set([...currentReplay.seen, ...ids]) });
    }
  }

  function advance() {
    if (!stepId) return;
    acknowledge([stepId]);
    const next = steps[index + 1];
    setRun(next ? { ...run, current: next.id } : null);
  }

  function skip() {
    if (!activeSteps) return;
    acknowledge(steps.map((entry) => entry.id));
    setRun(null);
  }

  function skipAll() {
    acknowledge([SKIP_ALL_TUTORIALS]);
    setReplay(null);
    setRun(null);
  }

  const canReplay = ready && views.some((view) => view.steps.length > 0);
  function replayView() {
    if (!canReplay) return;
    setRun(null);
    setReplay({ account, module, token: Symbol(), seen: new Set() });
  }

  return (
    <TutorialContext.Provider value={{ canReplay, replayView }}>
      {children}
      {step && (
        <TutorialOverlay
          step={step}
          index={index}
          count={steps.length}
          onBack={() => setRun({ ...run, current: steps[index - 1]?.id })}
          onNext={advance}
          onSkip={skip}
          onSkipAll={skipAll}
        />
      )}
    </TutorialContext.Provider>
  );
}
