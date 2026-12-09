// Pill label and set dots on the logging screen. `short_name` is optional;
// the full exercise name is the fallback and stays on the big title.

export function exerciseShortName(exercise) {
  const short = typeof exercise?.short_name === 'string' ? exercise.short_name.trim() : '';
  return short || exercise?.name || '';
}

// One flag per prescribed set. A logged or skipped set is no longer remaining,
// so its dot is filled. Order is set 1, set 2, ...
export function setDots(exercise, sets) {
  const total = Math.max(0, exercise?.sets || 0);
  const done = new Set();
  for (const set of sets || []) {
    if (set?.exercise_id === exercise?.id && Number.isInteger(set.set_num)) done.add(set.set_num);
  }
  return Array.from({ length: total }, (_, i) => done.has(i + 1));
}
