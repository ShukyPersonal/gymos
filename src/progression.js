import primaryProgram from '../program.json';
import partner from './partnerProgram';

const programFor = profile => profile === 'partner' ? partner : primaryProgram;

export function totalProgramSets(dayId, profile) {
  return blocksForDay(dayId, profile).flatMap(block => block.exercises)
    .reduce((total, exercise) => total + exercise.sets, 0);
}

export function findExercise(id, profile) {
  return programFor(profile).blocks.flatMap(block => block.exercises)
    .find(exercise => exercise.id === id) ?? null;
}

export function findDay(dayId, profile) {
  const { days } = programFor(profile);
  return days.find(d => d.id === dayId) || days[0];
}

export function blocksForDay(dayId, profile) {
  const { blocks } = programFor(profile);
  return findDay(dayId, profile).block_order.map(id => blocks.find(b => b.id === id));
}

function pendingSets(state, exercise) {
  if (!exercise) return [];
  const handled = new Set((state.sets || [])
    .filter(set => set.exercise_id === exercise.id)
    .map(set => set.set_num));
  return Array.from({ length: exercise.sets }, (_, i) => i + 1)
    .filter(setNum => !handled.has(setNum));
}

// A swap copies today's blocks onto the session. Until then the program order
// is the workout order, including states saved before swapping existed.
function workoutBlocks(state) {
  if (state?.session_blocks) return state.session_blocks;
  return blocksForDay(state?.day, state?.profile);
}

// A parked exercise still sits in its block until a swap replaces it.
// Displaced entries remember the exercise id because the slot now holds
// whatever was swapped in.
function isParkedSlot(state, blockIdx, exerciseIdx) {
  return (state.waiting_exercises ?? []).some(item =>
    !item.displaced && item.block_idx === blockIdx && item.exercise_idx === exerciseIdx);
}

function blockHasParked(state, blockIdx) {
  return (state.waiting_exercises ?? []).some(item =>
    !item.displaced && item.block_idx === blockIdx);
}

function blockContaining(exerciseId, state) {
  for (const block of blocksForDay(state.day, state.profile)) {
    if (block.exercises.some(ex => ex.id === exerciseId)) return block;
  }
  return null;
}

// Resuming an exercise that was swapped out of its block is a one-exercise
// interruption. Rest stays the rest that block used between its own sets.
function resumedBlock(state) {
  const exercise = findExercise(state.resumed_exercise_id, state.profile);
  const origin = blockContaining(state.resumed_exercise_id, state);
  if (!exercise || !origin) return null;
  const rest = origin.type === 'superset' && state.profile !== 'partner'
    ? (origin.rest_between_exercises_sec || 60)
    : (origin.rest_between_sets_sec || 90);
  return {
    id: origin.id,
    name: origin.name,
    type: 'solo',
    rest_between_sets_sec: rest,
    exercises: [exercise],
  };
}

// The next set of an exercise is based on what was logged, so switching away
// and back never silently skips a set. Skipped sets count as handled too.
export function nextSetForExercise(state, exerciseId) {
  const block = currentBlock(state);
  if (!block) return null;
  const exerciseIdx = block.exercises.findIndex(item => item.id === exerciseId);
  if (exerciseIdx < 0) return null;
  if (!state.return_cursor && !state.resumed_exercise_id
    && isParkedSlot(state, state.block_idx, exerciseIdx)) return null;
  return pendingSets(state, block.exercises[exerciseIdx])[0] ?? null;
}

export function waitingExercises(state) {
  const blocks = workoutBlocks(state);
  return (state.waiting_exercises ?? []).flatMap(position => {
    const slot = blocks[position.block_idx]?.exercises?.[position.exercise_idx];
    const exercise = position.displaced ? findExercise(position.exercise_id, state.profile) : slot;
    if (!exercise) return [];
    const sets = pendingSets(state, exercise);
    if (!sets.length) return [];
    return [{ ...position, exercise, nextSet: sets[0], remaining: sets.length }];
  });
}

export function canDeferExercise(state) {
  if (!state || state.return_cursor || state.resumed_exercise_id || state.swap_slot) return false;
  const exercise = currentExercise(state);
  return !!exercise && pendingSets(state, exercise).length > 0;
}

function firstPlayableInBlock(state, blockIdx, afterIdx = -1) {
  const block = workoutBlocks(state)[blockIdx];
  if (!block?.exercises?.length) return null;
  const order = [];
  for (let i = afterIdx + 1; i < block.exercises.length; i++) order.push(i);
  for (let i = 0; i <= afterIdx; i++) order.push(i);
  for (const exerciseIdx of order) {
    if (isParkedSlot(state, blockIdx, exerciseIdx)) continue;
    const pending = pendingSets(state, block.exercises[exerciseIdx]);
    if (pending.length) return { exercise_idx: exerciseIdx, set_num: pending[0] };
  }
  return null;
}

function enterFollowingBlock(state, fromBlockIdx) {
  const blocks = workoutBlocks(state);
  for (let blockIdx = fromBlockIdx + 1; blockIdx < blocks.length; blockIdx++) {
    const slot = firstPlayableInBlock(state, blockIdx);
    if (slot) {
      return {
        ...state,
        block_idx: blockIdx,
        exercise_idx: slot.exercise_idx,
        set_num: slot.set_num,
        flex_order: false,
      };
    }
  }
  return { ...state, block_idx: blocks.length, exercise_idx: 0, set_num: 1, flex_order: false };
}

function landAfterDefer(state, vacated) {
  const here = firstPlayableInBlock(state, vacated.block_idx, vacated.exercise_idx);
  if (here) {
    return {
      ...state,
      block_idx: vacated.block_idx,
      exercise_idx: here.exercise_idx,
      set_num: here.set_num,
      flex_order: false,
    };
  }
  return enterFollowingBlock(state, vacated.block_idx);
}

export function deferExercise(state) {
  if (!canDeferExercise(state)) return state;
  const vacated = { block_idx: state.block_idx, exercise_idx: state.exercise_idx };
  const { switch_from, ...session } = state;
  return landAfterDefer({
    ...session,
    waiting_exercises: [...(state.waiting_exercises ?? []), vacated],
  }, vacated);
}

// Exercises still waiting to be started, outside the block that is being
// parked. The open picker keeps using the vacated block, not wherever the
// cursor moved after the defer.
export function swapCandidates(state) {
  const choosing = !!state?.swap_slot;
  if (!choosing && !canDeferExercise(state)) return [];
  const anchorBlock = choosing ? state.swap_slot.block_idx : state.block_idx;
  const blocks = workoutBlocks(state);
  const waitingIds = new Set(waitingExercises(state).map(item => item.exercise.id));
  const candidates = [];
  for (let blockIdx = 0; blockIdx < blocks.length; blockIdx++) {
    if (blockIdx === anchorBlock) continue;
    const block = blocks[blockIdx];
    for (let exerciseIdx = 0; exerciseIdx < block.exercises.length; exerciseIdx++) {
      const exercise = block.exercises[exerciseIdx];
      if (waitingIds.has(exercise.id)) continue;
      if ((state.sets || []).some(set => set.exercise_id === exercise.id)) continue;
      if (!pendingSets(state, exercise).length) continue;
      candidates.push({
        exercise,
        block_idx: blockIdx,
        exercise_idx: exerciseIdx,
        block_name: block.name,
      });
    }
  }
  return candidates;
}

export function beginComeBackLater(state) {
  if (!canDeferExercise(state)) return state;
  const candidates = swapCandidates(state);
  const vacated = { block_idx: state.block_idx, exercise_idx: state.exercise_idx };
  const deferred = deferExercise(state);
  if (!candidates.length) return deferred;
  return { ...deferred, swap_slot: vacated };
}

export function cancelSwap(state) {
  if (!state?.swap_slot) return state;
  const { swap_slot, ...rest } = state;
  return rest;
}

export function swapInExercise(state, exerciseId) {
  if (!state?.swap_slot) return state;
  const chosen = swapCandidates(state).find(item => item.exercise.id === exerciseId);
  if (!chosen) return state;
  const blocks = JSON.parse(JSON.stringify(workoutBlocks(state)));
  const { block_idx: destBlock, exercise_idx: destExercise } = state.swap_slot;
  const source = blocks[chosen.block_idx]?.exercises?.[chosen.exercise_idx];
  const displaced = blocks[destBlock]?.exercises?.[destExercise];
  if (!source || source.id !== exerciseId || !displaced || source.id === displaced.id) return state;
  blocks[destBlock].exercises[destExercise] = source;
  blocks[chosen.block_idx].exercises.splice(chosen.exercise_idx, 1);
  const waiting_exercises = (state.waiting_exercises ?? []).map(item => {
    if (!item.displaced && item.block_idx === destBlock && item.exercise_idx === destExercise) {
      return { ...item, exercise_id: displaced.id, displaced: true };
    }
    return item;
  });
  const pending = pendingSets(state, source);
  const { swap_slot, ...rest } = state;
  return {
    ...rest,
    session_blocks: blocks,
    waiting_exercises,
    block_idx: destBlock,
    exercise_idx: destExercise,
    set_num: pending[0] ?? 1,
    flex_order: false,
  };
}

export function resumeWaitingExercise(state, exerciseId) {
  if (state.return_cursor || state.swap_slot) return state;
  const waiting = waitingExercises(state).find(item => item.exercise.id === exerciseId);
  if (!waiting) return state;
  const { switch_from, ...session } = state;
  const resumed = {
    ...session,
    return_cursor: {
      switch_from,
      block_idx: state.block_idx,
      exercise_idx: state.exercise_idx,
      set_num: state.set_num,
      flex_order: state.flex_order ?? false,
    },
    set_num: waiting.nextSet,
    flex_order: true,
  };
  // The interruption block has a single exercise at index 0. The return
  // cursor still remembers the slot we left.
  if (waiting.displaced) {
    return { ...resumed, resumed_exercise_id: exerciseId, exercise_idx: 0 };
  }
  return { ...resumed, block_idx: waiting.block_idx, exercise_idx: waiting.exercise_idx };
}

export function returnFromWaitingExercise(state) {
  if (!state.return_cursor) return state;
  const { return_cursor: cursor, resumed_exercise_id, ...session } = state;
  return { ...session, ...cursor };
}

// Switching back to the partner in the same superset puts both exercises
// back in play. The saved return set can become stale as soon as we log it.
function rejoinSuperset(state) {
  const { return_cursor, ...session } = state;
  return {
    ...session,
    flex_order: true,
    waiting_exercises: (state.waiting_exercises ?? []).filter(item =>
      item.displaced || item.block_idx !== state.block_idx || item.exercise_idx !== state.exercise_idx),
  };
}

export function switchExercise(state, exerciseId) {
  const block = currentBlock(state);
  if (block?.type !== 'superset') return state;
  const exerciseIdx = block.exercises.findIndex(ex => ex.id === exerciseId);
  if (exerciseIdx < 0 || exerciseIdx === state.exercise_idx) return state;
  if (!state.return_cursor && isParkedSlot(state, state.block_idx, exerciseIdx)) return state;
  const nextSet = nextSetForExercise(state, exerciseId);
  if (nextSet === null) return state;
  const session = state.return_cursor?.block_idx === state.block_idx ? rejoinSuperset(state) : state;
  const next = { ...session, exercise_idx: exerciseIdx, set_num: nextSet };
  // A tap selects the upcoming set. Returning before logging cancels the
  // selection, even if the workout was saved and restored between taps.
  if (next.switch_from === exerciseId) delete next.switch_from;
  else if (!session.flex_order) next.switch_from = session.switch_from ?? block.exercises[state.exercise_idx].id;
  return next;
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
      if (isParkedSlot(state, state.block_idx, exerciseIdx)) continue;
      const ex = block.exercises[exerciseIdx];
      if (setNum <= ex.sets && !handled.has(`${ex.id}:${setNum}`)) {
        return { ...state, exercise_idx: exerciseIdx, set_num: setNum };
      }
    }
  }
  return enterFollowingBlock(state, state.block_idx);
}

// Alternates by the next unlogged set. Used once a block's order no longer
// matches a fresh superset: an exercise was parked, or a swap moved one in.
function advancePendingSuperset(state, block) {
  const current = block.exercises[state.exercise_idx];
  const handled = new Set((state.sets || []).map(set => `${set.exercise_id}:${set.set_num}`));
  if (current) handled.add(`${current.id}:${state.set_num}`);
  const pendingOf = (exercise) => {
    const sets = [];
    for (let setNum = 1; setNum <= exercise.sets; setNum++) {
      if (!handled.has(`${exercise.id}:${setNum}`)) sets.push(setNum);
    }
    return sets;
  };
  const order = [];
  for (let i = state.exercise_idx + 1; i < block.exercises.length; i++) order.push(i);
  for (let i = 0; i < state.exercise_idx; i++) order.push(i);
  for (const exerciseIdx of order) {
    if (isParkedSlot(state, state.block_idx, exerciseIdx)) continue;
    const pending = pendingOf(block.exercises[exerciseIdx]);
    if (pending.length) return { ...state, exercise_idx: exerciseIdx, set_num: pending[0] };
  }
  if (current && !isParkedSlot(state, state.block_idx, state.exercise_idx)) {
    const pending = pendingOf(current);
    if (pending.length) return { ...state, set_num: pending[0] };
  }
  return enterFollowingBlock(state, state.block_idx);
}

export function advance(state) {
  const { switch_from, ...s } = state;
  // Notifications call advance on a copy to preview a successful log.
  if (switch_from) s.flex_order = true;
  if (s.resumed_exercise_id) {
    const exercise = findExercise(s.resumed_exercise_id, state.profile);
    // advance also previews the set before it is recorded for the notification.
    const nextSet = pendingSets(s, exercise).find(setNum => setNum !== s.set_num);
    if (nextSet !== undefined) return { ...s, set_num: nextSet };
    const waiting = (s.waiting_exercises ?? []).filter(item =>
      !(item.displaced && item.exercise_id === s.resumed_exercise_id));
    return returnFromWaitingExercise({ ...s, waiting_exercises: waiting });
  }

  const block = currentBlock(s);
  if (!block) return s;

  if (s.return_cursor) {
    const exercise = block.exercises[s.exercise_idx];
    const nextSet = pendingSets(s, exercise).find(setNum => setNum !== s.set_num);
    if (nextSet !== undefined) return { ...s, set_num: nextSet };
    if (block.type === 'superset' && s.return_cursor.block_idx === s.block_idx) {
      return advanceFlexibleSuperset(rejoinSuperset(s), block);
    }
    const waiting = (s.waiting_exercises ?? []).filter(item =>
      item.displaced || item.block_idx !== s.block_idx || item.exercise_idx !== s.exercise_idx);
    return returnFromWaitingExercise({ ...s, waiting_exercises: waiting });
  }

  if (block.type === 'superset') {
    if (s.flex_order) return advanceFlexibleSuperset(s, block);
    // Skipping out of order can leave a gap in the normal set sequence.
    if (s.session_blocks || blockHasParked(s, s.block_idx) || s.sets?.some(set => set.skipped)) {
      return advancePendingSuperset(s, block);
    }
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
    return enterFollowingBlock(s, s.block_idx);
  } else {
    const ex = block.exercises[s.exercise_idx];
    if (s.set_num < ex.sets) {
      return { ...s, set_num: s.set_num + 1 };
    }
    const nextExIdx = s.exercise_idx + 1;
    if (nextExIdx < block.exercises.length && !isParkedSlot(s, s.block_idx, nextExIdx)) {
      const pending = pendingSets(s, block.exercises[nextExIdx]);
      if (pending.length) return { ...s, exercise_idx: nextExIdx, set_num: pending[0] };
    }
    return enterFollowingBlock(s, s.block_idx);
  }
}

// In a superset, skip only the selected set. For a solo exercise, skip
// all its remaining sets. Keep the original state intact until confirmation.
export function skipCurrentExercise(state) {
  const exercise = currentExercise(state);
  if (!exercise) return state;
  const solo = currentBlock(state).type !== 'superset';
  const sets = [...state.sets];
  const { switch_from, ...session } = state;
  let next = { ...session, sets };
  do {
    sets.push({
      exercise_id: exercise.id, set_num: next.set_num,
      weight: null, reps: null, target_reps: null,
      timestamp: new Date().toISOString(), skipped: true,
    });
    next = advance(next);
  } while (solo && currentExercise(next)?.id === exercise.id);
  return next;
}

export function isComplete(state) {
  return state.block_idx >= workoutBlocks(state).length && waitingExercises(state).length === 0;
}

export function currentBlock(state) {
  if (!state) return null;
  if (state.resumed_exercise_id) return resumedBlock(state);
  return workoutBlocks(state)[state.block_idx] || null;
}

export function currentExercise(state) {
  const exercise = currentBlock(state)?.exercises[state.exercise_idx] ?? null;
  // A swap in an older session saved a copy of the timed walk.
  if (exercise?.id === 'walk' && state.profile === 'partner' && exercise.duration_sec) {
    return findExercise('walk', 'partner');
  }
  return exercise;
}

export function getRestSeconds(state, next = advance(state)) {
  const block = currentBlock(state);
  if (!block) return 60;
  if (state.profile === 'partner') {
    const sameExercise = currentExercise(state)?.id === currentExercise(next)?.id;
    const nextRound = state.block_idx === next.block_idx && next.set_num > state.set_num;
    return sameExercise || nextRound ? block.rest_between_sets_sec : (block.rest_between_exercises_sec ?? 60);
  }
  if (block.type !== 'superset') return block.rest_between_sets_sec || 90;
  return block.rest_between_exercises_sec || 60;
}

export function summarizeSession(session) {
  const byEx = {};
  for (const s of session.sets) {
    if (!byEx[s.exercise_id]) byEx[s.exercise_id] = [];
    byEx[s.exercise_id].push(s);
  }

  const exercises = Object.entries(byEx).map(([id, sets]) => {
    const done = sets.filter(set => !set.skipped);
    return {
      name: findExercise(id, session.profile)?.name ?? id,
      weight: done[0]?.weight ?? 0,
      ...(done[0]?.distance_km != null ? { distance_km: done[0].distance_km } : {}),
      times: done.filter(set => set.duration_sec).map(set => set.duration_sec),
      unit: findExercise(id, session.profile)?.unit,
      repsStr: done.map(set => set.reps).join(', '),
      skipped: done.length === 0,
    };
  });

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
