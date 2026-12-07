// Rest countdown decisions. The on-screen number and the bell both come from
// one timestamp (rest end minus Date.now()), so a tick that runs late — after
// the app was backgrounded — still sees the real deadline. Nothing here reads
// the wall clock itself; callers pass `now`.

// FLOOR, not round. Android's chronometer truncates, and rounding made the
// big title sit one second ahead of it and rang the bell early.
export function displayedSeconds(remainingMs) {
  return Math.max(0, Math.floor(remainingMs / 1000));
}

// Come back later sets this latch only to stop a rest that is already on
// screen, so a tick already in flight cannot also ring the bell. Setting it
// while the user is entering the next set used to survive into that set's
// rest: the countdown reached 0 and then refused to advance.
export function latchAfterComeBackLater(step) {
  return step === 'REST';
}

// A newly armed rest has not ended yet. This drops a latch left over from
// the previous rest or from Come back later.
export function armRest(now, secs) {
  return {
    restEndTime: now + secs * 1000,
    secsLeft: secs,
    endLatched: false,
  };
}

// Called when the REST step's timer effect starts.
// `goToWeight` repeats the old shortcut: the deadline was already handled and
// the explosion is gone, so don't sit on a 0. `clearedStaleLatch` is the
// stuck-at-0 failure: the latch is set but this rest still has time left.
export function beginRestEffect({ restEndTime, endLatched, secsLeft, showExplosion, now }) {
  if (secsLeft <= 0 && !showExplosion && endLatched) {
    return { armInterval: false, goToWeight: true, endLatched: true, clearedStaleLatch: false };
  }
  const remainingMs = restEndTime - now;
  if (endLatched && remainingMs > 0) {
    return { armInterval: true, goToWeight: false, endLatched: false, clearedStaleLatch: true };
  }
  return { armInterval: true, goToWeight: false, endLatched: !!endLatched, clearedStaleLatch: false };
}

// One countdown tick.
// `complete` — deadline just arrived; ring the bell and play the explosion,
// which is what moves the screen on to the next set.
// `stuck` — the deadline has passed, nobody has claimed it, and the latch is
// blocking that claim. The number on screen is 0. A latch set by `complete`
// itself is not stuck: pass `completionClaimed`.
// A rest cancelled by zeroing its end time is not stuck either.
export function tickRest({ restEndTime, endLatched, now, completionClaimed = false }) {
  const remainingMs = restEndTime - now;
  const secsLeft = displayedSeconds(remainingMs);
  const deadline = remainingMs <= 0;
  if (deadline && !endLatched) {
    return { secsLeft, remainingMs, endLatched: true, complete: true, stuck: false };
  }
  if (deadline && endLatched && !completionClaimed && restEndTime > 0) {
    return { secsLeft, remainingMs, endLatched: true, complete: false, stuck: true };
  }
  return { secsLeft, remainingMs, endLatched: !!endLatched, complete: false, stuck: false };
}
