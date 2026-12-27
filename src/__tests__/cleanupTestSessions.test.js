const mockStore = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async key => mockStore[key] ?? null,
  multiGet: async keys => keys.map(k => [k, mockStore[k] ?? null]).reverse(),
  multiSet: jest.fn(async rows => Object.assign(mockStore, Object.fromEntries(rows))),
}));
const store = require('@react-native-async-storage/async-storage');
const { cleanupTestSessions } = require('../cleanupTestSessions');
const { loadHistory, syncToSheets } = require('../storage');
const { pickTrainingDay, lastValuesForDay } = require('../trainingDay');
const { daysSinceLastLiftLabel } = require('../greeting');

const previous = { date: new Date(2026, 0, 14, 8).toISOString(), day: 'B',
  sets: [{ exercise_id: 'hack_squat', reps: 10, weight: 0 }] };
const empty = { date: '2026-01-15T10:00:02.000Z', day: 'A', sets: [] };
const single = { date: '2026-01-15T11:00:00.000Z', day: 'B',
  sets: [{ exercise_id: 'hack_squat', reps: 7, weight: 0 }] };

beforeEach(async () => {
  for (const k of Object.keys(mockStore)) delete mockStore[k];
  jest.clearAllMocks();
  mockStore.gym_profile = 'primary';
  await require('../profile').loadProfile(store);
  const history = [previous, empty, single];
  mockStore.gym_history = JSON.stringify(history);
  mockStore.gym_synced_dates = JSON.stringify(history.map(s => s.date));
  mockStore.gymos_session_logs = JSON.stringify(
    ['other', '1768471200000', '1768474800000', '1768474801000'].map(id => ({ id }))
  );
});

test('home, progression and sync use only the real workout after cleanup and restart', async () => {
  await cleanupTestSessions();
  await cleanupTestSessions();
  expect(store.multiSet).toHaveBeenCalledTimes(1);
  const history = await loadHistory();
  expect(history).toEqual([previous]);
  const now = new Date(2026, 0, 15, 18);
  expect(daysSinceLastLiftLabel(history[0].date, now)).toContain('1 day');
  expect(pickTrainingDay(history, now)).toBe('A');
  expect(pickTrainingDay(history, new Date(2026, 0, 19, 8))).toBe('A');
  expect(lastValuesForDay(history, 'B').hack_squat.reps).toBe(10);
  expect(JSON.parse(mockStore.gym_synced_dates)).toEqual([previous.date]);
  expect(JSON.parse(mockStore.gymos_session_logs)).toEqual([{ id: 'other' }]);
  expect(await syncToSheets(history)).toEqual({ status: 'already_synced' });
});

test('preserves other same-day workouts, active state and separate profile history', async () => {
  const keep = [{ ...single, date: '2026-01-15T12:00:00.000Z' },
    { ...single, sets: [...single.sets, ...single.sets] }, { ...empty, sets: single.sets }];
  mockStore.gym_history = JSON.stringify(keep);
  mockStore['partner:gym_history'] = JSON.stringify([empty, single]);
  mockStore.gym_state = JSON.stringify({ started_at: keep[0].date });
  const before = { ...mockStore };
  await cleanupTestSessions();
  for (const key of ['gym_history', 'partner:gym_history', 'gym_state', 'gym_synced_dates']) {
    expect(mockStore[key]).toBe(before[key]);
  }
});

test('a failed write can retry without a partial cleanup', async () => {
  store.multiSet.mockRejectedValueOnce(new Error('interrupted'));
  await expect(cleanupTestSessions()).rejects.toThrow('interrupted');
  expect(await loadHistory()).toHaveLength(3);
  await cleanupTestSessions();
  expect(await loadHistory()).toEqual([previous]);
});
