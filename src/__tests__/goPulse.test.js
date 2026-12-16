import React from 'react';
import { act, create } from 'react-test-renderer';
import { Animated } from 'react-native';
import { Circle, Polyline, Text as SvgText } from 'react-native-svg';
import ParticleTimer from '../ParticleTimer';

test('the countdown trail gives way to one pulsing three-line message', () => {
  jest.useFakeTimers();
  const loop = jest.spyOn(Animated, 'loop');
  let screen;
  try {
    act(() => { screen = create(<ParticleTimer height={128} totalSecs={30} secsLeft={5} />); });
    act(() => { jest.advanceTimersByTime(200); });
    expect(screen.root.findAllByType(Circle).length).toBeGreaterThan(0);
    expect(screen.root.findAllByType(Polyline).length).toBeGreaterThan(0);
    expect(loop).not.toHaveBeenCalled();

    act(() => { screen.update(<ParticleTimer height={128} mode="go" />); });
    expect(screen.root.findAllByType(Circle)).toHaveLength(0);
    expect(screen.root.findAllByType(Polyline)).toHaveLength(0);
    const lines = screen.root.findAllByType(SvgText).filter(t => t.props.fill === 'url(#goGrad)');
    expect(lines.map(t => t.props.children)).toEqual(['LET’S', 'FUCKING', 'GO']);
    expect(loop).toHaveBeenCalledTimes(1);
    const stop = jest.spyOn(loop.mock.results[0].value, 'stop');
    act(() => { screen.update(<ParticleTimer height={128} totalSecs={30} secsLeft={30} />); });
    expect(stop).toHaveBeenCalled();
    expect(screen.root.findAllByType(Circle).length).toBeGreaterThan(0);
  } finally {
    act(() => screen?.unmount());
    jest.restoreAllMocks();
    jest.useRealTimers();
  }
});
