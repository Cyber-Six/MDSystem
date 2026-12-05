export function opensRecordSectionsByDefault() {
  return !globalThis.matchMedia || globalThis.matchMedia('(min-width: 768px)').matches;
}
