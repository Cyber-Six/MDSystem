const metadataPrefix = 'VA_META::';

export function displayableAcuityNote(note) {
  return typeof note === 'string' && !note.trimStart().startsWith(metadataPrefix) ? note : '';
}

export function readVisionGrades(acuity, profileNotes) {
  if (!acuity) return { rows: [], details: null };

  let details = null;
  if (typeof acuity.notes === 'string' && acuity.notes.trimStart().startsWith(metadataPrefix)) {
    try {
      const parsed = JSON.parse(acuity.notes.trimStart().slice(metadataPrefix.length));
      if (parsed?.version === 2) details = parsed;
    } catch {
      // The stored eye values are still available if older metadata is malformed.
    }
  }

  const aids = [
    ['Eyeglasses', 'eyeglasses'],
    ['Contact lenses', 'contactLenses'],
  ];
  const selected = aids.filter(([label, key]) => details
    ? details[key] === true
    : new RegExp(label + ': Yes', 'i').test(profileNotes ?? ''));
  const primaryAid = selected[0]?.[1];
  const legacy = { os: acuity.left_eye, od: acuity.right_eye };
  const rows = (selected.length ? selected : [['', null]]).flatMap(([label, key]) => {
    const grades = key === null ? legacy
      : details ? details.grades?.[key]
      : key === primaryAid ? legacy : null;
    return [['Left Eye (OS)', 'os'], ['Right Eye (OD)', 'od']].map(([eye, side]) => ({
      label: label ? `${label} · ${eye}` : eye,
      value: grades?.[side] === '' || grades?.[side] == null ? 'Not recorded' : grades[side],
    }));
  });
  return { rows, details };
}
