import { requestScrollStep } from './request-scroll';

const wheel = (deltaY, timeStamp) => ({ deltaY, deltaX: 0, deltaMode: 0, timeStamp });

test('a gesture that started in the message list stops at the boundary', () => {
  const gesture = {};
  expect(requestScrollStep(gesture, wheel(-120, 0), false)).toBe(0);
  expect(requestScrollStep(gesture, wheel(-100, 100), true)).toBe(0);
  expect(requestScrollStep(gesture, wheel(-100, 400), true)).toBe(-1);
  expect(requestScrollStep(gesture, wheel(-90, 450), true)).toBe(0);
  expect(requestScrollStep(gesture, wheel(90, 500), true)).toBe(1);
});

test('small trackpad deltas accumulate without treating zoom or sideways scrolling as navigation', () => {
  const gesture = {};
  expect(requestScrollStep(gesture, { ...wheel(-120, 1), ctrlKey: true }, true)).toBe(0);
  expect(requestScrollStep(gesture, { ...wheel(-120, 2), deltaX: 200 }, true)).toBe(0);
  expect(requestScrollStep(gesture, wheel(-20, 3), true)).toBe(0);
  expect(requestScrollStep(gesture, wheel(-20, 4), true)).toBe(-1);
  expect(requestScrollStep(gesture, { ...wheel(-3, 350), deltaMode: 1 }, true)).toBe(-1);
});
