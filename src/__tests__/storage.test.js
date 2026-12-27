// Tests for the Sheets-restore path used after a reinstall.
const asyncStore = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k) => (k in asyncStore ? asyncStore[k] : null)),
  setItem: jest.fn(async (k, v) => { asyncStore[k] = v; }),
  removeItem: jest.fn(async (k) => { delete asyncStore[k]; }),
}));

global.fetch = jest.fn();

const storage = require('../storage');

beforeEach(async () => {
  await require('../profile').chooseProfile(require('@react-native-async-storage/async-storage'), 'primary');
  for (const k of Object.keys(asyncStore)) delete asyncStore[k];
  global.fetch.mockReset();
  storage._resetForTests();
});

async function flushUntil(predicate) {
  for (let i = 0; i < 50; i++) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  throw new Error('timed out waiting for sync');
}

const sampleSessions = [
  {
    date: '2026-06-25T12:00:00.000Z',
    duration_min: 0,
    sets: [{ exercise_id: 'incline_bench_press', set_num: 1, weight: 28, reps: 8, target_reps: 8, skipped: false }],
  },
  {
    date: '2026-06-27T12:00:00.000Z',
    duration_min: 0,
    sets: [{ exercise_id: 'lateral_raises', set_num: 1, weight: 10, reps: 12, target_reps: 12, skipped: false }],
  },
];

function mockFetchOk(body) {
  global.fetch.mockResolvedValueOnce({ ok: true, json: async () => body });
}

describe('fetchHistoryFromSheets', () => {
  test('returns sessions array on a healthy response', async () => {
    mockFetchOk({ status: 'ok', sessions: sampleSessions });
    const got = await storage.fetchHistoryFromSheets();
    expect(got).toEqual(sampleSessions);
  });

  test('returns null on HTTP error', async () => {
    global.fetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
    expect(await storage.fetchHistoryFromSheets(1)).toBeNull();
  });

  test('returns null on non-ok status payload', async () => {
    global.fetch.mockResolvedValue({ ok: true, json: async () => ({ status: 'error' }) });
    expect(await storage.fetchHistoryFromSheets(1)).toBeNull();
  });

  test('returns null on network throw', async () => {
    global.fetch.mockRejectedValue(new Error('network'));
    expect(await storage.fetchHistoryFromSheets(1)).toBeNull();
  });

  test('tolerates missing sessions field', async () => {
    mockFetchOk({ status: 'ok' });
    expect(await storage.fetchHistoryFromSheets()).toEqual([]);
  });
});

describe('restoreHistoryIfEmpty (merge)', () => {
  test('fresh install: pulls everything from Sheets', async () => {
    mockFetchOk({ status: 'ok', sessions: sampleSessions });
    const r = await storage.restoreHistoryIfEmpty();
    expect(r).toEqual({ restored: 2, reason: 'merged', local: 2 });
    expect(JSON.parse(asyncStore['gym_history'])).toEqual(sampleSessions);
    expect(JSON.parse(asyncStore['gym_synced_dates']).sort()).toEqual([
      '2026-06-25T12:00:00.000Z',
      '2026-06-27T12:00:00.000Z',
    ]);
  });

  test('partial local: merges missing remote sessions by day', async () => {
    // Local already has 2026-06-27 (an exact-second ISO from a real workout)
    const localSession = {
      date: '2026-06-27T08:15:30.123Z',
      duration_min: 42,
      sets: [{ exercise_id: 'incline_bench_press', set_num: 1, weight: 28, reps: 8 }],
    };
    asyncStore['gym_history'] = JSON.stringify([localSession]);

    mockFetchOk({ status: 'ok', sessions: sampleSessions });
    const r = await storage.restoreHistoryIfEmpty();

    // Only the 2026-06-25 session is missing; 2026-06-27 is matched by day
    expect(r).toEqual({ restored: 1, reason: 'merged', local: 2 });
    const merged = JSON.parse(asyncStore['gym_history']);
    expect(merged).toHaveLength(2);
    expect(merged[0].date).toBe('2026-06-25T12:00:00.000Z');
    // Local session preserved as-is (not overwritten by the remote 2026-06-27)
    expect(merged[1]).toEqual(localSession);
  });

  test('in sync: no-op when remote has nothing local doesn’t', async () => {
    asyncStore['gym_history'] = JSON.stringify([
      { date: '2026-06-25T08:00:00Z', sets: [] },
      { date: '2026-06-27T08:00:00Z', sets: [] },
    ]);
    mockFetchOk({ status: 'ok', sessions: sampleSessions });
    const r = await storage.restoreHistoryIfEmpty();
    expect(r).toEqual({ restored: 0, reason: 'in_sync', local: 2, remote: 2 });
    // history unchanged
    expect(JSON.parse(asyncStore['gym_history'])).toHaveLength(2);
  });

  test('idempotent: running twice in a row is safe', async () => {
    mockFetchOk({ status: 'ok', sessions: sampleSessions });
    const first = await storage.restoreHistoryIfEmpty();
    expect(first.restored).toBe(2);

    mockFetchOk({ status: 'ok', sessions: sampleSessions });
    const second = await storage.restoreHistoryIfEmpty();
    expect(second).toEqual({ restored: 0, reason: 'in_sync', local: 2, remote: 2 });
  });

  test('preserves existing synced_dates rather than clobbering them', async () => {
    asyncStore['gym_synced_dates'] = JSON.stringify(['2026-06-27T08:15:30.123Z']);
    asyncStore['gym_history'] = JSON.stringify([
      { date: '2026-06-27T08:15:30.123Z', sets: [] },
    ]);
    mockFetchOk({ status: 'ok', sessions: sampleSessions });
    await storage.restoreHistoryIfEmpty();
    const synced = JSON.parse(asyncStore['gym_synced_dates']);
    expect(synced).toContain('2026-06-27T08:15:30.123Z'); // existing preserved
    expect(synced).toContain('2026-06-25T12:00:00.000Z'); // new added
  });

  test('reports fetch_failed and leaves storage untouched', async () => {
    asyncStore['gym_history'] = JSON.stringify([{ date: '2026-06-27T08:00:00Z', sets: [] }]);
    global.fetch.mockRejectedValue(new Error('network'));
    const r = await storage.restoreHistoryIfEmpty();
    expect(r).toEqual({ restored: 0, reason: 'fetch_failed', local: 1 });
    expect(JSON.parse(asyncStore['gym_history'])).toHaveLength(1);
  });

  test('reports no_remote when Sheets is empty', async () => {
    mockFetchOk({ status: 'ok', sessions: [] });
    const r = await storage.restoreHistoryIfEmpty();
    expect(r).toEqual({ restored: 0, reason: 'no_remote', local: 0 });
  });

  test('merged sessions are not re-uploaded by syncToSheets', async () => {
    mockFetchOk({ status: 'ok', sessions: sampleSessions });
    await storage.restoreHistoryIfEmpty();
    const history = JSON.parse(asyncStore['gym_history']);
    const r = await storage.syncToSheets(history);
    expect(r).toEqual({ status: 'already_synced' });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('fetchHistoryFromSheets retries (Apps Script cold start)', () => {
  test('recovers when the first attempts fail', async () => {
    global.fetch
      .mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({}) })
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'ok', sessions: sampleSessions }) });
    const got = await storage.fetchHistoryFromSheets(3);
    expect(got).toEqual(sampleSessions);
    expect(global.fetch).toHaveBeenCalledTimes(3);
  }, 20000);
});

describe('training day is saved and synced', () => {
  test('finishSession keeps the day on the history entry', async () => {
    const s = await storage.finishSession({ started_at: '2026-09-17T05:00:00.000Z', day: 'B', sets: [] });
    expect(s.day).toBe('B');
    expect(JSON.parse(asyncStore['gym_history'])[0].day).toBe('B');
  });

  test('a workout without a day stores null', async () => {
    const s = await storage.finishSession({ started_at: '2026-09-10T05:00:00.000Z', sets: [] });
    expect(s.day).toBeNull();
  });

  test('syncToSheets sends the day as a ninth column, blank when unknown', async () => {
    global.fetch.mockResolvedValueOnce({ ok: true });
    const set = { exercise_id: 'walking_lunges', set_num: 1, weight: 10, reps: 14, target_reps: 10, skipped: false };
    await storage.syncToSheets([
      { date: '2026-09-10T05:00:00.000Z', sets: [set] },
      { date: '2026-09-17T05:00:00.000Z', day: 'B', sets: [set] },
    ]);
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    const { rows } = body;
    // Ten columns: that is what the deployed script appends. The id rides
    // on sessions, which that script ignores.
    expect(rows.map(r => r.length)).toEqual([10, 10]);
    expect(rows.map(r => r[8])).toEqual(['', 'B']);
    expect(body.sessions.map(s => s.rows.map(r => r[10]))).toEqual([
      ['2026-09-10T05:00:00.000Z'],
      ['2026-09-17T05:00:00.000Z'],
    ]);
    expect(body.sessions.map(s => s.id)).toEqual([
      '2026-09-10T05:00:00.000Z',
      '2026-09-17T05:00:00.000Z',
    ]);
  });

  test('syncToSheets sends the set rating as a tenth column, blank when not rated', async () => {
    global.fetch.mockResolvedValueOnce({ ok: true });
    const base = { exercise_id: 'walking_lunges', set_num: 1, weight: 10, reps: 14, target_reps: null, skipped: false };
    await storage.syncToSheets([
      { date: '2026-10-14T05:00:00.000Z', day: 'A', sets: [{ ...base, feel: 'easy' }, { ...base, set_num: 2, feel: 'hard' }, { ...base, set_num: 3 }] },
    ]);
    const { rows } = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(rows.map(r => r[9])).toEqual(['easy', 'hard', '']);
    // No target any more, so "Hit Target" is blank rather than a misleading Yes/No.
    expect(rows.map(r => r[6])).toEqual(['', '', '']);
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(body.sessions[0].rows.every(r => r[10] === '2026-10-14T05:00:00.000Z')).toBe(true);
  });
});

describe('syncToSheets does not write the same workout twice', () => {
  const set = { exercise_id: 'walking_lunges', set_num: 1, weight: 10, reps: 14, target_reps: null, skipped: false };
  const session = { date: '2026-11-22T05:00:00.000Z', day: 'A', sets: [set] };

  test('the same workout twice in one history is posted once', async () => {
    global.fetch.mockResolvedValue({ ok: true });
    const result = await storage.syncToSheets([session, session]);
    expect(result).toEqual({ status: 'ok', count: 1 });
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(body.sessions.map(s => s.id)).toEqual([session.date]);
    expect(body.rows).toHaveLength(1);
  });

  test('a second sync after success does not post again', async () => {
    global.fetch.mockResolvedValue({ ok: true });
    await storage.syncToSheets([session]);
    global.fetch.mockClear();
    const again = await storage.syncToSheets([session]);
    expect(again).toEqual({ status: 'already_synced' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('overlapping syncs post the workout once', async () => {
    let release;
    global.fetch.mockImplementation(() => new Promise(resolve => { release = resolve; }));
    const first = storage.syncToSheets([session]);
    const second = storage.syncToSheets([session]);
    await flushUntil(() => global.fetch.mock.calls.length === 1);
    release({ ok: true });
    const results = await Promise.all([first, second]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(results.map(r => r.status).sort()).toEqual(['already_synced', 'ok']);
    expect(JSON.parse(asyncStore['gym_synced_dates'])).toEqual([session.date]);
  });

  test('a sync queued behind another uploads only the workouts the first did not', async () => {
    const later = { date: '2026-11-23T05:00:00.000Z', day: 'B', sets: [set] };
    let release;
    global.fetch.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    global.fetch.mockResolvedValue({ ok: true });
    const first = storage.syncToSheets([session]);
    const second = storage.syncToSheets([session, later]);
    await flushUntil(() => global.fetch.mock.calls.length === 1);
    release({ ok: true });
    await Promise.all([first, second]);
    expect(global.fetch).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(global.fetch.mock.calls[1][1].body);
    expect(secondBody.sessions.map(s => s.id)).toEqual([later.date]);
  });

  test('dates saved while the request is in flight are kept', async () => {
    global.fetch.mockImplementation(async () => {
      asyncStore['gym_synced_dates'] = JSON.stringify(['2026-06-25T12:00:00.000Z']);
      return { ok: true };
    });
    await storage.syncToSheets([session]);
    expect(JSON.parse(asyncStore['gym_synced_dates']).sort()).toEqual([
      '2026-06-25T12:00:00.000Z',
      session.date,
    ]);
  });

  test('restore and sync cannot drop each others synced dates', async () => {
    let releaseRestore;
    global.fetch.mockImplementation((url, opts) => {
      if (!opts?.body) {
        return new Promise(resolve => {
          releaseRestore = () => resolve({
            ok: true,
            json: async () => ({ status: 'ok', sessions: sampleSessions }),
          });
        });
      }
      return Promise.resolve({ ok: true });
    });
    asyncStore['gym_history'] = JSON.stringify([session]);
    const restoreP = storage.restoreHistoryIfEmpty();
    const syncP = storage.syncToSheets([session]);
    await flushUntil(() => typeof releaseRestore === 'function');
    expect(global.fetch.mock.calls.filter(call => call[1]?.body)).toHaveLength(0);
    releaseRestore();
    await restoreP;
    await syncP;
    const synced = JSON.parse(asyncStore['gym_synced_dates']);
    expect(synced).toEqual(expect.arrayContaining([
      '2026-06-25T12:00:00.000Z',
      '2026-06-27T12:00:00.000Z',
      session.date,
    ]));
    const posts = global.fetch.mock.calls.filter(call => call[1]?.body).map(call => JSON.parse(call[1].body));
    expect(posts).toHaveLength(1);
    expect(posts[0].sessions.map(s => s.id)).toEqual([session.date]);
  });

  test('a failed sync is not marked synced and the next sync still runs', async () => {
    global.fetch.mockResolvedValueOnce({ ok: false, status: 503 });
    await expect(storage.syncToSheets([session])).rejects.toThrow('HTTP 503');
    expect(asyncStore['gym_synced_dates']).toBeUndefined();

    global.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'error', message: 'busy' }) });
    await expect(storage.syncToSheets([session])).rejects.toThrow('busy');
    expect(asyncStore['gym_synced_dates']).toBeUndefined();

    global.fetch.mockRejectedValueOnce(new Error('offline'));
    await expect(storage.syncToSheets([session])).rejects.toThrow('offline');

    global.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'ok', rows: 1 }) });
    await expect(storage.syncToSheets([session])).resolves.toEqual({ status: 'ok', count: 1 });
    expect(global.fetch).toHaveBeenCalledTimes(4);
  });
});
