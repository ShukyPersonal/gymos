// Recent rated sets for one exercise, split by the workout order in which
// they happened. Older sessions without an explicit day predate the A/B
// program and cannot be placed in either row reliably.
const RATING_DAYS = ['A', 'B'];
const VALID_FEELS = new Set(['easy', 'ok', 'hard']);

export function recentRatingsForExercise(history, currentSession, exerciseId, limit = 10) {
  const byDay = { A: [], B: [] };
  const sessions = [...history].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (currentSession) sessions.push({ ...currentSession, date: currentSession.started_at });

  for (const session of sessions) {
    if (!RATING_DAYS.includes(session.day)) continue;
    // The Sheets restore groups rows by date. Duplicate uploads can leave the
    // same set in that group twice; local sets have a unique timestamp.
    const restoredSetsSeen = new Set();
    for (const set of session.sets || []) {
      if (set.exercise_id !== exerciseId || set.skipped || !VALID_FEELS.has(set.feel)) continue;
      if (set.reps == null && !set.duration_sec) continue;
      if (!set.timestamp) {
        const key = `${set.set_num}|${set.weight}|${set.reps}|${set.feel}`;
        if (restoredSetsSeen.has(key)) continue;
        restoredSetsSeen.add(key);
      }
      byDay[session.day].push({
        feel: set.feel,
        weight: Number(set.weight ?? 0),
        reps: Number(set.reps ?? set.duration_sec),
      });
    }
  }

  for (const day of RATING_DAYS) {
    const recent = byDay[day].slice(-limit);
    byDay[day] = recent.map((set, index) => ({
      ...set,
      changed: index > 0 &&
        (set.weight !== recent[index - 1].weight || set.reps !== recent[index - 1].reps),
    }));
  }
  return byDay;
}
