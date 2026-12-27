import React, { useState, useEffect, useRef } from 'react';
import Svg, { Path } from 'react-native-svg';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, useWindowDimensions,
  ScrollView, Animated, StatusBar, Keyboard,
  Platform, Alert, ActivityIndicator, AppState, Modal,
} from 'react-native';

// With targetSdk 35+ Android enforces edge-to-edge: StatusBar.currentHeight
// reports 0 and initialWindowMetrics is null without a mounted provider (the
// July 26/28 clock-overlap bug). Real insets come from the hook, which needs
// SafeAreaProvider at the root — see the App export.
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
function useTopInset() {
  const insets = useSafeAreaInsets();
  return Math.max(insets.top, StatusBar.currentHeight || 0, 24);
}
import * as Updates from 'expo-updates';
import * as Haptics from 'expo-haptics';
import {
  playBell as playBellViaAudio, resetToPassive, decideRestEndAction,
} from './src/audio';
import {
  setupBellChannel, scheduleRestEndBell, cancelAllPendingBells, rememberTimedBell,
  dismissBellFromDrawer, isBellInDrawer, markBellFired, isOurBellId,
} from './src/bell';
import notifee, { EventType as NotifeeEventType } from '@notifee/react-native';
import * as Notifications from 'expo-notifications';
import {
  setupWidgetChannel, showTimedWidget, showWalkWidget, showRestWidget, showGoWidget, dismissSessionWidget,
  ACTION_SKIP_REST, ACTION_LOG_SAME, WIDGET_ACTION_IDS, FEEL_BY_ACTION,
} from './src/sessionWidget';
import { setWidgetActionListener } from './src/widgetActions';
import * as NativeWidget from './modules/gymos-widget';
import { log as glog, startLogSession, endLogSession, syncDanglingSessions, flushLaunchDiagnostics } from './src/logger';
import { cleanupTestSessions } from './src/cleanupTestSessions';
import { logPreviousExits } from './src/exitForensics';
import { markBootStarted, markBootSucceeded, rollbackToEmbedded } from './src/bootGuard';

// Keep the workout widget silent and visible in the drawer.
Notifications.setNotificationHandler({
  handleNotification: async (notif) => {
    const id = notif?.request?.identifier;
    const widget = id === 'gymos-session';
    glog('notif-handler', `${widget ? 'widget' : 'bell'} notif arrived in foreground`, { id });
    return {
      shouldShowAlert: false,
      shouldShowBanner: false,
      shouldShowList: widget,
      shouldPlaySound: !widget,
      shouldSetBadge: false,
    };
  },
});
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import ErrorBoundary from './src/ErrorBoundary';
import { loadHistory, loadState, saveState, clearState, finishSession, syncToSheets, loadLastSyncTime, restoreHistoryIfEmpty } from './src/storage';
import {
  currentBlock, currentExercise, advance, isComplete, skipCurrentExercise,
  getRestSeconds, summarizeSession, totalProgramSets, findDay,
  nextSetForExercise, switchExercise, waitingExercises, canDeferExercise,
  resumeWaitingExercise, returnFromWaitingExercise,
  beginComeBackLater, cancelSwap, swapInExercise, swapCandidates,
} from './src/progression';
import ProfileGate, { BackupSetup } from './src/ProfileGate';
import { backupConnected } from './src/backup';
import { formatDuration, nextSetSetup } from './src/setSetup';
import { walkResult } from './src/walking';
import { armRest, beginRestEffect, latchAfterComeBackLater, tickRest } from './src/restTimer';
import { phaseOf, nextCenterAfter } from './src/restPresentation';
import { exerciseShortName, setDots } from './src/exerciseLabel';
import { pickTrainingDay, lastValuesForDay } from './src/trainingDay';
import { recentRatingsForExercise } from './src/ratingHistory';
import ParticleTimer from './src/ParticleTimer';
import Speeder from './src/Speeder';
import PlusMinusInput from './src/PlusMinusInput';
import { loggingScrollBottomPadding } from './src/loggingInsets';
import { daysSinceLastLiftLabel } from './src/greeting';

const C = {
  bg: '#FAFAFA', card: '#FFFFFF', primary: '#1A1A1A',
  accent: '#2D7DD2', action: '#1967B2', muted: '#888', border: '#E8E8E8',
};

// Set rating buttons. The id is what is saved on the set and synced to Sheets.
const FEELS = [
  { id: 'easy', label: 'Easy', color: '#2E9E4F', tint: '#EAF7EE' },
  { id: 'ok',   label: 'OK',   color: '#B98A00', tint: '#FFF7DD' },
  { id: 'hard', label: 'Hard', color: '#D0342C', tint: '#FDECEB' },
];
const RATING_DOT_COLORS = { easy: '#7DBD45', ok: '#FACD35', hard: '#F04C49' };

function AppInner({ profile }) {
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(profile === 'primary');
  const insets = useSafeAreaInsets();
  const topInset = Math.max(insets.top, StatusBar.currentHeight || 0, 24);
  const [screen, setScreen] = useState('loading');
  const [history, setHistory] = useState([]);
  const [state, setState] = useState(null);
  const [step, setStep] = useState('WEIGHT');
  const [inputWeight, setInputWeight] = useState('');
  const [inputReps, setInputReps] = useState('');
  const [walk, setWalk] = useState({ minutes: '', seconds: '', km: '' });
  const [walkError, setWalkError] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => { shown.remove(); hidden.remove(); };
  }, []);
  const { height: windowHeight, fontScale } = useWindowDimensions();
  // How the set felt: 'easy' | 'ok' | 'hard', or null when not rated.
  const [feel, setFeel] = useState(null);
  const [feelRequired, setFeelRequired] = useState(false);
  const [restTotal, setRestTotal] = useState(0);
  const [restSecsLeft, setRestSecsLeft] = useState(0);
  const restEndTimeRef = useRef(null);
  const [summary, setSummary] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState(null);
  const [previousState, setPreviousState] = useState(null);
  const [showExplosion, setShowExplosion] = useState(false);
  const lastSetValuesRef = useRef({});
  const workoutActionRunning = useRef(false);
  const restEndTriggeredRef = useRef(false);
  // True once this rest's deadline has started the bell/explosion. A later
  // tick still sees the latch, and that must not be logged as a stuck timer.
  const restCompletionClaimedRef = useRef(false);
  const restStuckLoggedRef = useRef(false);
  const showExplosionRef = useRef(false);
  // Bumped when a rest is cut short so a tick already in flight cannot ring
  // the bell or start fireworks for that rest.
  const restEpochRef = useRef(0);
  const restHandoffRef = useRef(false);
  const celebrationRef = useRef(0);
  const fireworksTokenRef = useRef(0);
  const followCenterRef = useRef(() => {});
  // Set to true if the OS-delivered bell notification (notifee) fires while
  // the JS thread was suspended — used to avoid a double-ring when JS wakes.
  const bellAlreadyRangRef = useRef(false);
  // Mirror of `step` readable from mount-once listeners
  const stepRef = useRef('WEIGHT');
  stepRef.current = step;
  showExplosionRef.current = showExplosion;
  // Tracks foreground state so the widget effect re-runs on foregrounding —
  // a display skipped by the FGS guard (backgrounded, service dead) must be
  // retried once the app is active, or a resumed workout has no service.
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  // Action carried by a launch intent (final-set button). Held until the
  // workout state has actually loaded, otherwise it fires against a null
  // state on cold start and the set is silently dropped.
  const pendingLaunchActionRef = useRef(null);
  // Day A/B for the next workout. Picked from this week's history unless the
  // switch on Home overrides it; an in-progress workout keeps its day in state.
  const [dayOverride, setDayOverride] = useState(null);
  // The active workout's day, for mount-once callbacks (background restore)
  // that can't see the latest `state`.
  const currentDayRef = useRef(null);

  // Ask for notification permission, set up channel + action categories once on launch
  useEffect(() => {
    (async () => {
      try {
        const perm = await Notifications.requestPermissionsAsync();
        glog('init', 'notif permission', perm);
        if (Platform.OS === 'android') {
          // Bell now uses notifee with setAlarmClock; delete the old
          // expo-notifications channels.
          try { await Notifications.deleteNotificationChannelAsync('rest-bell'); } catch (_) {}
          try { await Notifications.deleteNotificationChannelAsync('rest-bell-v2'); } catch (_) {}
          glog('init', 'deleted legacy rest-bell channels');

          // Widget is now a notifee foreground-service notification; drop the
          // old expo-notifications widget channel too.
          try { await Notifications.deleteNotificationChannelAsync('session-widget'); } catch (_) {}

          await setupBellChannel();
          await setupWidgetChannel();

          // List ALL channels so we can see leftover dead channels
          const all = await Notifications.getNotificationChannelsAsync();
          glog('init', 'all channels', all.map(c => ({ id: c.id, name: c.name, importance: c.importance, sound: c.sound, soundUri: c.soundUri })));
        }
      } catch (e) {
        glog('init', 'setup error', String(e));
      }
    })();
  }, []);

  // Notification action handler — kept in a ref so the listener (set up once)
  // always calls the latest closure with up-to-date state
  const widgetActionHandlerRef = useRef(() => {});
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener(response => {
      const action = response.actionIdentifier;
      const reqId = response.notification?.request?.identifier;
      glog('notif-action', 'received', { action, notifId: reqId });
      widgetActionHandlerRef.current?.(action);
    });
    const sub2 = Notifications.addNotificationReceivedListener(notif => {
      const id = notif?.request?.identifier;
      glog('notif-received', 'fired', {
        id,
        title: notif?.request?.content?.title,
        sound: notif?.request?.content?.sound,
      });
    });
    // Notifee fires its own foreground events for the bell (separate channel).
    // The channel itself is silent — we play via expo-av so the sound goes
    // through the media stream and ducks Spotify. If the JS tick already
    // started playBell, this call is a safe no-op (idempotent in src/audio).
    const unsubNotifee = notifee.onForegroundEvent(({ type, detail }) => {
      const id = detail?.notification?.id;
      if (type === NotifeeEventType.DELIVERED && isOurBellId(id)) {
        bellAlreadyRangRef.current = true;
        markBellFired(id);
        glog('bell-fired', 'notifee delivered in foreground', { id });
        playBell();
      } else if (type === NotifeeEventType.ACTION_PRESS) {
        const actionId = detail?.pressAction?.id;
        if (actionId && WIDGET_ACTION_IDS.includes(actionId)) {
          glog('notif-action', 'fg action press', { actionId });
          widgetActionHandlerRef.current?.(actionId);
        }
      }
    });
    // A button that opened the app (final set) carries its action on the
    // launch intent. Drain it once the handler is wired, otherwise the press
    // is lost and the user lands on the exercise screen with the set unlogged.
    const pending = NativeWidget.consumeLaunchAction();
    if (pending) {
      glog('notif-action', 'launch action from widget', { actionId: pending });
      pendingLaunchActionRef.current = pending;
    }
    // Native widget buttons (broadcast intents — shade stays open) deliver
    // their presses here.
    const unsubNative = NativeWidget.addActionListener(actionId => {
      if (!actionId) return;
      glog('notif-action', 'native widget action', { actionId });
      widgetActionHandlerRef.current?.(actionId);
    });
    // Widget action presses that arrived via the background handler in
    // index.js (app was backgrounded, button opened the app) land here.
    setWidgetActionListener(actionId => widgetActionHandlerRef.current?.(actionId));
    // Sweep stale bell notifications whenever the app comes back to the
    // foreground — covers rests that ended while the process was dead
    // (crash/ANR), where no tick ever ran to clean the drawer. Only outside
    // REST: during a rest the tick owns drawer handling (a bell in drawer
    // then means THIS rest's bell → suppress logic), and a stale bell that
    // survived into a rest would wrongly silence it.
    const appStateSub = AppState.addEventListener('change', st => {
      setAppActive(st === 'active');
      if (st === 'active' && stepRef.current !== 'REST') {
        isBellInDrawer().then(inDrawer => {
          if (inDrawer) {
            glog('bell-dismiss', 'sweeping stale bell on app resume');
            dismissBellFromDrawer();
          }
        }).catch(() => {});
      }
    });
    return () => { sub.remove(); sub2.remove(); unsubNotifee(); unsubNative(); setWidgetActionListener(null); appStateSub.remove(); };
  }, []);

  // Startup watchdog — the app must ALWAYS reach a usable screen. If any
  // await in the startup path stalls (slow network, hung native call, bad
  // bundle), render Home anyway rather than stranding the user on
  // "Loading…" forever, as happened 2026-07-30 → 2026-08-02.
  useEffect(() => {
    const t = setTimeout(() => {
      setScreen(prev => {
        if (prev !== 'loading') return prev;
        glog('watchdog', 'startup stalled — forcing home screen');
        return 'home';
      });
    }, 10000);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        if (!__DEV__) {
          const update = await Updates.checkForUpdateAsync();
          if (update.isAvailable) {
            await Updates.fetchUpdateAsync();
            await Updates.reloadAsync();
          }
        }
      } catch (_) {}

      // Which build/bundle/OS is this? Stamps every session so "was I on the
      // latest version" is answerable from the Sheet alone.
      glog('init', 'context', {
        os: Platform.Version,
        updateId: Updates.updateId ?? 'embedded',
        updateCreatedAt: Updates.createdAt ? new Date(Updates.createdAt).toISOString() : null,
        runtime: Updates.runtimeVersion ?? null,
      });
      // Boot guard: if this bundle has repeatedly failed to reach a screen,
      // it's bad — fall back to the embedded (APK) bundle rather than
      // stranding the user on "Loading…" (the 2026-07-30 incident).
      try {
        const { shouldRollback } = await markBootStarted(Updates.updateId ?? 'embedded');
        if (shouldRollback && Updates.updateId) {
          const rolled = await rollbackToEmbedded();
          if (rolled) return; // reloading into the embedded bundle
        }
      } catch (e) {
        glog('boot-guard', 'error', String(e));
      }

      if (profile === 'primary') await cleanupTestSessions().catch(() => glog('storage', 'Local cleanup deferred'));

      // Why did the previous process die? (ANR / signal / freezer / FGS policy)
      // Then upload those launch diagnostics even if no workout is started —
      // otherwise they'd sit in memory until a session begins AND ends.
      logPreviousExits()
        .catch(() => {})
        .then(() => flushLaunchDiagnostics())
        .catch(() => {});
      // Upload any log sessions stranded by a crash (fire-and-forget)
      syncDanglingSessions().catch(() => {});

      setConnected(await backupConnected());
      let [h, s, lastSync] = await Promise.all([loadHistory(), loadState(), loadLastSyncTime()]);

      // A workout saved before Day A/B existed can't be resumed: its block and
      // exercise indices point into the old program layout. Keep what it logged
      // only if it started in the last 12 hours (interrupted by the update);
      // older ones are abandoned. The emulator carried a month-old test workout
      // that synced into the real Workouts sheet on 2026-09-15.
      if (s && !s.day) {
        const ageHours = (Date.now() - new Date(s.started_at).getTime()) / 3600000;
        if (s.sets?.length && ageHours < 12) {
          h = [...h, await finishSession(s)];
          glog('session', 'saved pre-A/B workout to history', { sets_logged: s.sets.length });
        } else {
          await clearState();
          glog('session', 'discarded pre-A/B workout', { sets_logged: s.sets?.length ?? 0, age_hours: Math.round(ageHours) });
        }
        s = null;
      }

      // Restore history from Sheets. Only BLOCK the launch when local history
      // is empty (fresh install) — otherwise merge in the background so the
      // home screen isn't stuck on a slow Apps Script cold start.
      if (h.length === 0) {
        // Time-boxed: a slow/hanging Apps Script call must never strand the
        // app on the Loading screen. If it doesn't answer in time we render
        // anyway and let the background path fill history in later.
        try {
          const restore = await Promise.race([
            restoreHistoryIfEmpty(),
            new Promise(res => setTimeout(() => res({ restored: 0, reason: "timeout" }), 25000)),
          ]);
          glog('restore', 'attempted (blocking, fresh install)', restore);
          if (restore.restored > 0) h = await loadHistory();
          if (restore.reason === 'timeout') {
            // Keep trying in the background; UI is already unblocked.
            restoreHistoryIfEmpty().then(r => {
              glog('restore', 'late completion after timeout', r);
              if (r.restored > 0) {
                loadHistory().then(fresh => { setHistory(fresh); seedLastValuesFromHistory(fresh, currentDayRef.current); });
              }
            }).catch(() => {});
          }
        } catch (e) {
          glog('restore', 'error', String(e));
        }
      } else {
        restoreHistoryIfEmpty().then(r => {
          glog('restore', 'attempted (background)', r);
          if (r.restored > 0) {
            loadHistory().then(fresh => {
              setHistory(fresh);
              seedLastValuesFromHistory(fresh, currentDayRef.current);
            });
          }
        }).catch(e => glog('restore', 'error', String(e)));
      }
      setHistory(h);
      currentDayRef.current = s && !isComplete(s) ? s.day : null;
      seedLastValuesFromHistory(s ? [...h, { day: s.day, sets: s.sets }] : h, currentDayRef.current);
      setLastSyncTime(lastSync);
      // Retry any sessions that failed to sync (e.g. no signal at the gym)
      syncToSheets(h).then(r => {
        if (r.status === 'ok' || r.status === 'already_synced') setLastSyncTime(new Date());
      }).catch(() => {});
      if (s && !isComplete(s)) {
        // Resuming an in-progress workout (e.g. after a crash). Start a log
        // session for this process lifetime too — otherwise everything after
        // a mid-workout crash is invisible (the July 26 diagnosis gap).
        startLogSession();
        glog('session', 'resumed in-progress workout', { started_at: s.started_at, sets_logged: s.sets?.length });
        const exercise = currentExercise(s);
        if (s.timed_until) rememberTimedBell(s.timed_until);
        if (exercise?.walk_goal_min && s.timed_until) {
          // Resume an older build's treadmill step without its old alarm.
          delete s.timed_until;
          await saveState(s);
        }
        setState(s);
        if (!s.timed_until) await cancelAllPendingBells();
        if (exercise) prefillInputs(exercise);
        if (exercise?.duration_sec && s.timed_until > Date.now()) {
          restEndTimeRef.current = s.timed_until;
          setRestTotal(exercise.duration_sec);
          setRestSecsLeft(Math.ceil((s.timed_until - Date.now()) / 1000));
          setStep('REST');
        } else setStep('WEIGHT');
        setScreen('workout');
      } else {
        setScreen('home');
      }
      // Reached a real screen — this bundle boots. Clears the failure count.
      markBootSucceeded(Updates.updateId ?? 'embedded').catch(() => {});
    })();
  }, []);

  useEffect(() => {
    if (screen === 'workout') {
      activateKeepAwakeAsync();
    } else {
      deactivateKeepAwake();
    }
  }, [screen]);

  // Workout forensics: 20s heartbeat (bounds any process death to a 20s
  // window and records the state it died in) + JS-thread stall detector
  // (the precursor signature of ANRs).
  useEffect(() => {
    if (screen !== 'workout') return;
    const hb = setInterval(() => {
      glog('heartbeat', '', {
        appState: AppState.currentState,
        step: stepRef.current,
        secsLeft: stepRef.current === 'REST' && restEndTimeRef.current
          ? Math.floor((restEndTimeRef.current - Date.now()) / 1000)
          : null,
        restEndTriggered: restEndTriggeredRef.current,
        showExplosion: showExplosionRef.current,
      });
    }, 20000);
    let lastTick = Date.now();
    const stall = setInterval(() => {
      const now = Date.now();
      const drift = now - lastTick - 1000;
      lastTick = now;
      if (drift > 1500) {
        glog('js-stall', 'event loop stalled', {
          stalled_ms: drift,
          step: stepRef.current,
          appState: AppState.currentState,
        });
      }
    }, 1000);
    return () => { clearInterval(hb); clearInterval(stall); };
  }, [screen]);

  async function playBell() {
    glog('play-bell', 'invoked', { appState: AppState.currentState });
    try { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); } catch (_) {}
    await playBellViaAudio(require('./assets/boxing_bell.mp3'));
  }

  function presentation() {
    return phaseOf({
      step: stepRef.current,
      showExplosion: showExplosionRef.current,
    });
  }

  // Cut a rest off without the bell or the fireworks. A tick that already
  // decided the deadline had arrived bails on the epoch.
  function silenceActiveRest() {
    restEpochRef.current += 1;
    celebrationRef.current += 1;
    restHandoffRef.current = true;
    restEndTriggeredRef.current = true;
    restEndTimeRef.current = 0;
    restCompletionClaimedRef.current = true;
    setShowExplosion(false);
  }

  function followCenter(event) {
    const next = nextCenterAfter(event, presentation());
    if (next.endRestEarly) silenceActiveRest();
    if (next.showFireworks) fireworksTokenRef.current = celebrationRef.current;
    setShowExplosion(next.showFireworks);
    return next;
  }
  followCenterRef.current = followCenter;

  function skipRest(reason) {
    glog('rest-advance', reason);
    followCenter('rest-skip');
    setRestSecsLeft(0);
    setStep('WEIGHT');
    cancelAllPendingBells();
    dismissBellFromDrawer();
  }

  // Timestamp-based timer — survives app backgrounding. A tick that runs
  // late compares restEndTimeRef to Date.now(), so the deadline is not an
  // interval count that has to be re-armed after a resume or an exercise switch.
  useEffect(() => {
    if (step !== 'REST') {
      restEndTriggeredRef.current = false; // reset for the next rest
      restCompletionClaimedRef.current = false;
      restHandoffRef.current = false;
      return;
    }
    const opened = beginRestEffect({
      restEndTime: restEndTimeRef.current,
      endLatched: restEndTriggeredRef.current,
      secsLeft: restSecsLeft,
      showExplosion,
      now: Date.now(),
    });
    restEndTriggeredRef.current = opened.endLatched;
    if (opened.clearedStaleLatch) {
      glog('rest-start', 'cleared stale end latch', { secsLeft: restSecsLeft });
    }
    if (!opened.armInterval) {
      if (opened.goToWeight) {
        glog('rest-advance', 'rest already finished', { secsLeft: restSecsLeft });
        setStep('WEIGHT');
      }
      return;
    }

    // Decide whether the OS already rang the bell. Async because we may
    // need to consult the drawer (covers the case where notifee fired in
    // background and our listener didn't run while JS was suspended).
    const checkAlreadyRang = async () => {
      if (bellAlreadyRangRef.current) return true;
      const inDrawer = await isBellInDrawer();
      if (inDrawer) {
        bellAlreadyRangRef.current = true;
        glog('bell-fired', 'detected bell in drawer at tick');
      }
      return bellAlreadyRangRef.current;
    };

    const tick = async () => {
      if (restHandoffRef.current) return;
      const epoch = restEpochRef.current;
      const now = Date.now();
      const decision = tickRest({
        restEndTime: restEndTimeRef.current,
        endLatched: restEndTriggeredRef.current,
        now,
        completionClaimed: restCompletionClaimedRef.current,
      });
      if (epoch !== restEpochRef.current || restHandoffRef.current) return;
      // FLOOR, not round: Android's notification chronometer truncates
      // (integer division), so rounding here made the big title number read
      // one second ahead of the small system timer beside "Gymos".
      setRestSecsLeft(decision.secsLeft);
      if (decision.stuck) {
        // One line per stuck rest. The countdown has reached 0 and the latch
        // is refusing to advance; heartbeats keep the same flag every 20s.
        if (!restStuckLoggedRef.current) {
          restStuckLoggedRef.current = true;
          glog('rest-stuck', 'deadline reached but end already latched', {
            lateBy_ms: now - restEndTimeRef.current,
          });
        }
        return;
      }
      // Fire on the actual deadline rather than on the displayed second.
      // Keying the bell off the rounded value made it ring up to 500ms early
      // (every lateBy_ms in the logs was negative).
      if (!decision.complete) return;
      if (epoch !== restEpochRef.current || restHandoffRef.current) return;
      restCompletionClaimedRef.current = true;
      restEndTriggeredRef.current = true;
      const lateBy = now - restEndTimeRef.current;
      const appActive = AppState.currentState === 'active';
      const alreadyRang = await checkAlreadyRang();
      if (epoch !== restEpochRef.current || restHandoffRef.current) return;
      const action = decideRestEndAction(alreadyRang, appActive);
      glog('rest-end', 'tick detected end', {
        lateBy_ms: lateBy,
        appState: AppState.currentState,
        alreadyRang,
        branch: action,
      });

      if (action === 'suppress') {
        // notifee already rang it — clear the drawer, leave audio alone.
        await cancelAllPendingBells();
        await dismissBellFromDrawer();
      } else if (action === 'in-app') {
        // Foreground: play via expo-av with DuckOthers, cancel pending notifee.
        await cancelAllPendingBells();
        playBell();
      } else {
        // backgrounded with no fire yet — let notifee fire it. Don't cancel.
        glog('rest-end', 'defer to notifee');
      }
      if (epoch !== restEpochRef.current || restHandoffRef.current) return;
      if (state?.timed_until) setStep('WEIGHT');
      else followCenterRef.current('rest-natural-end');
    };

    // 250ms so the displayed second flips within ~250ms of the true boundary,
    // keeping it visually in step with Android's own chronometer. The widget
    // only re-posts when the value actually changes, so this costs no extra
    // notification updates.
    const interval = setInterval(tick, 250);
    const sub = AppState.addEventListener('change', async state => {
      glog('appstate', 'change while resting', { newState: state });
      if (state === 'active') {
        if (await isBellInDrawer() && !bellAlreadyRangRef.current) {
          bellAlreadyRangRef.current = true;
          glog('bell-fired', 'detected bell in drawer on app resume');
        }
        tick();
      }
    });
    return () => { clearInterval(interval); sub.remove(); };
  }, [step, state?.timed_until]);

  // Pre-populate inputs with the last actual values for each exercise, taken
  // from the same training day where possible. Values already logged in the
  // current session take precedence.
  function seedLastValuesFromHistory(h, day) {
    lastSetValuesRef.current = { ...lastValuesForDay(h, day), ...lastSetValuesRef.current };
  }

  // Fill the inputs with the last values done for this exercise — the same
  // values the notification shows. First time ever: the program's start weight.
  function prefillInputs(ex) {
    const setup = nextSetSetup(ex, lastSetValuesRef.current[ex.id]);
    setWalk({ minutes: '', seconds: '', km: '' });
    setWalkError(false);
    setInputWeight(String(setup.weight ?? ''));
    setInputReps(setup.reps == null ? '' : String(setup.reps));
    setFeel(null);
    setFeelRequired(false);
  }

  // Update the persistent session notification whenever workout state changes
  useEffect(() => {
    if (screen !== 'workout' || !state) return;
    if (state.swap_slot) {
      dismissSessionWidget();
      return;
    }
    const ex = currentExercise(state);
    if (!ex) {
      dismissSessionWidget();
      return;
    }
    const last = lastSetValuesRef.current[ex.id];
    const setup = nextSetSetup(ex, last);
    if (ex.walk_goal_min && step === 'WEIGHT') {
      showWalkWidget();
      return;
    }
    if (ex.duration_sec && ((step === 'WEIGHT' && !state.timed_until) || (step === 'REST' && state.timed_until))) {
      showTimedWidget(ex.name, state.timed_until, state.timed_until ? restSecsLeft : ex.duration_sec);
      return;
    }
    if (step === 'WEIGHT') {
      const next = advance(state);
      showGoWidget({
        exerciseName: ex.name,
        setNum: state.set_num,
        totalSets: ex.sets,
        description: ex.duration_sec ? formatDuration(ex.duration_sec) + ' complete'
          : ex.unit ? setup.notificationLoad + ' × ' + setup.reps + (ex.rep_unit ? ' per leg' : '') : null,
        lastWeight: last?.weight,
        lastReps: last?.reps,
        isBodyweight: ex.bodyweight === true,
        isFinalSet: isComplete(next),
        openWorkout: !currentExercise(next),
      });
    } else if (step === 'REST') {
      showRestWidget({
        restEndTimeMs: restEndTimeRef.current,
        nextExerciseName: ex.name,
        setupLoad: setup.notificationLoad,
        nextReps: setup.reps,
        secsLeft: restSecsLeft,
      });
    }
    // `restSecsLeft` is in the deps so the rest notification re-posts once a
    // second, keeping the big countdown in the title live. It only changes
    // during REST, so the GO widget is unaffected.
  }, [screen, step, state, restTotal, appActive, restSecsLeft]);

  // Wait for the saved session before dismissing. A DISMISS queued during
  // loading can stop the Android service just as the restored SHOW starts it.
  useEffect(() => {
    if (screen === 'home' || screen === 'summary') {
      dismissSessionWidget();
      cancelAllPendingBells();
      resetToPassive();
    }
  }, [screen]);

  // Drain a launch-intent action once the workout is actually loaded.
  useEffect(() => {
    if (!pendingLaunchActionRef.current) return;
    if (screen !== 'workout' || !state || step !== 'WEIGHT') return;
    const action = pendingLaunchActionRef.current;
    pendingLaunchActionRef.current = null;
    glog('notif-action', 'applying launch action', { action });
    widgetActionHandlerRef.current?.(action);
  }, [screen, state, step]);

  // Notification action handlers — recreated each render so they capture latest state
  widgetActionHandlerRef.current = (action) => {
    if (action === 'start-timer') {
      if (step === 'WEIGHT' && state && !state.timed_until) runWorkoutAction(startTimer);
    } else if (action === ACTION_SKIP_REST && !state?.timed_until) {
      if (step === 'REST') skipRest('skipped from notification');
    } else if (action === ACTION_LOG_SAME || FEEL_BY_ACTION[action]) {
      if (state?.swap_slot) return;
      if (step === 'WEIGHT' && state) {
        const r = parseInt(inputReps);
        if (state.timed_until || (!isNaN(r) && r > 0)) runWorkoutAction(() => logSet(FEEL_BY_ACTION[action] ?? null));
      }
    }
  };

  async function startSession() {
    const day = dayOverride ?? pickTrainingDay(history, new Date(), profile);
    await startLogSession();
    glog('session', 'startSession', { day });
    const fresh = {
      profile, started_at: new Date().toISOString(),
      day,
      block_idx: 0, exercise_idx: 0, set_num: 1, sets: [],
    };
    await saveState(fresh);
    setDayOverride(null);
    currentDayRef.current = day;
    // Reset rather than merge: values left in memory from an earlier workout
    // may come from the other day, where each lift sits elsewhere in the session.
    lastSetValuesRef.current = lastValuesForDay(history, day);
    setState(fresh);
    prefillInputs(currentExercise(fresh));
    setStep('WEIGHT');
    setScreen('workout');
  }

  async function undoLastSet() {
    if (!previousState) return;
    const decision = followCenter('leave-exercise');
    if (decision.endRestEarly) {
      await cancelAllPendingBells();
      dismissBellFromDrawer();
    }
    setPreviousState(null);
    await saveWorkoutPosition(previousState);
    setStep('WEIGHT');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }

  async function handleSwitchExercise(exerciseId) {
    if (!state || state.swap_slot || showExplosion) return;
    const next = switchExercise(state, exerciseId);
    if (next === state) return;
    // Only the upcoming exercise changes. The current rest owns its deadline and bell.
    if (step === 'WEIGHT') followCenter('leave-exercise');
    await saveWorkoutPosition(next);
    glog('exercise-switch', 'selected next exercise', { step, exerciseId, setNum: next.set_num });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }

  async function runWorkoutAction(action) {
    if (workoutActionRunning.current) return;
    workoutActionRunning.current = true;
    try {
      await action();
    } catch (error) {
      glog('workout-action', 'failed', { error: String(error) });
      Alert.alert('Could not save workout', 'Try again.');
    } finally {
      workoutActionRunning.current = false;
    }
  }

  async function saveWorkoutPosition(next) {
    await saveState(next);
    setState(next);
    const exercise = currentExercise(next);
    if (exercise) prefillInputs(exercise);
    return exercise;
  }

  async function moveWorkoutCursor(next) {
    const exercise = await saveWorkoutPosition(next);
    if (!exercise) {
      setRestSecsLeft(0);
      setShowExplosion(false);
      setStep('WEIGHT');
      await cancelAllPendingBells();
      await dismissBellFromDrawer();
    }
  }

  async function selectExercise(next) {
    if (next === state) return;
    await moveWorkoutCursor(next);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }

  const onResumeWaiting = id => runWorkoutAction(() =>
    selectExercise(resumeWaitingExercise(state, id)));

  async function handleComeBackLater() {
    const next = beginComeBackLater(state);
    if (next === state) return;
    const latched = latchAfterComeBackLater(step);
    glog('come-back-later', 'parked current exercise', {
      step,
      exerciseId: currentExercise(state)?.id ?? null,
      opensPicker: !!next.swap_slot,
      latched,
      waiting: waitingExercises(next).length,
    });
    if (latched) followCenter('leave-exercise');
    await selectExercise(next);
    // The picker is the next decision. Stop a rest that is actually running
    // so a tick already in flight cannot ring under the picker. On the weight
    // screen there is no rest; latching there used to stick the next countdown
    // at 0, because setStep('WEIGHT') does not re-run the effect that clears it.
    if (latched) setStep('WEIGHT');
    if (latched || next.swap_slot) {
      await cancelAllPendingBells();
      await dismissBellFromDrawer();
    }
  }

  async function startTimer() {
    const exercise = currentExercise(state);
    if (!exercise?.duration_sec || state.timed_until || state.swap_slot) return;
    followCenter('leave-exercise');
    await cancelAllPendingBells();
    await dismissBellFromDrawer();
    const timer = armRest(Date.now(), exercise.duration_sec);
    const timed = { ...state, timed_until: timer.restEndTime };
    await saveState(timed);
    restEndTimeRef.current = timer.restEndTime;
    restEndTriggeredRef.current = false;
    restCompletionClaimedRef.current = false;
    restHandoffRef.current = false;
    bellAlreadyRangRef.current = false;
    setRestTotal(exercise.duration_sec);
    setRestSecsLeft(timer.secsLeft);
    setState(timed);
    setStep('REST');
    await scheduleRestEndBell(exercise.duration_sec, exercise.name, timer.restEndTime);
  }

  async function resetTimer() {
    const { timed_until, ...ready } = state;
    await saveState(ready);
    silenceActiveRest();
    await cancelAllPendingBells();
    await dismissBellFromDrawer();
    setState(ready);
    setStep('WEIGHT');
  }

  // `rating` comes from a notification button; the in-app button uses the
  // rating selected on screen.
  async function logSet(rating = feel) {
    if (state?.swap_slot) return;
    const ex = currentExercise(state);
    if (!ex) return;
    const treadmill = ex.walk_goal_min ? walkResult(walk) : null;
    if (ex.walk_goal_min && !treadmill) {
      setWalkError(true);
      return;
    }
    if (!treadmill && !FEELS.some(option => option.id === rating)) {
      setFeelRequired(true);
      return;
    }
    setFeelRequired(false);
    const { timed_until, ...position } = state;
    const r = ex.duration_sec || treadmill ? null : parseInt(inputReps);
    if (ex.duration_sec && (!timed_until || step !== 'WEIGHT' || Date.now() < timed_until)) return;
    if (r !== null && (isNaN(r) || r <= 0)) return;
    // Logging during rest cancels the old bell and burst before arming the next rest.
    const logged = followCenter('log-set');
    if (logged.endRestEarly) {
      await cancelAllPendingBells();
      dismissBellFromDrawer();
    }
    const w = parseFloat(inputWeight);
    const weight = ex.duration_sec || treadmill ? null : isNaN(w) ? ex.starting_weight : w;

    setPreviousState(position);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    // Remember what was just logged for this exercise
    lastSetValuesRef.current = { ...lastSetValuesRef.current, [ex.id]: { weight, reps: r } };
    const updatedSets = [...state.sets, {
      exercise_id: ex.id, set_num: state.set_num, weight, reps: r,
      ...(ex.duration_sec ? { duration_sec: ex.duration_sec } : {}),
      ...treadmill,
      target_reps: null, feel: rating,
      timestamp: new Date().toISOString(), skipped: false,
    }];
    const newState = advance({ ...position, sets: updatedSets });

    if (isComplete(newState)) {
      restHandoffRef.current = false;
      setStep('WEIGHT');
      return completeWorkout(newState, 'completed via logSet');
    }

    const nextExercise = await saveWorkoutPosition(newState);
    if (!nextExercise) {
      setStep('WEIGHT');
      return;
    }

    const secs = getRestSeconds(state, newState);
    const endWasLatched = restEndTriggeredRef.current;
    const armed = armRest(Date.now(), secs);
    restEndTriggeredRef.current = armed.endLatched;
    restEndTimeRef.current = armed.restEndTime;
    restCompletionClaimedRef.current = false;
    restStuckLoggedRef.current = false;
    restHandoffRef.current = false;
    followCenter('rest-start');
    glog('rest-start', 'rest period started', {
      secs,
      ends_at: new Date(armed.restEndTime).toISOString(),
      endWasLatched,
      waiting: waitingExercises(newState).length,
    });
    setRestTotal(secs);
    setRestSecsLeft(armed.secsLeft);
    bellAlreadyRangRef.current = false;
    // Cancel any pending bells before scheduling a new one. Fixes the ghost
    // notification bug: a rapid second logSet used to leave the previous
    // schedule orphaned, firing later mid-exercise. Also clear any stale
    // delivered bell from the drawer so this rest's alreadyRang detection
    // can't be fooled by a leftover notification.
    await cancelAllPendingBells();
    dismissBellFromDrawer();
    scheduleRestEndBell(secs);
    setStep('REST');
  }

  // `confirmed` is set once the user agrees to end the workout. Skipping the
  // last exercise finishes the session, which is easy to hit by mistake.
  async function skipExercise(confirmed = false) {
    if (state?.swap_slot) return;
    const next = skipCurrentExercise(state);
    const complete = isComplete(next);
    if (complete && !confirmed) {
      Alert.alert(
        'Skip the last exercise and end the workout?',
        undefined,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'End workout', style: 'destructive', onPress: () => runWorkoutAction(() => skipExercise(true)) },
        ],
      );
      return;
    }

    const left = followCenter('leave-exercise');
    if (left.endRestEarly) {
      await cancelAllPendingBells();
      dismissBellFromDrawer();
      setStep('WEIGHT');
    }

    if (complete) return completeWorkout(next, 'completed via skipExercise');
    await moveWorkoutCursor(next);
    setStep('WEIGHT');
  }

  async function completeWorkout(finalState, reason) {
    glog('session', reason);
    const session = await finishSession(finalState);
    const updatedHistory = [...history, session];
    setHistory(updatedHistory);
    syncToSheets(updatedHistory).then(result => {
      if (result.status === 'ok') setLastSyncTime(new Date());
    }).catch(() => {});
    setSummary(summarizeSession(session));
    setScreen('summary');
    endLogSession();
  }

  function confirmEndSession() {
    const finish = () => runWorkoutAction(() => completeWorkout(state, 'endSessionEarly'));
    const setsLeft = waitingExercises(state).reduce((total, item) => total + item.remaining, 0);
    if (!setsLeft) return finish();
    Alert.alert('Finish workout?', `${setsLeft} waiting ${setsLeft === 1 ? 'set will' : 'sets will'} be left unlogged.`, [
      { text: 'Keep training', style: 'cancel' },
      { text: 'Finish workout', style: 'destructive', onPress: finish },
    ]);
  }

  async function handleSyncToSheets() {
    if (!connected) return setConnecting(true);
    setSyncing(true);
    try {
      const result = await syncToSheets(history);
      if (result.status === 'already_synced') {
        Alert.alert('Already synced', 'No new sessions to sync.');
      } else {
        setLastSyncTime(new Date());
        Alert.alert('Synced!', `${result.count} session(s) synced to Google Sheets.`);
      }
    } catch (e) {
      Alert.alert('Sync failed', e.message);
    } finally {
      setSyncing(false);
    }
  }

  function doneWithSummary() {
    setState(null);
    setPreviousState(null);
    setSummary(null);
    setScreen('home');
  }

  if (connecting) return <BackupSetup onDone={async () => {
    setConnecting(false);
    if (!await backupConnected()) return;
    setConnected(true);
    try {
      await restoreHistoryIfEmpty();
      const fresh = await loadHistory();
      setHistory(fresh);
      const result = await syncToSheets(fresh);
      if (result.status === 'ok') setLastSyncTime(new Date());
    } catch (_) { Alert.alert('Backup pending', 'Your workouts are saved on this phone. Retry sync when online.'); }
  }} />;

  if (screen === 'loading') {
    return <View style={styles.center}><Text style={styles.muted}>Loading…</Text></View>;
  }

  if (screen === 'home') {
    const nextDay = dayOverride ?? pickTrainingDay(history, new Date(), profile);
    return (
      <HomeScreen
        history={history}
        profile={profile} connected={connected} day={findDay(nextDay, profile)}
        onSwitchDay={() => setDayOverride(nextDay === 'A' ? 'B' : 'A')}
        onStart={startSession}
        onSync={handleSyncToSheets}
        syncing={syncing}
        lastSyncTime={lastSyncTime}
      />
    );
  }

  if (screen === 'summary') {
    return (
      <SummaryScreen
        summary={summary}
        onDone={doneWithSummary}
        onSync={handleSyncToSheets}
        syncing={syncing}
      />
    );
  }

  // ── Workout screen ──
  const ex = currentExercise(state);
  const block = currentBlock(state);
  const completedSets = state.sets.filter(s => !s.skipped).length;
  const progress = Math.min(completedSets / totalProgramSets(state.day, profile), 1);
  const waiting = waitingExercises(state);
  const scrollBottomPadding = loggingScrollBottomPadding(insets.bottom, Platform.OS === 'android');
  const availableHeight = windowHeight - topInset - scrollBottomPadding;
  const tight = availableHeight < 790 || fontScale > 1.1;
  const ratingHistory = ex && recentRatingsForExercise(history, state, ex.id);
  const hasRatings = !!(ratingHistory?.A.length || ratingHistory?.B.length);
  const enteringWalk = ex?.walk_goal_min && keyboardOpen;
  const compact = enteringWalk || waiting.length > 0 || (tight && (hasRatings || !!state.return_cursor));
  const swapPicker = (
    <SwapPicker
      state={state}
      onPick={id => runWorkoutAction(() => selectExercise(swapInExercise(state, id)))}
      onCancel={() => runWorkoutAction(() => selectExercise(cancelSwap(state)))}
    />
  );
  if (!ex || !block) {
    return (
      <View style={[styles.safe, { paddingTop: topInset }]}>
        <ScrollView contentContainerStyle={[styles.workoutContainer, { paddingBottom: scrollBottomPadding }]}>
          <Text style={styles.summaryTitle}>Exercises waiting</Text>
          <WaitingExerciseRows items={waiting} onResume={onResumeWaiting} compact={compact} />
          <TouchableOpacity style={styles.primaryBtn} onPress={confirmEndSession}>
            <Text style={styles.primaryBtnText}>Finish workout</Text>
          </TouchableOpacity>
        </ScrollView>
        {swapPicker}
      </View>
    );
  }
  const bodyweight = ex.bodyweight === true;
  const returnState = state.return_cursor && returnFromWaitingExercise(state);
  const destination = returnState && currentExercise(returnState);
  const deferrable = canDeferExercise(state);

  return (
    <View style={[styles.safe, { paddingTop: topInset }]}>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
      </View>

      <ScrollView
        style={styles.workoutScroll}
        contentContainerStyle={[styles.workoutScreen, { paddingBottom: scrollBottomPadding }]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <View>
          {block.type === 'superset' && (
            <View style={styles.supersetRow}>
              {block.exercises.map(e => {
                const parked = !state.return_cursor && waiting.some(item => item.exercise.id === e.id);
                const nextSet = parked ? null : nextSetForExercise(state, e.id);
                const active = e.id === ex.id;
                const disabled = !!state.timed_until || showExplosion || !!state.swap_slot || active || parked || nextSet === null;
                const dots = setDots(e, state.sets);
                const doneCount = dots.filter(Boolean).length;
                const progressLabel = `${doneCount} of ${e.sets} sets done`;
                const status = parked ? `waiting, ${progressLabel}` : nextSet === null ? `done, ${progressLabel}` : progressLabel;
                return (
                  <TouchableOpacity
                    key={e.id}
                    style={[
                      styles.supersetPill,
                      active && styles.supersetPillActive,
                      parked && styles.supersetPillWaiting,
                      !parked && nextSet === null && styles.supersetPillDone,
                    ]}
                    onPress={() => runWorkoutAction(() => handleSwitchExercise(e.id))}
                    disabled={disabled}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active, disabled }}
                    accessibilityLabel={`${e.name}, ${status}`}
                  >
                    <Text style={[styles.supersetPillText, active && styles.supersetPillTextActive, parked && styles.supersetPillTextWaiting]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                      {exerciseShortName(e)}
                    </Text>
                    <View style={styles.pillDots}>
                      {dots.map((done, index) => (
                        <View
                          key={index}
                          style={[styles.pillDot, active && styles.pillDotActive, done && styles.pillDotDone]}
                        />
                      ))}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          <Text style={[styles.exerciseName, compact && styles.exerciseNameCompact]}>{ex.name}</Text>
          {ex.walk_goal_min && <Text style={styles.bodyweightNote}>Goal {ex.walk_goal_min} min · Use the treadmill timer</Text>}
          {ex.unit && <Text style={styles.bodyweightNote}>
            {ex.rep_range[0] === ex.rep_range[1] ? ex.rep_range[0] : ex.rep_range.join('–')} reps{ex.rep_unit ? ' per leg' : ''} · Set {state.set_num}/{ex.sets}
          </Text>}
          {ex.duration_sec && <Text style={styles.bodyweightNote}>{formatDuration(ex.duration_sec)} · Set {state.set_num}/{ex.sets}</Text>}
          {bodyweight && !ex.duration_sec && <Text style={styles.bodyweightNote}>Bodyweight exercise</Text>}

          {hasRatings && !enteringWalk && (
            <View style={[styles.ratingHistoryCard, compact && styles.historyCompact]}>
              {!compact && <Text style={styles.ratingHistoryTitle}>How it felt recently</Text>}
              {['A', 'B'].filter(day => !compact || ratingHistory[day].length).map(day => (
                <View key={day} style={[styles.ratingHistoryRow, compact && styles.historyRowCompact]}>
                  <Text style={styles.ratingHistoryDay}>{day}</Text>
                  <View style={styles.ratingHistoryDots}>
                    {ratingHistory[day].length === 0
                      ? <Text style={styles.ratingHistoryEmpty}>No ratings yet</Text>
                      : ratingHistory[day].map((item, index) => (
                        <React.Fragment key={`${day}-${index}`}>
                          {item.changed && <View style={styles.ratingHistoryDivider} />}
                          <View
                            accessible
                            accessibilityLabel={ex.duration_sec || ex.walk_goal_min ? `${day}, ${item.feel}, ${item.reps} seconds` :
                              `${day}, ${index + 1} of ${ratingHistory[day].length}: ${item.feel}, ${item.reps} reps, ${item.weight} kilograms`}
                            style={[styles.dot, { backgroundColor: RATING_DOT_COLORS[item.feel] }]}
                          />
                        </React.Fragment>
                      ))}
                  </View>
                  <View
                    style={styles.ratingHistoryArrow}
                    accessible={state.day === day}
                    accessibilityLabel={state.day === day ? `Current workout order: ${day}` : undefined}
                  >
                    {state.day === day && <>
                      <View style={styles.ratingHistoryArrowShaft} />
                      <View style={styles.ratingHistoryArrowHeadTop} />
                      <View style={styles.ratingHistoryArrowHeadBottom} />
                    </>}
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>

        {(!enteringWalk || step === 'REST') && <ParticleTimer
          exerciseId={ex.id}
          compact={compact && tight}
          working={!!state.timed_until}
          active={appActive}
          mode={phaseOf({ step, showExplosion })}
          totalSecs={restTotal}
          secsLeft={restSecsLeft}
          deadline={restEndTimeRef.current}
          onSkip={() => skipRest('skipped')}
          onBurstDone={() => {
            glog('rest-advance', 'explosion finished');
            if (fireworksTokenRef.current !== celebrationRef.current) return;
            followCenter('fireworks-done');
            setStep('WEIGHT');
          }}
        />}

        <View style={styles.bottomBlock}>
          {!state.timed_until && state.return_cursor && (
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.secondaryBtn, styles.undoBtn, styles.backWaitingBtn]}
              onPress={() => runWorkoutAction(() => selectExercise(returnState))}
            >
              <Text style={styles.undoBtnText}>{`← Back to ${destination?.name ?? 'waiting exercises'}`}</Text>
            </TouchableOpacity>
          )}
          {!state.timed_until && !state.return_cursor && (
            <WaitingExerciseRows items={waiting} onResume={onResumeWaiting} compact={compact} />
          )}

          {state.timed_until ? (
            <TouchableOpacity style={styles.secondaryBtn} onPress={() => runWorkoutAction(resetTimer)}>
              <Text style={styles.undoBtnText}>Reset timer</Text>
            </TouchableOpacity>
          ) : <View style={[styles.secondaryRow, compact && styles.secondaryRowCompact]}>
            {deferrable && (
              <WorkoutAction icon="later" label="Come back later" compact={compact} onPress={() => runWorkoutAction(handleComeBackLater)} />
            )}
            <WorkoutAction icon="skip" label="Skip exercise" compact={compact} onPress={() => runWorkoutAction(skipExercise)} />
            {previousState
              ? <WorkoutAction icon="undo" label="Undo set" compact={compact} onPress={() => runWorkoutAction(undoLastSet)} />
              : <WorkoutAction icon="end" label="End session" compact={compact} onPress={confirmEndSession} />
            }
          </View>}

          {ex.duration_sec && (!state.timed_until || step === 'REST') ? (
            state.timed_until
              ? <Text style={styles.feelLabel}>Timer running</Text>
              : <TouchableOpacity style={styles.logSetBtn} onPress={() => runWorkoutAction(startTimer)}>
                  <Text style={styles.logSetBtnText}>{'Start ' + formatDuration(ex.duration_sec)}</Text>
                </TouchableOpacity>
          ) : <View style={[styles.inputCard, compact && styles.inputCardCompact]}>
            {ex.walk_goal_min ? <>
              <View style={styles.inputRow}>
                {['minutes', 'seconds', 'km'].map((key, i) => {
                  const label = ['Minutes', 'Seconds', 'Km'][i];
                  return <View key={key} style={styles.inputCol}>
                    <Text style={styles.question}>{label}</Text>
                    <TextInput accessibilityLabel={label} style={styles.walkInput}
                      keyboardType={key === 'km' ? 'decimal-pad' : 'number-pad'}
                      returnKeyType="done" maxLength={key === 'seconds' ? 2 : key === 'minutes' ? 4 : 8}
                      placeholder={key === 'km' ? '0.00' : '00'} value={walk[key]}
                      onChangeText={value => {
                        setWalk(previous => ({ ...previous, [key]: value }));
                        setWalkError(false);
                      }} />
                  </View>;
                })}
              </View>
              {walkError && <Text style={styles.feelRequired} accessibilityLiveRegion="polite">
                Enter time and distance. Seconds must be 0–59.
              </Text>}
            </> : !ex.duration_sec && <View style={styles.inputRow}>
              {!bodyweight && (
                <View style={styles.inputCol}>
                  <Text style={styles.question}>{ex.assist_mode ? 'Assist (kg)' : ex.unit === 'total' ? 'Total (kg)' : ex.unit === 'each' ? 'Kg each' : ex.unit ? 'Weight (kg)' : 'Weight'}</Text>
                  <PlusMinusInput
                    value={inputWeight}
                    onChange={setInputWeight}
                    step={ex.weight_increment || 1}
                    placeholder={String(ex.starting_weight ?? 0)}
                    compact={compact}
                  />
                </View>
              )}
              <View style={styles.inputCol}>
                <Text style={styles.question}>{ex.rep_unit ? `Reps ${ex.rep_unit}` : 'Reps'}</Text>
                <PlusMinusInput
                  value={inputReps}
                  onChange={setInputReps}
                  step={1}
                  placeholder="0"
                  compact={compact}
                />
              </View>
            </View>}
            <Text style={[styles.feelLabel, compact && styles.feelLabelCompact]}>{ex.walk_goal_min ? 'How did it feel? (optional)' : 'How did it feel?'}</Text>
            <View style={styles.feelRow}>
              {FEELS.map(f => (
                <TouchableOpacity
                  key={f.id}
                  style={[styles.feelBtn, compact && styles.feelBtnCompact, feel === f.id && { borderColor: f.color, backgroundColor: f.tint }]}
                  onPress={() => { setFeel(f.id); setFeelRequired(false); }}
                  accessibilityRole="button"
                  accessibilityLabel={f.label}
                  accessibilityState={{ selected: feel === f.id }}
                >
                  <View style={[styles.feelBtnDot, { backgroundColor: RATING_DOT_COLORS[f.id] }]} />
                  <Text style={[styles.feelBtnText, compact && styles.feelBtnTextCompact, feel === f.id && { color: f.color }]}>{f.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {feelRequired && (
              <Text style={styles.feelRequired} accessibilityLiveRegion="polite">
                Rating required — choose Easy, OK, or Hard.
              </Text>
            )}
            <TouchableOpacity testID="log-result" style={[styles.logSetBtn, compact && styles.logSetBtnCompact]} onPress={() => runWorkoutAction(logSet)}>
              <Text style={styles.logSetBtnText}>{ex.walk_goal_min ? 'Log walk ✓' : 'Log set ✓'}</Text>
            </TouchableOpacity>
          </View>}
        </View>
      </ScrollView>
      {swapPicker}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" backgroundColor={C.bg} translucent={false} />
      <ErrorBoundary><ProfileGate>{profile => <AppInner profile={profile} />}</ProfileGate></ErrorBoundary>
    </SafeAreaProvider>
  );
}

const ACTION_PATHS = {
  later: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2',
  skip: 'M5 5l10 7-10 7z M19 5v14',
  undo: 'M9 5L3 11l6 6 M3 11h11a6 6 0 0 1 6 6v2',
  end: 'M5 5h14v14H5z',
};

function WorkoutAction({ icon, label, onPress, compact = false }) {
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={label}
      style={[styles.workoutAction, compact && styles.workoutActionCompact]} hitSlop={{ top: 6, bottom: 6 }} onPress={onPress}>
      <Svg width={15} height={15} viewBox="0 0 24 24" pointerEvents="none">
        <Path d={ACTION_PATHS[icon]} fill="none" stroke={C.action} strokeWidth={2}
          strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
      <Text style={styles.secondaryLabel}>{label}</Text>
    </TouchableOpacity>
  );
}

function SwapPicker({ state, onPick, onCancel }) {
  if (!state?.swap_slot) return null;
  const candidates = swapCandidates(state);
  const parked = waitingExercises(state).find(item =>
    !item.displaced
    && item.block_idx === state.swap_slot.block_idx
    && item.exercise_idx === state.swap_slot.exercise_idx);
  const name = parked?.exercise.name ?? 'This exercise';
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onCancel}>
      <View style={styles.swapBackdrop}>
        <TouchableOpacity
          style={styles.swapDismiss}
          activeOpacity={1}
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel="Just come back later"
        />
        <View style={styles.swapSheet}>
          <Text style={styles.swapTitle}>Come back later</Text>
          <Text style={styles.swapSubtitle}>{name} is waiting. Pick what to do instead.</Text>
          <ScrollView style={styles.swapList} keyboardShouldPersistTaps="handled">
            {candidates.map(candidate => {
              const sets = candidate.exercise.sets;
              const detail = `${candidate.block_name} · ${sets} ${sets === 1 ? 'set' : 'sets'}`;
              return (
                <TouchableOpacity
                  key={candidate.exercise.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Swap in ${candidate.exercise.name}, ${detail}`}
                  style={styles.waitingRow}
                  onPress={() => onPick(candidate.exercise.id)}
                >
                  <View style={styles.waitingCopy}>
                    <Text style={styles.undoBtnText}>{candidate.exercise.name}</Text>
                    <Text style={styles.waitingDetail}>{detail}</Text>
                  </View>
                  <Text style={styles.undoBtnText} importantForAccessibility="no">→</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.secondaryBtn, styles.undoBtn, styles.queueAction]}
            onPress={onCancel}
          >
            <Text style={styles.undoBtnText}>Just come back later</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ─── HomeScreen ───────────────────────────────────────────────────────────────
function WaitingExerciseRows({ items, onResume, compact = false }) {
  return items.map(({ exercise, remaining }) => {
    const setsLeft = `${remaining} ${remaining === 1 ? 'set' : 'sets'} left`;
    return (
      <TouchableOpacity
        key={exercise.id}
        accessibilityRole="button"
        accessibilityLabel={`Resume ${exercise.name}, ${setsLeft}`}
        style={[styles.waitingRow, compact && styles.waitingRowCompact]}
        onPress={() => onResume(exercise.id)}
      >
        {compact ? (
          <>
            <Text style={[styles.undoBtnText, styles.waitingName]} numberOfLines={1}>
              Waiting · {exercise.name}
            </Text>
            <Text style={styles.waitingCount}>{setsLeft}</Text>
            <Text style={styles.waitingArrow} importantForAccessibility="no">→</Text>
          </>
        ) : (
          <>
            <View style={styles.waitingCopy}>
              <Text style={styles.undoBtnText}>Waiting · {exercise.name}</Text>
              <Text style={styles.waitingDetail}>{setsLeft}</Text>
            </View>
            <Text style={styles.undoBtnText} importantForAccessibility="no">→</Text>
          </>
        )}
      </TouchableOpacity>
    );
  });
}

function HomeScreen({ profile, connected, history, day, onSwitchDay, onStart, onSync, syncing, lastSyncTime }) {
  const topInset = useTopInset();
  const last = history.length > 0 ? history[history.length - 1] : null;

  // Time-aware greeting
  const hour = new Date().getHours();
  const greeting =
    hour < 5  ? 'Up late' :
    hour < 12 ? 'Good morning' :
    hour < 18 ? 'Good afternoon' :
    hour < 22 ? 'Good evening' : 'Late night lift';

  // Days since last session (calendar-day diff — matches the dot logic below)
  const subtitle = last
    ? daysSinceLastLiftLabel(last.date, new Date())
    : "Let's get the first one in.";

  // Last 14 days in local time
  const workoutDays = new Set(history.map(session => new Date(session.date).toDateString()));
  const today = new Date();
  const dotDays = Array.from({ length: 14 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - 13 + index);
    return workoutDays.has(date.toDateString());
  });

  // Pulsing halo behind the Start button
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1400, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1400, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, []);
  const pulseScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] });
  const pulseOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] });

  return (
    <View style={[styles.safe, { paddingTop: topInset }]}>
      <View style={styles.homeContainer}>

        <View style={styles.homeGreetingBlock}>
          <Text style={styles.homeGreeting}>{greeting}{profile === 'partner' ? ', Partner' : ''}</Text>
          <Text style={styles.homeSubtitle}>{subtitle}</Text>
          <TouchableOpacity style={styles.dayPill} onPress={onSwitchDay} activeOpacity={0.6}>
            <Text style={styles.dayPillText}>Day {day.id} · {day.label}</Text>
            <Text style={styles.dayPillSwitch}>switch</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.startWrap}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.startPulse,
              { transform: [{ scale: pulseScale }], opacity: pulseOpacity },
            ]}
          />
          <TouchableOpacity style={styles.startBtn} onPress={onStart} activeOpacity={0.85}>
            <Text style={styles.startBtnText}>Start Workout</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.dotsBlock}>
          <View style={styles.dotsRow}>
            {dotDays.map((hit, i) => (
              <View key={i} style={[styles.dot, hit && styles.dotHit]} />
            ))}
          </View>
          <Text style={styles.dotsLabel}>Last 14 days</Text>
        </View>

        <View style={styles.speederWrap}>
          <Speeder />
        </View>

        <TouchableOpacity style={styles.syncBtnSmall} onPress={onSync} disabled={syncing}>
          {syncing
            ? <ActivityIndicator color={C.muted} size="small" />
            : <Text style={styles.syncBtnSmallText}>{connected ? 'Sync to Sheets' : 'Connect Google Sheet'}</Text>}
        </TouchableOpacity>
        {lastSyncTime && (
          <Text style={styles.syncStatus}>
            ● Synced {lastSyncTime.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at {lastSyncTime.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
          </Text>
        )}

      </View>
    </View>
  );
}

// ─── SummaryScreen ─────────────────────────────────────────────────────────────
function SummaryScreen({ summary, onDone, onSync, syncing }) {
  const topInset = useTopInset();
  return (
    <View style={[styles.safe, { paddingTop: topInset }]}>
      <ScrollView contentContainerStyle={styles.summaryContainer}>
        <Text style={styles.summaryTitle}>Session Complete</Text>
        <Text style={styles.summaryDuration}>{summary.duration_min} min{summary.day ? ` · Day ${summary.day}` : ''}</Text>

        <View style={styles.summaryCard}>
          {summary.exercises.map((e, i) => (
            <Text key={i} style={styles.summaryRow}>
              {e.skipped ? `• ${e.name}: skipped` : e.times.length
                ? `• ${e.name}: ${e.times.map(formatDuration).join(', ')}${e.distance_km ? ' · ' + e.distance_km + ' km' : ''}`
                : `• ${e.name}: ${e.weight}kg${['each', 'total'].includes(e.unit) ? ' ' + e.unit : ''} × ${e.repsStr}`}
            </Text>
          ))}
        </View>

        <TouchableOpacity style={styles.syncBtn} onPress={onSync} disabled={syncing}>
          {syncing
            ? <ActivityIndicator color={C.accent} />
            : <Text style={styles.syncBtnText}>Sync to Google Sheets</Text>}
        </TouchableOpacity>

        <TouchableOpacity style={styles.startBtn} onPress={onDone}>
          <Text style={styles.startBtnText}>Done</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

// ─── styles ────────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg, paddingTop: 24 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  muted: { color: C.muted, fontSize: 16 },

  progressTrack: { height: 3, backgroundColor: C.border },
  progressFill: { height: 3, backgroundColor: C.accent },

  homeContainer: { flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center' },

  homeGreetingBlock: { alignItems: 'center', marginBottom: 56 },
  homeGreeting: { fontSize: 34, fontWeight: '800', color: C.primary, textAlign: 'center', letterSpacing: -0.5 },
  homeSubtitle: { fontSize: 15, color: C.muted, marginTop: 8, textAlign: 'center' },
  dayPill: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16,
    paddingVertical: 7, paddingHorizontal: 16, borderRadius: 20,
    borderWidth: 1, borderColor: C.border, backgroundColor: C.card,
  },
  dayPillText: { fontSize: 14, color: C.primary, fontWeight: '600' },
  dayPillSwitch: { fontSize: 13, color: C.accent, fontWeight: '600' },

  startWrap: { alignItems: 'center', justifyContent: 'center', marginBottom: 40 },
  startPulse: {
    position: 'absolute',
    width: 240, height: 80,
    borderRadius: 40,
    backgroundColor: C.primary,
  },
  startBtn: {
    backgroundColor: C.primary, borderRadius: 40,
    paddingVertical: 22, paddingHorizontal: 56,
    alignItems: 'center', justifyContent: 'center',
    minWidth: 240,
  },
  startBtnText: { color: '#FFF', fontSize: 19, fontWeight: '800', letterSpacing: 0.3 },

  dotsBlock: { alignItems: 'center', marginBottom: 32 },
  speederWrap: { alignItems: 'center', marginBottom: 32 },
  dotsRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  dot: { width: 11, height: 11, borderRadius: 6, backgroundColor: C.border },
  dotHit: { backgroundColor: C.accent },
  dotsLabel: { fontSize: 12, color: C.muted, letterSpacing: 0.5 },

  syncBtn: { paddingVertical: 14, alignItems: 'center', marginBottom: 16 },
  syncBtnText: { color: C.accent, fontSize: 15, fontWeight: '600' },
  syncBtnSmall: { paddingVertical: 8, paddingHorizontal: 14 },
  syncBtnSmallText: { color: C.muted, fontSize: 13, fontWeight: '500' },
  syncStatus: { fontSize: 11, color: C.muted, textAlign: 'center', marginTop: 2 },

  workoutContainer: { padding: 16, paddingTop: 8, paddingBottom: 16 },
  workoutScroll: { flex: 1 },
  workoutScreen: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 12 },
  bottomBlock: {},
  exerciseNameCompact: { marginTop: 6, fontSize: 22, lineHeight: 26 },
  historyCompact: { paddingVertical: 4, marginTop: 6 },
  historyRowCompact: { minHeight: 24 },
  walkInput: {
    minHeight: 52, borderWidth: 1, borderColor: C.border, borderRadius: 10,
    textAlign: 'center', color: C.primary, backgroundColor: C.bg, fontSize: 21, fontWeight: '700',
  },
  supersetRow: { flexDirection: 'row', gap: 8, marginBottom: 0 },
  supersetPill: {
    flex: 1, borderRadius: 24, borderWidth: 1.5, borderColor: C.border,
    paddingTop: 7, paddingBottom: 8, paddingHorizontal: 10, alignItems: 'center', backgroundColor: C.card,
  },
  supersetPillActive: { backgroundColor: C.primary, borderColor: C.primary },
  supersetPillDone: { opacity: 0.55 },
  supersetPillWaiting: { borderColor: C.accent },
  supersetPillText: { fontSize: 12, color: C.muted, fontWeight: '500', textAlign: 'center' },
  supersetPillTextWaiting: { color: C.accent },
  supersetPillTextActive: { color: '#FFF', fontWeight: '700' },
  pillDots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 5 },
  pillDot: { width: 9, height: 9, borderRadius: 5, borderWidth: 1.5, borderColor: '#B0B0B0' },
  pillDotActive: { borderColor: '#CFCFCF' },
  pillDotDone: { backgroundColor: '#34B552', borderColor: '#34B552' },
  exerciseName: { fontSize: 24, fontWeight: '800', color: C.primary, marginTop: 14, marginBottom: 0, lineHeight: 28, textAlign: 'center' },
  bodyweightNote: { fontSize: 13, color: C.muted, textAlign: 'center', marginTop: 2, marginBottom: 0 },
  ratingHistoryCard: {
    backgroundColor: C.card, borderRadius: 12, padding: 12,
    marginTop: 14, marginBottom: 0, borderWidth: 1, borderColor: C.border,
  },
  ratingHistoryTitle: { fontSize: 14, color: C.primary, fontWeight: '600', marginBottom: 6 },
  ratingHistoryRow: { flexDirection: 'row', alignItems: 'center', minHeight: 30, gap: 10 },
  ratingHistoryDay: { width: 15, color: C.primary, fontSize: 14, fontWeight: '700' },
  ratingHistoryDots: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ratingHistoryDivider: { width: 2, height: 20, borderRadius: 1, backgroundColor: C.muted },
  ratingHistoryArrow: { width: 24, height: 24, justifyContent: 'center', alignItems: 'center' },
  ratingHistoryArrowShaft: { position: 'absolute', left: 5, top: 11, width: 16, height: 2, backgroundColor: C.accent },
  ratingHistoryArrowHeadTop: { position: 'absolute', left: 4, top: 8, width: 8, height: 2, backgroundColor: C.accent, transform: [{ rotate: '-45deg' }] },
  ratingHistoryArrowHeadBottom: { position: 'absolute', left: 4, top: 14, width: 8, height: 2, backgroundColor: C.accent, transform: [{ rotate: '45deg' }] },
  ratingHistoryEmpty: { fontSize: 11, color: C.muted },
  feelLabel: { fontSize: 14, fontWeight: '600', color: C.primary, marginTop: 4, marginBottom: 6 },
  feelLabelCompact: { marginTop: 2, marginBottom: 5 },
  feelRow: { flexDirection: 'row', gap: 8 },
  feelBtn: {
    flex: 1, borderRadius: 10, borderWidth: 1.5, borderColor: C.border,
    paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
  },
  feelBtnCompact: { paddingVertical: 7, height: 32 },
  feelBtnDot: { width: 14, height: 14, borderRadius: 7, marginRight: 6 },
  feelBtnText: { fontSize: 14, fontWeight: '600', color: C.muted },
  feelBtnTextCompact: { lineHeight: 15, includeFontPadding: false },
  feelRequired: { marginTop: 8, fontSize: 13, fontWeight: '600', color: '#D0342C' },
  inputCard: {
    backgroundColor: C.card, borderRadius: 14, padding: 14,
    marginBottom: 0, borderWidth: 1, borderColor: C.border,
  },
  inputCardCompact: { paddingVertical: 10, paddingHorizontal: 12 },
  question: { fontSize: 16, fontWeight: '600', color: C.primary, marginBottom: 2 },
  inputRow: { flexDirection: 'row', gap: 12 },
  inputCol: { flex: 1, minWidth: 0 },
  primaryBtn: {
    backgroundColor: C.primary, borderRadius: 12,
    paddingVertical: 12, alignItems: 'center', marginTop: 8,
  },
  primaryBtnText: { color: '#FFF', fontSize: 16, fontWeight: '700' },
  logSetBtn: {
    backgroundColor: C.primary, borderRadius: 14, minHeight: 58,
    alignItems: 'center', justifyContent: 'center', marginTop: 12,
  },
  logSetBtnCompact: { minHeight: 50, marginTop: 8 },
  logSetBtnText: { color: '#FFF', fontSize: 17, fontWeight: '700' },
  secondaryRow: { flexDirection: 'row', gap: 6, paddingVertical: 6 },
  secondaryRowCompact: { paddingVertical: 4 },
  workoutAction: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
    flexGrow: 1, flexShrink: 1, paddingHorizontal: 5, paddingVertical: 5, minHeight: 34,
    borderWidth: 1, borderRadius: 9, borderColor: C.accent, backgroundColor: C.card,
  },
  workoutActionCompact: { minHeight: 30 },
  secondaryBtn: {
    flex: 1, paddingVertical: 11, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center',
    borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.card,
  },
  secondaryLabel: { flexShrink: 1, textAlign: 'center', fontSize: 12, fontWeight: '600', color: C.action },
  undoBtn: { borderColor: C.accent },
  undoBtnText: { color: C.accent, fontSize: 14, fontWeight: '600' },
  backWaitingBtn: { flexGrow: 0, flexBasis: 'auto', width: '100%', marginBottom: 8 },
  queueAction: { flex: 0, minHeight: 44, justifyContent: 'center', marginBottom: 8 },
  swapBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  swapDismiss: { flex: 1 },
  swapSheet: {
    backgroundColor: C.bg, borderTopLeftRadius: 16, borderTopRightRadius: 16,
    padding: 16, paddingBottom: 28, maxHeight: '78%',
  },
  swapTitle: { fontSize: 22, fontWeight: '700', color: C.primary, marginBottom: 4 },
  swapSubtitle: { fontSize: 14, color: C.muted, marginBottom: 12 },
  swapList: { flexGrow: 0, marginBottom: 8 },
  waitingRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44,
    backgroundColor: C.accent + '18', borderWidth: 1, borderColor: C.accent,
    borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, marginBottom: 8,
  },
  waitingRowCompact: {
    height: 38, minHeight: 38, paddingVertical: 7, paddingHorizontal: 14,
    marginTop: 4, marginBottom: 6,
  },
  waitingCopy: { flex: 1 },
  waitingName: { flex: 1, minWidth: 0, lineHeight: 18 },
  waitingCount: { color: '#666', fontSize: 12, lineHeight: 16, flexShrink: 0 },
  waitingArrow: { color: C.accent, fontSize: 18, lineHeight: 22, fontWeight: '600', flexShrink: 0 },
  waitingDetail: { color: '#666', fontSize: 12, marginTop: 2 },
  summaryContainer: { padding: 24, paddingBottom: 48 },
  summaryTitle: { fontSize: 28, fontWeight: '700', color: C.primary, marginBottom: 4 },
  summaryDuration: { fontSize: 15, color: C.muted, marginBottom: 24 },
  summaryCard: {
    backgroundColor: C.card, borderRadius: 12, padding: 16,
    marginBottom: 16, borderWidth: 1, borderColor: C.border,
  },
  summaryRow: { fontSize: 14, color: C.primary, lineHeight: 24 },
});
