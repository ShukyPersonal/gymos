export function nextSetSetup(exercise, last) {
  const weight = last?.weight ?? exercise.starting_weight;
  const unit = exercise.assist_mode ? 'kg assist' : 'kg / dumbbell';
  const notificationUnit = exercise.assist_mode ? unit : 'kg each';
  return {
    weight,
    reps: last?.reps,
    unit,
    loadLabel: exercise.bodyweight ? 'Bodyweight' : `${weight} ${unit}`,
    notificationLoad: exercise.bodyweight ? 'Bodyweight' : `${weight} ${notificationUnit}`,
  };
}
