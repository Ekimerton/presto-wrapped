import { describe, expect, it } from 'vitest';
import type { WrappedPeriodOption, WrappedSummary } from '@/wrappedStats.ts';
import {
  buildReadyWhimsyCopy,
  buildSyncingWhimsyCopy,
  getOnboardingChecklistSteps,
  getOnboardingYearLabel,
  resolveGetStartedPeriod,
} from './onboardingState.ts';

function makeSummary(overrides: Partial<WrappedSummary> = {}): WrappedSummary {
  return {
    period: 'year:2026',
    periodLabel: '2026 Year in Review',
    dateRangeLabel: 'Jan 1, 2026 – Dec 6, 2026',
    totalTrips: 310,
    totalTaps: 412,
    activeDays: 192,
    totalSpentCents: 112400,
    avgTripCents: 363,
    avgTapCents: 273,
    totalLoadedCents: 120000,
    loadCount: 12,
    freeTransferCount: 184,
    freeTransferPct: 45,
    estimatedTransferSavingsCents: 60720,
    uniqueStopsCount: 38,
    persona: { title: 'Daily Commuter', summary: 'Steady rider.' },
    modeBreakdown: [],
    topSubwayStations: [],
    mostRiddenSubwayLine: null,
    topBusRoutes: [],
    topBusStops: [],
    topStreetcarRoutes: [],
    topStreetcarStops: [],
    topTrips: [],
    topAgencies: [],
    topRoutes: [],
    monthlyBreakdown: [],
    busiestMonth: null,
    leastPopularMonth: null,
    weekdayBreakdown: [],
    busiestWeekday: null,
    hourlyBreakdown: [],
    overnightTaps: 4,
    timeOfDayBuckets: [],
    avgTimeOfDayLabel: '9:00 a.m.',
    peakHourLabel: '8 AM–9 AM',
    peakHourTrips: 60,
    longestStreak: null,
    busiestDay: null,
    mostExpensiveTrip: null,
    earliestTap: null,
    latestTap: null,
    ...overrides,
  };
}

describe('onboardingState helpers', () => {
  it('derives year labels from year periods and falls back to Eastern calendar year across UTC boundaries', () => {
    const dec31EasternUtc = Date.parse('2026-01-01T03:00:00Z'); // 10 PM ET on Dec 31, 2025
    const jan1EasternUtc = Date.parse('2026-01-01T06:00:00Z'); // 1 AM ET on Jan 1, 2026

    expect(getOnboardingYearLabel('year:2025', jan1EasternUtc)).toBe('2025');
    expect(getOnboardingYearLabel('all', dec31EasternUtc)).toBe('2025');
    expect(getOnboardingYearLabel('last-12m', jan1EasternUtc)).toBe('2026');
    expect(getOnboardingYearLabel(null, dec31EasternUtc)).toBe('2025');
    expect(getOnboardingYearLabel(null, jan1EasternUtc)).toBe('2026');
  });

  it('resolves the Get Started period to the current Eastern year even before November, falling back to latest year or defaultPeriod', () => {
    const april2026 = Date.parse('2026-04-15T16:00:00Z');
    const dec31EasternUtc = Date.parse('2026-01-01T03:00:00Z');
    const jan1EasternUtc = Date.parse('2026-01-01T06:00:00Z');

    const with2026And2025: WrappedPeriodOption[] = [
      { id: 'last-12m', label: 'Past 12 Months', tripCount: 40 },
      { id: 'year:2026', label: '2026', tripCount: 15 },
      { id: 'year:2025', label: '2025', tripCount: 25 },
      { id: 'all', label: 'All Time', tripCount: 40 },
    ];
    expect(resolveGetStartedPeriod(with2026And2025, 'year:2025', april2026)).toBe(
      'year:2026',
    );
    expect(
      resolveGetStartedPeriod(with2026And2025, 'year:2025', dec31EasternUtc),
    ).toBe('year:2025');
    expect(
      resolveGetStartedPeriod(with2026And2025, 'year:2025', jan1EasternUtc),
    ).toBe('year:2026');

    const only2024: WrappedPeriodOption[] = [
      { id: 'last-12m', label: 'Past 12 Months', tripCount: 0 },
      { id: 'year:2024', label: '2024', tripCount: 12 },
      { id: 'all', label: 'All Time', tripCount: 12 },
    ];
    expect(resolveGetStartedPeriod(only2024, 'all', april2026)).toBe('year:2024');

    const onlyAllTime: WrappedPeriodOption[] = [
      { id: 'last-12m', label: 'Past 12 Months', tripCount: 0 },
      { id: 'all', label: 'All Time', tripCount: 0 },
    ];
    expect(resolveGetStartedPeriod(onlyAllTime, 'all', april2026)).toBe('all');
  });

  it('builds syncing whimsy copy for demo mode, loaded counts, progress message, and default fallback', () => {
    expect(buildSyncingWhimsyCopy(null, 'demo', '2026')).toBe(
      'Staging sample 2026 TTC & GO Transit rides into your trip log…',
    );
    expect(
      buildSyncingWhimsyCopy(
        { stage: 'pages', message: 'Fetching...', eventsLoaded: 412 },
        'real',
        '2026',
      ),
    ).toBe(
      'Pulled 412 taps so far across TTC, GO Transit, and regional routes…',
    );
    expect(
      buildSyncingWhimsyCopy(
        { stage: 'auth', message: 'Signing in to PRESTO…' },
        'real',
        '2026',
      ),
    ).toBe('Signing in to PRESTO…');
    expect(buildSyncingWhimsyCopy(null, 'real', '2026')).toBe(
      'Connecting to PRESTO and pulling your tap history into one clean trip log…',
    );
  });

  it('builds ready whimsy copy matching overnight transfers, daytime transfers, zero transfers, and empty taps', () => {
    expect(buildReadyWhimsyCopy(makeSummary())).toBe(
      'We pulled 412 taps, 184 free transfers, and every late-night ride into one clean trip log.',
    );
    expect(
      buildReadyWhimsyCopy(
        makeSummary({ overnightTaps: 0, freeTransferCount: 52, uniqueStopsCount: 24 }),
      ),
    ).toBe(
      'We pulled 412 taps, 52 free transfers, and 24 unique stops into one clean trip log.',
    );
    expect(
      buildReadyWhimsyCopy(
        makeSummary({ overnightTaps: 0, freeTransferCount: 0, activeDays: 12 }),
      ),
    ).toBe(
      'We pulled 412 taps across 12 active days into one clean trip log.',
    );
    expect(buildReadyWhimsyCopy(makeSummary({ totalTaps: 0 }))).toBe(
      'Your PRESTO account is connected—no transit taps were found in this period.',
    );
  });

  it('tracks checklist steps across real sync stages, demo animation steps, and ready state', () => {
    expect(
      getOnboardingChecklistSteps({
        phase: 'syncing',
        mode: 'real',
        progress: { stage: 'auth', message: 'Signing in...' },
        demoStep: 0,
        summary: null,
        yearLabel: '2026',
      }),
    ).toEqual([
      {
        id: 'validate',
        label: 'Validating card at Union Station…',
        status: 'active',
        badge: 'LIVE',
      },
      {
        id: 'transfers',
        label: 'Counting your free 2-hour transfers…',
        status: 'pending',
        badge: 'NEXT',
      },
      {
        id: 'signs',
        label: 'Queuing your 2026 station signs…',
        status: 'pending',
        badge: 'WAIT',
      },
    ]);

    expect(
      getOnboardingChecklistSteps({
        phase: 'syncing',
        mode: 'real',
        progress: { stage: 'pages', message: 'Fetching', eventsLoaded: 250 },
        demoStep: 0,
        summary: null,
        yearLabel: '2026',
      }),
    ).toEqual([
      {
        id: 'validate',
        label: 'Validating card at Union Station…',
        status: 'done',
        badge: 'DONE',
      },
      {
        id: 'transfers',
        label: 'Pulling 250 taps & 2-hour transfers…',
        status: 'active',
        badge: 'LIVE',
      },
      {
        id: 'signs',
        label: 'Queuing your 2026 station signs…',
        status: 'pending',
        badge: 'WAIT',
      },
    ]);

    expect(
      getOnboardingChecklistSteps({
        phase: 'syncing',
        mode: 'real',
        progress: { stage: 'enrich', message: 'Resolving stops' },
        demoStep: 0,
        summary: null,
        yearLabel: '2026',
      }).map((s) => [s.status, s.badge]),
    ).toEqual([
      ['done', 'DONE'],
      ['done', 'DONE'],
      ['active', 'LIVE'],
    ]);

    expect(
      getOnboardingChecklistSteps({
        phase: 'syncing',
        mode: 'demo',
        progress: null,
        demoStep: 0,
        summary: null,
        yearLabel: '2026',
      }).map((s) => [s.status, s.badge]),
    ).toEqual([
      ['active', 'LIVE'],
      ['pending', 'NEXT'],
      ['pending', 'WAIT'],
    ]);

    expect(
      getOnboardingChecklistSteps({
        phase: 'syncing',
        mode: 'demo',
        progress: null,
        demoStep: 1,
        summary: null,
        yearLabel: '2026',
      }).map((s) => [s.status, s.badge]),
    ).toEqual([
      ['done', 'DONE'],
      ['active', 'LIVE'],
      ['pending', 'WAIT'],
    ]);

    expect(
      getOnboardingChecklistSteps({
        phase: 'syncing',
        mode: 'demo',
        progress: null,
        demoStep: 2,
        summary: null,
        yearLabel: '2026',
      }).map((s) => [s.status, s.badge]),
    ).toEqual([
      ['done', 'DONE'],
      ['done', 'DONE'],
      ['active', 'LIVE'],
    ]);

    expect(
      getOnboardingChecklistSteps({
        phase: 'ready',
        mode: 'real',
        progress: null,
        demoStep: 3,
        summary: makeSummary(),
        yearLabel: '2026',
      }),
    ).toEqual([
      {
        id: 'validate',
        label: 'Validating card at Union Station…',
        status: 'done',
        badge: 'DONE',
      },
      {
        id: 'transfers',
        label: 'Counting 184 free 2-hour transfers…',
        status: 'done',
        badge: 'DONE',
      },
      {
        id: 'signs',
        label: 'Queuing your 2026 station signs…',
        status: 'done',
        badge: 'READY',
      },
    ]);
  });
});
