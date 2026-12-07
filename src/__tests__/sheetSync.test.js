const fs = require('fs');
const path = require('path');
const {
  normalizeDateKey,
  fingerprintRow,
  buildSyncPayload,
  planSheetAppends,
} = require('../sheetSync');

const row = (date, exercise, setNum, weight, reps, id) => (
  [date, exercise, setNum, weight, reps, '', '', 'No', 'A', '', id || '']
);

describe('normalizeDateKey', () => {
  test('accepts the en-GB string the app sends and a Date from Sheets', () => {
    expect(normalizeDateKey('17/09/2026')).toBe('2026-09-17');
    expect(normalizeDateKey(new Date(2026, 8, 17))).toBe('2026-09-17');
    expect(normalizeDateKey('2026-09-17T12:00:00.000Z')).toBe('2026-09-17');
  });
});

describe('planSheetAppends', () => {
  const session = {
    id: '2026-11-22T05:00:00.000Z',
    rows: [row('22/11/2026', 'walking_lunges', 1, 10, 14, '2026-11-22T05:00:00.000Z')],
  };

  test('writes a new workout as one batch', () => {
    const plan = planSheetAppends([session], [], []);
    expect(plan.skip).toEqual([]);
    expect(plan.write).toEqual([session]);
  });

  test('skips a workout whose id is already stored', () => {
    const plan = planSheetAppends([session], [session.id], []);
    expect(plan.write).toEqual([]);
    expect(plan.skip).toEqual([{ id: session.id, reason: 'id' }]);
  });

  test('skips a legacy repeat that has no session id on the existing rows', () => {
    const legacy = { id: '', rows: [row('22/11/2026', 'walking_lunges', 1, 10, 14)] };
    const existing = fingerprintRow(legacy.rows[0]);
    const plan = planSheetAppends([legacy], [], [existing]);
    expect(plan.write).toEqual([]);
    expect(plan.skip).toEqual([{ id: '', reason: 'fingerprint' }]);
  });

  test('a new id does not re-append rows that are already in the sheet', () => {
    const existing = fingerprintRow(session.rows[0]);
    const plan = planSheetAppends([session], [], [existing]);
    expect(plan.write).toEqual([]);
    expect(plan.skip).toEqual([{ id: session.id, reason: 'fingerprint' }]);
  });

  test('the second copy in one request is skipped after the first is planned', () => {
    const plan = planSheetAppends([session, { ...session }], [], []);
    expect(plan.write).toHaveLength(1);
    expect(plan.skip).toEqual([{ id: session.id, reason: 'id' }]);
  });

  test('an empty workout is not a write', () => {
    const plan = planSheetAppends([{ id: 'x', rows: [] }], [], []);
    expect(plan.write).toEqual([]);
    expect(plan.skip).toEqual([{ id: 'x', reason: 'empty' }]);
  });

  test('a different set on the same day is still written', () => {
    const existing = fingerprintRow(session.rows[0]);
    const other = {
      id: '2026-11-22T18:00:00.000Z',
      rows: [row('22/11/2026', 'walking_lunges', 1, 12, 10, '2026-11-22T18:00:00.000Z')],
    };
    const plan = planSheetAppends([other], [], [existing]);
    expect(plan.write).toEqual([other]);
  });
});

describe('buildSyncPayload', () => {
  test('sends flat rows for the old script and one session batch per workout', () => {
    const payload = buildSyncPayload([
      { date: '2026-11-22T05:00:00.000Z', day: 'A', sets: [
        { exercise_id: 'hack_squat', set_num: 1, weight: 0, reps: 8, feel: 'ok' },
        { exercise_id: 'hack_squat', set_num: 2, weight: 0, reps: 8, feel: 'hard' },
      ] },
    ]);
    expect(payload.rows).toHaveLength(2);
    expect(payload.rows.every(r => r.length === 10)).toBe(true);
    expect(payload.sessions).toEqual([{
      id: '2026-11-22T05:00:00.000Z',
      rows: payload.rows.map(row => row.concat('2026-11-22T05:00:00.000Z')),
    }]);
  });
});

describe('sheets-script.gs', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../sheets-script.gs'), 'utf8');

  test('dedupes under a lock, writes each workout in one batch, and still reads the old rows body', () => {
    expect(source).toContain('LockService.getScriptLock');
    expect(source).toContain('setValues');
    expect(source).toContain('Session Id');
    expect(source).toContain('const WORKOUTS_SS_ID =');
    expect(source).toContain('data.rows');
  });
});
