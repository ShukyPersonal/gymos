import React from 'react';
import { act, create } from 'react-test-renderer';
import { AccessibilityInfo, Image, Platform, Text } from 'react-native';
import { Asset } from 'expo-asset';
import { EXERCISE_ICONS } from '../exerciseIcons';
import program from '../../program.json';

jest.mock('expo-av', () => ({ Video: 'Video', ResizeMode: { CONTAIN: 'contain' } }));

// jest-expo gives every static asset the same number. Distinguish the
// real files by exercise so a swapped clip fails this check.
for (const { id } of program.blocks.flatMap(block => block.exercises)) {
  jest.doMock(`../../assets/motion/${id}.mp4`, () => id);
}
const ParticleTimer = require('../ParticleTimer').default;
let app;
let changeMotion;
const renderArt = (id, active = true, mode = 'go', working = false) => act(async () => {
  const element = <ParticleTimer exerciseId={id} active={active} mode={mode} working={working} />;
  if (app) app.update(element);
  else app = create(element);
});
const video = () => app.root.findByType('Video');
const expectDrawing = id => {
  expect(app.root.findByType(Image).props.source).toEqual(EXERCISE_ICONS[id]);
};

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation((event, fn) => {
    if (event === 'reduceMotionChanged') changeMotion = fn;
    return { remove: jest.fn() };
  });
});
afterEach(async () => {
  await act(async () => app?.unmount());
  app = null;
  jest.restoreAllMocks();
});

test('each exercise gets a distinct silent loop and keeps its drawing until ready', async () => {
  for (const exercise of program.blocks.flatMap(block => block.exercises)) {
    await renderArt(exercise.id);
    expectDrawing(exercise.id);
    const props = video().props;
    expect(props).toMatchObject({ isMuted: true, isLooping: true, shouldPlay: true });
    expect(props.source).toBe(exercise.id);
    await act(async () => props.onReadyForDisplay());
    expect(app.root.findAllByType(Image)).toHaveLength(0);
  }
});

test('backgrounding pauses playback and a playback error falls back until switching exercises', async () => {
  await renderArt('assisted_pullups');
  await act(async () => video().props.onReadyForDisplay());
  await renderArt('assisted_pullups', false);
  expect(video().props.shouldPlay).toBe(false);
  await act(async () => video().props.onError());
  expectDrawing('assisted_pullups');
  expect(app.root.findAllByType('Video')).toHaveLength(0);
  await renderArt('incline_bench_press');
  expect(video().props.source).toBe('incline_bench_press');
});

test('honors reduced motion at startup and while exercising', async () => {
  AccessibilityInfo.isReduceMotionEnabled.mockResolvedValue(true);
  await renderArt('hammer_curls');
  expectDrawing('hammer_curls');
  expect(app.root.findAllByType('Video')).toHaveLength(0);
  await act(async () => changeMotion(false));
  await act(async () => video().props.onReadyForDisplay());
  await act(async () => changeMotion(true));
  expectDrawing('hammer_curls');
  expect(app.root.findAllByType('Video')).toHaveLength(0);
});

test('switching exercises and returning to the app keep the rest preview paused', async () => {
  await renderArt('assisted_pullups');
  await renderArt('incline_bench_press', true, 'rest');
  const preview = video();
  expect(preview.props).toMatchObject({ source: 'incline_bench_press', shouldPlay: false });
  await act(async () => preview.props.onReadyForDisplay());
  expectDrawing('incline_bench_press');
  await renderArt('incline_bench_press', false, 'rest');
  await renderArt('incline_bench_press', true, 'rest');
  expect(preview.props.shouldPlay).toBe(false);
  await renderArt('assisted_pullups', true, 'rest');
  expect(video().props).toMatchObject({ source: 'assisted_pullups', shouldPlay: false });
  await renderArt('assisted_pullups', false, 'go');
  expect(video().props.shouldPlay).toBe(false);
  await renderArt('assisted_pullups');
  expect(video().props.shouldPlay).toBe(true);
});

test('a countdown for an active timed exercise allows playback', async () => {
  await renderArt('dragon_flag', true, 'rest', true);
  expect(video().props.shouldPlay).toBe(true);
  expect(app.root.findAllByType(Text).some(n => n.props.children === 'Rest')).toBe(false);
  await renderArt('dragon_flag', true, 'rest');
  expect(app.root.findAllByType(Text).some(n => n.props.children === 'Rest')).toBe(true);
});

test('copies Android APK resources to a playable file and reuses downloaded OTA files', async () => {
  const {playableClip} = require('../ExerciseArt');
  const os = Platform.OS;
  try {
    Platform.OS = 'android';
    const localUri = 'file:///cache/demo.mp4';
    const downloadAsync = jest.fn(async () => ({ localUri }));
    jest.spyOn(Asset, 'fromModule')
      .mockReturnValueOnce({uri:'file:///android_res/raw/demo.mp4', downloadAsync})
      .mockReturnValueOnce({localUri, downloadAsync});
    await expect(playableClip(1)).resolves.toEqual({uri:localUri});
    await expect(playableClip(2)).resolves.toEqual({uri:localUri});
    expect(downloadAsync).toHaveBeenCalledTimes(1);
  } finally {
    Platform.OS = os;
  }
});
