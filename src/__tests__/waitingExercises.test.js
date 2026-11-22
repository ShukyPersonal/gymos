import {
  advance, blocksForDay, canDeferExercise, currentExercise, deferExercise, isComplete, isFinalSet,
  resumeWaitingExercise, returnFromWaitingExercise, waitingExercises,
} from '../progression';

const firstWaiting = {
  day: 'A', block_idx: 0, exercise_idx: 0, set_num: 2, flex_order: true,
  sets: [
    { exercise_id: 'assisted_pullups', set_num: 1 },
    ...[1, 2, 3, 4].map(set_num => ({ exercise_id: 'incline_bench_press', set_num })),
  ],
};

function logCurrent(state, skipped = false) {
  return advance({
    ...state,
    sets: [...state.sets, { exercise_id: currentExercise(state).id, set_num: state.set_num, skipped }],
  });
}

test('defers unfinished pull-ups and returns to the exact downstream set after an app restart', () => {
  const later = logCurrent(deferExercise(firstWaiting));
  expect(currentExercise(later).id).toBe('incline_flyes');
  const queued = waitingExercises(later);
  expect(queued.map(({ remaining }) => remaining)).toEqual([4]);
  let resumed = resumeWaitingExercise(later, 'assisted_pullups');
  expect(resumed.set_num).toBe(2);
  resumed = JSON.parse(JSON.stringify(logCurrent(resumed)));
  expect(resumed.set_num).toBe(3);
  expect(returnFromWaitingExercise(resumed)).toMatchObject({
    block_idx: 1, exercise_idx: 1, set_num: 1, flex_order: false,
  });
  expect(waitingExercises(returnFromWaitingExercise(resumed))[0].remaining).toBe(3);
  resumed = logCurrent(resumed, true);
  resumed = logCurrent(logCurrent(resumed));
  expect(currentExercise(resumed).id).toBe('incline_flyes');
  expect(resumed.set_num).toBe(1);
  expect(waitingExercises(resumed)).toEqual([]);
  expect(resumed.sets.filter(set => set.exercise_id === 'assisted_pullups')).toHaveLength(5);
});

test('leaves the workout open when its regular blocks finish and independent waiting sets remain', () => {
  let state = deferExercise(firstWaiting);
  while (currentExercise(state)?.id !== 'lateral_raises' || state.set_num < 4) state = logCurrent(state);
  state = deferExercise(state);
  expect(waitingExercises(state).map(item => item.exercise.id)).toEqual(['assisted_pullups', 'lateral_raises']);
  while (currentExercise(state)) {
    expect(isFinalSet(state)).toBe(false);
    state = logCurrent(state);
  }
  expect(state.block_idx).toBe(blocksForDay('A').length);
  expect(isComplete(state)).toBe(false);

  state = logCurrent(resumeWaitingExercise(state, 'lateral_raises'));
  expect(currentExercise(state)).toBeNull();
  expect(isComplete(state)).toBe(false);
  state = resumeWaitingExercise(state, 'assisted_pullups');
  while (state.set_num < 5) state = logCurrent(state);
  expect(isFinalSet(state)).toBe(true);
  state = logCurrent(state);
  expect(isComplete(state)).toBe(true);
  expect(state.sets.filter(set => !set.skipped)).toHaveLength(29);
});

test('keeps the existing exercise switch flow when the paired movement still has sets', () => {
  const state = { ...firstWaiting, sets: firstWaiting.sets.slice(0, -1) };
  expect(canDeferExercise(state)).toBe(false);
  expect(deferExercise(state)).toBe(state);
  expect(resumeWaitingExercise(state, 'assisted_pullups')).toBe(state);
});
