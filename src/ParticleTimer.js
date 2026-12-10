import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Dimensions, PixelRatio } from 'react-native';
import Svg, { Polyline, Circle, Defs, LinearGradient, Stop, Text as SvgText } from 'react-native-svg';
import { GO_LINES } from './restPresentation';
// Note: switched from per-particle Line+Circle (~800 SVG nodes at full tail)
// to batched Polylines (~14 SVG nodes) for performance.

const SCREEN_W = Dimensions.get('window').width;
const INSET = 14;

const SPEED_BASE = 3;        // px/frame at progress=0
const SPEED_BOOST = 4.5;     // multiplier at progress=1 → ~16 px/frame
const SPAWN_INTERVAL = 5;    // px between particle spawns (constant regardless of speed)
const MIN_TAIL_PX = 70;      // tail length in px at progress=0
const HARD_CAP = 260;

function buildGeometry(width, height) {
  const w = Math.max(width, INSET * 2 + 20);
  const h = Math.max(height, INSET * 2 + 20);
  const PATH_W = w - 2 * INSET;
  const PATH_H = h - 2 * INSET;
  return { PATH_W, PATH_H, PERIMETER: 2 * (PATH_W + PATH_H), width: w, height: h };
}

function makePerimeterPoint(geo) {
  return function perimeterPoint(dist) {
    const d = ((dist % geo.PERIMETER) + geo.PERIMETER) % geo.PERIMETER;
    if (d < geo.PATH_W) return { x: INSET + d, y: INSET, dx: 1, dy: 0 };
    if (d < geo.PATH_W + geo.PATH_H) return { x: INSET + geo.PATH_W, y: INSET + (d - geo.PATH_W), dx: 0, dy: 1 };
    if (d < 2 * geo.PATH_W + geo.PATH_H) {
      return { x: INSET + geo.PATH_W - (d - geo.PATH_W - geo.PATH_H), y: INSET + geo.PATH_H, dx: -1, dy: 0 };
    }
    return { x: INSET, y: INSET + geo.PATH_H - (d - 2 * geo.PATH_W - geo.PATH_H), dx: 0, dy: -1 };
  };
}

function GoWordmark({ width, height, fontScale }) {
  const size = Math.round(28 * fontScale);
  const lineHeight = Math.round(size * 1.12);
  const block = lineHeight * GO_LINES.length;
  const firstBaseline = (height - block) / 2 + size * 0.8;
  const common = {
    fontSize: size,
    fontWeight: '900',
    fontStyle: 'italic',
    fontFamily: 'sans-serif',
    textAnchor: 'middle',
  };
  return (
    <Svg width={width} height={height} pointerEvents="none">
      <Defs>
        <LinearGradient id="goGrad" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#3DDCFF" />
          <Stop offset="0.45" stopColor="#B45CFF" />
          <Stop offset="0.75" stopColor="#FF5CA8" />
          <Stop offset="1" stopColor="#FFD23D" />
        </LinearGradient>
      </Defs>
      {GO_LINES.map((line, i) => (
        <SvgText
          key={`glow-${line}`}
          {...common}
          x={width / 2}
          y={firstBaseline + i * lineHeight}
          fill="#B45CFF"
          opacity={0.55}
          stroke="#C77DFF"
          strokeWidth={7}
        >
          {line}
        </SvgText>
      ))}
      {GO_LINES.map((line, i) => (
        <SvgText
          key={line}
          {...common}
          x={width / 2}
          y={firstBaseline + i * lineHeight}
          fill="url(#goGrad)"
        >
          {line}
        </SvgText>
      ))}
    </Svg>
  );
}

export default function ParticleTimer({ totalSecs, secsLeft, onSkip, height = 180, mode = 'timer' }) {
  const fontScale = Math.max(1, PixelRatio.getFontScale?.() || 1);
  // Native Text grows with the system font scale. Grow the box with it so the
  // countdown and the go line stay inside the rounded rect.
  const boxHeight = Math.round(height * fontScale);
  const compact = height <= 140;
  const [width, setWidth] = useState(Math.max(120, SCREEN_W - 32));
  const [frame, setFrame] = useState({ particles: [], tick: 0, headX: INSET, headY: INSET });
  const progressRef = useRef(0);
  const lastRenderRef = useRef(0);

  useEffect(() => {
    if (totalSecs > 0) {
      progressRef.current = Math.max(0, Math.min(1, (totalSecs - secsLeft) / totalSecs));
    } else {
      progressRef.current = 0;
    }
  }, [totalSecs, secsLeft]);

  useEffect(() => {
    const geo = buildGeometry(width, boxHeight);
    const perimeterPoint = makePerimeterPoint(geo);
    const maxTail = geo.PERIMETER + 40;
    const s = { particles: [], tick: 0, nextId: 0, dist: 0, lastSpawnDist: 0 };
    let raf = null;

    const loop = (timestamp) => {
      const progress = progressRef.current;
      const speedNow = SPEED_BASE * (1 + progress * SPEED_BOOST);
      s.dist += speedNow;

      while (s.dist - s.lastSpawnDist >= SPAWN_INTERVAL) {
        s.lastSpawnDist += SPAWN_INTERVAL;
        const point = perimeterPoint(s.lastSpawnDist);
        s.particles.push({
          id: s.nextId++,
          x: point.x,
          y: point.y,
          vx: point.dx * 0.3 + (Math.random() - 0.5) * 0.4,
          vy: point.dy * 0.3 + (Math.random() - 0.5) * 0.4,
          radius: 5,
          spawnDist: s.lastSpawnDist,
          life: 1,
        });
      }

      const tailDist = MIN_TAIL_PX + progress * (maxTail - MIN_TAIL_PX);
      for (let i = s.particles.length - 1; i >= 0; i--) {
        const p = s.particles[i];
        p.x += p.vx;
        p.y += p.vy;
        const dBehind = s.dist - p.spawnDist;
        if (dBehind >= tailDist) {
          s.particles.splice(i, 1);
        } else {
          const t = dBehind / tailDist;
          p.life = Math.max(0.4, 1 - t * 0.7);
        }
      }
      while (s.particles.length > HARD_CAP) s.particles.shift();
      s.tick++;

      if (timestamp - lastRenderRef.current >= 33) {
        lastRenderRef.current = timestamp;
        const headPoint = perimeterPoint(s.dist);
        setFrame({ particles: [...s.particles], tick: s.tick, headX: headPoint.x, headY: headPoint.y });
      }
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [width, boxHeight]);

  const head = compact
    ? [{ r: 12, fill: 'rgba(255,255,255,0.18)' }, { r: 7, fill: 'rgba(255,255,255,0.45)' }, { r: 4, fill: '#fff' }]
    : [{ r: 16, fill: 'rgba(255,255,255,0.18)' }, { r: 9, fill: 'rgba(255,255,255,0.45)' }, { r: 5, fill: '#fff' }];

  return (
    <View
      accessibilityLabel={mode === 'go' ? "Let's fucking go" : undefined}
      onLayout={(e) => {
        const next = Math.round(e.nativeEvent.layout.width);
        if (next > 0 && next !== width) setWidth(next);
      }}
      style={[
        styles.container,
        { height: boxHeight, marginBottom: compact ? 0 : 12 },
      ]}
    >
      <Svg width={width} height={boxHeight} style={StyleSheet.absoluteFill} pointerEvents="none">
        {(() => {
          const SEG_SIZE = 25;
          const segs = [];
          for (let i = 0; i < frame.particles.length; i += SEG_SIZE) {
            const seg = frame.particles.slice(i, i + SEG_SIZE + 1);
            if (seg.length < 2) continue;
            const lastP = seg[seg.length - 1];
            const avgLife = seg.reduce((sum, p) => sum + p.life, 0) / seg.length;
            const hue = Math.round((frame.tick + lastP.life * 120) % 360);
            const points = seg.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
            segs.push({ key: i, points, hue, alpha: avgLife });
          }
          return segs.map(s => (
            <React.Fragment key={s.key}>
              <Polyline
                points={s.points}
                stroke={`hsla(${s.hue},100%,60%,${(s.alpha * 0.32).toFixed(2)})`}
                strokeWidth={7}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <Polyline
                points={s.points}
                stroke={`hsla(${s.hue},100%,82%,${s.alpha.toFixed(2)})`}
                strokeWidth={2}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </React.Fragment>
          ));
        })()}
        {head.map(circle => (
          <Circle key={circle.r} cx={frame.headX} cy={frame.headY} r={circle.r} fill={circle.fill} />
        ))}
      </Svg>

      {mode === 'go' ? (
        <View style={styles.overlay} pointerEvents="none">
          <GoWordmark width={width} height={boxHeight} fontScale={fontScale} />
        </View>
      ) : (
        <View style={styles.overlay} pointerEvents="box-none">
          <Text style={[styles.countdown, compact && styles.countdownCompact]}>{secsLeft}</Text>
          <Text style={[styles.countdownLabel, compact && styles.countdownLabelCompact]}>seconds</Text>
          <TouchableOpacity onPress={onSkip} style={[styles.skipBtn, compact && styles.skipBtnCompact]}>
            <Text style={[styles.skipText, compact && styles.skipTextCompact]}>Skip →</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignSelf: 'stretch',
    backgroundColor: '#111',
    borderRadius: 16,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  countdown: { fontSize: 56, fontWeight: '800', color: '#fff', lineHeight: 60 },
  countdownCompact: { fontSize: 42, lineHeight: 44 },
  countdownLabel: { fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 12, letterSpacing: 1 },
  countdownLabelCompact: { fontSize: 11, marginBottom: 4 },
  skipBtn: {
    paddingHorizontal: 18, paddingVertical: 7, borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  skipBtnCompact: { paddingHorizontal: 16, paddingVertical: 5 },
  skipText: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600' },
  skipTextCompact: { fontSize: 13 },
});
