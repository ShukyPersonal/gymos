import program from '../program.json';

export function totalProgramSets() {
  let total = 0;
  for (const block of program.blocks) {
    for (const ex of block.exercises) {
      total += ex.sets;
    }
  }
  return total;
}

export function findExercise(id) {
  for (const block of program.blocks) {
    for (const ex of block.exercises) {
      if (ex.id === id) return ex;
    }
  }
  return null;
}

// Training days share the same blocks and set counts; only the order differs.
// A state saved before Day A/B existed has no `day` and falls back to the
// first day.
export function findDay(dayId) {
  return program.days.find(d => d.id === dayId) || program.days[0];
}

export function blocksForDay(dayId) {
  return findDay(dayId).block_order.map(id => program.blocks.find(b => b.id === id));
}

function pendingSets(state, exercise) {
  const handled = new Set((state.sets || [])
    .filter(set => set.exercise_id === exercise.id)
    .map(set => set.set_num));
  return Array.from({ length: exercise.sets }, (_, i) => i + 1)
    .filter(setNum => !handled.has(setNum));
}

// The next set of an exercise is based on what was logged, so switching away
// and back never silently skips a set. Skipped sets count as handled too.
export function nextSetForExercise(state, exerciseId) {
  const exercise = currentBlock(state)?.exercises.find(item => item.id === exerciseId);
  return exercise ? pendingSets(state, exercise)[0] ?? null : null;
}

export function waitingExercises(state) {
  const blocks = blocksForDay(state.day);
  return (state.waiting_exercises ?? []).map(position => {
    const exercise = blocks[position.block_idx].exercises[position.exercise_idx];
    const sets = pendingSets(state, exercise);
    return { ...position, exercise, nextSet: sets[0], remaining: sets.length };
  }).filter(item => item.remaining > 0);
}

export function canDeferExercise(state) {
  const block = currentBlock(state);
  return !state.return_cursor && block?.type === 'superset'
    && state.block_idx + 1 < blocksForDay(state.day).length
    && nextSetForExercise(state, block.exercises[state.exercise_idx]?.id) !== null
    && block.exercises.every((exercise, index) =>
      index === state.exercise_idx || pendingSets(state, exercise).length === 0);
}

export function deferExercise(state) {
  if (!canDeferExercise(state)) return state;
  return {
    ...state,
    waiting_exercises: [...(state.waiting_exercises ?? []), {
      block_idx: state.block_idx,
      exercise_idx: state.exercise_idx,
    }],
    block_idx: state.block_idx + 1,
    exercise_idx: 0,
    set_num: 1,
    flex_order: false,
  };
}

export function resumeWaitingExercise(state, exerciseId) {
  if (state.return_cursor) return state;
  const waiting = waitingExercises(state).find(item => item.exercise.id === exerciseId);
  if (!waiting) return state;
  return {
    ...state,
    return_cursor: {
      block_idx: state.block_idx,
      exercise_idx: state.exercise_idx,
      set_num: state.set_num,
      flex_order: state.flex_order ?? false,
    },
    block_idx: waiting.block_idx,
    exercise_idx: waiting.exercise_idx,
    set_num: waiting.nextSet,
    flex_order: true,
  };
}

export function returnFromWaitingExercise(state) {
  if (!state.return_cursor) return state;
  const { return_cursor: cursor, ...session } = state;
  return { ...session, ...cursor };
}

export function switchExercise(state, exerciseId) {
  const block = currentBlock(state);
  if (block?.type !== 'superset') return state;
  const exerciseIdx = block.exercises.findIndex(ex => ex.id === exerciseId);
  if (exerciseIdx < 0 || exerciseIdx === state.exercise_idx) return state;
  const nextSet = nextSetForExercise(state, exerciseId);
  if (nextSet === null) return state;
  return { ...state, exercise_idx: exerciseIdx, set_num: nextSet, flex_order: true };
}

function advanceFlexibleSuperset(state, block) {
  const current = block.exercises[state.exercise_idx];
  const handled = new Set((state.sets || [])
    .map(set => `${set.exercise_id}:${set.set_num}`));
  // `advance` is also used to preview the final set, before it is saved.
  handled.add(`${current.id}:${state.set_num}`);

  // Once someone switches exercises, continue that exercise until they tap
  // the other pill or finish it. Then return to the first pending set.
  for (let setNum = state.set_num + 1; setNum <= current.sets; setNum++) {
    if (!handled.has(`${current.id}:${setNum}`)) {
      return { ...state, set_num: setNum };
    }
  }
  const maxSets = Math.max(...block.exercises.map(ex => ex.sets));
  for (let setNum = 1; setNum <= maxSets; setNum++) {
    for (let exerciseIdx = 0; exerciseIdx < block.exercises.length; exerciseIdx++) {
      const ex = block.exercises[exerciseIdx];
      if (setNum <= ex.sets && !handled.has(`${ex.id}:${setNum}`)) {
        return { ...state, exercise_idx: exerciseIdx, set_num: setNum };
      }
    }
  }
  return { ...state, block_idx: state.block_idx + 1, exercise_idx: 0, set_num: 1, flex_order: false };
}

export function advance(state) {
  const s = { ...state, sets: state.sets };
  const block = currentBlock(s);
  if (!block) return s;

  if (s.return_cursor) {
    const exercise = block.exercises[s.exercise_idx];
    // advance also previews the set before it is recorded for the notification.
    const nextSet = pendingSets(s, exercise).find(setNum => setNum !== s.set_num);
    if (nextSet !== undefined) return { ...s, set_num: nextSet };
    const waiting = s.waiting_exercises.filter(item =>
      item.block_idx !== s.block_idx || item.exercise_idx !== s.exercise_idx);
    return returnFromWaitingExercise({ ...s, waiting_exercises: waiting });
  }

  if (block.type === 'superset') {
    if (s.flex_order) return advanceFlexibleSuperset(s, block);
    for (let i = s.exercise_idx + 1; i < block.exercises.length; i++) {
      if (s.set_num <= block.exercises[i].sets) {
        return { ...s, exercise_idx: i };
      }
    }
    const nextSet = s.set_num + 1;
    for (let i = 0; i < block.exercises.length; i++) {
      if (nextSet <= block.exercises[i].sets) {
        return { ...s, exercise_idx: i, set_num: nextSet };
      }
    }
    return { ...s, block_idx: s.block_idx + 1, exercise_idx: 0, set_num: 1 };
  } else {
    const ex = block.exercises[s.exercise_idx];
    if (s.set_num < ex.sets) {
      return { ...s, set_num: s.set_num + 1 };
    }
    const nextExIdx = s.exercise_idx + 1;
    if (nextExIdx >= block.exercises.length) {
      return { ...s, block_idx: s.block_idx + 1, exercise_idx: 0, set_num: 1 };
    }
    return { ...s, exercise_idx: nextExIdx, set_num: 1 };
  }
}

export function isComplete(state) {
  return state.block_idx >= blocksForDay(state.day).length && waitingExercises(state).length === 0;
}

export function currentBlock(state) {
  return blocksForDay(state.day)[state.block_idx] || null;
}

export function currentExercise(state) {
  const block = currentBlock(state);
  if (!block) return null;
  return block.exercises[state.exercise_idx] || null;
}

export function getRestSeconds(state) {
  const block = currentBlock(state);
  if (!block) return 60;
  if (block.type !== 'superset') return block.rest_between_sets_sec || 90;
  return block.rest_between_exercises_sec || 60;
}

export function summarizeSession(session) {
  const byEx = {};
  for (const s of session.sets) {
    if (!byEx[s.exercise_id]) byEx[s.exercise_id] = [];
    byEx[s.exercise_id].push(s);
  }

  const exercises = [];

  for (const [exId, sets] of Object.entries(byEx)) {
    const ex = findExercise(exId);
    const done = sets.filter(s => !s.skipped);
    const skipped = done.length === 0;
    const repsStr = done.map(s => s.reps).join(', ');
    const weight = done[0]?.weight ?? 0;
    exercises.push({ name: ex.name, weight, repsStr, skipped, setsCount: sets.length, doneSets: done.length });
  }

  return { exercises, duration_min: session.duration_min, day: session.day ?? null };
}

// Would logging the current set finish the whole program?
// Used by the notification widget: the final "Log same" must open the app so
// the Summary screen is reachable, while every other press stays in the
// notification drawer. `advance` is pure, so we can simulate it safely.
export function isFinalSet(state) {
  if (!state || isComplete(state)) return false;
  return isComplete(advance(state));
}
