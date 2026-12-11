import { describe, expect, it } from 'vitest';
import type { WrappedSummary } from '@/wrappedStats.ts';
import {
  buildReadyWhimsyCopy,
  buildSyncingWhimsyCopy,
  getOnboardingChecklistSteps,
  getOnboardingYearLabel,
  getSyncCardFillTarget,
  resolveGetStartedPeriod,
  resolveOnboardingViewState,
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
    secondaryPersona: { title: 'Subway Regular', summary: 'Steady subway rider.' },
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

  it('always resolves Get Started period to the current Eastern calendar year regardless of month or available rides', () => {
    const april2026 = Date.parse('2026-04-15T16:00:00Z');
    const dec2026 = Date.parse('2026-12-07T05:00:00Z');
    const dec31EasternUtc = Date.parse('2026-01-01T03:00:00Z');
    const jan1EasternUtc = Date.parse('2026-01-01T06:00:00Z');

    expect(resolveGetStartedPeriod(april2026)).toBe('year:2026');
    expect(resolveGetStartedPeriod(dec2026)).toBe('year:2026');
    expect(resolveGetStartedPeriod(dec31EasternUtc)).toBe('year:2025');
    expect(resolveGetStartedPeriod(jan1EasternUtc)).toBe('year:2026');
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
        progress: { stage: 'cards', message: 'Found 1 card…' },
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
        label: 'Counting your free 2-hour transfers…',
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

  it('computes monotonic fill-in targets across real sync stages and demo steps', () => {
    const auth = getSyncCardFillTarget({
      phase: 'syncing',
      mode: 'real',
      progress: { stage: 'auth', message: 'Signing in...' },
      demoStep: 0,
    });
    const cards = getSyncCardFillTarget({
      phase: 'syncing',
      mode: 'real',
      progress: { stage: 'cards', message: 'Loading cards...' },
      demoStep: 0,
    });
    const page1 = getSyncCardFillTarget({
      phase: 'syncing',
      mode: 'real',
      progress: { stage: 'pages', message: 'Fetching', pagesFetched: 1, eventsLoaded: 80 },
      demoStep: 0,
    });
    const page5 = getSyncCardFillTarget({
      phase: 'syncing',
      mode: 'real',
      progress: { stage: 'pages', message: 'Fetching', pagesFetched: 5, eventsLoaded: 400 },
      demoStep: 0,
    });
    const enrich = getSyncCardFillTarget({
      phase: 'syncing',
      mode: 'real',
      progress: { stage: 'enrich', message: 'Resolving stops' },
      demoStep: 0,
    });
    const ready = getSyncCardFillTarget({
      phase: 'ready',
      mode: 'real',
      progress: null,
      demoStep: 3,
    });

    expect(auth.minProgress).toBeGreaterThan(0);
    expect(auth.minProgress).toBeLessThan(cards.minProgress);
    expect(cards.minProgress).toBeLessThan(page1.minProgress);
    expect(page1.minProgress).toBeLessThan(page5.minProgress);
    expect(page5.minProgress).toBeLessThan(enrich.minProgress);
    expect(enrich.minProgress).toBeLessThan(1);

    for (const target of [auth, cards, page1, page5, enrich]) {
      expect(target.minProgress).toBeLessThanOrEqual(target.ceilingProgress);
      expect(target.ceilingProgress).toBeLessThan(1);
    }

    expect(ready).toEqual({ minProgress: 1, ceilingProgress: 1 });

    const demo0 = getSyncCardFillTarget({ phase: 'syncing', mode: 'demo', progress: null, demoStep: 0 });
    const demo1 = getSyncCardFillTarget({ phase: 'syncing', mode: 'demo', progress: null, demoStep: 1 });
    const demo2 = getSyncCardFillTarget({ phase: 'syncing', mode: 'demo', progress: null, demoStep: 2 });
    const demoReady = getSyncCardFillTarget({ phase: 'ready', mode: 'demo', progress: null, demoStep: 3 });

    expect(demo0.minProgress).toBeLessThan(demo1.minProgress);
    expect(demo1.minProgress).toBeLessThan(demo2.minProgress);
    expect(demo2.ceilingProgress).toBeLessThan(1);
    expect(demoReady).toEqual({ minProgress: 1, ceilingProgress: 1 });
  });

  it('keeps initial auth loading on the login screen until cards are validated', () => {
    expect(
      resolveOnboardingViewState({
        hasDataset: false,
        isSyncing: false,
        syncProgress: null,
      }),
    ).toEqual({ mode: 'login', isAuthenticating: false });

    expect(
      resolveOnboardingViewState({
        hasDataset: false,
        isSyncing: true,
        syncProgress: null,
      }),
    ).toEqual({ mode: 'login', isAuthenticating: true });

    expect(
      resolveOnboardingViewState({
        hasDataset: false,
        isSyncing: true,
        syncProgress: { stage: 'auth', message: 'Signing in to PRESTO…' },
      }),
    ).toEqual({ mode: 'login', isAuthenticating: true });

    expect(
      resolveOnboardingViewState({
        hasDataset: false,
        isSyncing: true,
        syncProgress: { stage: 'cards', message: 'Found 1 card…' },
      }),
    ).toEqual({ mode: 'syncing', isAuthenticating: false });

    for (const stage of ['pages', 'backfill', 'enrich'] as const) {
      expect(
        resolveOnboardingViewState({
          hasDataset: false,
          isSyncing: true,
          syncProgress: { stage, message: 'Loading…' },
        }),
      ).toEqual({ mode: 'syncing', isAuthenticating: false });
    }

    expect(
      resolveOnboardingViewState({
        hasDataset: true,
        isSyncing: false,
        syncProgress: null,
      }),
    ).toEqual({ mode: 'ready', isAuthenticating: false });

    expect(
      resolveOnboardingViewState({
        hasDataset: true,
        isSyncing: true,
        syncProgress: { stage: 'auth', message: 'Signing in to PRESTO…' },
      }),
    ).toEqual({ mode: 'syncing', isAuthenticating: false });
  });
});
