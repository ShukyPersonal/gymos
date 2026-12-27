import { advance, beginComeBackLater, currentExercise, getRestSeconds, isComplete,
  resumeWaitingExercise, swapInExercise, totalProgramSets } from '../progression';
import { pickTrainingDay } from '../trainingDay';
import { nextSetSetup } from '../setSetup';
import { EXERCISE_ICONS } from '../exerciseIcons';
import { walkResult } from '../walking';

const first = day => ({ profile: 'partner', day, block_idx: 0, exercise_idx: 0, set_num: 1, sets: [] });
const press = 'incline_press_15';
const repeat = (count, ...ids) => Array.from({ length: count }, () => ids).flat();

test('manual walks accept minutes without seconds and require positive time and distance', () => {
  const data = {minutes:'20', seconds:'', km:'1.68'};
  expect(walkResult(data)).toEqual({duration_sec:1200, distance_km:1.68});
  for (const invalid of [{minutes:''}, {minutes:'-1'}, {seconds:'60'}, {km:''}, {km:'0'}, {km:'1.2.3'}]) {
    expect(walkResult({...data, ...invalid})).toBeNull();
  }
  const legacy = {...first('B'), session_blocks:[{exercises:[{id:'walk', duration_sec:1200}]}]};
  expect(currentExercise(legacy).walk_goal_min).toBe(20);
  expect(currentExercise(legacy).duration_sec).toBeUndefined();
});

test.each([
  ['A', [...repeat(3, press, 'goblet_squat'), ...repeat(2, 'rdl', 'lateral_raises'),
    ...repeat(3, 'seated_row'), ...repeat(3, 'mat_crunches'), 'walk'],
    [60,90,60,90,60,60,60,90,60,60,90,90,60,90,90,60]],
  ['B', [...repeat(3, press, 'lunges'), ...repeat(3, 'hip_thrust'), ...repeat(3, 'lat_pulldown'),
    ...repeat(3, 'mat_abs', 'skull_crusher'), 'walk'],
    [60,90,60,90,60,60,90,90,60,90,90,60,60,90,60,90,60,60]],
])('Partner day %s has the right workout order, count and rest after each set', (day, ids, rests) => {
  let state = first(day);
  expect(totalProgramSets(day, 'partner')).toBe(ids.length);
  for (const [i, id] of ids.entries()) {
    const ex = currentExercise(state);
    expect(ex.id).toEqual(id);
    expect(EXERCISE_ICONS[id]).toBeDefined();
    expect(state.set_num).toBe(ids.slice(0, i+1).filter(x => x === id).length);
    const next = advance({ ...state, sets: [...state.sets, {exercise_id:id, set_num:state.set_num}] });
    if (i < rests.length) expect(getRestSeconds(state, next)).toEqual(rests[i]);
    state = next;
  }
  expect(isComplete(state)).toBe(true);
});

test('same exercise names use the correct load for the active profile, even after swapping', () => {
  const swapped = swapInExercise(beginComeBackLater(first('A')), 'lateral_raises');
  expect(nextSetSetup(currentExercise(swapped))).toMatchObject({weight:5, reps:8, notificationLoad:'5 kg each'});
  const resumed = resumeWaitingExercise(swapped, press);
  expect(currentExercise(resumed).name).toContain('15°');
  const lunge = currentExercise(advance(first('B')));
  expect(lunge.rep_unit).toBe('per leg');
  expect(nextSetSetup(lunge)).toMatchObject({notificationLoad:'14 kg total', reps:8});
  expect(nextSetSetup(lunge, {weight:16,reps:10}).reps).toBe(10);
});

test('Partner alternates across weeks, ignoring workouts with no logged sets', () => {
  const now = new Date('2026-12-25T12:00:00Z');
  const sessions = [{ day:'A', date:'2026-11-01', sets:[{reps:8}] }, { day:'B', sets:[{skipped:true}] }];
  expect(pickTrainingDay([], now, 'partner')).toBe('A');
  expect(pickTrainingDay(sessions, now, 'partner')).toBe('B');
});
