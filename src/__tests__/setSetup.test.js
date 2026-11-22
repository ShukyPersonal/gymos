import { findExercise } from '../progression';
import { nextSetSetup } from '../setSetup';

test('uses the same saved or starting load for setup and set input', () => {
  const bench = findExercise('incline_bench_press');
  expect(nextSetSetup(bench)).toMatchObject({
    weight: 28, reps: undefined, loadLabel: '28 kg / dumbbell', notificationLoad: '28 kg each',
  });
  expect(nextSetSetup(bench, { weight: 30, reps: 8 })).toMatchObject({
    weight: 30, reps: 8, loadLabel: '30 kg / dumbbell', notificationLoad: '30 kg each',
  });
});

test('distinguishes machine assistance from dumbbells and bodyweight', () => {
  expect(nextSetSetup(findExercise('assisted_pullups'), { weight: 0, reps: 10 })).toMatchObject({
    weight: 0, notificationLoad: '0 kg assist', loadLabel: '0 kg assist',
  });
  expect(nextSetSetup(findExercise('dragon_flag'))).toMatchObject({
    notificationLoad: 'Bodyweight', loadLabel: 'Bodyweight',
  });
});
