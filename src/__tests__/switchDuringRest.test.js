import React from 'react';
import { act, create } from 'react-test-renderer';
import { AppState, TouchableOpacity, Text, TextInput } from 'react-native';
import App from '../../App';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as storage from '../storage';
import * as bell from '../bell';
import * as audio from '../audio';
import * as widget from '../../modules/gymos-widget';

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }) => children,
  useSafeAreaInsets: () => ({ top: 24, bottom: 0 }),
}));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(), requestPermissionsAsync: async () => ({}),
  addNotificationResponseReceivedListener: () => ({ remove: jest.fn() }),
  addNotificationReceivedListener: () => ({ remove: jest.fn() }),
}));
jest.mock('@notifee/react-native', () => ({ onForegroundEvent: () => () => {} }));
jest.mock('../../modules/gymos-widget', () => ({
  consumeLaunchAction: jest.fn(), addActionListener: () => () => {},
  isAvailable: () => true, show: jest.fn(), dismiss: jest.fn(),
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../storage', () => ({
  finishSession: jest.fn(), loadState: jest.fn(), loadHistory: jest.fn(async () => []), loadLastSyncTime: jest.fn(),
  saveState: jest.fn(), restoreHistoryIfEmpty: async () => ({ restored: 0 }),
  syncToSheets: async () => ({ status: 'already_synced' }),
}));
jest.mock('../logger', () => ({
  log: jest.fn(), endLogSession: jest.fn(), startLogSession: jest.fn(), syncDanglingSessions: async () => {},
  flushLaunchDiagnostics: async () => {},
}));
jest.mock('../bootGuard', () => ({ markBootStarted: async () => ({}), markBootSucceeded: async () => {} }));
jest.mock('../exitForensics', () => ({ logPreviousExits: async () => {} }));
jest.mock('../bell', () => ({
  rememberTimedBell: jest.fn(),
  cancelAllPendingBells: jest.fn(), scheduleRestEndBell: jest.fn(), dismissBellFromDrawer: jest.fn(),
  isBellInDrawer: async () => false,
}));
jest.mock('../audio', () => ({
  resetToPassive: jest.fn(), playBell: jest.fn(), decideRestEndAction: () => 'in-app',
}));
jest.mock('../exerciseIcons', () => ({ EXERCISE_ICONS: {} }));
jest.mock('../ParticleTimer', () => 'ParticleTimer');
jest.mock('../Speeder', () => 'Speeder');

test('switching back and forth updates the next set without moving the deadline or cancelling the bell', async () => {
  jest.useFakeTimers();
  const previousState = AppState.currentState;
  AppState.currentState = 'active';
  await AsyncStorage.setItem('gym_profile', 'primary');
  storage.loadState.mockResolvedValue({
    day: 'B', block_idx: 1, exercise_idx: 0, set_num: 2,
    sets: [
      { exercise_id: 'hammer_curls', set_num: 1, weight: 16, reps: 12 },
      { exercise_id: 'dragon_flag', set_num: 1, weight: 0, reps: 20 },
    ],
  });
  let app;
  const tap = async label => {
    const button = app.root.findAllByType(TouchableOpacity).find(b =>
      (b.props.accessibilityLabel || '').startsWith(label) ||
      b.findAllByType(Text).some(t => t.props.children === label));
    expect(button).toBeDefined();
    expect(button.props.disabled).toBeFalsy();
    await act(async () => { await button.props.onPress(); });
  };
  const notification = () => widget.show.mock.calls.at(-1)[0];
  const elapse = ms => act(async () => { jest.advanceTimersByTime(ms); });
  try {
    await act(async () => { app = create(<App />); });
    expect(widget.dismiss).not.toHaveBeenCalled();
    const panel = () => app.root.findByType('ParticleTimer').props;
    expect(panel()).toMatchObject({ mode: 'go', exerciseId: 'hammer_curls' });
    await tap('OK');
    await tap('Log set ✓');
    const deadline = notification().chronoUntil;
    expect(deadline).toBe(Date.now() + 30000);
    expect(notification().body).toContain('Dragon Flag');
    for (const label of ['Come back later', 'Skip exercise', 'Undo set']) {
      expect(app.root.findAllByType(TouchableOpacity).some(b => b.props.accessibilityLabel === label)).toBe(true);
    }
    bell.cancelAllPendingBells.mockClear();
    await elapse(10000);
    await tap('Hammer Curls');
    expect(notification()).toMatchObject({ chronoUntil: deadline, body: expect.stringContaining('16 kg each × 12') });
    expect(panel()).toMatchObject({ mode: 'rest', secsLeft: 20, deadline, exerciseId: 'hammer_curls' });
    expect(app.root.findAllByType(TextInput).map(input => input.props.value)).toEqual(['16', '12']);
    expect(app.root.findAllByType(Text).some(t => t.props.children === 'kg / dumbbell')).toBe(false);
    await tap('Dragon Flag');
    expect(notification().body).toContain('Bodyweight × 20');
    expect(app.root.findByType(TextInput).props.value).toBe('20');
    await elapse(19000);
    await tap('Hammer Curls');
    expect(notification().chronoUntil).toBe(deadline);
    const saved = storage.saveState.mock.calls.at(-1)[0];
    expect(saved).toMatchObject({ set_num: 3, exercise_idx: 0 });
    expect(saved.sets).toHaveLength(3);
    expect(bell.cancelAllPendingBells).not.toHaveBeenCalled();
    expect(bell.scheduleRestEndBell).toHaveBeenCalledTimes(1);
    expect(audio.playBell).not.toHaveBeenCalled();
    await elapse(1000);
    expect(audio.playBell).toHaveBeenCalledTimes(1);
    expect(panel().mode).toBe('fireworks');
    await act(async () => { panel().onBurstDone(); });
    expect(panel().mode).toBe('go');
    expect(notification().title).toMatch(/Hammer Curls.*Set 3\/4/);
  } finally {
    await act(async () => app?.unmount());
    AppState.currentState = previousState;
    jest.useRealTimers();
  }
});

test.each(['A','B'])('Partner can log a complete %s workout, resume a timed set and finish the walk', async day => {
  jest.useFakeTimers();
  const previousState = AppState.currentState;
  AppState.currentState = 'active';
  await AsyncStorage.clear();
  await AsyncStorage.setItem('gym_profile', 'partner');
  let saved = {day, profile:'partner', started_at:new Date().toISOString(), block_idx:0, exercise_idx:0, set_num:1, sets:[]};
  storage.loadState.mockImplementation(async () => saved);
  storage.saveState.mockImplementation(async s => { saved = s; });
  storage.finishSession.mockReset().mockImplementation(async s => ({...s, duration_min:45}));
  const {currentExercise} = require('../progression');
  let app;
  const render = () => act(async () => { app = create(<App />); });
  const panel = () => app.root.findByType('ParticleTimer').props;
  const tap = async label => {
    const b = app.root.findAllByType(TouchableOpacity).find(b =>
      b.findAllByType(Text).some(t => t.props.children === label));
    expect(b).toBeDefined();
    await act(async () => { await b.props.onPress(); });
  };
  try {
    await render();
    const count = day === 'A' ? 17 : 19;
    for (let i = 0; i < count; i++) {
      const ex = currentExercise(saved);
      expect(panel().exerciseId).toBe(ex.id);
      if (ex.id === 'walk') {
        expect(ex.duration_sec).toBeUndefined();
        await act(async () => { await panel().onSkip(); });
        expect(panel().mode).toBe('go');
        expect(widget.show.mock.calls.at(-1)[0].buttons).toEqual([]);
        await tap('Log walk ✓');
        expect(storage.finishSession).not.toHaveBeenCalled();
        const fields = app.root.findAllByType(TextInput);
        await act(async () => fields.forEach((field, index) =>
          field.props.onChangeText(['22', '34', '1,85'][index])));
        await tap('Log walk ✓');
        continue;
      }
      if (ex.duration_sec) {
        await tap('Start 1:00');
        expect(panel().working).toBe(true);
        expect(widget.show.mock.calls.at(-1)[0].buttons).toEqual([]);
        const deadline = Date.now() + ex.duration_sec*1000;
        expect(saved.timed_until).toBe(deadline);
        if (saved.set_num === 1) {
          await act(async () => { app.unmount(); jest.advanceTimersByTime(3000); });
          await render();
          expect(panel().deadline).toBe(deadline);
        }
        await act(async () => { jest.advanceTimersByTime(deadline-Date.now()); });
        expect(panel().mode).toBe('go');
        expect(widget.show.mock.calls.at(-1)[0].buttons).toHaveLength(3);
      }
      await tap('OK');
      await tap('Log set ✓');
      if (i < count-1) {
        expect(saved.sets).toHaveLength(i+1);
        expect(saved.timed_until).toBeUndefined();
        expect(panel().mode).toBe('rest');
      }
    }
    const final = storage.finishSession.mock.calls[0][0];
    expect(final.sets.filter(s => s.duration_sec).map(s => s.duration_sec)).toEqual([60,60,60,1354]);
    expect(final.sets.at(-1)).toMatchObject({distance_km:1.85, weight:null, reps:null});
    expect(app.root.findAllByType(Text).some(t => t.props.children === '• Walking: 22:34 · 1.85 km')).toBe(true);
    expect(app.root.findAllByType(Text).some(t => t.props.children === 'Session Complete')).toBe(true);
  } finally {
    await act(async () => app?.unmount());
    AppState.currentState = previousState;
    jest.useRealTimers();
  }
}, 30000);

test('the return button names and opens Skull Crushers after swapping out Lat Pulldown', async () => {
  jest.useFakeTimers();
  const {beginComeBackLater, swapInExercise, resumeWaitingExercise} = require('../progression');
  const pull = {day:'B', profile:'partner', block_idx:2, exercise_idx:0, set_num:1, sets:[]};
  const swapped = swapInExercise(beginComeBackLater(pull), 'skull_crusher');
  storage.loadState.mockResolvedValueOnce(resumeWaitingExercise(swapped, 'lat_pulldown'));
  await AsyncStorage.setItem('gym_profile', 'partner');
  let app;
  try {
    await act(async () => { app = create(<App />); });
    const exercise = () => app.root.findByType('ParticleTimer').props.exerciseId;
    expect(exercise()).toBe('lat_pulldown');
    const back = app.root.findAllByType(TouchableOpacity).find(b =>
      b.findAllByType(Text).some(t => t.props.children === '← Back to Skull Crushers'));
    expect(back).toBeDefined();
    await act(async () => { await back.props.onPress(); });
    expect(exercise()).toBe('skull_crusher');
  } finally {
    await act(async () => app?.unmount());
    jest.clearAllTimers();
    jest.useRealTimers();
  }
});

test('startup cleans local test history before the first home screen and sync', async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 0, 15, 18));
  const last = { date: new Date(2026, 0, 14, 8).toISOString(), day: 'B', sets: [] };
  const trial = { date: '2026-01-15T10:00:02.001Z', day: 'A', sets: [] };
  let app;
  try {
    await AsyncStorage.clear();
    await AsyncStorage.setItem('gym_profile', 'primary');
    await AsyncStorage.setItem('gym_history', JSON.stringify([last, trial]));
    storage.loadState.mockResolvedValueOnce(null);
    storage.loadHistory.mockImplementationOnce(jest.requireActual('../storage').loadHistory);
    await act(async () => { app = create(<App />); });
    const labels = app.root.findAllByType(Text).map(t => [].concat(t.props.children).join(''));
    expect(labels).toContain('It’s been 1 day since your last lift.');
    expect(labels.some(label => label.startsWith('Day A ·'))).toBe(true);
  } finally {
    await act(async () => app?.unmount());
    await AsyncStorage.clear();
    jest.useRealTimers();
  }
});
