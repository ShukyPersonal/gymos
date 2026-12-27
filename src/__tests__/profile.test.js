const fs = require('fs');
const vm = require('vm');
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(), setItem: jest.fn(), getAllKeys: jest.fn(), removeItem: jest.fn(),
}));
const originalFetch = global.fetch;
let store, data, profile;
beforeEach(() => {
  jest.resetModules();
  data = {};
  store = require('@react-native-async-storage/async-storage');
  store.getItem.mockImplementation(async k => data[k] ?? null);
  store.getAllKeys.mockImplementation(async () => Object.keys(data));
  store.setItem.mockImplementation(async (k,v) => { data[k] = v; });
  profile = require('../profile');
  global.fetch = jest.fn();
});
afterEach(() => { global.fetch = originalFetch; });

test('fresh install waits for a choice, and cannot sync before selection', async () => {
  expect(await profile.loadProfile(store)).toBeNull();
  await expect(require('../storage').restoreHistoryIfEmpty()).rejects.toThrow('Choose a profile');
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each(['gym_state','gym_history','gym_synced_dates'])('legacy %s keeps the original profile on existing keys', async key => {
  data[key] = '[]';
  expect(await profile.loadProfile(store)).toBe('primary');
  expect(profile.localKey(key)).toEqual(key);
  expect(data.gym_profile).toBe('primary');
  await expect(profile.chooseProfile(store, 'partner')).rejects.toThrow();
});

test('offline Partner never reads or writes original-profile workouts or uploads diagnostics', async () => {
  data.gym_history = '[{"day":"A"}]';
  data.gym_profile = 'partner';
  await profile.loadProfile(store);
  const storage = require('../storage');
  const logger = require('../logger');
  expect(await storage.loadHistory()).toEqual([]);
  await storage.saveState({day:'B'});
  expect(data.gym_state).toBeUndefined();
  expect(data['partner:gym_state']).toContain('B');
  await storage.restoreHistoryIfEmpty();
  await expect(storage.syncToSheets([{date:'x'}])).rejects.toThrow('Wrong workout profile');
  expect((await storage.syncToSheets([])).status).toBe('disconnected');
  logger.log('init','test');
  await logger.flushLaunchDiagnostics();
  expect(global.fetch).not.toHaveBeenCalled();
});

test('app and Apps Script pair, retry without duplicates and restore distinct same-day workouts with durations', async () => {
  await profile.chooseProfile(store, 'partner');
  const { connectBackup } = require('../backup');
  const storage = require('../storage');
  const rows = [['header']];
  const tab = {
    getRange: () => ({getValue: () => 'Time (s)', setValues: batch => rows.push(...batch)}),
    getDataRange: () => ({getValues: () => rows}),
  };
  const token = 'f'.repeat(32);
  const sandbox = {
    ContentService:{MimeType:{JSON:'json'}, createTextOutput: json => ({setMimeType: () => JSON.parse(json)})},
    PropertiesService:{getScriptProperties: () => ({getProperty: () => token})},
    LockService:{getScriptLock: () => ({waitLock() {},releaseLock() {}})},
    SpreadsheetApp:{openById: () => ({getSheetByName: () => tab}),flush() {}},
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../../partner-sheets.gs'),'utf8'),sandbox);
  const deployment = 'd'.repeat(60);
  global.fetch.mockImplementation(async (url, request) => {
    expect(url).toBe(require('../backup').PARTNER_WEBHOOK + deployment + '/exec');
    const result = sandbox.doPost({postData:{contents:request.body}});
    return { ok:true, json:async () => result };
  });
  await expect(connectBackup(deployment+'.'+'e'.repeat(32))).rejects.toThrow();
  expect(data['partner:backup']).toBeUndefined();
  await connectBackup(deployment+'.'+token);
  const history = ['A','B'].map((day,i) => ({
    day, profile:'partner', date:new Date(1730000000000+i*60000).toISOString(),
    sets:[{exercise_id:'walk', set_num:1, duration_sec:1200, ...(i ? {distance_km:1.75} : {}), reps:null, feel:'ok'}],
  }));
  await storage.syncToSheets(history);
  expect(data.gym_synced_dates).toBeUndefined();
  expect(rows).toHaveLength(3);
  storage._resetForTests();
  delete data['partner:gym_synced_dates'];
  await storage.syncToSheets(history);
  expect(rows).toHaveLength(3);
  expect(rows[1][4]).toBe('');
  expect(rows[1][11]).toBe(1200);
  expect(rows[1][12]).toBe('');
  expect(rows[2][12]).toBe(1.75);
  await storage.restoreHistoryIfEmpty();
  expect(await storage.loadHistory()).toMatchObject(history);
});
