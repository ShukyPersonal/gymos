const { findExercise } = require('../progression');
const { exerciseShortName, setDots } = require('../exerciseLabel');
const { GO_TEXT, phaseOf, nextCenterAfter } = require('../restPresentation');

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

test('a new set is ready without a previous timer', () => {
  expect(phaseOf({ step: 'WEIGHT', showExplosion: false })).toBe('go');
  expect(GO_TEXT).toBe('LET’S FUCKING GO');
});

test.each(['rest-skip', 'log-set', 'leave-exercise'])('%s cancels rest without a burst', event => {
  const resting = nextCenterAfter('rest-start', 'go');
  expect(resting).toMatchObject({ showTimer: true, showGo: false, showFireworks: false });
  const early = nextCenterAfter(event, resting.phase);
  expect(early).toMatchObject({ phase: 'go', showGo: true, showFireworks: false, endRestEarly: true });
  expect(nextCenterAfter('rest-natural-end', early.phase).showFireworks).toBe(false);
  expect(nextCenterAfter('rest-start', early.phase).showTimer).toBe(true);
  expect(nextCenterAfter(event, 'go').endRestEarly).toBe(false);
});

test('a natural end displays GO with a burst and stays ready afterwards', () => {
  const fireworks = nextCenterAfter('rest-natural-end', 'rest');
  expect(fireworks).toMatchObject({ phase: 'fireworks', showFireworks: true, showGo: true });
  expect(nextCenterAfter('fireworks-done', fireworks.phase)).toMatchObject({
    phase: 'go', showGo: true, showFireworks: false, showTimer: false,
  });
  expect(nextCenterAfter('fireworks-done', 'rest').showTimer).toBe(true);
});
