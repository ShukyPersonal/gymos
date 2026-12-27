// Every set is ready by default. A natural timeout adds a short burst over GO.
export const GO_TEXT = 'LET’S FUCKING GO';

export function phaseOf({ step, showExplosion }) {
  if (showExplosion) return 'fireworks';
  return step === 'REST' ? 'rest' : 'go';
}

function center(phase, extra) {
  return {
    phase,
    showTimer: phase === 'rest',
    showFireworks: phase === 'fireworks',
    showGo: phase !== 'rest',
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
    case 'log-set':
    case 'leave-exercise':
      return center('go', { endRestEarly: phase !== 'go' });
    default:
      throw new Error(`unknown rest presentation event ${event}`);
  }
}
