import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

const colors = ['#2DCBFF', '#FFA334', '#AA64FF', '#FF638A'];
const pieces = Array.from({ length: 28 }, (_, i) => {
  const angle = Math.PI * i / 27;
  const distance = 120 + (i * 37) % 115;
  return { x: Math.cos(angle) * distance, y: -Math.sin(angle) * distance, color: colors[i % colors.length] };
});

// A short burst inside the panel. Keep the new set and all controls visible.
export default function Explosion({ animate, onDone }) {
  const progress = useRef(new Animated.Value(0)).current;
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (!animate) {
      done.current();
      return;
    }
    const burst = Animated.timing(progress, {
      toValue: 1, duration: 720, easing: Easing.out(Easing.quad),
      useNativeDriver: true, isInteraction: false,
    });
    burst.start(({ finished }) => { if (finished) done.current(); });
    return () => burst.stop();
  }, [animate, progress]);

  if (!animate) return null;
  const spread = end => progress.interpolate({ inputRange: [0, 1], outputRange: [0, end] });
  const rotation = progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '325deg'] });
  const opacity = progress.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 0] });
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {pieces.map(({ x, y, color }, index) => (
        <Animated.View key={index} style={{
          position: 'absolute', left: '50%', top: '72%', width: 5, height: 9, borderRadius: 2,
          backgroundColor: color, opacity,
          transform: [{ translateX: spread(x) }, { translateY: spread(y) }, { rotate: rotation }],
        }} />
      ))}
    </View>
  );
}
