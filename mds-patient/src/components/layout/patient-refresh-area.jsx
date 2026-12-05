import { useRef, useState } from 'react';
import { ArrowDown, LoaderCircle } from 'lucide-react';
import { canStartRefresh, refreshPatientModule } from './patient-refresh';
import './patient-refresh-area.css';

const threshold = 70;

export default function PatientRefreshArea({ mainRef, children }) {
  const gesture = useRef(null);
  const inFlight = useRef(false);
  const [progress, setProgress] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    if (inFlight.current) return;
    inFlight.current = true;
    setRefreshing(true);
    try {
      await refreshPatientModule();
    } finally {
      inFlight.current = false;
      setRefreshing(false);
    }
  }

  function cancelPull() {
    gesture.current = null;
    setProgress(0);
  }

  function startPull(event) {
    cancelPull();
    if (inFlight.current || event.touches.length !== 1 || !(event.target instanceof Element) ||
        !canStartRefresh(event.target, event.currentTarget)) return;
    const touch = event.touches[0];
    gesture.current = { x: touch.clientX, y: touch.clientY };
  }

  function pullProgress(event, touch) {
    const start = gesture.current;
    if (!start || !touch || event.currentTarget.scrollTop > 0) return 0;
    const downward = touch.clientY - start.y;
    if (downward <= 1.5 * Math.abs(touch.clientX - start.x)) return 0;
    return Math.min(downward / threshold, 1);
  }

  function finishPull(event) {
    const ready = !event.touches.length && pullProgress(event, event.changedTouches[0]) === 1;
    cancelPull();
    if (ready) void refresh();
  }

  const visible = refreshing || progress > 0;
  const label = refreshing ? 'Refreshing…' : progress === 1 ? 'Release to refresh' : 'Pull to refresh';

  return (
    <main ref={mainRef} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
      onTouchStart={startPull}
      onTouchMove={event => setProgress(pullProgress(event, event.touches[0]))}
      onTouchEnd={finishPull} onTouchCancel={cancelPull}>
      <button type="button" onClick={refresh} className="sr-only focus:not-sr-only">Refresh current page</button>
      <div className="pointer-events-none sticky top-0 z-20 flex h-0 justify-center">
        <div aria-hidden="true" className="patient-refresh-indicator mt-2 inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full border border-solid border-neutral-200 bg-white px-3 text-sm font-medium text-neutral-800 shadow-sm dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100"
          data-visible={visible} style={{ '--pull-progress': refreshing ? 1 : progress }}>
          {refreshing
            ? <LoaderCircle size={17} className="patient-refresh-loader" />
            : <ArrowDown size={17} className="patient-refresh-arrow" />}
          {label}
        </div>
      </div>
      <span role="status" className="sr-only">{refreshing ? 'Refreshing…' : ''}</span>
      {children}
    </main>
  );
}
