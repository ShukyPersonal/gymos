import {
  advance, blocksForDay, beginComeBackLater, canDeferExercise, cancelSwap, currentBlock,
  currentExercise, deferExercise, getRestSeconds, isComplete, isFinalSet, resumeWaitingExercise,
  returnFromWaitingExercise, swapCandidates, swapInExercise, switchExercise, waitingExercises,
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

test('parks one superset exercise while its partner still has sets, and pills still switch', () => {
  const state = { ...firstWaiting, sets: firstWaiting.sets.slice(0, -1) };
  expect(canDeferExercise(state)).toBe(true);
  const switched = switchExercise(state, 'incline_bench_press');
  expect(currentExercise(switched).id).toBe('incline_bench_press');
  expect(switched.set_num).toBe(4);

  const deferred = deferExercise(state);
  expect(deferred.block_idx).toBe(0);
  expect(currentExercise(deferred).id).toBe('incline_bench_press');
  expect(deferred.set_num).toBe(4);
  expect(waitingExercises(deferred).map(item => item.exercise.id)).toEqual(['assisted_pullups']);
  expect(switchExercise(deferred, 'assisted_pullups')).toBe(deferred);
  expect(resumeWaitingExercise(state, 'assisted_pullups')).toBe(state);
});

test('come back later works on a solo block and on the last exercise', () => {
  const solo = {
    day: 'A', block_idx: 3, exercise_idx: 0, set_num: 2,
    sets: [{ exercise_id: 'hack_squat', set_num: 1 }],
  };
  expect(canDeferExercise(solo)).toBe(true);
  const deferred = deferExercise(solo);
  expect(currentExercise(deferred).id).toBe('walking_lunges');
  expect(deferred.set_num).toBe(1);
  expect(waitingExercises(deferred).map(item => ({
    id: item.exercise.id, remaining: item.remaining,
  }))).toEqual([{ id: 'hack_squat', remaining: 2 }]);

  const sets = [];
  for (const block of blocksForDay('A')) {
    for (const exercise of block.exercises) {
      const last = exercise.id === 'walking_lunges' ? 1 : exercise.sets;
      for (let set_num = 1; set_num <= last; set_num++) sets.push({ exercise_id: exercise.id, set_num });
    }
  }
  const last = { day: 'A', block_idx: 3, exercise_idx: 1, set_num: 2, sets };
  expect(canDeferExercise(last)).toBe(true);
  const parked = beginComeBackLater(last);
  expect(parked.swap_slot).toBeUndefined();
  expect(currentExercise(parked)).toBeNull();
  expect(isComplete(parked)).toBe(false);
  expect(waitingExercises(parked).map(item => item.exercise.id)).toEqual(['walking_lunges']);
  expect(canDeferExercise({ ...last, return_cursor: { block_idx: 1, exercise_idx: 0, set_num: 1 } })).toBe(false);
});

test('swaps a later exercise into the busy slot and does not log it twice', () => {
  let state = { day: 'A', block_idx: 0, exercise_idx: 1, set_num: 1, sets: [
    { exercise_id: 'assisted_pullups', set_num: 1 },
  ]};
  const opened = beginComeBackLater(state);
  expect(opened.swap_slot).toEqual({ block_idx: 0, exercise_idx: 1 });
  expect(currentExercise(opened).id).toBe('assisted_pullups');
  expect(waitingExercises(opened).map(item => item.exercise.id)).toEqual(['incline_bench_press']);
  const choices = swapCandidates(opened).map(item => item.exercise.id);
  expect(choices).toEqual([
    'lateral_raises', 'incline_flyes', 'hammer_curls', 'dragon_flag', 'hack_squat', 'walking_lunges',
  ]);
  expect(choices).not.toContain('assisted_pullups');
  expect(choices).not.toContain('incline_bench_press');

  const cancelled = cancelSwap(opened);
  expect(cancelled.swap_slot).toBeUndefined();
  expect(cancelled.session_blocks).toBeUndefined();
  expect(waitingExercises(cancelled).map(item => item.exercise.id)).toEqual(['incline_bench_press']);

  state = JSON.parse(JSON.stringify(swapInExercise(opened, 'lateral_raises')));
  expect(state.swap_slot).toBeUndefined();
  expect(state.session_blocks[0].exercises.map(exercise => exercise.id)).toEqual([
    'assisted_pullups', 'lateral_raises',
  ]);
  expect(state.session_blocks[1].exercises.map(exercise => exercise.id)).toEqual(['incline_flyes']);
  expect(currentExercise(state).id).toBe('lateral_raises');
  expect(state.set_num).toBe(1);
  expect(swapInExercise(state, 'incline_flyes')).toBe(state);

  const switched = switchExercise(state, 'assisted_pullups');
  expect(switched.flex_order).toBe(false);
  expect(logCurrent(switched).flex_order).toBe(true);
  expect(currentExercise(switched).id).toBe('assisted_pullups');
  expect(logCurrent(switched).set_num).toBe(switched.set_num + 1);
  expect(currentExercise(logCurrent(switched)).id).toBe('assisted_pullups');

  const sequence = [];
  let guard = 0;
  while (currentExercise(state) && guard < 40) {
    sequence.push(`${currentExercise(state).id}#${state.set_num}`);
    expect(isFinalSet(state)).toBe(false);
    state = logCurrent(state);
    guard++;
  }
  expect(sequence).toEqual([
    'lateral_raises#1', 'assisted_pullups#2',
    'lateral_raises#2', 'assisted_pullups#3',
    'lateral_raises#3', 'assisted_pullups#4',
    'lateral_raises#4', 'assisted_pullups#5',
    'incline_flyes#1', 'incline_flyes#2', 'incline_flyes#3',
    'hammer_curls#1', 'dragon_flag#1',
    'hammer_curls#2', 'dragon_flag#2',
    'hammer_curls#3', 'dragon_flag#3',
    'hammer_curls#4',
    'hack_squat#1', 'hack_squat#2', 'hack_squat#3',
    'walking_lunges#1', 'walking_lunges#2', 'walking_lunges#3',
  ]);
  expect(currentExercise(state)).toBeNull();
  expect(isComplete(state)).toBe(false);

  let resumed = JSON.parse(JSON.stringify(resumeWaitingExercise(state, 'incline_bench_press')));
  expect(currentExercise(resumed).id).toBe('incline_bench_press');
  expect(resumed.set_num).toBe(1);
  expect(currentBlock(resumed).name).toBe('Push/Pull');
  expect(currentBlock(resumed).type).toBe('solo');
  expect(getRestSeconds(resumed)).toBe(45);
  while (resumed.set_num < 4) {
    expect(isFinalSet(resumed)).toBe(false);
    resumed = logCurrent(resumed);
  }
  expect(isFinalSet(resumed)).toBe(true);
  resumed = logCurrent(resumed);
  expect(isComplete(resumed)).toBe(true);
  expect(resumed.resumed_exercise_id).toBeUndefined();
  const keys = resumed.sets.map(set => `${set.exercise_id}:${set.set_num}`);
  expect(keys).toHaveLength(29);
  expect(new Set(keys).size).toBe(29);
  expect(keys.filter(key => key.startsWith('lateral_raises:'))).toHaveLength(4);
  expect(keys.filter(key => key.startsWith('incline_bench_press:'))).toHaveLength(4);
});

test('a solo slot can take a later exercise, and an emptied block is skipped', () => {
  let state = swapInExercise(
    beginComeBackLater({ day: 'B', block_idx: 0, exercise_idx: 0, set_num: 1, sets: [] }),
    'lateral_raises',
  );
  expect(state.session_blocks[0].exercises.map(exercise => exercise.id)).toEqual([
    'lateral_raises', 'walking_lunges',
  ]);
  expect(currentBlock(state).name).toBe('Legs');
  state = swapInExercise(beginComeBackLater(state), 'incline_flyes');
  expect(state.session_blocks[0].exercises.map(exercise => exercise.id)).toEqual([
    'incline_flyes', 'walking_lunges',
  ]);
  expect(state.session_blocks[3].exercises).toEqual([]);
  expect(waitingExercises(state).map(item => item.exercise.id)).toEqual([
    'hack_squat', 'lateral_raises',
  ]);

  const sequence = [];
  let guard = 0;
  while (currentExercise(state) && guard < 40) {
    sequence.push(`${currentExercise(state).id}#${state.set_num}`);
    state = logCurrent(state);
    guard++;
  }
  expect(sequence).toEqual([
    'incline_flyes#1', 'incline_flyes#2', 'incline_flyes#3',
    'walking_lunges#1', 'walking_lunges#2', 'walking_lunges#3',
    'hammer_curls#1', 'dragon_flag#1',
    'hammer_curls#2', 'dragon_flag#2',
    'hammer_curls#3', 'dragon_flag#3',
    'hammer_curls#4',
    'assisted_pullups#1', 'incline_bench_press#1',
    'assisted_pullups#2', 'incline_bench_press#2',
    'assisted_pullups#3', 'incline_bench_press#3',
    'assisted_pullups#4', 'incline_bench_press#4',
    'assisted_pullups#5',
  ]);
  expect(sequence.some(step => step.startsWith('lateral_raises'))).toBe(false);
  for (const id of ['hack_squat', 'lateral_raises']) {
    state = resumeWaitingExercise(state, id);
    while (currentExercise(state)?.id === id) state = logCurrent(state);
  }
  const keys = state.sets.map(set => `${set.exercise_id}:${set.set_num}`);
  expect(isComplete(state)).toBe(true);
  expect(keys).toHaveLength(29);
  expect(new Set(keys).size).toBe(29);
});

function resumeDragonFlag() {
  const afterCurls = logCurrent({ day: 'B', block_idx: 1, exercise_idx: 0, set_num: 1, sets: [] });
  return resumeWaitingExercise(cancelSwap(beginComeBackLater(afterCurls)), 'dragon_flag');
}

test('Day B switches during a resumed superset never replay the saved Hammer Curls set', () => {
  let state = logCurrent(logCurrent(resumeDragonFlag()));
  state = switchExercise(state, 'hammer_curls');
  expect(state.set_num).toBe(2);
  state = logCurrent(logCurrent(state));
  state = switchExercise(JSON.parse(JSON.stringify(state)), 'dragon_flag');
  expect(state.set_num).toBe(3);
  state = logCurrent(state);
  expect(currentExercise(state).id).toBe('hammer_curls');
  expect(state.set_num).toBe(4);
  state = logCurrent(state);
  expect(currentExercise(state).id).toBe('assisted_pullups');
  expect(waitingExercises(state)).toEqual([]);
  expect(new Set(state.sets.map(s => s.exercise_id + '#' + s.set_num)).size).toBe(7);
});

test('finishing either half of a resumed superset leaves only unfinished sets', () => {
  for (const first of ['hammer_curls', 'dragon_flag']) {
    let state = switchExercise(resumeDragonFlag(), first);
    for (let i = 0; i < 6; i++) state = logCurrent(state, i === 1);
    expect(currentExercise(state).id).toBe('assisted_pullups');
    expect(waitingExercises(state)).toEqual([]);
    expect(new Set(state.sets.map(s => s.exercise_id + '#' + s.set_num)).size).toBe(7);
  }
});
