import { localKey, profileId } from './profile';
import { partnerRequest, backupConnected } from './backup';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { buildSyncPayload } from './sheetSync';

const HISTORY_KEY = 'gym_history';
const STATE_KEY = 'gym_state';
const SYNCED_KEY = 'gym_synced_dates';
const LAST_SYNC_KEY = 'gym_last_sync';

export const RETRY_BACKOFF_MS = 1500;
export const SHEETS_WEBHOOK = 'https://example.com/apps-script';

// syncToSheets and restoreHistoryIfEmpty both read-modify-write gym_synced_dates,
// and syncToSheets is fired from launch, from the end of a workout, and from
// the manual Sync button without waiting. One chain so a second call cannot
// post a workout the first call is already sending, and cannot overwrite the
// synced set the other call just saved. claimedSessionIds is the per-workout
// guard for this process: a workout is claimed before the request, so a later
// call will not send it again even if the synced list has not been written yet.
let storageOpChain = Promise.resolve();
const claimedSessionIds = new Set();

function enqueueStorageOp(task) {
  const run = storageOpChain.then(() => task());
  storageOpChain = run.then(() => undefined, () => undefined);
  return run;
}

export function _resetForTests() {
  storageOpChain = Promise.resolve();
  claimedSessionIds.clear();
}

async function readSyncedDates() {
  const raw = await AsyncStorage.getItem(localKey(SYNCED_KEY));
  return new Set(raw ? JSON.parse(raw) : []);
}

export async function loadHistory() {
  try {
    const raw = await AsyncStorage.getItem(localKey(HISTORY_KEY));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function saveHistory(history) {
  await AsyncStorage.setItem(localKey(HISTORY_KEY), JSON.stringify(history));
}

export async function loadState() {
  try {
    const raw = await AsyncStorage.getItem(localKey(STATE_KEY));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function saveState(state) {
  await AsyncStorage.setItem(localKey(STATE_KEY), JSON.stringify(state));
}

export async function clearState() {
  await AsyncStorage.removeItem(localKey(STATE_KEY));
}

export async function finishSession(state) {
  const history = await loadHistory();
  const duration_min = Math.round((Date.now() - new Date(state.started_at).getTime()) / 60000);
  const session = { profile: profileId(), date: state.started_at, day: state.day ?? null, duration_min, sets: state.sets };
  history.push(session);
  await saveHistory(history);
  await clearState();
  return session;
}

// One-shot restore from Sheets when local history is empty (e.g. after a
// reinstall — AsyncStorage is wiped on uninstall). Pulls the Workouts tab
// via the same Apps Script webhook (doGet handler), groups by date, and
// marks the restored sessions as already-synced so they're not re-uploaded.
// The Apps Script backing this is slow to cold-start (10-45s observed) and
// intermittently 404s while waking. Retry rather than giving up — a failed
// restore on a fresh install silently loses the whole training history.
export async function fetchHistoryFromSheets(attempts = 3) {
  if (profileId() === 'partner') {
    try {
      if (!await backupConnected()) return null;
      const data = await partnerRequest('read');
      if (!Array.isArray(data.sessions)) return null;
      return data.sessions.map(s => ({ ...s, profile: 'partner' }));
    } catch (_) { return null; }
  }
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(SHEETS_WEBHOOK, { method: 'GET' });
      if (response.ok) {
        const data = await response.json();
        if (data && data.status === 'ok') {
          return Array.isArray(data.sessions) ? data.sessions : [];
        }
      }
    } catch (_) {}
    if (i < attempts - 1) await new Promise(r => setTimeout(r, RETRY_BACKOFF_MS * (i + 1)));
  }
  return null;
}

// Merge missing sessions from Sheets into local history. Compares by day
// (YYYY-MM-DD) since the local timestamp is exact-second but the restored
// timestamp is normalized to noon UTC. Idempotent — safe to run on every
// launch.
function dayKey(isoDate) {
  return new Date(isoDate).toISOString().slice(0, 10);
}

export async function restoreHistoryIfEmpty() {
  return enqueueStorageOp(restoreHistoryBody);
}

async function restoreHistoryBody() {
  const local = await loadHistory();
  const remote = await fetchHistoryFromSheets();
  if (remote == null) return { restored: 0, reason: 'fetch_failed', local: local.length };
  if (remote.length === 0) return { restored: 0, reason: 'no_remote', local: local.length };

  const keyOf = profileId() === 'partner' ? s => s.date : s => dayKey(s.date);
  const localDays = new Set(local.map(keyOf));
  const missing = remote.filter(s => !localDays.has(keyOf(s)));

  if (missing.length === 0) {
    return { restored: 0, reason: 'in_sync', local: local.length, remote: remote.length };
  }

  const merged = [...missing, ...local].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  await saveHistory(merged);

  // Treat the restored sessions as already-synced so syncToSheets doesn't
  // try to re-upload them as duplicates. Re-read so a sync that finished
  // while this restore was fetching is not dropped.
  const syncedSet = await readSyncedDates();
  for (const s of missing) syncedSet.add(s.date);
  await AsyncStorage.setItem(localKey(SYNCED_KEY), JSON.stringify([...syncedSet]));

  return { restored: missing.length, reason: 'merged', local: merged.length };
}

export async function loadLastSyncTime() {
  try {
    const raw = await AsyncStorage.getItem(localKey(LAST_SYNC_KEY));
    return raw ? new Date(raw) : null;
  } catch {
    return null;
  }
}

export async function syncToSheets(history) {
  const snapshot = Array.isArray(history) ? history.slice() : [];
  return enqueueStorageOp(() => syncBody(snapshot));
}

async function syncBody(history) {
  if (history.some(s => (s?.profile ?? 'primary') !== profileId())) throw new Error('Wrong workout profile');
  if (!await backupConnected()) return { status: 'disconnected' };
  const synced = await readSyncedDates();
  const newSessions = [];
  const seen = new Set();
  for (const session of history) {
    const id = session?.date;
    if (!id || synced.has(id) || claimedSessionIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    newSessions.push(session);
  }
  if (newSessions.length === 0) return { status: 'already_synced' };
  for (const session of newSessions) claimedSessionIds.add(session.date);

  try {
    const payload = buildSyncPayload(newSessions);
    if (profileId() === 'partner') {
      await partnerRequest('write', payload.sessions);
    } else {
      const response = await fetch(SHEETS_WEBHOOK, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      // The deployed script returns HTTP 200 with status "error" when the write
      // throws. Leave the workout unclaimed so the next sync can retry it.
      let body = null;
      if (typeof response.json === 'function') {
        try { body = await response.json(); } catch (_) { body = null; }
      }
      if (body && body.status === 'error') {
        throw new Error(body.message || 'Sheets script error');
      }
    }

    // Union with whatever is stored now. The synced list used to be replaced
    // with the snapshot taken before the request, which dropped dates a
    // restore had saved while Apps Script was slow.
    const current = await readSyncedDates();
    for (const session of newSessions) current.add(session.date);
    await AsyncStorage.setItem(localKey(SYNCED_KEY), JSON.stringify([...current]));
    await AsyncStorage.setItem(localKey(LAST_SYNC_KEY), new Date().toISOString());
    return { status: 'ok', count: newSessions.length };
  } catch (error) {
    for (const session of newSessions) claimedSessionIds.delete(session.date);
    throw error;
  }
}
