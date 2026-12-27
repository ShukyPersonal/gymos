import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Image, Platform, StyleSheet, View } from 'react-native';
import { Asset } from 'expo-asset';
import { EXERCISE_ICONS } from './exerciseIcons';

// Metro needs static paths to bundle the original loops for offline use.
const clips = {
  mat_abs: require('../assets/motion/mat_crunches.mp4'),
  lunges: require('../assets/motion/walking_lunges.mp4'),
  skull_crusher: require('../assets/motion/skull_crusher.mp4'),
  lat_pulldown: require('../assets/motion/lat_pulldown.mp4'),
  hip_thrust: require('../assets/motion/hip_thrust.mp4'),
  walk: require('../assets/motion/walk.mp4'),
  mat_crunches: require('../assets/motion/mat_crunches.mp4'),
  seated_row: require('../assets/motion/seated_row.mp4'),
  rdl: require('../assets/motion/rdl.mp4'),
  goblet_squat: require('../assets/motion/goblet_squat.mp4'),
  incline_press_15: require('../assets/motion/incline_press_15.mp4'),
  assisted_pullups: require('../assets/motion/assisted_pullups.mp4'),
  incline_bench_press: require('../assets/motion/incline_bench_press.mp4'),
  lateral_raises: require('../assets/motion/lateral_raises.mp4'),
  incline_flyes: require('../assets/motion/incline_flyes.mp4'),
  hammer_curls: require('../assets/motion/hammer_curls.mp4'),
  dragon_flag: require('../assets/motion/dragon_flag.mp4'),
  hack_squat: require('../assets/motion/hack_squat.mp4'),
  walking_lunges: require('../assets/motion/walking_lunges.mp4'),
};

export function useMotionEnabled() {
  const [motion, setMotion] = useState(false);

  useEffect(() => {
    let pending = true;
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', reduced => {
      pending = false;
      setMotion(!reduced);
    });
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (pending) setMotion(!reduced);
    }).catch(() => {}); // Keep the drawing if the setting is unavailable.
    return () => {
      pending = false;
      sub.remove();
    };
  }, []);

  return motion;
}

// expo-updates can resolve an APK resource to file:///android_res/raw/...
// ExoPlayer treats that as a missing file. Expo Asset can copy it to cache.
export async function playableClip(source) {
  if (Platform.OS !== 'android' || typeof source !== 'number') return source;
  const asset = Asset.fromModule(source);
  if (asset.localUri) return { uri: asset.localUri };
  if (!asset.uri.startsWith('file:///android_res/')) return source;
  const local = await asset.downloadAsync();
  if (!local.localUri) throw new Error('Missing exercise clip');
  return { uri: local.localUri };
}

function ExerciseLoop({ source, active, children }) {
  const [playable, setPlayable] = useState(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    playableClip(source).then(clip => { if (live) setPlayable(clip); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [source]);
  if (failed || playable == null) return children;
  const { Video, ResizeMode } = require('expo-av');
  return (
    <>
      <Video
        source={playable}
        style={[StyleSheet.absoluteFill, (!ready || !active) && styles.hidden]}
        resizeMode={ResizeMode.CONTAIN}
        isMuted
        isLooping
        shouldPlay={active}
        onReadyForDisplay={() => setReady(true)}
        onError={() => setFailed(true)}
      />
      {(!ready || !active) && children}
    </>
  );
}

export default function ExerciseArt({ exerciseId, active, motion }) {
  const icon = EXERCISE_ICONS[exerciseId];
  if (!icon) return null;
  const drawing = <Image source={icon} resizeMode="contain" style={styles.drawing} />;
  const clip = clips[exerciseId];
  return (
    <View pointerEvents="none" style={styles.frame}>
      {motion && clip
        ? <ExerciseLoop key={exerciseId} source={clip} active={active}>{drawing}</ExerciseLoop>
        : drawing}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, backgroundColor: '#F5F5F5', overflow: 'hidden' },
  drawing: { width: '100%', height: '100%' },
  hidden: { opacity: 0 },
});
