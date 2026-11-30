function orderKey(message) {
  const match = String(message.cursor || '').match(/^(.+\.(\d{1,6})(?:Z|[+-]\d\d:\d\d))\|(\d+)$/);
  const timestamp = Date.parse(match?.[1] || message.stamp);
  const micros = Number((match?.[2] || '').padEnd(6, '0').slice(3));
  return [Number.isFinite(timestamp) ? timestamp : 0, micros, Number(message.id) || 0];
}

export function compareMessages(a, b) {
  const left = orderKey(a);
  const right = orderKey(b);
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

export function mergeMessages(previous, incoming) {
  const byId = new Map(previous.map(message => [String(message.id), message]));
  for (const message of incoming || []) byId.set(String(message.id), message);
  return [...byId.values()].sort(compareMessages);
}
