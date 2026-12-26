// Keep the actual selection first, even when the standard term changes.
export function catalogDisplay(item, field = 'name') {
  const original = item?.[field];
  return item?.canonicalName && original && original !== item.canonicalName
    ? original + ' (standardized as ' + item.canonicalName + ')'
    : original ?? null;
}
