// Starting loads in kg. A day owns its blocks, including their round counts.
function lift(id, name, shortName, sets, kg, unit, min, max = min) {
  return {
    id, name, short_name: shortName, sets, starting_weight: kg, unit,
    weight_increment: 1, rep_range: [min, max], starting_reps: min,
  };
}
function block(id, name, ...exercises) {
  return {
    id, name, type: exercises.length > 1 ? 'superset' : 'solo',
    rest_between_exercises_sec: 60, rest_between_sets_sec: 90, exercises,
  };
}
const press = lift('incline_press_15', 'Incline Chest Press 15°', 'Chest Press', 3, 14, 'each', 8);
const abs = { id: 'mat_abs', name: 'Mat Abs', sets: 3, duration_sec: 60, bodyweight: true };
const walk = block('cardio', 'Walk', { id: 'walk', name: 'Walking', sets: 1, walk_goal_min: 20 });
export default {
  days: [
    { id: 'A', label: 'Goblet squats', block_order: ['squats', 'hinge', 'row', 'abs', 'cardio'] },
    { id: 'B', label: 'Lunges', block_order: ['lunges', 'hips', 'pull', 'arms', 'cardio'] },
  ],
  blocks: [
    block('squats', 'Chest & legs', press,
      lift('goblet_squat', 'Goblet Squat', 'Squat', 3, 14, 'total', 8, 10)),
    block('hinge', 'Hamstrings & shoulders',
      lift('rdl', 'Romanian Deadlift', 'RDL', 2, 14, 'each', 10, 12),
      lift('lateral_raises', 'Lateral Raises', 'Lateral Raises', 2, 5, 'each', 8, 10)),
    block('row', 'Back', lift('seated_row', 'Seated Machine Row', 'Row', 3, 35, 'machine', 8)),
    block('abs', 'Abs', { ...abs, id: 'mat_crunches', name: 'Mat Crunches' }),
    block('lunges', 'Chest & legs', press,
      { ...lift('lunges', 'Lunges', 'Lunges', 3, 14, 'total', 8, 10), rep_unit: 'per leg' }),
    block('hips', 'Glutes', lift('hip_thrust', 'Machine Hip Thrust', 'Hip Thrust', 3, 20, 'machine', 8)),
    block('pull', 'Back', lift('lat_pulldown', 'Lat Pulldown', 'Pulldown', 3, 35, 'machine', 8)),
    block('arms', 'Abs & triceps', abs,
      lift('skull_crusher', 'Skull Crushers', 'Skull Crushers', 3, 6, 'each', 10)),
    walk,
  ],
};
