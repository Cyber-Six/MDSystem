// Require a fresh scroll gesture at the boundary. Momentum from reading a long
// thread or switching requests must not carry staff into another ticket.
export function requestScrollStep(gesture, event, atEdge) {
  const { deltaY, deltaX, deltaMode, timeStamp, ctrlKey } = event;
  if (ctrlKey || !deltaY || Math.abs(deltaX) > Math.abs(deltaY)) return 0;
  const direction = Math.sign(deltaY);
  if (gesture.last == null || timeStamp - gesture.last > 220 || direction !== gesture.direction) {
    gesture.distance = 0;
    gesture.locked = false;
  }
  gesture.last = timeStamp;
  gesture.direction = direction;
  if (!atEdge) gesture.locked = true;
  if (gesture.locked) return 0;

  gesture.distance += Math.abs(deltaY) * (deltaMode === 1 ? 16 : deltaMode === 2 ? 100 : 1);
  if (gesture.distance < 36) return 0;
  gesture.locked = true;
  return direction;
}
