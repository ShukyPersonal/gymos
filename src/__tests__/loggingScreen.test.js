const { findExercise } = require('../progression');
const { exerciseShortName, setDots } = require('../exerciseLabel');
const { GO_LINES, nextCenterAfter } = require('../restPresentation');

test('pill text uses short_name and falls back to the exercise name', () => {
  expect(exerciseShortName(findExercise('hammer_curls'))).toBe('Hammer Curls');
  expect(exerciseShortName(findExercise('dragon_flag'))).toBe('Dragon Flag');
  expect(exerciseShortName({ name: 'Only Full' })).toBe('Only Full');
  expect(exerciseShortName({ name: 'Full', short_name: '   ' })).toBe('Full');
});

test('set dots fill logged or skipped sets and leave the rest empty', () => {
  const curls = findExercise('hammer_curls');
  expect(setDots(curls, [])).toEqual([false, false, false, false]);
  expect(setDots(curls, [
    { exercise_id: 'hammer_curls', set_num: 1 },
  ])).toEqual([true, false, false, false]);
  expect(setDots(curls, [
    { exercise_id: 'hammer_curls', set_num: 1 },
    { exercise_id: 'dragon_flag', set_num: 1 },
  ])).toEqual([true, false, false, false]);
  expect(setDots(curls, [
    { exercise_id: 'hammer_curls', set_num: 2, skipped: true },
  ])).toEqual([false, true, false, false]);
});

test('logging during rest ends that rest with no fireworks and no go box', () => {
  const resting = nextCenterAfter('rest-start', 'idle');
  expect(resting).toMatchObject({
    phase: 'rest', showTimer: true, showFireworks: false, showGo: false, endRestEarly: false,
  });

  const early = nextCenterAfter('log-set', resting.phase);
  expect(early.endRestEarly).toBe(true);
  expect(early.showTimer).toBe(false);
  expect(early.showFireworks).toBe(false);
  expect(early.showGo).toBe(false);

  const next = nextCenterAfter('rest-start', early.phase);
  expect(next).toMatchObject({ phase: 'rest', showGo: false, showFireworks: false });
});

test('the go box shows only after a natural rest and clears on the next log', () => {
  const resting = nextCenterAfter('rest-start', 'idle');

  const skipped = nextCenterAfter('rest-skip', resting.phase);
  expect(skipped.phase).toBe('idle');
  expect(skipped.showGo).toBe(false);
  expect(skipped.showFireworks).toBe(false);
  expect(skipped.endRestEarly).toBe(true);
  expect(nextCenterAfter('fireworks-done', skipped.phase).showGo).toBe(false);

  const fireworks = nextCenterAfter('rest-natural-end', resting.phase);
  expect(fireworks).toMatchObject({ phase: 'fireworks', showFireworks: true, showGo: false });
  const go = nextCenterAfter('fireworks-done', fireworks.phase);
  expect(go).toMatchObject({ phase: 'go', showGo: true, showFireworks: false, showTimer: false });
  expect(GO_LINES.join(' ')).toBe('LET\u2019S FUCKING GO');

  const logged = nextCenterAfter('log-set', go.phase);
  expect(logged.showGo).toBe(false);
  expect(logged.endRestEarly).toBe(false);

  expect(nextCenterAfter('leave-exercise', 'go').showGo).toBe(false);
  expect(nextCenterAfter('rest-natural-end', 'idle').showFireworks).toBe(false);
});
