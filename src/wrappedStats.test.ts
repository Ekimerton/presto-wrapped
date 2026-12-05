import { describe, expect, it } from 'vitest';
import type { PrestoEvent } from './types.ts';
import {
  computeWrappedSummary,
  getAvailableWrappedPeriods,
  getDefaultWrappedPeriod,
} from './wrappedStats.ts';

function makeEvent(
  overrides: Partial<PrestoEvent> & { id: string; time: string },
): PrestoEvent {
  return {
    cardId: 'card-1',
    cardNumber: '312401 0000 1234 004',
    discriminator: 'Usage',
    type: 'Fare Payment',
    category: 'ride',
    agency: 'Toronto Transit Commission',
    location: 'ST GEORGE STATION',
    amountCents: 330,
    balanceCents: 2000,
    ...overrides,
  };
}

function localIso(
  year: number,
  month1to12: number,
  day: number,
  hour: number,
  minute = 0,
): string {
  return new Date(year, month1to12 - 1, day, hour, minute, 0, 0).toISOString();
}

describe('wrappedStats', () => {
  it('picks sensible default periods for Dec, Feb, and fallback windows', () => {
    const events2025And2026 = [
      makeEvent({ id: 'a', time: localIso(2025, 10, 12, 9, 0) }),
      makeEvent({ id: 'b', time: localIso(2026, 3, 5, 9, 0) }),
    ];

    expect(
      getDefaultWrappedPeriod(events2025And2026, new Date(2026, 11, 4, 12, 0)),
    ).toBe('year:2026');

    expect(
      getDefaultWrappedPeriod(events2025And2026, new Date(2026, 1, 15, 12, 0)),
    ).toBe('year:2025');

    const recentOnly2026 = [
      makeEvent({ id: 'c', time: localIso(2026, 2, 10, 8, 30) }),
    ];
    expect(
      getDefaultWrappedPeriod(recentOnly2026, new Date(2026, 2, 1, 12, 0)),
    ).toBe('last-12m');

    const oldOnly2023 = [
      makeEvent({ id: 'd', time: localIso(2023, 6, 1, 8, 30) }),
    ];
    expect(
      getDefaultWrappedPeriod(oldOnly2023, new Date(2026, 2, 1, 12, 0)),
    ).toBe('all');

    const periods = getAvailableWrappedPeriods(
      events2025And2026,
      new Date(2026, 11, 4, 12, 0),
    );
    expect(periods.map((p) => p.id)).toEqual([
      'last-12m',
      'year:2026',
      'year:2025',
      'all',
    ]);
  });

  it('pairs GO tap-on/tap-off into one trip and excludes free transfers from trip count', () => {
    const events: PrestoEvent[] = [
      makeEvent({
        id: 'go-on',
        time: localIso(2026, 5, 12, 17, 10),
        agency: 'GO Transit',
        location: 'UNION STATION RAIL',
        tapOnLocation: 'UNION STATION RAIL',
        tapPhase: 'tap-on',
        route: 'Lakeshore West',
        amountCents: 440,
      }),
      makeEvent({
        id: 'go-off',
        time: localIso(2026, 5, 12, 17, 45),
        agency: 'GO Transit',
        type: 'Tap Off',
        location: 'PORT CREDIT GO',
        tapOffLocation: 'PORT CREDIT GO',
        tapPhase: 'tap-off',
        route: 'Lakeshore West',
        amountCents: 185,
      }),
      makeEvent({
        id: 'ttc-ride',
        time: localIso(2026, 5, 13, 8, 30),
        agency: 'Toronto Transit Commission',
        location: 'TMU STATION',
        tapOnLocation: 'TMU STATION',
        tapPhase: 'tap-on',
        route: 'Line 1 Yonge-University',
        amountCents: 330,
      }),
      makeEvent({
        id: 'ttc-xfer',
        time: localIso(2026, 5, 13, 9, 5),
        category: 'transfer',
        type: 'Free Transfer',
        agency: 'Toronto Transit Commission',
        location: 'ST GEORGE STATION',
        tapOnLocation: 'ST GEORGE STATION',
        tapPhase: 'tap-on',
        amountCents: 0,
      }),
    ];

    const summary = computeWrappedSummary(
      events,
      'year:2026',
      new Date(2026, 11, 4, 12, 0),
    );

    expect(summary.totalTrips).toBe(2);
    expect(summary.totalTaps).toBe(4);
    expect(summary.totalSpentCents).toBe(955);
    expect(summary.avgTripCents).toBe(478);
    expect(summary.freeTransferCount).toBe(1);
    expect(summary.freeTransferPct).toBe(25);
    expect(summary.estimatedTransferSavingsCents).toBe(330);
    expect(summary.mostExpensiveTrip?.label).toBe(
      'UNION STATION RAIL → PORT CREDIT GO',
    );
    expect(summary.mostExpensiveTrip?.spentCents).toBe(625);
    expect(summary.topTrips.map((t) => t.label)).toContain(
      'UNION STATION RAIL → PORT CREDIT GO',
    );
    expect(summary.uniqueStopsCount).toBe(4);
  });

  it('computes rankings, fallback locationId stops, DST streaks, earliest/latest taps, and persona', () => {
    const events: PrestoEvent[] = [
      // Consecutive DST streak: Mar 7, 8 (DST), 9, 10 -> 4 days
      makeEvent({
        id: 's1',
        time: localIso(2026, 3, 7, 7, 15),
        location: 'Toronto Transit Commission',
        rawDetails: { 'deviceInfo.deviceTopology.locationId': '18511' },
        route: 'Line 1 Yonge-University',
        amountCents: 330,
      }),
      makeEvent({
        id: 's2',
        time: localIso(2026, 3, 8, 8, 10),
        location: 'Toronto Transit Commission',
        rawDetails: { 'deviceInfo.deviceTopology.locationId': '18511' },
        route: 'Line 1 Yonge-University',
        amountCents: 330,
      }),
      makeEvent({
        id: 's3',
        time: localIso(2026, 3, 9, 8, 20),
        location: 'TMU STATION',
        tapOnLocation: 'TMU STATION',
        route: 'Line 1 Yonge-University',
        amountCents: 330,
      }),
      makeEvent({
        id: 's4a',
        time: localIso(2026, 3, 10, 6, 40),
        agency: 'York Region Transit',
        location: 'ESNA PARK DR STOP # 1319',
        tapOnLocation: 'ESNA PARK DR STOP # 1319',
        amountCents: 400,
      }),
      makeEvent({
        id: 's4b',
        time: localIso(2026, 3, 10, 18, 15),
        agency: 'MiWay',
        location: 'SQUARE ONE TERMINAL',
        tapOnLocation: 'SQUARE ONE TERMINAL',
        amountCents: 340,
      }),
      // Late-night post-midnight tap + generic ride without locationId
      makeEvent({
        id: 'late-1',
        time: localIso(2026, 4, 2, 0, 35),
        location: 'Toronto Transit Commission',
        amountCents: 330,
      }),
      makeEvent({
        id: 'late-0',
        time: localIso(2026, 4, 1, 23, 10),
        location: 'OSSINGTON STATION',
        tapOnLocation: 'OSSINGTON STATION',
        amountCents: 330,
      }),
      makeEvent({
        id: 'load-1',
        category: 'load',
        type: 'Instant Load',
        discriminator: 'Load',
        agency: 'PRESTO System',
        location: 'PRESTO App',
        time: localIso(2026, 3, 7, 6, 0),
        amountCents: 2500,
      }),
    ];

    const summary = computeWrappedSummary(
      events,
      'year:2026',
      new Date(2026, 11, 4, 12, 0),
    );

    expect(summary.totalTrips).toBe(7);
    expect(summary.loadCount).toBe(1);
    expect(summary.totalLoadedCents).toBe(2500);
    expect(summary.topTrips[0].label).toBe('Stop #18511 (Toronto Transit Commission)');
    expect(summary.topTrips[0].count).toBe(2);
    expect(summary.longestStreak?.days).toBe(4);
    expect(summary.busiestDay?.trips).toBe(2);
    expect(summary.busiestDay?.spentCents).toBe(740);
    expect(summary.busiestMonth?.key).toBe('2026-03');
    expect(summary.busiestMonth?.trips).toBe(5);
    expect(summary.leastPopularMonth?.key).toBe('2026-04');
    expect(summary.persona.title).toBe('Regional Connector');
    expect(summary.earliestTap?.label).toBe('ESNA PARK DR STOP # 1319');
    expect(summary.latestTap?.timeLabel).toMatch(/12:35/);
    // Excludes the generic "Toronto Transit Commission Ride"
    expect(summary.uniqueStopsCount).toBe(5);
  });

  it('classifies all 5 transit modes including GO Bus vs GO Train and UP Express', () => {
    const events: PrestoEvent[] = [
      makeEvent({
        id: 'sub-1',
        time: localIso(2026, 6, 1, 8, 15),
        location: 'KIPLING STATION',
        amountCents: 330,
      }),
      makeEvent({
        id: 'bus-ttc',
        time: localIso(2026, 6, 1, 8, 45),
        category: 'transfer',
        type: 'Free Transfer',
        location: '29 DUFFERIN - Dufferin St at Queen St W',
        amountCents: 0,
      }),
      makeEvent({
        id: 'bus-go',
        time: localIso(2026, 6, 2, 9, 10),
        agency: 'GO Transit',
        route: '21 Milton',
        location: 'SQUARE ONE GO BUS TERMINAL',
        tapOnLocation: 'SQUARE ONE GO BUS TERMINAL',
        tapPhase: 'tap-on',
        amountCents: 540,
      }),
      makeEvent({
        id: 'sc-1',
        time: localIso(2026, 6, 3, 14, 20),
        route: '504 KING',
        location: 'KING ST W AT SPADINA AVE',
        tapOnLocation: 'KING ST W AT SPADINA AVE',
        amountCents: 330,
      }),
      makeEvent({
        id: 'go-train-1',
        time: localIso(2026, 6, 4, 17, 30),
        agency: 'GO Transit',
        route: 'Lakeshore East',
        location: 'UNION STATION RAIL',
        tapOnLocation: 'UNION STATION RAIL',
        tapPhase: 'tap-on',
        amountCents: 680,
      }),
      makeEvent({
        id: 'upx-1',
        time: localIso(2026, 6, 5, 21, 5),
        agency: 'UP Express',
        route: 'UP Express',
        location: 'UNION STATION → PEARSON TERMINAL 1',
        tapOnLocation: 'UNION STATION',
        tapOffLocation: 'PEARSON TERMINAL 1',
        tapPhase: 'trip',
        amountCents: 925,
      }),
    ];

    const summary = computeWrappedSummary(
      events,
      'year:2026',
      new Date(2026, 11, 4, 12, 0),
    );

    const byId = Object.fromEntries(
      summary.modeBreakdown.map((m) => [m.id, m]),
    );
    expect(byId.subway.taps).toBe(1);
    expect(byId.subway.spentCents).toBe(330);
    expect(byId.bus.taps).toBe(2);
    expect(byId.bus.spentCents).toBe(540);
    expect(byId.streetcar.taps).toBe(1);
    expect(byId['go-train'].taps).toBe(1);
    expect(byId['up-express'].taps).toBe(1);
    expect(byId['up-express'].spentCents).toBe(925);

    // Since only June has taps, leastPopularMonth should be null
    expect(summary.busiestMonth?.key).toBe('2026-06');
    expect(summary.leastPopularMonth).toBeNull();
  });

  it('infers top 5 subway stations + #1 line without route metadata and parses <ROUTE> - <STOP> for top 5 bus/streetcar lists', () => {
    const subwayStations = [
      'KIPLING STATION',
      'KIPLING STATION',
      'OSSINGTON STATION',
      'OSSINGTON STATION',
      'DUFFERIN STATION',
      'BROADVIEW STATION',
      'PAPE STATION',
      'FINCH STATION',
    ];
    const events: PrestoEvent[] = [
      ...subwayStations.map((station, i) =>
        makeEvent({
          id: `sub-${i}`,
          time: localIso(2026, 7, 1 + Math.floor(i / 2), 9, 10 + i),
          location: station,
          amountCents: 330,
        }),
      ),
      // 6 distinct bus routes (two rides on 29 DUFFERIN) without tapOnLocation so <ROUTE> - <STOP> parses
      ...[
        '29 DUFFERIN - Dufferin St at Queen St W',
        '29 DUFFERIN - Dufferin St at Queen St W',
        '7 BATHURST - Bathurst St at College St',
        '53 STEELES EAST - Finch Bus Terminal',
        '32 EGLINTON WEST - Eglinton West Bus Bay',
        '109 MEADOWVALE - Meadowvale Town Centre',
        '24 VICTORIA PARK - Victoria Park Bus Bay',
      ].map((loc, i) =>
        makeEvent({
          id: `bus-${i}`,
          time: localIso(2026, 7, 10 + i, 12, i),
          location: loc,
          amountCents: 330,
        }),
      ),
      // 6 distinct streetcar routes/stops
      ...[
        '504 KING - King St W at University Ave',
        '504 KING - King St W at University Ave',
        '501 QUEEN - Queen St W at Spadina Ave',
        '505 DUNDAS - Dundas St W at Bay St',
        '506 CARLTON - College St at Yonge St',
        '510 SPADINA - Spadina Stn Loop',
        '512 ST CLAIR - St Clair West Stn Loop',
      ].map((loc, i) =>
        makeEvent({
          id: `sc-${i}`,
          time: localIso(2026, 8, 1 + i, 18, i),
          location: loc,
          amountCents: 330,
        }),
      ),
    ];

    const summary = computeWrappedSummary(
      events,
      'year:2026',
      new Date(2026, 11, 4, 12, 0),
    );

    expect(summary.topSubwayStations).toHaveLength(5);
    expect(summary.topSubwayStations[0].label).toBe('KIPLING STATION');
    expect(summary.topSubwayStations[0].count).toBe(2);
    expect(summary.mostRiddenSubwayLine?.label).toBe('Line 2 Bloor-Danforth');

    expect(summary.topBusRoutes).toHaveLength(5);
    expect(summary.topBusRoutes[0].label).toBe('29 DUFFERIN');
    expect(summary.topBusRoutes[0].count).toBe(2);
    expect(summary.topBusStops).toHaveLength(5);
    expect(summary.topBusStops[0].label).toBe('Dufferin St at Queen St W');

    expect(summary.topStreetcarRoutes).toHaveLength(5);
    expect(summary.topStreetcarRoutes[0].label).toBe('504 KING');
    expect(summary.topStreetcarRoutes[0].count).toBe(2);
    expect(summary.topStreetcarStops).toHaveLength(5);
    expect(summary.topStreetcarStops[0].label).toBe('King St W at University Ave');

    expect(summary.busiestMonth?.key).toBe('2026-07');
    expect(summary.leastPopularMonth?.key).toBe('2026-08');
  });

  it('computes circular average time across midnight and time-of-day tap buckets', () => {
    const events: PrestoEvent[] = [
      // Two taps straddling midnight -> circular average 12:00 AM
      makeEvent({
        id: 't-late-1',
        time: localIso(2026, 9, 1, 23, 30),
        location: 'OSSINGTON STATION',
      }),
      makeEvent({
        id: 't-late-2',
        time: localIso(2026, 9, 2, 0, 30),
        location: 'OSSINGTON STATION',
      }),
    ];

    const midnightSummary = computeWrappedSummary(
      events,
      'year:2026',
      new Date(2026, 11, 4, 12, 0),
    );
    expect(midnightSummary.avgTimeOfDayLabel).toMatch(/12:00/);

    const bucketEvents: PrestoEvent[] = [
      makeEvent({ id: 'b-early', time: localIso(2026, 9, 3, 7, 15) }),
      makeEvent({ id: 'b-mid', time: localIso(2026, 9, 3, 13, 0) }),
      makeEvent({ id: 'b-eve', time: localIso(2026, 9, 3, 18, 45) }),
      makeEvent({ id: 'b-late', time: localIso(2026, 9, 3, 22, 10) }),
      makeEvent({
        id: 'b-late-xfer',
        time: localIso(2026, 9, 3, 22, 35),
        category: 'transfer',
        type: 'Free Transfer',
        amountCents: 0,
      }),
    ];

    const bucketSummary = computeWrappedSummary(
      bucketEvents,
      'year:2026',
      new Date(2026, 11, 4, 12, 0),
    );
    const byBucket = Object.fromEntries(
      bucketSummary.timeOfDayBuckets.map((b) => [b.id, b.taps]),
    );
    expect(byBucket).toEqual({
      'early-day': 1,
      'mid-day': 1,
      evening: 1,
      late: 2,
    });
    const bucketSum = bucketSummary.timeOfDayBuckets.reduce(
      (sum, b) => sum + b.taps,
      0,
    );
    expect(bucketSum).toBe(bucketSummary.totalTaps);
  });

  it('returns clean zeroed summary for empty or loads-only datasets without NaN', () => {
    const loadsOnly: PrestoEvent[] = [
      makeEvent({
        id: 'l1',
        category: 'load',
        discriminator: 'Load',
        type: 'Autoload',
        agency: 'PRESTO System',
        location: 'Auto Reload',
        time: localIso(2026, 7, 1, 10, 0),
        amountCents: 2000,
      }),
    ];

    const empty = computeWrappedSummary(
      [],
      'year:2026',
      new Date(2026, 11, 4, 12, 0),
    );
    expect(empty.totalTrips).toBe(0);
    expect(empty.totalTaps).toBe(0);
    expect(empty.avgTripCents).toBe(0);
    expect(empty.avgTapCents).toBe(0);
    expect(empty.freeTransferPct).toBe(0);
    expect(empty.avgTimeOfDayLabel).toBeNull();
    expect(empty.leastPopularMonth).toBeNull();
    expect(empty.topTrips).toEqual([]);
    expect(empty.persona.title).toBe('Ready to Ride');

    const loadSummary = computeWrappedSummary(
      loadsOnly,
      'year:2026',
      new Date(2026, 11, 4, 12, 0),
    );
    expect(loadSummary.totalTrips).toBe(0);
    expect(loadSummary.totalTaps).toBe(0);
    expect(loadSummary.totalSpentCents).toBe(0);
    expect(loadSummary.totalLoadedCents).toBe(2000);
    expect(loadSummary.loadCount).toBe(1);
    expect(Number.isNaN(loadSummary.avgTripCents)).toBe(false);
    expect(Number.isNaN(loadSummary.avgTapCents)).toBe(false);
    expect(Number.isNaN(loadSummary.freeTransferPct)).toBe(false);
  });

  it('counts $0.00 non-tap-off ride usages as free transfers while pairing $0.00 tap-off into its trip', () => {
    const events: PrestoEvent[] = [
      makeEvent({
        id: 'go-on',
        time: localIso(2026, 6, 10, 8, 0),
        agency: 'GO Transit',
        location: 'UNION STATION RAIL',
        tapOnLocation: 'UNION STATION RAIL',
        tapPhase: 'tap-on',
        amountCents: 440,
      }),
      makeEvent({
        id: 'go-off-zero',
        time: localIso(2026, 6, 10, 8, 35),
        agency: 'GO Transit',
        type: 'Tap Off',
        location: 'EXHIBITION GO',
        tapOffLocation: 'EXHIBITION GO',
        tapPhase: 'tap-off',
        amountCents: 0,
      }),
      makeEvent({
        id: 'ttc-zero-ride',
        time: localIso(2026, 6, 10, 8, 45),
        category: 'ride',
        type: 'Fare Payment',
        agency: 'Toronto Transit Commission',
        location: '509 HARBOURFRONT - Exhibition Loop',
        tapOnLocation: 'Exhibition Loop',
        tapPhase: 'tap-on',
        amountCents: 0,
      }),
    ];

    const summary = computeWrappedSummary(
      events,
      'year:2026',
      new Date(2026, 11, 4, 12, 0),
    );

    expect(summary.totalTrips).toBe(1);
    expect(summary.totalTaps).toBe(3);
    expect(summary.totalSpentCents).toBe(440);
    expect(summary.freeTransferCount).toBe(1);
    expect(summary.freeTransferPct).toBe(33.3);
    expect(summary.estimatedTransferSavingsCents).toBe(330);
    expect(summary.mostExpensiveTrip?.label).toBe(
      'UNION STATION RAIL → EXHIBITION GO',
    );
  });
});
