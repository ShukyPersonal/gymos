export function nextSetSetup(exercise, last) {
  if (exercise.walk_goal_min) {
    const goal = exercise.walk_goal_min + ' min goal';
    return { notificationLoad: goal, loadLabel: goal };
  }
  if (exercise.duration_sec) {
    const time = formatDuration(exercise.duration_sec);
    return { notificationLoad: time, loadLabel: time };
  }
  const weight = last?.weight ?? exercise.starting_weight;
  const unit = exercise.assist_mode ? 'kg assist'
    : exercise.unit === 'total' ? 'kg total'
    : exercise.unit === 'machine' ? 'kg' : 'kg / dumbbell';
  const notificationUnit = unit !== 'kg / dumbbell' ? unit : 'kg each';
  return {
    weight,
    reps: last?.reps ?? exercise.starting_reps,
    unit,
    loadLabel: exercise.bodyweight ? 'Bodyweight' : `${weight} ${unit}`,
    notificationLoad: exercise.bodyweight ? 'Bodyweight' : `${weight} ${notificationUnit}`,
  };
}

export function formatDuration(seconds) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
