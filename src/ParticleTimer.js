import { formatDuration } from './setSetup';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View, Text, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Rect, Defs, LinearGradient, Stop, Text as SvgText } from 'react-native-svg';
import { GO_TEXT } from './restPresentation';
import ExerciseArt, { useMotionEnabled } from './ExerciseArt';
import Explosion from './Explosion';

function GoGradient({ id }) {
  return (
    <LinearGradient id={id} x1="0%" y1="0%" x2="100%" y2="0%">
      <Stop offset="0" stopColor="#52D8FF" />
      <Stop offset="0.4" stopColor="#BB94FF" />
      <Stop offset="0.65" stopColor="#FF81B5" />
      <Stop offset="1" stopColor="#FFDA72" />
    </LinearGradient>
  );
}

function PulsingGo({ animate }) {
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!animate) return;
    const resize = toValue => Animated.timing(scale, {
      toValue, duration: 900, easing: Easing.inOut(Easing.sin),
      useNativeDriver: true, isInteraction: false,
    });
    const pulse = Animated.loop(Animated.sequence([resize(1.055), resize(1)]));
    pulse.start();
    return () => { pulse.stop(); scale.setValue(1); };
  }, [animate, scale]);

  return (
    <Animated.View accessible accessibilityLabel="Let's fucking go" pointerEvents="none"
      style={[styles.wordmark, { transform: [{ scale }] }]}>
      <Svg width="100%" height="100%" viewBox="0 0 352 72">
        <Defs><GoGradient id="goGrad" /></Defs>
        <SvgText x={176} y={46} textAnchor="middle" fontSize={29} fontWeight="900"
          fontStyle="italic" fontFamily="sans-serif" fill="url(#goGrad)">
          {GO_TEXT}
        </SvgText>
      </Svg>
    </Animated.View>
  );
}

// Only the outline redraws between clock ticks. The workout timer owns the
// deadline, including when the user changes exercises or returns to the app.
function PanelBorder({ width, height, resting, animate, deadline, totalSecs, secsLeft }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!resting || !animate || !deadline) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 80);
    return () => clearInterval(timer);
  }, [resting, animate, deadline]);

  const remaining = animate && deadline ? (deadline - now) / 1000 : secsLeft;
  const fraction = Math.max(0, Math.min(1, remaining / (totalSecs || 1)));
  const outline = { x: 2, y: 2, width: width - 4, height: height - 4, rx: 20, ry: 20, fill: 'none' };
  const length = 2 * (outline.width + outline.height - 4 * outline.rx) + 2 * Math.PI * outline.rx;
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <GoGradient id="readyEdge" />
        <LinearGradient id="restEdge" x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0" stopColor="#4279FF" />
          <Stop offset="0.5" stopColor="#39C5FF" />
          <Stop offset="1" stopColor="#23DBB0" />
        </LinearGradient>
      </Defs>
      <Rect {...outline} stroke={resting ? '#B7CAD8' : 'url(#readyEdge)'} strokeWidth={3} />
      {resting && fraction > 0 && (
        <>
          <Rect {...outline} stroke="url(#restEdge)" strokeWidth={4} strokeLinecap="round"
            strokeDasharray={[length * fraction, length]} />
          <Rect {...outline} stroke="#FFF" strokeWidth={7} strokeLinecap="round"
            strokeDasharray={[1, length]} strokeDashoffset={-length * fraction} />
        </>
      )}
    </Svg>
  );
}

function Signal({ resting, animate, secsLeft, onSkip, small, working }) {
  const opacity = useRef(new Animated.Value(1)).current;
  const previousResting = useRef(resting);
  useEffect(() => {
    const changed = previousResting.current !== resting;
    previousResting.current = resting;
    if (!animate || !changed) {
      opacity.setValue(1);
      return;
    }
    opacity.setValue(0);
    const fade = Animated.timing(opacity, {
      toValue: 1, duration: 200, useNativeDriver: true, isInteraction: false,
    });
    fade.start();
    return () => fade.stop();
  }, [animate, resting, opacity]);

  return (
    <Animated.View style={[styles.signal, { opacity }]}>
      {resting ? (
        <>
          {!working && <Text style={styles.restLabel} maxFontSizeMultiplier={1.2}>Rest</Text>}
          <Text style={[styles.countdown, small && styles.small]} maxFontSizeMultiplier={1.15}>{working ? formatDuration(secsLeft) : secsLeft}</Text>
          {!working && <>
          <Text style={styles.seconds} maxFontSizeMultiplier={1.2}>{small ? 'sec' : 'seconds'}</Text>
          <TouchableOpacity onPress={onSkip} accessibilityRole="button" style={styles.skip}>
            <Text style={styles.skipText} maxFontSizeMultiplier={1.3}>Skip →</Text>
          </TouchableOpacity></>}
        </>
      ) : working ? <Text style={styles.seconds}>Timer complete ✓</Text> : <PulsingGo animate={animate} />}
    </Animated.View>
  );
}

export default function ParticleTimer({
  exerciseId, active, working, mode, totalSecs, secsLeft, deadline, onSkip, onBurstDone, compact,
}) {
  const motion = useMotionEnabled();
  const animate = motion && active;
  const resting = mode === 'rest';
  // Keep the clip loaded on a still frame during recovery. An active timed
  // exercise also has a countdown, but its demonstration should play.
  const playExercise = active && (!resting || !!working);
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const [{ width, height }, setSize] = useState({ width: windowWidth - 32, height: 268 });
  const small = width < 320 || fontScale > 1.1 || height < 220;
  const bandHeight = Math.min(86, height * 0.37);

  // The slot takes the space left by the actual header and logger. Both
  // states have identical bounds, even with a superset or waiting exercises.
  return (
    <View style={[styles.slot, compact && styles.compactSlot]}>
      <View style={styles.space}>
        <View style={styles.panel} onLayout={({ nativeEvent: { layout } }) => {
          if (layout.width > 48 && layout.height > 48) setSize(layout);
        }}>
          <View style={styles.inside}>
            <View style={styles.movement} testID="exercise-demo">
              <ExerciseArt exerciseId={exerciseId} active={playExercise} motion={motion} />
              <Svg width={width - 4} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
                <Defs>
                  <LinearGradient id="wash" x1="0%" y1="0%" x2="100%" y2="0%">
                    <Stop offset="0" stopColor="#62D7FF" stopOpacity={0.18} />
                    <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0} />
                    <Stop offset="1" stopColor={resting ? '#54E9CA' : '#C589FF'} stopOpacity={0.17} />
                  </LinearGradient>
                </Defs>
                <Rect width="100%" height="100%" fill="url(#wash)" />
              </Svg>
            </View>
            <View style={[styles.band, { height: bandHeight }]}>
              {!resting && (
                <Svg width={width - 4} height={Math.ceil(bandHeight) + 1} style={StyleSheet.absoluteFill} pointerEvents="none">
                  <Defs>
                    <LinearGradient id="navy" x1="0%" y1="0%" x2="100%" y2="100%">
                      <Stop offset="0" stopColor="#1D3C5D" />
                      <Stop offset="0.5" stopColor="#101A32" />
                      <Stop offset="1" stopColor="#422043" />
                    </LinearGradient>
                  </Defs>
                  <Rect width={width - 4} height={Math.ceil(bandHeight) + 1} fill="url(#navy)" />
                </Svg>
              )}
              <Signal {...{ resting, animate, secsLeft, onSkip, small, working }} />
            </View>
            {mode === 'fireworks' && <Explosion animate={animate} onDone={onBurstDone} />}
          </View>
          <PanelBorder {...{ width, height, resting, animate, deadline, totalSecs, secsLeft }} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  slot: { flexGrow: 1, minHeight: 174, marginTop: 14, marginBottom: 8 },
  compactSlot: { minHeight: 142, marginTop: 6, marginBottom: 3 },
  space: { ...StyleSheet.absoluteFillObject, justifyContent: 'center' },
  panel: { height: '100%', maxHeight: 268, borderRadius: 22, padding: 2, overflow: 'hidden' },
  inside: { flex: 1, borderRadius: 20, overflow: 'hidden' },
  // Clip the wash to the video area even as the available height changes.
  movement: { flex: 1, overflow: 'hidden', backgroundColor: '#F5F5F5', paddingVertical: 4 },
  band: { backgroundColor: '#101A32', overflow: 'hidden' },
  signal: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  wordmark: { width: '100%', height: '100%', maxWidth: 390 },
  countdown: { fontSize: 54, fontWeight: '800', fontVariant: ['tabular-nums'], color: '#FFF', includeFontPadding: false },
  small: { fontSize: 37 },
  restLabel: { color: '#FFF', fontSize: 19, fontWeight: '700', marginRight: 10 },
  seconds: { fontSize: 14, color: '#CFDBEF', marginLeft: 8 },
  skip: {
    marginLeft: 20, minHeight: 44, paddingHorizontal: 16, justifyContent: 'center',
    borderRadius: 24, borderWidth: 1, borderColor: '#FFFFFF38', backgroundColor: '#FFFFFF17',
  },
  skipText: { fontSize: 14, fontWeight: '600', color: '#FFF' },
});
