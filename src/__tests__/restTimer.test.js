const {
  advance, beginComeBackLater, cancelSwap, currentExercise, getRestSeconds,
  nextSetForExercise, waitingExercises,
} = require('../progression');
const {
  armRest, beginRestEffect, latchAfterComeBackLater, tickRest,
} = require('../restTimer');

// Day B, Push/Pull almost done: pull-ups has one set left, bench is finished.
// Come back later parks the pull-ups and the picker opens because Chest/Shoulders
// has not started. Cancelling the picker ("Just come back later") is what the
// stuck screenshot followed: the next block is Chest/Shoulders, and the first
// logged set there rests before Incline Chest Flyes set 1.
function workoutWithDeferredPullUps() {
  const sets = [
    ...[1, 2, 3, 4].map(set_num => ({ exercise_id: 'assisted_pullups', set_num })),
    ...[1, 2, 3, 4].map(set_num => ({ exercise_id: 'incline_bench_press', set_num })),
  ];
  const before = {
    day: 'B', block_idx: 2, exercise_idx: 0, set_num: 5, sets,
  };
  const opened = beginComeBackLater(before);
  const parked = cancelSwap(opened);
  const logged = {
    exercise_id: currentExercise(parked).id,
    set_num: parked.set_num,
  };
  const resting = advance({ ...parked, sets: [...parked.sets, logged] });
  return { before, opened, parked, resting, restSecs: getRestSeconds(parked) };
}

// The same order App.js uses: decide the latch, arm the rest, start the
// effect, then tick from `now` through `until` every 250ms.
function playRest({ step, now, secs, until, endLatched }) {
  let latched = endLatched;
  if (latchAfterComeBackLater(step)) latched = true;
  const armed = armRest(now, secs);
  latched = armed.endLatched;
  const opened = beginRestEffect({
    restEndTime: armed.restEndTime,
    endLatched: latched,
    secsLeft: armed.secsLeft,
    showExplosion: false,
    now,
  });
  latched = opened.endLatched;
  let claimed = false;
  let last = null;
  for (let t = now; t <= until; t += 250) {
    last = tickRest({
      restEndTime: armed.restEndTime,
      endLatched: latched,
      now: t,
      completionClaimed: claimed,
    });
    latched = last.endLatched;
    if (last.complete) claimed = true;
    if (last.complete || last.stuck) return { ...last, opened, at: t, claimed };
  }
  return { ...last, opened, at: until, claimed };
}

describe('rest stuck at 0 after Come back later', () => {
  test('the deferred pull-up is still waiting when the chest rest starts', () => {
    const { opened, parked, resting } = workoutWithDeferredPullUps();
    expect(opened.swap_slot).toEqual({ block_idx: 2, exercise_idx: 0 });
    expect(waitingExercises(parked)).toMatchObject([
      { exercise: { id: 'assisted_pullups' }, remaining: 1 },
    ]);
    expect(currentExercise(resting).id).toBe('incline_flyes');
    expect(resting.set_num).toBe(1);
    expect(nextSetForExercise(resting, 'lateral_raises')).toBe(2);
    expect(waitingExercises(resting)).toMatchObject([
      { exercise: { id: 'assisted_pullups' }, remaining: 1 },
    ]);
  });

  test('a latch left set sticks the countdown at 0, including after backgrounding', () => {
    // What handleComeBackLater used to store on the weight screen. The leave-REST
    // effect never ran, and logSet did not clear it. Ticks kept updating the
    // number to 0 and then refused to start the explosion.
    const now = Date.parse('2026-12-06T12:40:00.000Z');
    const restEndTime = now + 30_000;
    const atZero = tickRest({ restEndTime, endLatched: true, now: restEndTime });
    expect(atZero.secsLeft).toBe(0);
    expect(atZero.complete).toBe(false);
    expect(atZero.stuck).toBe(true);

    const resumed = tickRest({
      restEndTime, endLatched: true, now: restEndTime + 60_000,
    });
    expect(resumed.secsLeft).toBe(0);
    expect(resumed.complete).toBe(false);
    expect(resumed.stuck).toBe(true);
  });

  test('Come back later on the weight screen lets the next rest finish at 0', () => {
    const { parked, resting, restSecs } = workoutWithDeferredPullUps();
    expect(restSecs).toBe(30);
    expect(waitingExercises(resting).length).toBe(1);
    const now = Date.parse('2026-12-06T12:40:00.000Z');

    expect(latchAfterComeBackLater('WEIGHT')).toBe(false);
    const played = playRest({
      step: 'WEIGHT',
      now,
      secs: getRestSeconds(parked),
      until: now + restSecs * 1000,
    });

    expect(played.opened.clearedStaleLatch).toBe(false);
    expect(played.secsLeft).toBe(0);
    expect(played.complete).toBe(true);
    expect(played.stuck).toBe(false);
    expect(played.claimed).toBe(true);
    // The waiting exercise is untouched by the rest ending.
    expect(waitingExercises(resting)).toMatchObject([
      { exercise: { id: 'assisted_pullups' }, remaining: 1 },
    ]);
  });

  test('a rest effect still drops a leftover latch when the rest has time left', () => {
    const now = 0;
    const armed = armRest(now, 30);
    const opened = beginRestEffect({
      restEndTime: armed.restEndTime,
      endLatched: true,
      secsLeft: 30,
      showExplosion: false,
      now,
    });
    expect(opened.clearedStaleLatch).toBe(true);
    expect(opened.armInterval).toBe(true);
    expect(opened.endLatched).toBe(false);
    const done = tickRest({
      restEndTime: armed.restEndTime,
      endLatched: opened.endLatched,
      now: armed.restEndTime,
    });
    expect(done.complete).toBe(true);
    expect(done.stuck).toBe(false);
  });

  test('Come back later during a rest cancels that rest and the next one still finishes', () => {
    const now = 1_000_000;
    const first = armRest(now, 45);
    const midway = tickRest({
      restEndTime: first.restEndTime, endLatched: first.endLatched, now: now + 10_000,
    });
    expect(midway.complete).toBe(false);
    expect(midway.secsLeft).toBe(35);

    expect(latchAfterComeBackLater('REST')).toBe(true);
    const cancelled = tickRest({
      restEndTime: 0, endLatched: true, now: now + 10_250,
    });
    expect(cancelled.complete).toBe(false);
    expect(cancelled.stuck).toBe(false);

    const next = playRest({ step: 'WEIGHT', now: now + 20_000, secs: 30, until: now + 50_000 });
    expect(next.complete).toBe(true);
    expect(next.stuck).toBe(false);
    expect(next.secsLeft).toBe(0);
  });

  test('a late tick after backgrounding completes a rest that was not latched', () => {
    const now = 5_000;
    const armed = armRest(now, 45);
    const late = tickRest({
      restEndTime: armed.restEndTime,
      endLatched: armed.endLatched,
      now: now + 120_000,
    });
    expect(late.secsLeft).toBe(0);
    expect(late.complete).toBe(true);
    expect(late.remainingMs).toBeLessThan(0);
  });

  test('the displayed 0 while under a second remains does not finish the rest', () => {
    const now = 0;
    const armed = armRest(now, 30);
    const almost = tickRest({
      restEndTime: armed.restEndTime,
      endLatched: false,
      now: armed.restEndTime - 900,
    });
    expect(almost.secsLeft).toBe(0);
    expect(almost.complete).toBe(false);
    expect(almost.stuck).toBe(false);
  });

  test('claiming the deadline once does not ring the bell on the next tick', () => {
    const done = tickRest({ restEndTime: 10_000, endLatched: false, now: 10_000 });
    expect(done.complete).toBe(true);
    const again = tickRest({
      restEndTime: 10_000,
      endLatched: done.endLatched,
      now: 10_250,
      completionClaimed: true,
    });
    expect(again.complete).toBe(false);
    expect(again.stuck).toBe(false);
    expect(again.secsLeft).toBe(0);
  });
});
