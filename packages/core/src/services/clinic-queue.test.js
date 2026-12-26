import { watchClinicQueue, queueMessage } from './clinic-queue';

test('coalesces socket refreshes and discards results after unmount', async () => {
  jest.useFakeTimers();
  try {
    const load = jest.fn().mockResolvedValue({ visit: null });
    const unsubscribe = jest.fn(), receive = jest.fn();
    const watcher = watchClinicQueue({ load, receive, failed: jest.fn(), subscribe: () => unsubscribe });
    watcher.refresh();
    watcher.refresh();
    await jest.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
    watcher.refresh();
    watcher.stop();
    await jest.advanceTimersByTimeAsync(60000);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(receive).toHaveBeenCalledTimes(2);
  } finally { jest.useRealTimers(); }
});

test('patient messages distinguish waiting, called and skipped', () => {
  expect(queueMessage({ state: 'Waiting', ahead: 3, estimate: 21 })).toContain('21 min');
  expect(queueMessage({ state: 'Called' })).toContain('called');
  expect(queueMessage({ state: 'Skipped' })).toContain('check in');
});
