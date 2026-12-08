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
// Loudness-equalized via ITU-R BS.1770-4 K-weighted measurements:
// cuelume cues calibrate around -31..-34 LUFS (max 100ms) at volume=1,
// while public/TTC.mp3 peaks at -0.1 dBFS (-4.8 LUFS 100ms) and needs -22.5 dB.
const DEFAULT_VOLUME = 1;
const REVEAL_CUE_VOLUME = 0.75;
const COUNT_CUE_COOLDOWN_MS = 450;
const REVEAL_CUE_COOLDOWN_MS = 500;

const TTC_DOOR_CLOSE_AUDIO_URL = '/TTC.mp3';

const TTC_DOOR_GAIN = 0.075;
const TTC_DOOR_STOP_FADE_SEC = 0.04;
const TTC_DOOR_STALE_MS = 1500;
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
let rawDoorCloseBuffer: Promise<ArrayBuffer | null> | null = null;
let decodedDoorCloseBuffers = new WeakMap<AudioContext, AudioBuffer>();
let activeDoorVoice: DoorVoice | null = null;
let doorPlayGeneration = 0;
let pendingDoorPlay: {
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

function fetchDoorCloseArrayBuffer(): Promise<ArrayBuffer | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return Promise.resolve(null);
  }

  if (rawDoorCloseBuffer) return rawDoorCloseBuffer;

  const pending = fetch(TTC_DOOR_CLOSE_AUDIO_URL)
    .then((res) => {
      if (!res.ok) {
        rawDoorCloseBuffer = null;
        return null;
      }
      return res.arrayBuffer();
    })
    .catch(() => {
      rawDoorCloseBuffer = null;
      return null;
    });

  rawDoorCloseBuffer = pending;
  return pending;
}

async function getDecodedDoorCloseBuffer(
  ctx: AudioContext,
): Promise<AudioBuffer | null> {
  const cached = decodedDoorCloseBuffers.get(ctx);
  if (cached) {
    return cached;
  }

  const raw = await fetchDoorCloseArrayBuffer();
  if (!raw) return null;

  try {
    const cloned = typeof raw.slice === 'function' ? raw.slice(0) : raw;
    const decoded = await ctx.decodeAudioData(cloned);
    decodedDoorCloseBuffers.set(ctx, decoded);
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
  void getDecodedDoorCloseBuffer(ctx).then((buffer) => {
    if (!buffer) return;
    startDecodedDoorVoice(ctx, buffer, pending.generation);
  });
}

export function preloadTtcDoorAudio(): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  void fetchDoorCloseArrayBuffer();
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

export function playTtcDoorCloseSound(): void {
  if (!getSoundEnabled()) return;

  stopTtcDoorSounds();
  const generation = doorPlayGeneration;
  const requestedAt = Date.now();
  const ctx = getDoorAudioContext();
  if (!ctx) return;

  void (async () => {
    const buffer = await getDecodedDoorCloseBuffer(ctx);
    if (
      !buffer ||
      generation !== doorPlayGeneration ||
      !getSoundEnabled() ||
      Date.now() - requestedAt > TTC_DOOR_STALE_MS
    ) {
      return;
    }

    if (ctx.state !== 'running') {
      pendingDoorPlay = { generation, requestedAt };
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
    play('toggle', { direction: 'forward' });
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
      play('select');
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
    play('ready', { emphasis, volume: REVEAL_CUE_VOLUME });
  } catch {
    // Safe fallback
  }
}

export function resetSoundCooldownsForTest(): void {
  lastCountCueAt = -Infinity;
  lastRevealCueAt = -Infinity;
  stopTtcDoorSounds();
  disarmDoorGestureUnlock();
  rawDoorCloseBuffer = null;
  decodedDoorCloseBuffers = new WeakMap();
  if (doorContext && typeof doorContext.close === 'function') {
    try {
      void doorContext.close();
    } catch {
      // Ignore close failures in tests
    }
  }
  doorContext = null;
}
