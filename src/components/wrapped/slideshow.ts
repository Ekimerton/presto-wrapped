import type { WrappedSummary } from '@/wrappedStats.ts';

export const DEFAULT_SLIDE_DURATION_SEC = 6;
export const MIN_SLIDE_DURATION_SEC = 2;
export const MAX_SLIDE_DURATION_SEC = 30;
export const SLIDE_DURATION_STORAGE_KEY = 'taplog.wrapped.slideSeconds';

export type WrappedSlideId =
  | 'taps'
  | 'spend'
  | 'transfers'
  | 'modes'
  | 'subway'
  | 'bus'
  | 'streetcar'
  | 'time-of-day'
  | 'months'
  | 'persona'
  | 'finale';

export interface WrappedSlideMeta {
  id: WrappedSlideId;
  eyebrow: string;
  title: string;
}

export function clampSlideDurationSec(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SLIDE_DURATION_SEC;
  const rounded = Math.round(value);
  return Math.min(
    MAX_SLIDE_DURATION_SEC,
    Math.max(MIN_SLIDE_DURATION_SEC, rounded),
  );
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

export function buildWrappedSlides(summary: WrappedSummary): WrappedSlideMeta[] {
  const slides: WrappedSlideMeta[] = [
    {
      id: 'taps',
      eyebrow: 'Your Year in Motion',
      title: 'Total Taps',
    },
    {
      id: 'spend',
      eyebrow: 'Fare Total',
      title: 'Money Spent',
    },
    {
      id: 'transfers',
      eyebrow: 'Two-Hour Transfer Window',
      title: 'Free Transfers',
    },
    {
      id: 'modes',
      eyebrow: 'How You Got Around',
      title: 'Transit Mode Breakdown',
    },
  ];

  if (summary.topSubwayStations.length > 0) {
    slides.push({
      id: 'subway',
      eyebrow: 'Underground Favorites',
      title: 'Subway Stations & Top Line',
    });
  }

  if (summary.topBusRoutes.length > 0 || summary.topBusStops.length > 0) {
    slides.push({
      id: 'bus',
      eyebrow: 'Surface Transit',
      title: 'Top Bus Routes & Stops',
    });
  }

  if (
    summary.topStreetcarRoutes.length > 0 ||
    summary.topStreetcarStops.length > 0
  ) {
    slides.push({
      id: 'streetcar',
      eyebrow: 'Streetcar Network',
      title: 'Top Streetcar Routes & Stops',
    });
  }

  slides.push(
    {
      id: 'time-of-day',
      eyebrow: 'Daily Rhythm',
      title: 'Average Tap Time & Window',
    },
    {
      id: 'months',
      eyebrow: 'Across the Calendar',
      title: 'Busiest & Quietest Month',
    },
    {
      id: 'persona',
      eyebrow: 'Transit Style & Streaks',
      title: 'Your Commuter Profile',
    },
    {
      id: 'finale',
      eyebrow: 'PRESTO Wrapped Summary',
      title: 'Your Year at a Glance',
    },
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
