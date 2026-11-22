const progression = require('../progression');

function logCurrent(state, skipped = false) {
  const ex = progression.currentExercise(state);
  const sets = [...state.sets, {
    exercise_id: ex.id,
    set_num: state.set_num,
    skipped,
  }];
  return progression.advance({ ...state, sets });
}

test('continue pull-ups while bench is occupied, then resume bench without losing sets', () => {
  let state = { day: 'A', block_idx: 0, exercise_idx: 0, set_num: 1, sets: [] };
  state = logCurrent(state); // Pull-ups 1 → bench 1 (usual superset order)
  expect(progression.currentExercise(state).id).toBe('incline_bench_press');
  expect(state.set_num).toBe(1);

  state = progression.switchExercise(state, 'assisted_pullups');
  expect(progression.currentExercise(state).id).toBe('assisted_pullups');
  expect(state.set_num).toBe(2);
  expect(progression.getRestSeconds(state)).toBe(45);

  state = logCurrent(state); // Pull-ups 2 → 3
  expect(progression.currentExercise(state).id).toBe('assisted_pullups');
  expect(state.set_num).toBe(3);
  expect(progression.nextSetForExercise(state, 'incline_bench_press')).toBe(1);

  state = JSON.parse(JSON.stringify(state)); // The workout survives an app restart.
  state = progression.switchExercise(state, 'incline_bench_press');
  expect(progression.currentExercise(state).id).toBe('incline_bench_press');
  expect(state.set_num).toBe(1);
  expect(progression.nextSetForExercise(state, 'assisted_pullups')).toBe(3);

  state = logCurrent(state); // Bench 1 → 2
  expect(state.set_num).toBe(2);
  expect(progression.currentExercise(state).id).toBe('incline_bench_press');
  state = progression.switchExercise(state, 'assisted_pullups');
  expect(state.set_num).toBe(3);

  while (state.block_idx === 0) state = logCurrent(state);
  const keys = state.sets.map(set => `${set.exercise_id}:${set.set_num}`);
  expect(keys).toHaveLength(9);
  expect(new Set(keys).size).toBe(9);
  expect(state.block_idx).toBe(1);
  expect(state.flex_order).toBe(false);
});

test('return to the pending exercise after the selected exercise is finished', () => {
  let state = { day: 'B', block_idx: 2, exercise_idx: 1, set_num: 1, sets: [
    { exercise_id: 'assisted_pullups', set_num: 1 },
  ] };
  state = progression.switchExercise(state, 'assisted_pullups');
  for (let setNum = 2; setNum <= 4; setNum++) {
    expect(state.set_num).toBe(setNum);
    state = logCurrent(state);
  }
  expect(progression.isFinalSet(state)).toBe(false);
  state = logCurrent(state); // Pull-ups 5 → pending bench 1
  expect(progression.currentExercise(state).id).toBe('incline_bench_press');
  expect(state.set_num).toBe(1);
});

test('completed and skipped sets cannot be selected again', () => {
  let state = { day: 'A', block_idx: 0, exercise_idx: 1, set_num: 1, sets: [
    { exercise_id: 'assisted_pullups', set_num: 1 },
    { exercise_id: 'assisted_pullups', set_num: 2, skipped: true },
    { exercise_id: 'assisted_pullups', set_num: 3 },
    { exercise_id: 'assisted_pullups', set_num: 4 },
    { exercise_id: 'assisted_pullups', set_num: 5 },
  ] };
  expect(progression.nextSetForExercise(state, 'assisted_pullups')).toBeNull();
  expect(progression.switchExercise(state, 'assisted_pullups')).toBe(state);
  expect(progression.switchExercise(state, 'unknown')).toBe(state);
});

test('the final set still opens the workout summary after a switch', () => {
  const state = {
    day: 'B', block_idx: 3, exercise_idx: 0, set_num: 4, flex_order: true,
    sets: [
      ...[1, 2, 3].map(set_num => ({ exercise_id: 'lateral_raises', set_num })),
      ...[1, 2, 3].map(set_num => ({ exercise_id: 'incline_flyes', set_num })),
    ],
  };
  expect(progression.isFinalSet(state)).toBe(true);
  expect(progression.isComplete(logCurrent(state))).toBe(true);
});
