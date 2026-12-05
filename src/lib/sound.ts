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

export const SOUND_THEMES: ReadonlyArray<{ id: ThemeName; label: string }> = [
  { id: 'default', label: 'Glass' },
  { id: 'mech', label: 'Mech' },
  { id: 'bubble', label: 'Bubble' },
  { id: 'press', label: 'Press' },
];

let lastCountCueAt = -Infinity;
let lastRevealCueAt = -Infinity;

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
  try {
    setVolume(DEFAULT_VOLUME);
    setTheme(theme);
    setEnabled(enabled);
    if (typeof document !== 'undefined') {
      return bind();
    }
  } catch {
    // No-op in headless/test environments without DOM
  }
  return () => {};
}

export async function setSoundEnabledPref(enabled: boolean): Promise<boolean> {
  writeStorage(ENABLED_STORAGE_KEY, String(enabled));
  try {
    setEnabled(enabled);
    if (enabled) {
      const ready = await unlock();
      play('toggle', { direction: 'forward', emphasis: 'subtle' });
      return ready;
    }
    return false;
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

export function resetSoundCooldownsForTest(): void {
  lastCountCueAt = -Infinity;
  lastRevealCueAt = -Infinity;
}
