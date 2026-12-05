import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getSoundEnabled,
  getSoundTheme,
  initSoundBindings,
  playCountCue,
  playCue,
  playRevealCue,
  resetSoundCooldownsForTest,
  setSoundEnabledPref,
  setSoundThemePref,
} from './sound.ts';

const cuelumeMocks = vi.hoisted(() => ({
  bind: vi.fn(() => vi.fn()),
  play: vi.fn(),
  setEnabled: vi.fn(),
  setTheme: vi.fn(),
  setVolume: vi.fn(),
  unlock: vi.fn(async () => false),
}));

vi.mock('cuelume', () => ({
  themes: ['default', 'mech', 'bubble', 'press'] as const,
  bind: cuelumeMocks.bind,
  play: cuelumeMocks.play,
  setEnabled: cuelumeMocks.setEnabled,
  setTheme: cuelumeMocks.setTheme,
  setVolume: cuelumeMocks.setVolume,
  unlock: cuelumeMocks.unlock,
}));

describe('sound manager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    resetSoundCooldownsForTest();
  });

  it('throttles rapid playCountCue calls within 450ms cooldown and replays after cooldown', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));

    playCountCue(850, 'forward');
    playCountCue(900, 'forward');
    playCountCue(600, 'back');

    expect(cuelumeMocks.play).toHaveBeenCalledTimes(1);
    expect(cuelumeMocks.play).toHaveBeenCalledWith('count', {
      duration: 850,
      direction: 'forward',
    });

    vi.advanceTimersByTime(449);
    playCountCue(500, 'back');
    expect(cuelumeMocks.play).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(2);
    playCountCue(200, 'back');
    expect(cuelumeMocks.play).toHaveBeenCalledTimes(2);
    expect(cuelumeMocks.play).toHaveBeenLastCalledWith('count', {
      duration: 350,
      direction: 'back',
    });

    vi.advanceTimersByTime(500);
    playCountCue(3000, 'forward');
    expect(cuelumeMocks.play).toHaveBeenCalledTimes(3);
    expect(cuelumeMocks.play).toHaveBeenLastCalledWith('count', {
      duration: 2000,
      direction: 'forward',
    });
  });

  it('throttles playRevealCue calls safely', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));

    playRevealCue('subtle');
    playRevealCue('strong');
    expect(cuelumeMocks.play).toHaveBeenCalledTimes(1);
    expect(cuelumeMocks.play).toHaveBeenCalledWith('ready', { emphasis: 'subtle' });

    vi.advanceTimersByTime(501);
    playRevealCue('strong');
    expect(cuelumeMocks.play).toHaveBeenCalledTimes(2);
  });

  it('safely manages defaults and setters in Node test environments without Web Audio', async () => {
    expect(getSoundEnabled()).toBe(true);
    expect(getSoundTheme()).toBe('default');

    const cleanup = initSoundBindings();
    expect(typeof cleanup).toBe('function');
    cleanup();

    const ready = await setSoundEnabledPref(true);
    expect(ready).toBe(false);
    expect(cuelumeMocks.setEnabled).toHaveBeenCalledWith(true);
    expect(cuelumeMocks.unlock).toHaveBeenCalledTimes(1);
    expect(cuelumeMocks.play).toHaveBeenCalledWith('toggle', {
      direction: 'forward',
      emphasis: 'subtle',
    });

    setSoundThemePref('mech');
    expect(cuelumeMocks.setTheme).toHaveBeenCalledWith('mech');

    await setSoundEnabledPref(false);
    expect(cuelumeMocks.setEnabled).toHaveBeenCalledWith(false);

    playCue('tap');
    expect(cuelumeMocks.play).toHaveBeenCalled();
  });
});
