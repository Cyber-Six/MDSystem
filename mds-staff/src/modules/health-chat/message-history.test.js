import { mergeMessages } from './message-history';

test('merges overlapping pages and orders tied millisecond timestamps by full cursor precision and ID', () => {
  const make = (id, fraction) => ({ id, stamp: '2026-01-01T00:00:00.123Z', cursor: `2026-01-01T00:00:00.${fraction}+00:00|${id}` });
  const existing = [make(4, '123456'), make(5, '123456')];
  const incoming = [make(3, '123455'), make(4, '123456'), make(6, '123457')];
  expect(mergeMessages(existing, incoming).map(message => message.id)).toEqual([3, 4, 5, 6]);
});
