import AsyncStorage from '@react-native-async-storage/async-storage';

// One-time repair for two completed tests already removed from Sheets.
// Log sessions start just before the workout timestamp is assigned. The
// second workout resumed in a new process with its own diagnostic ID.
const FIRST_LOG = '1768471200000';
const LOG_IDS = new Set([FIRST_LOG, '1768474800000', '1768474801000']);
const DONE = 'gym_migration_test_cleanup';

function isTest(session) {
  if (session?.profile && session.profile !== 'primary') return false;
  if (!Array.isArray(session?.sets)) return false;
  const elapsed = Date.parse(session.date) - Number(FIRST_LOG);
  if (elapsed >= 0 && elapsed < 5000) return session.sets.length === 0;
  return session.date === '2026-01-15T11:00:00.000Z' && session.sets.length === 1 &&
    session.sets[0]?.exercise_id === 'hack_squat';
}

// Run before history, sync retry and crash recovery read the original
// profile's keys. Never scan other profiles or discard a whole calendar day.
export async function cleanupTestSessions() {
  if (await AsyncStorage.getItem(DONE)) return;
  const data = Object.fromEntries(await AsyncStorage.multiGet([
    'gym_history', 'gym_synced_dates', 'gymos_session_logs',
  ]));
  const updates = [];
  function remove(key, matches) {
    if (!data[key]) return;
    const rows = JSON.parse(data[key]);
    if (!Array.isArray(rows)) return;
    const keep = rows.filter(row => !matches(row));
    if (keep.length !== rows.length) updates.push([key, JSON.stringify(keep)]);
  }

  const removed = new Set();
  remove('gym_history', session => {
    if (!isTest(session)) return false;
    removed.add(session.date);
    return true;
  });
  remove('gym_synced_dates', date => removed.has(date));
  remove('gymos_session_logs', log => LOG_IDS.has(log?.id));
  await AsyncStorage.multiSet([...updates, [DONE, '1']]);
}
