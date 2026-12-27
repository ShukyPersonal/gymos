// Pure workout-row planning shared by the app and mirrored in sheets-script.gs.
//
// A workout's id is its start timestamp (`session.date`). That value is already
// what `gym_synced_dates` stores, so existing phones keep their synced set.
// The sheet stores the same id on each row and drops a repeat. Rows saved
// before that column existed have no id; a full repeat of those rows is
// recognized from the date, exercise, set, weight and reps instead.

const ROW_WIDTH = 11;
const SESSION_ID_INDEX = 10;

const DATE_DMY = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const DATE_YMD = /^(\d{4})-(\d{2})-(\d{2})/;

function pad2(value) {
  return String(value).padStart(2, '0');
}

// Calendar day only. Sheets may hand back a Date or the en-GB string we sent.
export function normalizeDateKey(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
  }
  const text = String(value ?? '').trim();
  const dmy = text.match(DATE_DMY);
  if (dmy) return `${dmy[3]}-${pad2(dmy[2])}-${pad2(dmy[1])}`;
  const ymd = text.match(DATE_YMD);
  if (ymd) return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
  return '';
}

export function fingerprintRow(row) {
  if (!row) return '';
  const date = normalizeDateKey(row[0]);
  if (!date) return '';
  return [
    date,
    String(row[1] ?? ''),
    String(row[2] ?? ''),
    String(row[3] ?? ''),
    String(row[4] ?? ''),
  ].join('|');
}

export function sessionIdOf(session) {
  return session?.date ? String(session.date) : '';
}

// One sheet row per set. Column K is the workout id. Columns A–J stay the
// same shape the sheet already has, so an older deployed script can still
// append the array.
export function buildSessionRows(session) {
  const id = sessionIdOf(session);
  const date = new Date(session.date).toLocaleDateString('en-GB');
  return (session.sets || []).map(set => ([
    date,
    set.exercise_id,
    set.set_num,
    set.weight ?? '',
    set.reps ?? '',
    set.target_reps ?? '',
    set.target_reps == null ? '' : (set.reps >= set.target_reps ? 'Yes' : 'No'),
    set.skipped ? 'Yes' : 'No',
    session.day ?? '',
    set.feel ?? '',
    id,
    ...(session.profile === 'partner' ? [set.duration_sec ?? '', set.distance_km ?? ''] : []),
  ]));
}

export function buildSyncPayload(sessions) {
  const planned = (sessions || []).map(session => ({
    id: sessionIdOf(session),
    rows: buildSessionRows(session),
  }));
  return {
    // The script deployed today only reads `rows` and appends each array as
    // given. Keep those rows at the original 10 columns so a sync does not
    // depend on a redeploy. `sessions` carries the workout id for the optional
    // dedupe in sheets-script.gs, which the current deployment ignores.
    rows: planned.flatMap(session => session.rows.map(row => row.slice(0, 10))),
    sessions: planned,
  };
}

/**
 * Decide which workouts to append.
 * - id already stored → skip the whole workout
 * - every row already stored (legacy rows with no id) → skip the whole workout
 * - otherwise write every row of that workout in one batch
 * Later workouts in the same request see ids and fingerprints written earlier.
 */
export function planSheetAppends(sessions, existingIds, existingFingerprints) {
  const ids = new Set(existingIds || []);
  const fingerprints = new Set(existingFingerprints || []);
  const write = [];
  const skip = [];

  for (const session of sessions || []) {
    const id = session?.id ? String(session.id) : '';
    const rows = Array.isArray(session?.rows) ? session.rows : [];
    if (rows.length === 0) {
      skip.push({ id, reason: 'empty' });
      continue;
    }
    if (id && ids.has(id)) {
      skip.push({ id, reason: 'id' });
      continue;
    }
    const rowFingerprints = rows.map(fingerprintRow).filter(Boolean);
    if (rowFingerprints.length > 0 && rowFingerprints.every(fp => fingerprints.has(fp))) {
      skip.push({ id, reason: 'fingerprint' });
      continue;
    }
    write.push({ id, rows });
    if (id) ids.add(id);
    rowFingerprints.forEach(fp => fingerprints.add(fp));
  }

  return { write, skip };
}
