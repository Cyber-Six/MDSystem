const GROUP_WINDOW = 5 * 60 * 1000;

export function sameMessageGroup(previous, current) {
  if (!previous || !current || previous._isDivider || current._isDivider) return false;
  if (previous.promptType === 'system' || current.promptType === 'system'
    || previous.documentId || current.documentId) return false;
  const sender = previous.userId ?? previous.sender?.id;
  const nextSender = current.userId ?? current.sender?.id;
  if (previous.userType !== current.userType || String(sender) !== String(nextSender)) return false;
  if (!previous.stamp || !current.stamp) return false;
  const start = new Date(previous.stamp);
  const end = new Date(current.stamp);
  const gap = end - start;
  return gap >= 0 && gap < GROUP_WINDOW && start.toDateString() === end.toDateString();
}
