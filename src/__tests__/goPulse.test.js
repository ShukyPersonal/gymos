import React from 'react';
import { act, create } from 'react-test-renderer';
import { AccessibilityInfo, Animated, TouchableOpacity } from 'react-native';
import { Rect, Text as SvgText } from 'react-native-svg';
import ParticleTimer from '../ParticleTimer';
import Explosion from '../Explosion';

jest.mock('expo-av', () => ({ Video: 'Video', ResizeMode: { CONTAIN: 'contain' } }));

let screen;
const onSkip = jest.fn();
const onBurstDone = jest.fn();
const render = (mode, active = true) => act(async () => {
  const panel = <ParticleTimer exerciseId="hack_squat" active={active} mode={mode}
    totalSecs={90} secsLeft={21} deadline={Date.now() + 21000} onSkip={onSkip} onBurstDone={onBurstDone} />;
  if (screen) screen.update(panel);
  else screen = create(panel);
});
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
});
afterEach(async () => {
  await act(async () => screen?.unmount());
  screen = null;
  jest.restoreAllMocks();
  jest.clearAllMocks();
  jest.useRealTimers();
});

test('the first set pulses, the countdown replaces it, and Skip keeps the same exercise loop', async () => {
  const loop = jest.spyOn(Animated, 'loop');
  const timing = jest.spyOn(Animated, 'timing');
  await render('go');
  const video = screen.root.findByType('Video');
  expect(screen.root.findByType(SvgText).props.children).toBe('LET’S FUCKING GO');
  expect(loop).toHaveBeenCalledTimes(1);
  // Learning the device motion preference must not fade out the initial label.
  expect(timing.mock.calls.some(([, config]) => config.duration === 200)).toBe(false);
  const stop = jest.spyOn(loop.mock.results[0].value, 'stop');
  await render('rest');
  expect(timing.mock.calls.some(([, config]) => config.duration === 200)).toBe(true);
  expect(stop).toHaveBeenCalled();
  expect(video.props.shouldPlay).toBe(false);
  expect(screen.root.findAllByType(SvgText)).toHaveLength(0);
  const edge = () => screen.root.findAllByType(Rect).find(r => r.props.stroke === 'url(#restEdge)').props.strokeDasharray;
  expect(edge()[0] / edge()[1]).toBeCloseTo(21 / 90);
  await act(async () => jest.advanceTimersByTime(1040));
  expect(edge()[0] / edge()[1]).toBeCloseTo(20 / 90);
  screen.root.findByType(TouchableOpacity).props.onPress();
  expect(onSkip).toHaveBeenCalledTimes(1);
  await render('go');
  expect(screen.root.findByType('Video')).toBe(video);
  expect(video.props.shouldPlay).toBe(true);
  expect(screen.root.findAllByType(Explosion)).toHaveLength(0);
  expect(loop).toHaveBeenCalledTimes(2);
});

test('natural timeout shows GO behind a short panel burst', async () => {
  await render('rest');
  const video = screen.root.findByType('Video');
  expect(video.props.shouldPlay).toBe(false);
  await render('fireworks');
  expect(video.props.shouldPlay).toBe(true);
  expect(screen.root.findByType(SvgText).props.children).toBe('LET’S FUCKING GO');
  expect(screen.root.findByType(Explosion).props.animate).toBe(true);
  await act(async () => jest.advanceTimersByTime(850));
  expect(onBurstDone).toHaveBeenCalledTimes(1);
});

test('reduced motion keeps the ready message and finishes the rest without waiting for animation', async () => {
  AccessibilityInfo.isReduceMotionEnabled.mockResolvedValue(true);
  const loop = jest.spyOn(Animated, 'loop');
  await render('go');
  await render('rest');
  await render('fireworks');
  expect(onBurstDone).toHaveBeenCalledTimes(1);
  expect(loop).not.toHaveBeenCalled();
  expect(screen.root.findByType(SvgText).props.children).toBe('LET’S FUCKING GO');
});
