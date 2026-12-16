// What the logging screen shows in the gap between the exercise and the
// logger. App.js applies these transitions; the tests pin them.
//
//   idle       — empty gap
//   rest       — countdown
//   fireworks  — full-screen explosion after the countdown reaches 0
//   go         — the "let's go" box after that explosion finishes

export const GO_LINES = ['LET\u2019S', 'FUCKING', 'GO'];

export function phaseOf({ step, showExplosion, showGo }) {
  if (showExplosion) return 'fireworks';
  if (step === 'REST') return 'rest';
  if (showGo) return 'go';
  return 'idle';
}

function center(phase, extra) {
  return {
    phase,
    showTimer: phase === 'rest',
    showFireworks: phase === 'fireworks',
    showGo: phase === 'go',
    ...extra,
  };
}

// `endRestEarly` stops a countdown that is still on screen and must not ring
// the bell or play fireworks for that rest. Logging during rest is that case:
// the log itself then starts the next rest.
export function nextCenterAfter(event, phase) {
  switch (event) {
    case 'rest-start':
      return center('rest', { endRestEarly: false });
    case 'rest-natural-end':
      if (phase !== 'rest') return center(phase, { endRestEarly: false });
      return center('fireworks', { endRestEarly: false });
    case 'fireworks-done':
      if (phase !== 'fireworks') return center(phase, { endRestEarly: false });
      return center('go', { endRestEarly: false });
    case 'rest-skip':
      return center('idle', { endRestEarly: phase === 'rest' || phase === 'fireworks' });
    case 'log-set':
      return center('idle', { endRestEarly: phase === 'rest' || phase === 'fireworks' });
    case 'leave-exercise':
      return center('idle', { endRestEarly: phase === 'rest' || phase === 'fireworks' });
    default:
      throw new Error(`unknown rest presentation event ${event}`);
  }
}
