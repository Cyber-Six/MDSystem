import { act, renderHook } from '@testing-library/react-native';
import { useResendCooldown } from '../hooks/useResendCooldown';

test('resend countdown respects the minimum and the backend remaining time', () => {
  jest.useFakeTimers();
  const { result, unmount } = renderHook(() => useResendCooldown());
  try {
    act(() => result.current.startCooldown(29, 30));
    expect(result.current.secondsRemaining).toBe(30);
    act(() => jest.advanceTimersByTime(30000));
    expect(result.current.secondsRemaining).toBe(0);
    act(() => result.current.startCooldown(14));
    expect(result.current.secondsRemaining).toBe(14);
  } finally {
    unmount(); jest.useRealTimers();
  }
});
