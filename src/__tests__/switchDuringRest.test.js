import React from 'react';
import { act, create } from 'react-test-renderer';
import { AppState, TouchableOpacity, Text, TextInput } from 'react-native';
import App from '../../App';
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
jest.mock('../storage', () => ({
  loadState: jest.fn(), loadHistory: async () => [], loadLastSyncTime: jest.fn(),
  saveState: jest.fn(), restoreHistoryIfEmpty: async () => ({ restored: 0 }),
  syncToSheets: async () => ({ status: 'already_synced' }),
}));
jest.mock('../logger', () => ({
  log: jest.fn(), startLogSession: jest.fn(), syncDanglingSessions: async () => {},
  flushLaunchDiagnostics: async () => {},
}));
jest.mock('../bootGuard', () => ({ markBootStarted: async () => ({}), markBootSucceeded: async () => {} }));
jest.mock('../exitForensics', () => ({ logPreviousExits: async () => {} }));
jest.mock('../bell', () => ({
  cancelAllPendingBells: jest.fn(), scheduleRestEndBell: jest.fn(), dismissBellFromDrawer: jest.fn(),
  isBellInDrawer: async () => false,
}));
jest.mock('../audio', () => ({
  resetToPassive: jest.fn(), playBell: jest.fn(), decideRestEndAction: () => 'in-app',
}));
jest.mock('../exerciseIcons', () => ({ EXERCISE_ICONS: {} }));
jest.mock('../ParticleTimer', () => 'ParticleTimer');
jest.mock('../Explosion', () => 'Explosion');
jest.mock('../Speeder', () => 'Speeder');

test('switching back and forth updates the next set without moving the deadline or cancelling the bell', async () => {
  jest.useFakeTimers();
  const previousState = AppState.currentState;
  AppState.currentState = 'active';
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
    expect(app.root.findByType('ParticleTimer').props.secsLeft).toBe(20);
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
    await act(async () => { app.root.findByType('Explosion').props.onDone(); });
    expect(notification().title).toMatch(/Hammer Curls.*Set 3\/4/);
  } finally {
    await act(async () => app?.unmount());
    AppState.currentState = previousState;
    jest.useRealTimers();
  }
});
