import { describe, expect, it } from 'vitest';
import type { WrappedSummary } from '@/wrappedStats.ts';
import {
  buildWrappedSlides,
  clampSlideDurationSec,
  DEFAULT_SLIDE_DURATION_SEC,
  getNextSlideIndex,
  getPrevSlideIndex,
  loadSlideDurationSec,
  saveSlideDurationSec,
} from './slideshow.ts';

function makeSummary(overrides: Partial<WrappedSummary> = {}): WrappedSummary {
  return {
    period: 'year:2026',
    periodLabel: '2026 Year in Review',
    dateRangeLabel: 'Jan 1, 2026 – Dec 5, 2026',
    totalTrips: 10,
    totalTaps: 12,
    activeDays: 8,
    totalSpentCents: 3300,
    avgTripCents: 330,
    avgTapCents: 275,
    totalLoadedCents: 4000,
    loadCount: 2,
    freeTransferCount: 2,
    freeTransferPct: 17,
    estimatedTransferSavingsCents: 660,
    uniqueStopsCount: 6,
    persona: { title: 'City Hopper', summary: 'Steady transit rider.' },
    modeBreakdown: [],
    topSubwayStations: [
      { label: 'ST GEORGE STATION', count: 5, spentCents: 1650, sharePct: 42 },
    ],
    mostRiddenSubwayLine: {
      label: 'Line 1 Yonge-University',
      count: 5,
      spentCents: 1650,
      sharePct: 100,
    },
    topBusRoutes: [
      { label: '29 DUFFERIN', count: 3, spentCents: 990, sharePct: 50 },
    ],
    topBusStops: [
      { label: 'Dufferin St & Queen St W', count: 3, spentCents: 990, sharePct: 50 },
    ],
    topStreetcarRoutes: [
      { label: '504 KING', count: 2, spentCents: 660, sharePct: 100 },
    ],
    topStreetcarStops: [
      { label: 'King St W & University Ave', count: 2, spentCents: 660, sharePct: 100 },
    ],
    topTrips: [],
    topAgencies: [],
    topRoutes: [],
    monthlyBreakdown: [],
    busiestMonth: null,
    leastPopularMonth: null,
    weekdayBreakdown: [],
    busiestWeekday: null,
    hourlyBreakdown: [],
    overnightTaps: 0,
    timeOfDayBuckets: [],
    avgTimeOfDayLabel: '9:15 a.m.',
    peakHourLabel: '9 AM–10 AM',
    peakHourTrips: 4,
    longestStreak: null,
    busiestDay: null,
    mostExpensiveTrip: null,
    earliestTap: null,
    latestTap: null,
    ...overrides,
  };
}

describe('slideshow helpers', () => {
  it('clamps slide durations to 2..30s and defaults to 6s', () => {
    expect(DEFAULT_SLIDE_DURATION_SEC).toBe(6);
    expect(clampSlideDurationSec(6)).toBe(6);
    expect(clampSlideDurationSec(1)).toBe(2);
    expect(clampSlideDurationSec(-5)).toBe(2);
    expect(clampSlideDurationSec(45)).toBe(30);
    expect(clampSlideDurationSec(7.6)).toBe(8);
    expect(clampSlideDurationSec(Number.NaN)).toBe(6);
    expect(loadSlideDurationSec()).toBe(6);
    expect(saveSlideDurationSec(12)).toBe(12);
  });

  it('builds all 11 slides when subway, bus, and streetcar data exist and skips empty mode slides', () => {
    const full = buildWrappedSlides(makeSummary());
    expect(full).toHaveLength(11);
    expect(full.map((s) => s.id)).toEqual([
      'taps',
      'spend',
      'transfers',
      'modes',
      'subway',
      'bus',
      'streetcar',
      'time-of-day',
      'months',
      'persona',
      'finale',
    ]);

    const subwayOnly = buildWrappedSlides(
      makeSummary({
        topBusRoutes: [],
        topBusStops: [],
        topStreetcarRoutes: [],
        topStreetcarStops: [],
      }),
    );
    expect(subwayOnly.map((s) => s.id)).toEqual([
      'taps',
      'spend',
      'transfers',
      'modes',
      'subway',
      'time-of-day',
      'months',
      'persona',
      'finale',
    ]);
  });

  it('advances and rewinds slide indices cleanly with wrapOnEnd option', () => {
    expect(getNextSlideIndex(0, 11, false)).toBe(1);
    expect(getNextSlideIndex(10, 11, false)).toBe(10);
    expect(getNextSlideIndex(10, 11, true)).toBe(0);
    expect(getPrevSlideIndex(0)).toBe(0);
    expect(getPrevSlideIndex(4)).toBe(3);
  });
});
