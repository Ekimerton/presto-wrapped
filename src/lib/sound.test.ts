import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getSoundEnabled,
  getSoundTheme,
  initSoundBindings,
  playCountCue,
  playCue,
  playMechTypeCue,
  playRevealCue,
  playTtcDoorSound,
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
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }

  interface MockGain {
    gain: {
      value: number;
      setValueAtTime: ReturnType<typeof vi.fn>;
      cancelScheduledValues: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }

  const createdSources: MockSource[] = [];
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
    }));
    createBufferSource = vi.fn(() => {
      const source: MockSource = {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      createdSources.push(source);
      return source;
    });
    createGain = vi.fn(() => {
      const gain: MockGain = {
        gain: {
          value: 0.72,
          setValueAtTime: vi.fn(),
          cancelScheduledValues: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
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
    expect(cuelumeMocks.play).toHaveBeenCalledWith('ready', { emphasis: 'subtle' });

    vi.advanceTimersByTime(501);
    playRevealCue('strong');
    expect(cuelumeMocks.play).toHaveBeenCalledTimes(2);
  });

  it('safely manages defaults, setters, and TTC door helpers in Node without Web Audio', async () => {
    expect(getSoundEnabled()).toBe(true);
    expect(getSoundTheme()).toBe('default');

    preloadTtcDoorAudio();
    unlockTtcDoorAudio();
    playTtcDoorSound('open');
    playTtcDoorSound('close');
    stopTtcDoorSounds();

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

  it('fetches, decodes, plays, replaces, and mutes TTC door sounds with Web Audio', async () => {
    const env = installMockAudioEnv('running');

    playTtcDoorSound('open');
    await flushMicrotasks();

    expect(env.fetchMock).toHaveBeenCalledWith('/audio/ttc-doors-open.mp3');
    expect(env.contexts).toHaveLength(1);
    expect(env.contexts[0].decodeAudioData).toHaveBeenCalledTimes(1);
    expect(env.createdSources).toHaveLength(1);
    const openSource = env.createdSources[0];
    const openGain = env.createdGains[0];
    expect(openSource.connect).toHaveBeenCalledWith(openGain);
    expect(openGain.connect).toHaveBeenCalledWith(env.contexts[0].destination);
    expect(openSource.start).toHaveBeenCalledWith(0);

    playTtcDoorSound('close');
    await flushMicrotasks();

    expect(openGain.gain.linearRampToValueAtTime).toHaveBeenCalled();
    expect(openSource.stop).toHaveBeenCalled();
    expect(env.fetchMock).toHaveBeenCalledWith('/audio/ttc-doors-close.mp3');
    expect(env.createdSources).toHaveLength(2);
    const closeSource = env.createdSources[1];
    expect(closeSource.start).toHaveBeenCalledWith(0);

    await setSoundEnabledPref(false);
    expect(closeSource.stop).toHaveBeenCalled();

    const sourceCountBeforeMutedPlay = env.createdSources.length;
    playTtcDoorSound('open');
    await flushMicrotasks();
    expect(env.createdSources.length).toBe(sourceCountBeforeMutedPlay);
  });

  it('arms gesture unlock when AudioContext stays suspended and flushes pending door audio on unlock', async () => {
    const env = installMockAudioEnv('suspended', { resumeHanging: true });

    playTtcDoorSound('open');
    await flushMicrotasks();

    expect(env.createdSources).toHaveLength(0);
    expect(env.listeners.get('click')?.size).toBe(1);

    // Replace resume with successful resume for gesture unlock
    const ctx = env.contexts[0];
    ctx.resume = vi.fn(async () => {
      ctx.state = 'running';
    });

    unlockTtcDoorAudio();
    await flushMicrotasks();

    // Expect silent iOS primer source + real door-open source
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
});
