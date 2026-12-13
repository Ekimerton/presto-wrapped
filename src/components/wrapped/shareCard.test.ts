import { describe, expect, it } from 'vitest';
import type { WrappedSummary } from '@/wrappedStats.ts';
import {
  buildShareCardData,
  computeSuperscriptMetrics,
  DEFAULT_SHARE_URL,
  resolveShareUrl,
} from './shareCard.ts';

function makeSummary(overrides: Partial<WrappedSummary> = {}): WrappedSummary {
  return {
    period: 'year:2026',
    periodLabel: '2026 Year in Review',
    dateRangeLabel: 'Jan 1, 2026 – Dec 5, 2026',
    totalTrips: 54,
    totalTaps: 97,
    activeDays: 38,
    totalSpentCents: 330,
    avgTripCents: 61,
    avgTapCents: 34,
    totalLoadedCents: 4000,
    loadCount: 2,
    freeTransferCount: 43,
    freeTransferPct: 44,
    estimatedTransferSavingsCents: 0,
    uniqueStopsCount: 12,
    persona: {
      title: 'Reverse Commuter',
      summary: 'Your morning commute went against downtown traffic.',
    },
    secondaryPersona: {
      title: 'Subway Regular',
      summary: 'Subway anchored most of your rides.',
    },
    modeBreakdown: [
      { id: 'subway', label: 'Subway', taps: 60, spentCents: 200, sharePct: 62 },
      { id: 'bus', label: 'Bus', taps: 37, spentCents: 130, sharePct: 38 },
    ],
    topSubwayStations: [
      { label: 'TMU STATION', count: 40, spentCents: 200, sharePct: 67 },
    ],
    mostRiddenSubwayLine: {
      label: 'Line 1 Yonge-University',
      count: 40,
      spentCents: 200,
      sharePct: 100,
    },
    topBusRoutes: [
      { label: '40 UNIONVILLE', count: 19, spentCents: 130, sharePct: 51 },
    ],
    topBusStops: [],
    topStreetcarRoutes: [],
    topStreetcarStops: [],
    topTrips: [
      { label: 'TMU STATION', count: 40, spentCents: 200, sharePct: 41 },
    ],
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
    peakHourLabel: '8 AM–9 AM',
    peakHourTrips: 20,
    longestStreak: null,
    busiestDay: null,
    mostExpensiveTrip: null,
    earliestTap: {
      timeLabel: '6:18 a.m.',
      date: 'Feb 14, 2026',
      label: 'TMU STATION',
    },
    latestTap: {
      timeLabel: '1:52 a.m.',
      date: 'Oct 19, 2026',
      label: '40 UNIONVILLE',
    },
    ...overrides,
  };
}

describe('buildShareCardData', () => {
  it('builds stacked year, split fares, earliest/latest taps, top station, top bus route, and both personas', () => {
    const data = buildShareCardData(makeSummary(), 'year:2026');
    expect(data).toEqual({
      yearLines: ['20', '26'],
      totalTapsText: '97',
      faresPaid: { sign: '', dollars: '3', cents: '.30' },
      earliestTap: { clock: '6:18', meridiem: 'AM' },
      latestTap: { clock: '1:52', meridiem: 'AM' },
      topStation: { label: 'TOP STATION', value: 'TMU' },
      topBusRoute: { label: 'TOP BUS ROUTE', value: '40 UNIONVILLE' },
      personas: {
        label: 'YOUR PRESTO-NALITIES',
        lines: ['REVERSE COMMUTER', 'SUBWAY REGULAR'],
      },
      filename: 'presto-wrapped-2026.png',
      footerDomain: 'PRESTOWRAPPED.COM',
    });
  });

  it('supports last-12m and all periods', () => {
    expect(buildShareCardData(makeSummary(), 'last-12m').yearLines).toEqual([
      '12',
      'MO',
    ]);
    expect(buildShareCardData(makeSummary(), 'last-12m').filename).toBe(
      'presto-wrapped-12m.png',
    );
    expect(buildShareCardData(makeSummary(), 'all').yearLines).toEqual([
      'ALL',
      'TIME',
    ]);
    expect(buildShareCardData(makeSummary(), 'all').filename).toBe(
      'presto-wrapped.png',
    );
  });

  it('handles missing stations/buses/taps cleanly and deduplicates identical personas', () => {
    const data = buildShareCardData(
      makeSummary({
        totalSpentCents: 124505,
        earliestTap: null,
        latestTap: { timeLabel: '11:42 p.m.', date: 'Nov 2, 2026', label: '504 KING' },
        topSubwayStations: [],
        topTrips: [{ label: 'FINCH GO BUS TERMINAL', count: 5, spentCents: 500, sharePct: 100 }],
        topBusRoutes: [],
        topStreetcarRoutes: [
          { label: '504 KING', count: 4, spentCents: 330, sharePct: 100 },
        ],
        persona: { title: 'Transit Nomad', summary: 'All over.' },
        secondaryPersona: { title: 'Transit Nomad', summary: 'All over.' },
      }),
      'year:2026',
    );

    expect(data.faresPaid).toEqual({ sign: '', dollars: '1,245', cents: '.05' });
    expect(data.earliestTap).toBeNull();
    expect(data.latestTap).toEqual({ clock: '11:42', meridiem: 'PM' });
    expect(data.topStation).toEqual({
      label: 'TOP STOP',
      value: 'FINCH GO BUS TERMINAL',
    });
    expect(data.topBusRoute).toEqual({
      label: 'TOP STREETCAR',
      value: '504 KING',
    });
    expect(data.personas).toEqual({
      label: 'YOUR PRESTO-NALITY',
      lines: ['TRANSIT NOMAD'],
    });
  });
});

describe('resolveShareUrl', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  function restoreWindow() {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }

  it('returns window.location.origin when running on an HTTP(S) page', () => {
    try {
      (globalThis as { window?: unknown }).window = {
        location: { origin: 'https://presto-wrapped.teamify.workers.dev' },
      };
      expect(resolveShareUrl()).toBe('https://presto-wrapped.teamify.workers.dev');

      (globalThis as { window?: unknown }).window = {
        location: { origin: 'https://prestowrapped.com' },
      };
      expect(resolveShareUrl()).toBe('https://prestowrapped.com');
    } finally {
      restoreWindow();
    }
  });

  it('falls back to DEFAULT_SHARE_URL when window or valid origin is unavailable', () => {
    expect(DEFAULT_SHARE_URL).toBe('https://prestowrapped.com');
    try {
      delete (globalThis as { window?: unknown }).window;
      expect(resolveShareUrl()).toBe(DEFAULT_SHARE_URL);

      (globalThis as { window?: unknown }).window = {
        location: { origin: 'null' },
      };
      expect(resolveShareUrl()).toBe(DEFAULT_SHARE_URL);
    } finally {
      restoreWindow();
    }
  });
});

describe('computeSuperscriptMetrics', () => {
  it('lifts dollar sign, cents, and meridiem proportionally using supPx instead of mainPx', () => {
    const fares = computeSuperscriptMetrics(530, 132, 0.52, 0.34);
    expect(fares).toEqual({ supPx: 69, supY: 507 });
    const faresCapTop = fares.supY - fares.supPx * 0.7;
    const mainCapTop = 530 - 132 * 0.7;
    expect(faresCapTop).toBeGreaterThan(mainCapTop);

    const clock = computeSuperscriptMetrics(820, 120, 0.42, 0.36);
    expect(clock).toEqual({ supPx: 50, supY: 802 });
    const clockCapTop = clock.supY - clock.supPx * 0.7;
    const clockMainCapTop = 820 - 120 * 0.7;
    expect(clockCapTop).toBeGreaterThan(clockMainCapTop);

    const compactFares = computeSuperscriptMetrics(530, 96, 0.52, 0.34);
    expect(compactFares).toEqual({ supPx: 50, supY: 513 });
  });
});

