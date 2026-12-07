import {
  bind,
  play,
  setEnabled,
  setTheme,
  setVolume,
  themes,
  unlock,
  type Emphasis,
  type PlayOptions,
  type SoundName,
  type ThemeName,
} from 'cuelume';

const ENABLED_STORAGE_KEY = 'presto_wrapped.sound.enabled';
const THEME_STORAGE_KEY = 'presto_wrapped.sound.theme';
const DEFAULT_VOLUME = 0.75;
const COUNT_CUE_COOLDOWN_MS = 450;
const REVEAL_CUE_COOLDOWN_MS = 500;

// CC0 1.0 Public Domain field recordings from Freesound (TRP/616526 & TRP/717593)
export type TtcDoorSoundKind = 'open' | 'close';

const TTC_DOOR_AUDIO_URLS: Record<TtcDoorSoundKind, string> = {
  open: '/audio/ttc-doors-open.mp3',
  close: '/audio/ttc-doors-close.mp3',
};

const TTC_DOOR_GAIN = 0.72;
const TTC_DOOR_STOP_FADE_SEC = 0.04;
const TTC_DOOR_STALE_MS = 1500;
const COUNT_TAP_START_SEMITONES = -4;
const COUNT_TAP_SPAN_SEMITONES = 12;
const DOOR_GESTURE_EVENTS = ['touchend', 'pointerdown', 'click', 'keydown'] as const;

export const SOUND_THEMES: ReadonlyArray<{ id: ThemeName; label: string }> = [
  { id: 'default', label: 'Glass' },
  { id: 'mech', label: 'Mech' },
  { id: 'bubble', label: 'Bubble' },
  { id: 'press', label: 'Press' },
];

let lastCountCueAt = -Infinity;
let lastRevealCueAt = -Infinity;

interface DoorVoice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  context: AudioContext;
}

let doorContext: AudioContext | null = null;
let rawDoorBuffers: Partial<Record<TtcDoorSoundKind, Promise<ArrayBuffer | null>>> = {};
let decodedDoorBuffers = new WeakMap<
  AudioContext,
  Partial<Record<TtcDoorSoundKind, AudioBuffer>>
>();
let tapNoiseBuffers = new WeakMap<AudioContext, AudioBuffer>();
let activeDoorVoice: DoorVoice | null = null;
let doorPlayGeneration = 0;
let pendingDoorPlay: {
  kind: TtcDoorSoundKind;
  generation: number;
  requestedAt: number;
} | null = null;
let doorGestureArmed = false;

function readStorage(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function isValidTheme(value: unknown): value is ThemeName {
  return (
    typeof value === 'string' &&
    (themes as readonly string[]).includes(value)
  );
}

function getDoorAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (doorContext && doorContext.state === 'closed') {
    doorContext = null;
  }
  if (doorContext) return doorContext;

  const AudioContextCtor =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioContextCtor) return null;

  try {
    doorContext = new AudioContextCtor();
    return doorContext;
  } catch {
    return null;
  }
}

function fetchDoorArrayBuffer(
  kind: TtcDoorSoundKind,
): Promise<ArrayBuffer | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return Promise.resolve(null);
  }

  const existing = rawDoorBuffers[kind];
  if (existing) return existing;

  const pending = fetch(TTC_DOOR_AUDIO_URLS[kind])
    .then((res) => {
      if (!res.ok) {
        delete rawDoorBuffers[kind];
        return null;
      }
      return res.arrayBuffer();
    })
    .catch(() => {
      delete rawDoorBuffers[kind];
      return null;
    });

  rawDoorBuffers[kind] = pending;
  return pending;
}

async function getDecodedDoorBuffer(
  ctx: AudioContext,
  kind: TtcDoorSoundKind,
): Promise<AudioBuffer | null> {
  let ctxCache = decodedDoorBuffers.get(ctx);
  if (ctxCache?.[kind]) {
    return ctxCache[kind] ?? null;
  }

  const raw = await fetchDoorArrayBuffer(kind);
  if (!raw) return null;

  try {
    const cloned = typeof raw.slice === 'function' ? raw.slice(0) : raw;
    const decoded = await ctx.decodeAudioData(cloned);
    ctxCache = decodedDoorBuffers.get(ctx);
    if (!ctxCache) {
      ctxCache = {};
      decodedDoorBuffers.set(ctx, ctxCache);
    }
    ctxCache[kind] = decoded;
    return decoded;
  } catch {
    return null;
  }
}

function handleDoorGestureEvent(): void {
  unlockTtcDoorAudio();
}

function armDoorGestureUnlock(): void {
  if (doorGestureArmed || typeof window === 'undefined') return;
  if (
    typeof window.addEventListener !== 'function' ||
    typeof window.removeEventListener !== 'function'
  ) {
    return;
  }
  doorGestureArmed = true;
  for (const eventName of DOOR_GESTURE_EVENTS) {
    window.addEventListener(eventName, handleDoorGestureEvent, {
      capture: true,
      passive: true,
    });
  }
}

function disarmDoorGestureUnlock(): void {
  if (!doorGestureArmed || typeof window === 'undefined') {
    doorGestureArmed = false;
    return;
  }
  doorGestureArmed = false;
  if (typeof window.removeEventListener !== 'function') return;
  for (const eventName of DOOR_GESTURE_EVENTS) {
    window.removeEventListener(eventName, handleDoorGestureEvent, true);
  }
}

function startDecodedDoorVoice(
  ctx: AudioContext,
  buffer: AudioBuffer,
  generation: number,
): void {
  if (generation !== doorPlayGeneration || !getSoundEnabled()) return;

  try {
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.setValueAtTime(TTC_DOOR_GAIN, ctx.currentTime);
    source.connect(gain);
    gain.connect(ctx.destination);

    const voice: DoorVoice = { source, gain, context: ctx };
    activeDoorVoice = voice;
    source.onended = () => {
      if (activeDoorVoice === voice) {
        activeDoorVoice = null;
      }
      try {
        source.disconnect();
        gain.disconnect();
      } catch {
        // Ignore already disconnected nodes
      }
    };
    source.start(0);
  } catch {
    activeDoorVoice = null;
  }
}

function flushPendingDoorPlay(): void {
  const pending = pendingDoorPlay;
  if (!pending) return;
  pendingDoorPlay = null;

  if (
    pending.generation !== doorPlayGeneration ||
    !getSoundEnabled() ||
    Date.now() - pending.requestedAt > TTC_DOOR_STALE_MS
  ) {
    return;
  }

  const ctx = getDoorAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  disarmDoorGestureUnlock();
  void getDecodedDoorBuffer(ctx, pending.kind).then((buffer) => {
    if (!buffer) return;
    startDecodedDoorVoice(ctx, buffer, pending.generation);
  });
}

export function preloadTtcDoorAudio(): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  void fetchDoorArrayBuffer('open');
  void fetchDoorArrayBuffer('close');
}

function resumeDoorAudioContext(): void {
  const ctx = getDoorAudioContext();
  if (!ctx) return;

  if (ctx.state === 'running') {
    disarmDoorGestureUnlock();
    flushPendingDoorPlay();
    return;
  }

  try {
    if (
      typeof ctx.createBuffer === 'function' &&
      typeof ctx.createBufferSource === 'function'
    ) {
      const silentBuffer = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
      const silentSource = ctx.createBufferSource();
      silentSource.buffer = silentBuffer;
      silentSource.connect(ctx.destination);
      silentSource.start(0);
    }
  } catch {
    // Ignore silent primer failure
  }

  try {
    if (typeof ctx.resume === 'function') {
      void ctx.resume().then(
        () => {
          if (ctx.state === 'running') {
            disarmDoorGestureUnlock();
            flushPendingDoorPlay();
          }
        },
        () => {},
      );
    }
  } catch {
    // Ignore resume failure
  }
}

export function unlockTtcDoorAudio(): void {
  if (typeof window === 'undefined' || !getSoundEnabled()) return;

  try {
    void unlock().catch(() => false);
  } catch {
    // No-op without Web Audio
  }

  resumeDoorAudioContext();
}

export function stopTtcDoorSounds(): void {
  doorPlayGeneration += 1;
  pendingDoorPlay = null;

  const voice = activeDoorVoice;
  activeDoorVoice = null;
  if (!voice) return;

  try {
    const { source, gain, context } = voice;
    if (context.state === 'running') {
      const now = context.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0.0001, now + TTC_DOOR_STOP_FADE_SEC);
      source.stop(now + TTC_DOOR_STOP_FADE_SEC + 0.005);
    } else {
      source.stop();
    }
  } catch {
    // Ignore already stopped sources
  }
}

export function playTtcDoorSound(kind: TtcDoorSoundKind): void {
  if (!getSoundEnabled()) return;

  stopTtcDoorSounds();
  const generation = doorPlayGeneration;
  const requestedAt = Date.now();
  const ctx = getDoorAudioContext();
  if (!ctx) return;

  void (async () => {
    const buffer = await getDecodedDoorBuffer(ctx, kind);
    if (
      !buffer ||
      generation !== doorPlayGeneration ||
      !getSoundEnabled() ||
      Date.now() - requestedAt > TTC_DOOR_STALE_MS
    ) {
      return;
    }

    if (ctx.state !== 'running') {
      pendingDoorPlay = { kind, generation, requestedAt };
      armDoorGestureUnlock();
      if (typeof ctx.resume === 'function') {
        try {
          void ctx.resume().then(
            () => {
              if (ctx.state === 'running') {
                flushPendingDoorPlay();
              }
            },
            () => {},
          );
        } catch {
          // Ignore blocked autoplay resume
        }
      }
      return;
    }

    startDecodedDoorVoice(ctx, buffer, generation);
  })();
}

export function getSoundEnabled(): boolean {
  const stored = readStorage(ENABLED_STORAGE_KEY);
  if (stored === 'false') return false;
  return true;
}

export function getSoundTheme(): ThemeName {
  const stored = readStorage(THEME_STORAGE_KEY);
  if (isValidTheme(stored)) return stored;
  return 'default';
}

export function initSoundBindings(): () => void {
  const enabled = getSoundEnabled();
  const theme = getSoundTheme();
  let cleanupCuelume = () => {};
  try {
    setVolume(DEFAULT_VOLUME);
    setTheme(theme);
    setEnabled(enabled);
    if (typeof document !== 'undefined') {
      cleanupCuelume = bind();
    }
    if (enabled) {
      armDoorGestureUnlock();
    }
  } catch {
    // No-op in headless/test environments without DOM
  }
  return () => {
    cleanupCuelume();
    disarmDoorGestureUnlock();
    stopTtcDoorSounds();
  };
}

export async function setSoundEnabledPref(enabled: boolean): Promise<boolean> {
  writeStorage(ENABLED_STORAGE_KEY, String(enabled));
  try {
    setEnabled(enabled);
    if (!enabled) {
      stopTtcDoorSounds();
      disarmDoorGestureUnlock();
      return false;
    }
    resumeDoorAudioContext();
    const ready = await unlock();
    play('toggle', { direction: 'forward', emphasis: 'subtle' });
    return ready;
  } catch {
    return false;
  }
}

export function setSoundThemePref(theme: ThemeName): void {
  if (!isValidTheme(theme)) return;
  writeStorage(THEME_STORAGE_KEY, theme);
  try {
    setTheme(theme);
    if (getSoundEnabled()) {
      play('select', { emphasis: 'subtle' });
    }
  } catch {
    // No-op when Web Audio unavailable
  }
}

export function playCue(name: SoundName, options?: PlayOptions): void {
  if (!getSoundEnabled()) return;
  try {
    play(name, options);
  } catch {
    // Safe fallback in environments without Web Audio
  }
}

export function playCountCue(
  durationMs = 2000,
  direction: 'forward' | 'back' = 'forward',
): void {
  if (!getSoundEnabled()) return;
  const now = Date.now();
  if (now - lastCountCueAt < COUNT_CUE_COOLDOWN_MS) return;
  lastCountCueAt = now;

  const clampedDuration = Math.min(2000, Math.max(350, Math.round(durationMs)));
  try {
    play('count', { duration: clampedDuration, direction });
  } catch {
    // Safe fallback
  }
}

export function playRevealCue(emphasis: Emphasis = 'subtle'): void {
  if (!getSoundEnabled()) return;
  const now = Date.now();
  if (now - lastRevealCueAt < REVEAL_CUE_COOLDOWN_MS) return;
  lastRevealCueAt = now;

  try {
    play('ready', { emphasis });
  } catch {
    // Safe fallback
  }
}

export function playMechTypeCue(emphasis: Emphasis = 'normal'): void {
  if (!getSoundEnabled()) return;
  try {
    play('type', { theme: 'mech', emphasis });
  } catch {
    // Safe fallback in environments without Web Audio
  }
}

export function getCountTapPitchMultiplier(
  progress: number,
  direction: 'forward' | 'back' = 'forward',
): number {
  const clamped = Number.isFinite(progress)
    ? Math.min(1, Math.max(0, progress))
    : 0;
  const effective = direction === 'back' ? 1 - clamped : clamped;
  const semitones =
    COUNT_TAP_START_SEMITONES + effective * COUNT_TAP_SPAN_SEMITONES;
  return 2 ** (semitones / 12);
}

export function getCountTapMinGapMs(progress: number): number {
  const clamped = Number.isFinite(progress)
    ? Math.min(1, Math.max(0, progress))
    : 0;
  return Math.round(55 + clamped ** 1.8 * 115);
}

function clampAudioFreq(freq: number, maxFreq: number): number {
  if (!Number.isFinite(freq)) return 220;
  return Math.min(maxFreq, Math.max(20, freq));
}

function getTapNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
  const cached = tapNoiseBuffers.get(ctx);
  if (cached) return cached;
  if (typeof ctx.createBuffer !== 'function') return null;
  try {
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.max(1, Math.round(sampleRate * 0.25));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    if (typeof buffer.getChannelData === 'function') {
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    tapNoiseBuffers.set(ctx, buffer);
    return buffer;
  } catch {
    return null;
  }
}

function scheduleTapEnvelope(
  param: AudioParam,
  attack: number,
  decay: number,
  peak: number,
  startTime: number,
): void {
  const fallTime = decay / (3 * Math.LN10);
  param.setValueAtTime(0, startTime);
  param.linearRampToValueAtTime(peak, startTime + attack);
  param.setTargetAtTime(0, startTime + attack, fallTime);
}

function scheduleTapTone(
  ctx: AudioContext,
  destination: AudioNode,
  opts: {
    startFreq: number;
    glideTo?: number;
    glideTime?: number;
    attack: number;
    decay: number;
    peak: number;
    startTime: number;
    maxFreq: number;
  },
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  const startFreq = clampAudioFreq(opts.startFreq, opts.maxFreq);
  osc.frequency.setValueAtTime(startFreq, opts.startTime);
  if (opts.glideTo !== undefined) {
    const endFreq = clampAudioFreq(opts.glideTo, opts.maxFreq);
    const glideDuration = opts.glideTime ?? opts.attack + opts.decay;
    osc.frequency.exponentialRampToValueAtTime(
      endFreq,
      opts.startTime + glideDuration,
    );
  }
  scheduleTapEnvelope(gain.gain, opts.attack, opts.decay, opts.peak, opts.startTime);
  osc.connect(gain).connect(destination);
  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {
      // Ignore already disconnected nodes
    }
  };
  osc.start(opts.startTime);
  osc.stop(opts.startTime + opts.attack + opts.decay + 0.05);
}

function scheduleTapNoise(
  ctx: AudioContext,
  noiseBuffer: AudioBuffer | null,
  destination: AudioNode,
  opts: {
    filterFreq: number;
    filterQ: number;
    attack: number;
    decay: number;
    peak: number;
    startTime: number;
    maxFreq: number;
  },
): void {
  if (
    !noiseBuffer ||
    typeof ctx.createBufferSource !== 'function' ||
    typeof ctx.createBiquadFilter !== 'function'
  ) {
    return;
  }
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(
    clampAudioFreq(opts.filterFreq, opts.maxFreq),
    opts.startTime,
  );
  filter.Q.value = opts.filterQ;

  const gain = ctx.createGain();
  scheduleTapEnvelope(gain.gain, opts.attack, opts.decay, opts.peak, opts.startTime);
  src.connect(filter).connect(gain).connect(destination);
  src.onended = () => {
    try {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
    } catch {
      // Ignore already disconnected nodes
    }
  };
  const durationSec = opts.attack + opts.decay + 0.05;
  src.start(opts.startTime, Math.random() * 0.15);
  src.stop(opts.startTime + durationSec);
}

export function playCountTapCue(
  progress: number,
  direction: 'forward' | 'back' = 'forward',
  options?: { final?: boolean },
): void {
  if (!getSoundEnabled()) return;

  const ctx = getDoorAudioContext();
  if (
    !ctx ||
    typeof ctx.createOscillator !== 'function' ||
    typeof ctx.createGain !== 'function'
  ) {
    return;
  }

  if (ctx.state !== 'running') {
    armDoorGestureUnlock();
    if (typeof ctx.resume === 'function') {
      try {
        void ctx.resume().catch(() => {});
      } catch {
        // Ignore resume failure off gesture stack
      }
    }
    return;
  }

  try {
    const pitch = getCountTapPitchMultiplier(progress, direction);
    const maxFreq = Math.min(10000, (ctx.sampleRate || 44100) * 0.42);
    const theme = getSoundTheme();
    const startTime = ctx.currentTime + 0.005;
    const volumeScale = DEFAULT_VOLUME * (options?.final ? 0.95 : 0.72);
    const noiseBuffer = getTapNoiseBuffer(ctx);

    const masterGainByTheme: Record<ThemeName, number> = {
      default: 0.39,
      mech: 0.964,
      bubble: 0.411,
      press: 0.22,
    };

    const master = ctx.createGain();
    master.gain.value = (masterGainByTheme[theme] ?? 0.39) * volumeScale;
    master.connect(ctx.destination);

    if (theme === 'mech') {
      scheduleTapNoise(ctx, noiseBuffer, master, {
        filterFreq: 2650 * pitch,
        filterQ: 1.5,
        attack: 0.001,
        decay: 0.00413,
        peak: 0.08,
        startTime,
        maxFreq,
      });
      scheduleTapNoise(ctx, noiseBuffer, master, {
        filterFreq: 4600 * pitch,
        filterQ: 2,
        attack: 0.001,
        decay: 0.00222,
        peak: 0.05,
        startTime,
        maxFreq,
      });
      scheduleTapTone(ctx, master, {
        startFreq: 455 * 1.6 * pitch,
        glideTo: 455 * pitch,
        glideTime: 0.018,
        attack: 0.001,
        decay: 0.0156,
        peak: 0.02,
        startTime,
        maxFreq,
      });
      return;
    }

    if (theme === 'bubble') {
      scheduleTapTone(ctx, master, {
        startFreq: 300 * 1.6 * pitch,
        glideTo: 300 * pitch,
        glideTime: 0.018,
        attack: 0.001,
        decay: 0.0216,
        peak: 0.06,
        startTime,
        maxFreq,
      });
      scheduleTapTone(ctx, master, {
        startFreq: 600 * pitch,
        glideTo: 780 * pitch,
        glideTime: 0.0489,
        attack: 0.012,
        decay: 0.0489,
        peak: 0.014,
        startTime,
        maxFreq,
      });
      scheduleTapTone(ctx, master, {
        startFreq: 600 * 1.6 * pitch,
        glideTo: 600 * pitch,
        glideTime: 0.018,
        attack: 0.001,
        decay: 0.0165,
        peak: 0.015,
        startTime,
        maxFreq,
      });
      return;
    }

    if (theme === 'press') {
      scheduleTapNoise(ctx, noiseBuffer, master, {
        filterFreq: 4000 * pitch,
        filterQ: 8,
        attack: 0.001,
        decay: 0.0055,
        peak: 0.14,
        startTime,
        maxFreq,
      });
      scheduleTapNoise(ctx, noiseBuffer, master, {
        filterFreq: 2700 * pitch,
        filterQ: 2,
        attack: 0.001,
        decay: 0.0055,
        peak: 0.07,
        startTime,
        maxFreq,
      });
      scheduleTapTone(ctx, master, {
        startFreq: 320 * 1.09 * pitch,
        glideTo: 320 * pitch,
        glideTime: 0.015,
        attack: 0.002,
        decay: 0.08,
        peak: 0.05,
        startTime,
        maxFreq,
      });
      return;
    }

    // Default (Glass)
    scheduleTapNoise(ctx, noiseBuffer, master, {
      filterFreq: 4500 * pitch,
      filterQ: 1.2,
      attack: 0.001,
      decay: 0.00242,
      peak: 0.03,
      startTime,
      maxFreq,
    });
    scheduleTapTone(ctx, master, {
      startFreq: 1174.66 * pitch,
      attack: 0.001,
      decay: 0.11,
      peak: 0.0135,
      startTime,
      maxFreq,
    });
    scheduleTapTone(ctx, master, {
      startFreq: 1180 * pitch,
      attack: 0.001,
      decay: 0.1,
      peak: 0.008,
      startTime,
      maxFreq,
    });
    scheduleTapTone(ctx, master, {
      startFreq: 3242 * pitch,
      attack: 0.001,
      decay: 0.055,
      peak: 0.0055,
      startTime,
      maxFreq,
    });
    scheduleTapTone(ctx, master, {
      startFreq: 300 * 1.6 * pitch,
      glideTo: 300 * pitch,
      glideTime: 0.018,
      attack: 0.001,
      decay: 0.0261,
      peak: 0.02,
      startTime,
      maxFreq,
    });
  } catch {
    // Safe fallback if Web Audio rejects scheduling
  }
}

export function resetSoundCooldownsForTest(): void {
  lastCountCueAt = -Infinity;
  lastRevealCueAt = -Infinity;
  stopTtcDoorSounds();
  disarmDoorGestureUnlock();
  rawDoorBuffers = {};
  decodedDoorBuffers = new WeakMap();
  tapNoiseBuffers = new WeakMap();
  if (doorContext && typeof doorContext.close === 'function') {
    try {
      void doorContext.close();
    } catch {
      // Ignore close failures in tests
    }
  }
  doorContext = null;
}
