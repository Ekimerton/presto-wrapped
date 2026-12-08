import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getCountTapMinGapMs,
  getCountTapPitchMultiplier,
  getSoundEnabled,
  getSoundTheme,
  initSoundBindings,
  playCountCue,
  playCountTapCue,
  playCue,
  playMechTypeCue,
  playRevealCue,
  playTtcDoorCloseSound,
  preloadTtcDoorAudio,
  resetSoundCooldownsForTest,
  setSoundEnabledPref,
  setSoundThemePref,
  stopTtcDoorSounds,
  unlockTtcDoorAudio,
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

function installMockAudioEnv(
  initialState: AudioContextState = 'running',
  options: { resumeHanging?: boolean } = {},
) {
  const storage = new Map<string, string>();
  const listeners = new Map<string, Set<EventListener>>();

  interface MockSource {
    buffer: unknown;
    loop?: boolean;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }

  interface MockOscillator {
    type: OscillatorType;
    frequency: {
      value: number;
      setValueAtTime: ReturnType<typeof vi.fn>;
      exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }

  interface MockBiquadFilter {
    type: BiquadFilterType;
    frequency: {
      value: number;
      setValueAtTime: ReturnType<typeof vi.fn>;
      exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    Q: { value: number };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }

  interface MockGain {
    gain: {
      value: number;
      setValueAtTime: ReturnType<typeof vi.fn>;
      cancelScheduledValues: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
      setTargetAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }

  const createdSources: MockSource[] = [];
  const createdOscillators: MockOscillator[] = [];
  const createdFilters: MockBiquadFilter[] = [];
  const createdGains: MockGain[] = [];

  class MockAudioContext {
    state: AudioContextState = initialState;
    currentTime = 1.5;
    sampleRate = 44100;
    destination = {};
    decodeAudioData = vi.fn(async (buf: ArrayBuffer) => ({
      duration: 1.9,
      byteLength: buf.byteLength,
    }));
    createBuffer = vi.fn((channels: number, length: number, sampleRate: number) => ({
      numberOfChannels: channels,
      length,
      sampleRate,
      getChannelData: vi.fn(() => new Float32Array(length)),
    }));
    createBufferSource = vi.fn(() => {
      const source: MockSource = {
        buffer: null,
        loop: false,
        connect: vi.fn((dest) => dest),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      createdSources.push(source);
      return source;
    });
    createOscillator = vi.fn(() => {
      const osc: MockOscillator = {
        type: 'sine',
        frequency: {
          value: 440,
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn((dest) => dest),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      createdOscillators.push(osc);
      return osc;
    });
    createBiquadFilter = vi.fn(() => {
      const filter: MockBiquadFilter = {
        type: 'bandpass',
        frequency: {
          value: 1000,
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        Q: { value: 1 },
        connect: vi.fn((dest) => dest),
        disconnect: vi.fn(),
      };
      createdFilters.push(filter);
      return filter;
    });
    createGain = vi.fn(() => {
      const gain: MockGain = {
        gain: {
          value: 0.075,
          setValueAtTime: vi.fn(),
          cancelScheduledValues: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          setTargetAtTime: vi.fn(),
        },
        connect: vi.fn((dest) => dest),
        disconnect: vi.fn(),
      };
      createdGains.push(gain);
      return gain;
    });
    resume = options.resumeHanging
      ? vi.fn(() => new Promise<void>(() => {}))
      : vi.fn(async () => {
          this.state = 'running';
        });
    close = vi.fn(async () => {
      this.state = 'closed';
    });
  }

  const contexts: MockAudioContext[] = [];
  const AudioContextSpy = vi.fn(function (this: unknown) {
    const ctx = new MockAudioContext();
    contexts.push(ctx);
    return ctx;
  });

  const fetchMock = vi.fn(async () => ({
    ok: true,
    arrayBuffer: async () => new ArrayBuffer(16),
  }));

  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('window', {
    AudioContext: AudioContextSpy,
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
    },
    addEventListener: vi.fn((type: string, cb: EventListener) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(cb);
    }),
    removeEventListener: vi.fn((type: string, cb: EventListener) => {
      listeners.get(type)?.delete(cb);
    }),
  });

  return {
    storage,
    listeners,
    contexts,
    createdSources,
    createdOscillators,
    createdFilters,
    createdGains,
    fetchMock,
  };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
}

describe('sound manager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    resetSoundCooldownsForTest();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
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
    expect(cuelumeMocks.play).toHaveBeenCalledWith('ready', {
      emphasis: 'subtle',
      volume: 0.75,
    });

    vi.advanceTimersByTime(501);
    playRevealCue('strong');
    expect(cuelumeMocks.play).toHaveBeenCalledTimes(2);
    expect(cuelumeMocks.play).toHaveBeenLastCalledWith('ready', {
      emphasis: 'strong',
      volume: 0.75,
    });
  });

  it('safely manages defaults, setters, and TTC door helpers in Node without Web Audio', async () => {
    expect(getSoundEnabled()).toBe(true);
    expect(getSoundTheme()).toBe('default');

    preloadTtcDoorAudio();
    unlockTtcDoorAudio();
    playTtcDoorCloseSound();
    stopTtcDoorSounds();

    const cleanup = initSoundBindings();
    expect(typeof cleanup).toBe('function');
    expect(cuelumeMocks.setVolume).toHaveBeenCalledWith(1);
    cleanup();

    const ready = await setSoundEnabledPref(true);
    expect(ready).toBe(false);
    expect(cuelumeMocks.setEnabled).toHaveBeenCalledWith(true);
    expect(cuelumeMocks.unlock).toHaveBeenCalledTimes(1);
    expect(cuelumeMocks.play).toHaveBeenCalledWith('toggle', {
      direction: 'forward',
    });

    setSoundThemePref('mech');
    expect(cuelumeMocks.setTheme).toHaveBeenCalledWith('mech');
    expect(cuelumeMocks.play).toHaveBeenCalledWith('select');

    await setSoundEnabledPref(false);
    expect(cuelumeMocks.setEnabled).toHaveBeenCalledWith(false);

    playCue('tap');
    expect(cuelumeMocks.play).toHaveBeenCalled();
  });

  it('fetches, decodes, plays, replaces, and mutes TTC door-close sound with Web Audio', async () => {
    const env = installMockAudioEnv('running');

    playTtcDoorCloseSound();
    await flushMicrotasks();

    expect(env.fetchMock).toHaveBeenCalledTimes(1);
    expect(env.fetchMock).toHaveBeenCalledWith('/TTC.mp3');
    expect(env.contexts).toHaveLength(1);
    expect(env.contexts[0].decodeAudioData).toHaveBeenCalledTimes(1);
    expect(env.createdSources).toHaveLength(1);
    const firstSource = env.createdSources[0];
    const firstGain = env.createdGains[0];
    expect(firstGain.gain.setValueAtTime).toHaveBeenCalledWith(
      0.075,
      env.contexts[0].currentTime,
    );
    expect(firstSource.connect).toHaveBeenCalledWith(firstGain);
    expect(firstGain.connect).toHaveBeenCalledWith(env.contexts[0].destination);
    expect(firstSource.start).toHaveBeenCalledWith(0);

    playTtcDoorCloseSound();
    await flushMicrotasks();

    expect(firstGain.gain.linearRampToValueAtTime).toHaveBeenCalled();
    expect(firstSource.stop).toHaveBeenCalled();
    expect(env.fetchMock).toHaveBeenCalledTimes(1);
    expect(env.contexts[0].decodeAudioData).toHaveBeenCalledTimes(1);
    expect(env.createdSources).toHaveLength(2);
    const secondSource = env.createdSources[1];
    expect(secondSource.start).toHaveBeenCalledWith(0);

    await setSoundEnabledPref(false);
    expect(secondSource.stop).toHaveBeenCalled();

    const sourceCountBeforeMutedPlay = env.createdSources.length;
    playTtcDoorCloseSound();
    await flushMicrotasks();
    expect(env.createdSources.length).toBe(sourceCountBeforeMutedPlay);
  });

  it('arms gesture unlock when AudioContext stays suspended and flushes pending door audio on unlock', async () => {
    const env = installMockAudioEnv('suspended', { resumeHanging: true });

    playTtcDoorCloseSound();
    await flushMicrotasks();

    expect(env.fetchMock).toHaveBeenCalledWith('/TTC.mp3');
    expect(env.createdSources).toHaveLength(0);
    expect(env.listeners.get('click')?.size).toBe(1);

    // Replace resume with successful resume for gesture unlock
    const ctx = env.contexts[0];
    ctx.resume = vi.fn(async () => {
      ctx.state = 'running';
    });

    unlockTtcDoorAudio();
    await flushMicrotasks();

    // Expect silent iOS primer source + real door-close source
    expect(env.createdSources.length).toBeGreaterThanOrEqual(2);
    const lastSource = env.createdSources[env.createdSources.length - 1];
    expect(lastSource.start).toHaveBeenCalledWith(0);
    expect(env.listeners.get('click')?.size ?? 0).toBe(0);
  });

  it('plays Cuelume mech type cue without mutating the global theme and respects muted state', async () => {
    installMockAudioEnv('running');

    playMechTypeCue();
    expect(cuelumeMocks.play).toHaveBeenCalledWith('type', {
      theme: 'mech',
      emphasis: 'normal',
    });

    playMechTypeCue('subtle');
    expect(cuelumeMocks.play).toHaveBeenLastCalledWith('type', {
      theme: 'mech',
      emphasis: 'subtle',
    });
    expect(cuelumeMocks.setTheme).not.toHaveBeenCalled();

    const callsBeforeMute = cuelumeMocks.play.mock.calls.length;
    await setSoundEnabledPref(false);
    playMechTypeCue();
    expect(cuelumeMocks.play).toHaveBeenCalledTimes(callsBeforeMute);
  });

  it('computes rising count-tap pitch multipliers and spacing monotonically', () => {
    const start = getCountTapPitchMultiplier(0, 'forward');
    const mid = getCountTapPitchMultiplier(0.5, 'forward');
    const end = getCountTapPitchMultiplier(1, 'forward');
    expect(start).toBeLessThan(mid);
    expect(mid).toBeLessThan(end);
    expect(end / start).toBeCloseTo(2, 6);

    expect(getCountTapPitchMultiplier(-1, 'forward')).toBeCloseTo(start, 6);
    expect(getCountTapPitchMultiplier(2, 'forward')).toBeCloseTo(end, 6);
    expect(getCountTapPitchMultiplier(0, 'back')).toBeCloseTo(end, 6);
    expect(getCountTapPitchMultiplier(1, 'back')).toBeCloseTo(start, 6);

    expect(getCountTapMinGapMs(0)).toBe(55);
    expect(getCountTapMinGapMs(0.5)).toBeGreaterThan(55);
    expect(getCountTapMinGapMs(0.5)).toBeLessThan(170);
    expect(getCountTapMinGapMs(1)).toBe(170);
  });

  it('synthesizes rising-pitch count tap cues across themes and emits zero oscillators when muted', async () => {
    const env = installMockAudioEnv('running');

    playCountTapCue(0, 'forward');
    const firstBatchStart = env.createdOscillators.slice();
    expect(firstBatchStart.length).toBeGreaterThan(0);
    const startFreq0 = firstBatchStart[0].frequency.setValueAtTime.mock.calls[0][0];

    const countBeforeEnd = env.createdOscillators.length;
    playCountTapCue(1, 'forward', { final: true });
    const endOsc = env.createdOscillators[countBeforeEnd];
    const endFreq0 = endOsc.frequency.setValueAtTime.mock.calls[0][0];
    expect(endFreq0 / startFreq0).toBeCloseTo(2, 4);

    for (const theme of ['mech', 'bubble', 'press', 'default'] as const) {
      setSoundThemePref(theme);
      const oscBefore = env.createdOscillators.length;
      playCountTapCue(0.4, 'forward');
      expect(env.createdOscillators.length).toBeGreaterThan(oscBefore);
    }

    await setSoundEnabledPref(false);
    const oscBeforeMute = env.createdOscillators.length;
    playCountTapCue(0.8, 'forward');
    expect(env.createdOscillators.length).toBe(oscBeforeMute);
  });
});
