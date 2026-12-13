import type { WrappedSummary } from '@/wrappedStats.ts';

export const DEFAULT_SLIDE_DURATION_SEC = 8;
export const FLAIR_SLIDE_MAX_DURATION_MS = 6000;
export const INTRO_SLIDE_EXTRA_DURATION_MS = 2000;
export const MIN_SLIDE_DURATION_SEC = 2;
export const MAX_SLIDE_DURATION_SEC = 30;
export const SLIDE_DURATION_STORAGE_KEY = 'presto_wrapped.slideSeconds.v3';

export const CONTENT_BEAT2_DELAY_SEC = 1;
export const CONTENT_BEAT2_ANIM_DURATION_SEC = 3;
export const CONTENT_BEAT3_DELAY_SEC = 4;
export const CONTENT_BEAT4_OFFSET_SEC = 2;
export const FLAIR_BEAT2_DELAY_SEC = 0;

export const TTC_DOOR_CLOSE_DURATION_MS = 3762;
export const FLAIR_DOOR_CLOSE_END_PADDING_MS = 100;

export interface FlairDoorAudioSchedule {
  playCloseAtMs: number;
}

export interface SlideAnimationTimings {
  beat1DelaySec: number;
  beat2DelaySec: number;
  beat2AnimDurationSec: number;
  beat3DelaySec: number;
}

export type WrappedSectionId =
  | 'intro'
  | 'fares'
  | 'modes'
  | 'stations'
  | 'rhythm'
  | 'persona';

export interface WrappedSectionTheme {
  id: WrappedSectionId;
  accentColor: string;
  secondaryColor: string;
  flairTitle: string;
}

export const WRAPPED_SECTION_THEMES: Record<
  WrappedSectionId,
  WrappedSectionTheme
> = {
  intro: {
    id: 'intro',
    accentColor: '#1F4528',
    secondaryColor: '#A2ED86',
    flairTitle: 'PRESTO WRAPPED',
  },
  fares: {
    id: 'fares',
    accentColor: '#1F4528',
    secondaryColor: '#A2ED86',
    flairTitle: 'FARES & TAPS',
  },
  modes: {
    id: 'modes',
    accentColor: '#1F4528',
    secondaryColor: '#A2ED86',
    flairTitle: 'TRANSIT MODES',
  },
  stations: {
    id: 'stations',
    accentColor: '#1F4528',
    secondaryColor: '#A2ED86',
    flairTitle: 'STATIONS & ROUTES',
  },
  rhythm: {
    id: 'rhythm',
    accentColor: '#1F4528',
    secondaryColor: '#A2ED86',
    flairTitle: 'RIDING RHYTHM',
  },
  persona: {
    id: 'persona',
    accentColor: '#1F4528',
    secondaryColor: '#A2ED86',
    flairTitle: 'YOUR PERSONAS',
  },
};

export type WrappedSlideId =
  | 'flair-intro'
  | 'intro'
  | 'flair-fares'
  | 'taps'
  | 'spend'
  | 'transfers'
  | 'flair-modes'
  | 'top-mode'
  | 'modes'
  | 'flair-stations'
  | 'subway'
  | 'bus'
  | 'streetcar'
  | 'flair-rhythm'
  | 'time-of-day'
  | 'earliest-latest'
  | 'flair-persona'
  | 'persona'
  | 'persona-secondary'
  | 'finale';

export interface WrappedSlideMeta {
  id: WrappedSlideId;
  section: WrappedSectionId;
  accentColor: string;
  secondaryColor: string;
  isFlair: boolean;
  flairTitle?: string;
  eyebrow: string;
  title: string;
}

function makeSlideMeta(
  id: WrappedSlideId,
  section: WrappedSectionId,
  eyebrow: string,
  title: string,
  isFlair = false,
  flairTitleOverride?: string,
): WrappedSlideMeta {
  const theme = WRAPPED_SECTION_THEMES[section];
  return {
    id,
    section,
    accentColor: theme.accentColor,
    secondaryColor: theme.secondaryColor,
    isFlair,
    flairTitle: isFlair ? (flairTitleOverride ?? theme.flairTitle) : undefined,
    eyebrow,
    title,
  };
}

export function clampSlideDurationSec(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SLIDE_DURATION_SEC;
  const rounded = Math.round(value);
  return Math.min(
    MAX_SLIDE_DURATION_SEC,
    Math.max(MIN_SLIDE_DURATION_SEC, rounded),
  );
}

export function getSlideDurationMs(
  slide: WrappedSlideMeta,
  baseDurationSec: number,
): number {
  const baseMs = clampSlideDurationSec(baseDurationSec) * 1000;
  if (slide.isFlair) {
    return Math.min(baseMs, FLAIR_SLIDE_MAX_DURATION_MS);
  }
  if (slide.id === 'intro') {
    return baseMs + INTRO_SLIDE_EXTRA_DURATION_MS;
  }
  return baseMs;
}

export function getSlideAnimationTimings(
  slide: Pick<WrappedSlideMeta, 'isFlair'>,
  durationMs: number,
): SlideAnimationTimings {
  const safeDurationMs = Math.max(500, durationMs);
  if (slide.isFlair) {
    return {
      beat1DelaySec: 0,
      beat2DelaySec: FLAIR_BEAT2_DELAY_SEC,
      beat2AnimDurationSec: 0,
      beat3DelaySec: FLAIR_BEAT2_DELAY_SEC,
    };
  }

  const scale = Math.min(
    1,
    safeDurationMs / (DEFAULT_SLIDE_DURATION_SEC * 1000),
  );
  return {
    beat1DelaySec: 0,
    beat2DelaySec: +(CONTENT_BEAT2_DELAY_SEC * scale).toFixed(2),
    beat2AnimDurationSec: +(CONTENT_BEAT2_ANIM_DURATION_SEC * scale).toFixed(2),
    beat3DelaySec: +(CONTENT_BEAT3_DELAY_SEC * scale).toFixed(2),
  };
}

export function getSlideTextRevealCueDelaysMs(
  slide: Pick<WrappedSlideMeta, 'id' | 'isFlair'>,
  timings: SlideAnimationTimings,
  options?: {
    prefersReducedMotion?: boolean;
  },
): number[] {
  if (slide.isFlair) {
    return [];
  }

  const beat1Ms = Math.max(0, Math.round(timings.beat1DelaySec * 1000));
  if (options?.prefersReducedMotion) {
    return [beat1Ms];
  }

  const beat2Ms = Math.max(0, Math.round(timings.beat2DelaySec * 1000));
  const beat3Ms = Math.max(0, Math.round(timings.beat3DelaySec * 1000));

  if (slide.id === 'intro') {
    const beat4Ms = Math.max(
      0,
      Math.round((timings.beat3DelaySec + CONTENT_BEAT4_OFFSET_SEC) * 1000),
    );
    return [beat1Ms, beat2Ms, beat3Ms, beat4Ms];
  }

  if (slide.id === 'top-mode') {
    const modeRevealMs = Math.max(
      0,
      Math.round(
        (timings.beat2DelaySec + timings.beat2AnimDurationSec * 0.72) * 1000,
      ),
    );
    return [beat1Ms, beat2Ms, modeRevealMs, beat3Ms];
  }

  if (slide.id === 'persona' || slide.id === 'persona-secondary') {
    const line2Ms = Math.max(
      0,
      Math.round(
        (timings.beat2DelaySec + timings.beat2AnimDurationSec * 0.25) * 1000,
      ),
    );
    return [beat1Ms, beat2Ms, line2Ms, beat3Ms];
  }

  if (slide.id === 'finale') {
    return [beat1Ms, Math.min(beat2Ms, 450)];
  }

  return [beat1Ms, beat2Ms, beat3Ms];
}

export function getFlairDoorAudioSchedule(
  slideDurationMs: number,
  closeDurationMs = TTC_DOOR_CLOSE_DURATION_MS,
): FlairDoorAudioSchedule {
  const safeDurationMs = Math.max(500, Math.round(slideDurationMs));
  const targetCloseAtMs =
    safeDurationMs - closeDurationMs - FLAIR_DOOR_CLOSE_END_PADDING_MS;
  const playCloseAtMs = Math.min(
    Math.max(0, targetCloseAtMs),
    Math.max(0, safeDurationMs - 250),
  );
  return { playCloseAtMs };
}

export function loadSlideDurationSec(): number {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_SLIDE_DURATION_SEC;
    }
    const raw = window.localStorage.getItem(SLIDE_DURATION_STORAGE_KEY);
    if (raw === null) return DEFAULT_SLIDE_DURATION_SEC;
    return clampSlideDurationSec(Number(raw));
  } catch {
    return DEFAULT_SLIDE_DURATION_SEC;
  }
}

export function saveSlideDurationSec(seconds: number): number {
  const clamped = clampSlideDurationSec(seconds);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SLIDE_DURATION_STORAGE_KEY, String(clamped));
    }
  } catch {
    // Ignore storage errors in private browsing or test runners
  }
  return clamped;
}

export function getIntroFlairTitle(period: WrappedSummary['period']): string {
  if (period.startsWith('year:')) {
    return `${period.slice(5)} WRAPPED`;
  }
  if (period === 'last-12m') {
    return '12-MONTH WRAPPED';
  }
  return 'ALL-TIME WRAPPED';
}

export function buildWrappedSlides(summary: WrappedSummary): WrappedSlideMeta[] {
  const introFlairTitle = getIntroFlairTitle(summary.period);
  const slides: WrappedSlideMeta[] = [
    makeSlideMeta(
      'flair-intro',
      'intro',
      'Now Boarding',
      introFlairTitle,
      true,
      introFlairTitle,
    ),
    makeSlideMeta('intro', 'intro', 'Across the GTA', 'Across the GTA'),
    makeSlideMeta(
      'flair-fares',
      'fares',
      'Now Arriving At',
      'Fares & Taps',
      true,
    ),
    makeSlideMeta('taps', 'fares', 'Your Year in Motion', 'Total Taps'),
    makeSlideMeta('spend', 'fares', 'Fare Total', 'Money Spent'),
    makeSlideMeta(
      'transfers',
      'fares',
      'Two-Hour Transfer Window',
      'Free Transfers',
    ),
  ];

  const hasModes = summary.modeBreakdown.some((m) => m.taps > 0);
  slides.push(
    makeSlideMeta(
      'flair-modes',
      'modes',
      'Now Arriving At',
      'Transit Modes',
      true,
    ),
  );
  if (hasModes) {
    slides.push(
      makeSlideMeta('top-mode', 'modes', 'Favourite Mode', 'Top Mode'),
    );
  }
  slides.push(
    makeSlideMeta(
      'modes',
      'modes',
      'How You Got Around',
      'Transit Mode Breakdown',
    ),
  );

  const hasSubway = summary.topSubwayStations.length > 0;
  const hasBus =
    summary.topBusRoutes.length > 0 || summary.topBusStops.length > 0;
  const hasStreetcar = summary.topStreetcarRoutes.length > 0;

  if (hasSubway || hasBus || hasStreetcar) {
    slides.push(
      makeSlideMeta(
        'flair-stations',
        'stations',
        'Now Arriving At',
        'Stations & Routes',
        true,
      ),
    );
    if (hasSubway) {
      slides.push(
        makeSlideMeta(
          'subway',
          'stations',
          'Underground Favorites',
          'Top Subway Stations',
        ),
      );
    }
    if (hasBus) {
      slides.push(
        makeSlideMeta(
          'bus',
          'stations',
          'Surface Transit',
          summary.topBusRoutes.length > 0 ? 'Top Bus Routes' : 'Top Bus Stops',
        ),
      );
    }
    if (hasStreetcar) {
      slides.push(
        makeSlideMeta(
          'streetcar',
          'stations',
          'Downtown Rails',
          'Top Streetcar Routes',
        ),
      );
    }
  }

  slides.push(
    makeSlideMeta(
      'flair-rhythm',
      'rhythm',
      'Now Arriving At',
      'Riding Rhythm',
      true,
    ),
    makeSlideMeta(
      'time-of-day',
      'rhythm',
      'Daily Rhythm',
      'Riding Hours',
    ),
  );

  if (summary.earliestTap !== null || summary.latestTap !== null) {
    slides.push(
      makeSlideMeta(
        'earliest-latest',
        'rhythm',
        'First & Last Taps',
        'Earliest & Latest Tap',
      ),
    );
  }

  slides.push(
    makeSlideMeta(
      'flair-persona',
      'persona',
      'Now Arriving At',
      'Your Personas',
      true,
    ),
    makeSlideMeta(
      'persona',
      'persona',
      'Where You Commuted',
      'Primary Persona',
    ),
    makeSlideMeta(
      'persona-secondary',
      'persona',
      'What You Rode',
      'Secondary Persona',
    ),
    makeSlideMeta('finale', 'persona', 'PRESTO Wrapped Summary', 'Year Summary'),
  );

  return slides;
}

export function getNextSlideIndex(
  current: number,
  total: number,
  wrapOnEnd: boolean,
): number {
  if (total <= 0) return 0;
  if (current < total - 1) return current + 1;
  return wrapOnEnd ? 0 : total - 1;
}

export function getPrevSlideIndex(current: number): number {
  return Math.max(0, current - 1);
}

export function splitPersonaHeadline(title: string): [string | null, string] {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['TRANSIT', 'RIDER'];
  if (words.length === 1) {
    return [null, words[0].toUpperCase()];
  }
  if (words.length === 2) {
    return [words[0].toUpperCase(), words[1].toUpperCase()];
  }
  const last = words[words.length - 1].toUpperCase();
  const rest = words.slice(0, -1).join(' ').toUpperCase();
  return [rest, last];
}
