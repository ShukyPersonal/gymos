const { recentRatingsForExercise } = require('../ratingHistory');

const rated = (feel, reps, weight = 0, set_num = 1) => ({
  exercise_id: 'hack_squat', feel, reps, weight, set_num, skipped: false,
});
const session = (date, day, sets) => ({ date, day, sets });

test('shows real A and B ratings in separate chronological rows and marks changed reps', () => {
  const history = [
    session('2026-10-21T10:00:00Z', 'A', [rated('hard', 5, 0, 1), rated('hard', 4, 0, 2), rated('hard', 5, 0, 3)]),
    session('2026-10-18T10:00:00Z', 'B', [rated('ok', 4, 0, 1), rated('ok', 4, 0, 2), rated('ok', 4, 0, 3)]),
  ];
  const result = recentRatingsForExercise(history, null, 'hack_squat');
  expect(result.A.map(x => [x.feel, x.changed])).toEqual([
    ['hard', false], ['hard', true], ['hard', true],
  ]);
  expect(result.B.map(x => [x.feel, x.changed])).toEqual([
    ['ok', false], ['ok', false], ['ok', false],
  ]);
});

test('marks weight changes, includes the ongoing workout, and ignores unrated or skipped sets', () => {
  const history = [session('2026-10-18T10:00:00Z', 'B', [
    rated('easy', 10, 22, 1), rated(null, 10, 22, 2), rated('hard', 10, 24, 3),
    { ...rated('ok', 8, 24, 4), skipped: true },
  ])];
  const current = { started_at: '2026-10-23T10:00:00Z', day: 'B', sets: [rated('ok', 10, 24, 1)] };
  const result = recentRatingsForExercise(history, current, 'hack_squat');
  expect(result.B.map(x => [x.feel, x.changed])).toEqual([
    ['easy', false], ['hard', true], ['ok', false],
  ]);
});

test('keeps the latest ten dots and deduplicates repeated restored Sheet rows', () => {
  const older = Array.from({ length: 12 }, (_, i) => rated(i % 2 ? 'ok' : 'easy', 8, 10, i + 1));
  const duplicate = { ...older[11] };
  const result = recentRatingsForExercise([
    session('2026-10-18T12:00:00Z', 'B', [...older, duplicate]),
    session('2026-10-14T12:00:00Z', null, [rated('hard', 5)]),
  ], null, 'hack_squat');
  expect(result.B).toHaveLength(10);
  expect(result.B[0].feel).toBe('easy');
  expect(result.B.every(x => x.changed === false)).toBe(true);
  expect(result.A).toEqual([]);
});
