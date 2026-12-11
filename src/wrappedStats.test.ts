import { describe, expect, it } from 'vitest';
import {
  easternWallClockToDate,
  easternWallClockToIso,
  formatEasternFullTimestamp,
  formatEasternTime,
} from './lib/easternTime.ts';
import type { PrestoEvent } from './types.ts';
import {
  classifyTransitMode,
  computeWrappedSummary,
  getAvailableWrappedPeriods,
  getDefaultWrappedPeriod,
  getSubwayLineNumbersForStation,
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
  return easternWallClockToIso(year, month1to12, day, hour, minute);
}

describe('wrappedStats', () => {
  it('picks sensible default periods for Dec, Feb, and fallback windows', () => {
    const events2025And2026 = [
      makeEvent({ id: 'a', time: localIso(2025, 10, 12, 9, 0) }),
      makeEvent({ id: 'b', time: localIso(2026, 3, 5, 9, 0) }),
    ];

    expect(
      getDefaultWrappedPeriod(
        events2025And2026,
        easternWallClockToDate(2026, 12, 4, 12, 0),
      ),
    ).toBe('year:2026');

    expect(
      getDefaultWrappedPeriod(
        events2025And2026,
        easternWallClockToDate(2026, 2, 15, 12, 0),
      ),
    ).toBe('year:2025');

    const recentOnly2026 = [
      makeEvent({ id: 'c', time: localIso(2026, 2, 10, 8, 30) }),
    ];
    expect(
      getDefaultWrappedPeriod(
        recentOnly2026,
        easternWallClockToDate(2026, 3, 1, 12, 0),
      ),
    ).toBe('last-12m');

    const oldOnly2023 = [
      makeEvent({ id: 'd', time: localIso(2023, 6, 1, 8, 30) }),
    ];
    expect(
      getDefaultWrappedPeriod(
        oldOnly2023,
        easternWallClockToDate(2026, 3, 1, 12, 0),
      ),
    ).toBe('all');

    const periods = getAvailableWrappedPeriods(
      events2025And2026,
      easternWallClockToDate(2026, 12, 4, 12, 0),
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
      easternWallClockToDate(2026, 12, 4, 12, 0),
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
      easternWallClockToDate(2026, 12, 4, 12, 0),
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
      easternWallClockToDate(2026, 12, 4, 12, 0),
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
      easternWallClockToDate(2026, 12, 4, 12, 0),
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
      easternWallClockToDate(2026, 12, 4, 12, 0),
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
      easternWallClockToDate(2026, 12, 4, 12, 0),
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

  it('computes hour-by-hour TTC operating-hours buckets (6 AM–2 AM) and tracks Blue Night overnight taps', () => {
    const events: PrestoEvent[] = [
      makeEvent({ id: 'h-6am', time: localIso(2026, 9, 4, 6, 15) }),
      makeEvent({ id: 'h-8am-1', time: localIso(2026, 9, 4, 8, 30) }),
      makeEvent({ id: 'h-8am-2', time: localIso(2026, 9, 4, 8, 45) }),
      makeEvent({ id: 'h-5pm', time: localIso(2026, 9, 4, 17, 20) }),
      makeEvent({ id: 'h-12am', time: localIso(2026, 9, 5, 0, 15) }),
      makeEvent({ id: 'h-1am', time: localIso(2026, 9, 5, 1, 25) }),
      makeEvent({ id: 'h-3am-bn', time: localIso(2026, 9, 5, 3, 10) }),
      makeEvent({ id: 'h-5am-bn', time: localIso(2026, 9, 5, 5, 30) }),
    ];

    const summary = computeWrappedSummary(
      events,
      'year:2026',
      easternWallClockToDate(2026, 12, 4, 12, 0),
    );

    expect(summary.hourlyBreakdown).toHaveLength(20);
    expect(summary.hourlyBreakdown[0]).toMatchObject({
      hour: 6,
      label: '6 AM',
      range: '6 AM–7 AM',
      taps: 1,
    });
    expect(summary.hourlyBreakdown[19]).toMatchObject({
      hour: 1,
      label: '1 AM',
      range: '1 AM–2 AM',
      taps: 1,
    });

    const byHour = Object.fromEntries(
      summary.hourlyBreakdown.map((b) => [b.hour, b.taps]),
    );
    expect(byHour[6]).toBe(1);
    expect(byHour[8]).toBe(2);
    expect(byHour[17]).toBe(1);
    expect(byHour[0]).toBe(1);
    expect(byHour[1]).toBe(1);
    expect(summary.overnightTaps).toBe(2);

    const hourlySum = summary.hourlyBreakdown.reduce((s, b) => s + b.taps, 0);
    expect(hourlySum + summary.overnightTaps).toBe(summary.totalTaps);
    expect(summary.peakHourLabel).toBe('8 AM–9 AM');
    expect(summary.peakHourTrips).toBe(2);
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
      easternWallClockToDate(2026, 12, 4, 12, 0),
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
      easternWallClockToDate(2026, 12, 4, 12, 0),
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
      easternWallClockToDate(2026, 12, 4, 12, 0),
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

  it('accurately classifies real-world TTC subway, streetcar, bus, GO, and unclassified taps', () => {
    // BAY STATION must not trigger bus bay detection; entrance suffixes & aliases must classify as subway
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-bay',
          time: localIso(2026, 6, 1, 9, 0),
          location: 'BAY STATION',
          tapOnLocation: 'BAY STATION',
        }),
      ),
    ).toBe('subway');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-stgeorge-entrance',
          time: localIso(2026, 6, 1, 9, 5),
          location: 'ST GEORGE STATION - NORTH ENTRANCE',
          tapOnLocation: 'ST GEORGE STATION - NORTH ENTRANCE',
        }),
      ),
    ).toBe('subway');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-bloor',
          time: localIso(2026, 6, 1, 9, 10),
          location: 'BLOOR STATION',
          tapOnLocation: 'BLOOR STATION',
        }),
      ),
    ).toBe('subway');

    // Streetcar branch letters & night routes
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-504a',
          time: localIso(2026, 6, 1, 10, 0),
          location: '504A KING - KING ST W AT SPADINA AVE',
          tapOnLocation: '504A KING - KING ST W AT SPADINA AVE',
        }),
      ),
    ).toBe('streetcar');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-303',
          time: localIso(2026, 6, 1, 2, 0),
          route: '303 KINGSTON RD',
          location: 'KINGSTON RD AT VICTORIA PARK AVE',
        }),
      ),
    ).toBe('streetcar');

    // Replacement buses, street/stop numbers containing 504, Brampton Züm 501, Transitway stations, and bus bays -> bus
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-504-rep-bus',
          time: localIso(2026, 6, 1, 11, 0),
          route: '504 KING REPLACEMENT BUS',
          location: 'KING ST W AT SPADINA AVE',
        }),
      ),
    ).toBe('bus');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-501b-bus',
          time: localIso(2026, 6, 1, 11, 5),
          location: '501B BUS - QUEEN ST E AT BROADVIEW AVE',
        }),
      ),
    ).toBe('bus');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-29-504addr',
          time: localIso(2026, 6, 1, 11, 10),
          location: '29 DUFFERIN - 504 Dufferin St',
        }),
      ),
    ).toBe('bus');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-504-bloor',
          time: localIso(2026, 6, 1, 11, 15),
          location: '504 Bloor St W',
        }),
      ),
    ).toBe('bus');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-stop-504',
          time: localIso(2026, 6, 1, 11, 20),
          location: 'King St W Stop # 504',
        }),
      ),
    ).toBe('bus');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-zum-501',
          time: localIso(2026, 6, 1, 11, 25),
          agency: 'Brampton Transit',
          route: '501 Züm Queen',
          location: 'Bramalea Terminal',
        }),
      ),
    ).toBe('bus');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-renforth',
          time: localIso(2026, 6, 1, 11, 30),
          location: 'Renforth Station',
        }),
      ),
    ).toBe('bus');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-bathurst-bay',
          time: localIso(2026, 6, 1, 11, 35),
          location: 'BATHURST STATION BUS BAY',
        }),
      ),
    ).toBe('bus');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-kipling-bay4',
          time: localIso(2026, 6, 1, 11, 40),
          location: 'KIPLING STATION BAY 4',
        }),
      ),
    ).toBe('bus');

    // Synthetic Stop #<id> with no route or mode clue -> other
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-synthetic-stop',
          time: localIso(2026, 6, 1, 12, 0),
          location: 'Toronto Transit Commission',
          rawDetails: { 'deviceInfo.deviceTopology.locationId': '18511' },
        }),
      ),
    ).toBe('other');

    // Ambiguous numeric rawDetails do not override clear subway or GO train stops
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-raw-0-subway',
          time: localIso(2026, 6, 1, 12, 5),
          location: 'ST GEORGE STATION',
          rawDetails: { mode: '0' },
        }),
      ),
    ).toBe('subway');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-raw-2-go-train',
          time: localIso(2026, 6, 1, 12, 10),
          agency: 'GO Transit',
          location: 'UNION STATION RAIL',
          rawDetails: { serviceType: '2' },
        }),
      ),
    ).toBe('go-train');

    // GO Bus vs GO Train stops
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-go-sq1',
          time: localIso(2026, 6, 1, 13, 0),
          agency: 'GO Transit',
          location: 'Square One GO',
        }),
      ),
    ).toBe('bus');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-go-intersection',
          time: localIso(2026, 6, 1, 13, 5),
          agency: 'GO Transit',
          location: 'Hurontario St @ Burnhamthorpe Rd',
        }),
      ),
    ).toBe('bus');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-go-mcmaster',
          time: localIso(2026, 6, 1, 13, 10),
          agency: 'GO Transit',
          location: 'McMaster University',
        }),
      ),
    ).toBe('bus');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-go-hamilton',
          time: localIso(2026, 6, 1, 13, 15),
          agency: 'GO Transit',
          location: 'Hamilton GO Centre',
        }),
      ),
    ).toBe('go-train');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-go-dixie',
          time: localIso(2026, 6, 1, 13, 20),
          agency: 'GO Transit',
          location: 'Dixie GO',
        }),
      ),
    ).toBe('go-train');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-go-meadowvale',
          time: localIso(2026, 6, 1, 13, 25),
          agency: 'GO Transit',
          location: 'Meadowvale GO',
        }),
      ),
    ).toBe('go-train');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'm-go-guildwood',
          time: localIso(2026, 6, 1, 13, 30),
          agency: 'GO Transit',
          location: 'Guildwood GO Station Rail',
        }),
      ),
    ).toBe('go-train');
  });

  it('counts all taps including $0.00 transfers, cleans <ROUTE> - <STOP>, and sorts modeBreakdown purely by taps', () => {
    const events: PrestoEvent[] = [
      // 3 free $0.00 bus transfers ($0 spent) -> must rank #1 above 2-tap modes
      makeEvent({
        id: 'bus-xfer-1',
        time: localIso(2026, 7, 1, 8, 10),
        category: 'transfer',
        type: 'Free Transfer',
        location: '29 DUFFERIN - Dufferin St at Queen St W',
        amountCents: 0,
      }),
      makeEvent({
        id: 'bus-xfer-2',
        time: localIso(2026, 7, 2, 8, 10),
        category: 'transfer',
        type: 'Free Transfer',
        location: '7 BATHURST - Bathurst St at College St',
        amountCents: 0,
      }),
      makeEvent({
        id: 'bus-xfer-3',
        time: localIso(2026, 7, 3, 8, 10),
        agency: 'York Region Transit',
        category: 'transfer',
        type: 'Free Transfer',
        location: 'ESNA PARK DR STOP # 1319',
        amountCents: 0,
      }),
      // 2 expensive UP Express taps ($18.50 spent) -> tied on taps with subway below
      makeEvent({
        id: 'upx-1',
        time: localIso(2026, 7, 4, 10, 0),
        agency: 'UP Express',
        route: 'UP Express',
        location: 'UNION STATION → PEARSON TERMINAL 1',
        amountCents: 925,
      }),
      makeEvent({
        id: 'upx-2',
        time: localIso(2026, 7, 5, 10, 0),
        agency: 'UP Express',
        route: 'UP Express',
        location: 'PEARSON TERMINAL 1 → UNION STATION',
        amountCents: 925,
      }),
      // 2 subway taps ($6.60 spent), including BAY STATION & BLOOR STATION
      makeEvent({
        id: 'sub-bay',
        time: localIso(2026, 7, 6, 9, 0),
        location: 'BAY STATION',
        tapOnLocation: 'BAY STATION',
        amountCents: 330,
      }),
      makeEvent({
        id: 'sub-bloor',
        time: localIso(2026, 7, 7, 9, 0),
        location: 'BLOOR STATION',
        tapOnLocation: 'BLOOR STATION',
        amountCents: 330,
      }),
      // 1 streetcar tap where tapOnLocation retained `<ROUTE> - <STOP>` prefix
      makeEvent({
        id: 'sc-504a',
        time: localIso(2026, 7, 8, 12, 0),
        location: '504A KING - KING ST W AT SPADINA AVE',
        tapOnLocation: '504A KING - KING ST W AT SPADINA AVE',
        amountCents: 330,
      }),
      // 1 unclassified fallback stop -> labeled 'Other'
      makeEvent({
        id: 'other-1',
        time: localIso(2026, 7, 9, 15, 0),
        location: 'Toronto Transit Commission',
        rawDetails: { 'deviceInfo.deviceTopology.locationId': '18511' },
        amountCents: 330,
      }),
    ];

    const summary = computeWrappedSummary(
      events,
      'year:2026',
      easternWallClockToDate(2026, 12, 4, 12, 0),
    );

    expect(summary.totalTaps).toBe(9);
    expect(
      summary.modeBreakdown.reduce((sum, item) => sum + item.taps, 0),
    ).toBe(summary.totalTaps);

    // Ranked purely by taps, preserving canonical order (subway before up-express) on 2-tap tie
    expect(
      summary.modeBreakdown.map((m) => [m.id, m.taps, m.label]),
    ).toEqual([
      ['bus', 3, 'Bus'],
      ['subway', 2, 'Subway'],
      ['up-express', 2, 'UP Express'],
      ['streetcar', 1, 'Streetcar'],
      ['other', 1, 'Other'],
      ['go-train', 0, 'GO Train'],
    ]);

    expect(summary.topSubwayStations.map((s) => s.label)).toEqual(
      expect.arrayContaining(['BAY STATION', 'BLOOR STATION']),
    );
    expect(summary.mostRiddenSubwayLine?.label).toBe('Line 2 Bloor-Danforth');
    expect(summary.topStreetcarRoutes[0].label).toBe('504A KING');
    expect(summary.topStreetcarStops[0].label).toBe('KING ST W AT SPADINA AVE');
  });

  it('classifies TTC streetcars by vehicleId, corridors, loops, and PRESTO numeric mode IDs without misclassifying shuttle buses', () => {
    // Streetcars identified by Flexity vehicleId even without route metadata
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'sc-veh-dundas',
          time: localIso(2026, 7, 10, 9, 0),
          location: 'DUNDAS ST W AT BAY ST',
          tapOnLocation: 'DUNDAS ST W AT BAY ST',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '4512' },
        }),
      ),
    ).toBe('streetcar');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'sc-veh-stclair',
          time: localIso(2026, 7, 10, 9, 10),
          location: 'ST CLAIR AVE W AT BATHURST ST',
          tapOnLocation: 'ST CLAIR AVE W AT BATHURST ST',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '4420' },
        }),
      ),
    ).toBe('streetcar');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'sc-veh-unresolved',
          time: localIso(2026, 7, 10, 9, 20),
          location: 'Toronto Transit Commission',
          rawDetails: {
            'deviceInfo.deviceTopology.locationId': '18511',
            'deviceInfo.deviceTopology.vehicleId': '4605',
          },
        }),
      ),
    ).toBe('streetcar');

    // Replacement/shuttle bus running along King St W must classify as bus when bus fleet vehicleId is present
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'ttc-shuttle-king',
          time: localIso(2026, 7, 10, 9, 30),
          location: 'KING ST W AT SPADINA AVE',
          tapOnLocation: 'KING ST W AT SPADINA AVE',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '8653' },
        }),
      ),
    ).toBe('bus');

    // Streetcar-primary intersections and dedicated streetcar loops without route or vehicleId
    for (const [idx, loc] of [
      'KING ST W AT SPADINA AVE',
      'QUEEN ST W AT UNIVERSITY AVE',
      'SPADINA AVE AT DUNDAS ST W',
      'QUEENS QUAY W AT REES ST',
      'CARLTON ST AT YONGE ST',
      'COLLEGE ST AT BAY ST',
      'EXHIBITION LOOP',
      'DISTILLERY LOOP',
      'UNION STATION LOOP',
    ].entries()) {
      expect(
        classifyTransitMode(
          makeEvent({
            id: `sc-corridor-${idx}`,
            time: localIso(2026, 7, 11, 10, idx),
            location: loc,
            tapOnLocation: loc,
          }),
        ),
        `Expected ${loc} to classify as streetcar`,
      ).toBe('streetcar');
    }

    // Explicit PRESTO numeric mode IDs (domainId=146: 1=Subway, 2=Bus, 3=LRV, 4=Streetcar, 5=Train)
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'num-mode-4',
          time: localIso(2026, 7, 12, 8, 0),
          location: 'TORONTO STREETCAR',
          rawDetails: { transitMode: '4' },
        }),
      ),
    ).toBe('streetcar');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'num-mode-1',
          time: localIso(2026, 7, 12, 8, 10),
          location: 'SUBWAY GATE',
          rawDetails: { transitMode: '1' },
        }),
      ),
    ).toBe('subway');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'num-mode-2',
          time: localIso(2026, 7, 12, 8, 20),
          location: 'SURFACE BUS',
          rawDetails: { transitMode: '2' },
        }),
      ),
    ).toBe('bus');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'num-mode-5-go',
          time: localIso(2026, 7, 12, 8, 30),
          agency: 'GO Transit',
          location: 'GO Platform',
          rawDetails: { transitMode: '5' },
        }),
      ),
    ).toBe('go-train');

    // Hyphenated subway station variants, UP Express aliases, and OC Transpo O-Train
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'sub-yonge-bloor',
          time: localIso(2026, 7, 12, 9, 0),
          location: 'YONGE-BLOOR STATION',
          tapOnLocation: 'YONGE-BLOOR STATION',
        }),
      ),
    ).toBe('subway');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'upx-alias',
          time: localIso(2026, 7, 12, 9, 10),
          agency: 'UP',
          location: 'UP Pearson',
          tapOnLocation: 'UP Pearson',
        }),
      ),
    ).toBe('up-express');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'oc-otrain',
          time: localIso(2026, 7, 12, 9, 20),
          agency: 'OC Transpo',
          location: 'Line 1 Confederation - Rideau',
          tapOnLocation: 'Line 1 Confederation - Rideau',
        }),
      ),
    ).toBe('subway');
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'oc-bus',
          time: localIso(2026, 7, 12, 9, 30),
          agency: 'OC Transpo',
          location: 'Mackenzie King 2A',
          tapOnLocation: 'Mackenzie King 2A',
        }),
      ),
    ).toBe('bus');
  });

  it('distinguishes real PRESTO STOPS_1 GO Bus stops from GO Train stations', () => {
    for (const [idx, busStop] of [
      'Toronto- New USBT',
      'Cambridge Zone 26',
      'Burlington - AldershotGOStationBusLoop',
      'TTC-Highway 407 Station',
      'Bolton- Hwy 50 and Ebenezer',
      'TVM - Trafagar PNR',
      'East Gwillimbury- Woodbine - Hwy 404 Pa',
      'Bradford West Gwillimbury- Barrie St A',
      'Hamilton- McMaster Innovation Park',
      'Mississauga - PearsonAirportTerminal1 A',
    ].entries()) {
      expect(
        classifyTransitMode(
          makeEvent({
            id: `go-bus-real-${idx}`,
            time: localIso(2026, 8, 1, 10, idx),
            agency: 'GO Transit',
            location: busStop,
            tapOnLocation: busStop,
          }),
        ),
        `Expected GO Bus stop "${busStop}" to classify as bus`,
      ).toBe('bus');
    }

    // GO Bus detected by onboard vehicleId even if stop label lacks bus keywords
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'go-bus-veh',
          time: localIso(2026, 8, 1, 11, 0),
          agency: 'GO Transit',
          location: 'Brampton - Mount Pleasant',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '2514' },
        }),
      ),
    ).toBe('bus');

    for (const [idx, railStation] of [
      'Allandale Waterfront GO',
      'Old Elm GO',
      'Brampton Innovation District GO Station',
      'Union Station Rail',
    ].entries()) {
      expect(
        classifyTransitMode(
          makeEvent({
            id: `go-rail-real-${idx}`,
            time: localIso(2026, 8, 2, 17, idx),
            agency: 'GO Transit',
            location: railStation,
            tapOnLocation: railStation,
          }),
        ),
        `Expected GO Train station "${railStation}" to classify as go-train`,
      ).toBe('go-train');
    }
  });

  it('always evaluates and formats raw UTC timestamps in Eastern Time (EST/EDT) regardless of host timezone', () => {
    const winterMorningUtc = '2026-01-15T13:30:00.000Z'; // 8:30 a.m. EST (Thu Jan 15)
    const summerMorningUtc = '2026-07-15T12:30:00.000Z'; // 8:30 a.m. EDT (Wed Jul 15)
    const lateNightCrossoverUtc = '2026-01-16T04:15:00.000Z'; // 11:15 p.m. EST on Jan 15

    const events: PrestoEvent[] = [
      makeEvent({
        id: 'utc-winter',
        time: winterMorningUtc,
        location: 'ST GEORGE STATION',
        tapOnLocation: 'ST GEORGE STATION',
      }),
      makeEvent({
        id: 'utc-summer',
        time: summerMorningUtc,
        location: 'SPADINA STATION',
        tapOnLocation: 'SPADINA STATION',
      }),
      makeEvent({
        id: 'utc-late-est',
        time: lateNightCrossoverUtc,
        location: 'OSGOODE STATION',
        tapOnLocation: 'OSGOODE STATION',
      }),
    ];

    const summary = computeWrappedSummary(
      events,
      'year:2026',
      easternWallClockToDate(2026, 12, 4, 12, 0),
    );

    const byHour = Object.fromEntries(
      summary.hourlyBreakdown.map((b) => [b.hour, b.taps]),
    );
    expect(byHour[8]).toBe(2);
    expect(byHour[23]).toBe(1);
    expect(summary.peakHourLabel).toBe('8 AM–9 AM');

    const byWeekday = Object.fromEntries(
      summary.weekdayBreakdown.map((d) => [d.label, d.trips]),
    );
    // Two taps fall on Thu Jan 15 (8:30 AM & 11:15 PM EST) and one on Wed Jul 15 (8:30 AM EDT)
    expect(byWeekday.Thu).toBe(2);
    expect(byWeekday.Wed).toBe(1);
    expect(summary.activeDays).toBe(2);

    expect(summary.earliestTap?.timeLabel).toMatch(/8:30/);
    expect(summary.latestTap?.timeLabel).toMatch(/11:15/);
    expect(summary.latestTap?.date).toBe('Jan 15, 2026');
    expect(summary.busiestDay?.date).toBe('Jan 15, 2026');
    expect(summary.busiestDay?.taps).toBe(2);

    expect(
      formatEasternTime(new Date(winterMorningUtc), { includeZone: true }),
    ).toBe('8:30 a.m. EST');
    expect(
      formatEasternTime(new Date(summerMorningUtc), { includeZone: true }),
    ).toBe('8:30 a.m. EDT');
    expect(formatEasternFullTimestamp(new Date(lateNightCrossoverUtc))).toBe(
      'Jan 15, 2026, 11:15 p.m. EST',
    );
  });

  it('resolves TTC subway line numbers for interchange and single-line stations', () => {
    expect(getSubwayLineNumbersForStation('ST GEORGE STATION')).toEqual([1, 2]);
    expect(getSubwayLineNumbersForStation('BLOOR-YONGE STATION')).toEqual([
      1, 2,
    ]);
    expect(getSubwayLineNumbersForStation('DUNDAS STATION')).toEqual([1]);
    expect(getSubwayLineNumbersForStation('KIPLING STATION')).toEqual([2]);
    expect(getSubwayLineNumbersForStation('SHEPPARD-YONGE STATION')).toEqual([
      1, 4,
    ]);
    expect(getSubwayLineNumbersForStation('DON MILLS STATION')).toEqual([4]);
    expect(getSubwayLineNumbersForStation('29 DUFFERIN')).toEqual([]);
  });

  it('infers top TTC bus and streetcar routes from stop names without route metadata and disambiguates hubs via rider context', () => {
    const events: PrestoEvent[] = [
      // Real streetcar taps with stop names only (route: null)
      makeEvent({
        id: 'sc-king-1',
        time: localIso(2026, 9, 10, 8, 30),
        location: 'KING ST W AT SPADINA AVE',
        tapOnLocation: 'KING ST W AT SPADINA AVE',
      }),
      makeEvent({
        id: 'sc-king-distillery',
        time: localIso(2026, 9, 10, 17, 15),
        location: 'DISTILLERY LOOP',
        tapOnLocation: 'DISTILLERY LOOP',
      }),
      makeEvent({
        id: 'sc-queen-uni',
        time: localIso(2026, 9, 11, 9, 0),
        location: 'QUEEN ST W AT UNIVERSITY AVE',
        tapOnLocation: 'QUEEN ST W AT UNIVERSITY AVE',
      }),
      makeEvent({
        id: 'sc-dundas-bay',
        time: localIso(2026, 9, 12, 10, 0),
        location: 'DUNDAS ST W AT BAY ST',
        tapOnLocation: 'DUNDAS ST W AT BAY ST',
        rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '4512' },
      }),
      makeEvent({
        id: 'sc-carlton-yonge',
        time: localIso(2026, 9, 13, 11, 0),
        location: 'CARLTON ST AT YONGE ST',
        tapOnLocation: 'CARLTON ST AT YONGE ST',
      }),
      makeEvent({
        id: 'sc-college-bay',
        time: localIso(2026, 9, 14, 12, 0),
        location: 'COLLEGE ST AT BAY ST',
        tapOnLocation: 'COLLEGE ST AT BAY ST',
      }),
      makeEvent({
        id: 'sc-stclair-bathurst',
        time: localIso(2026, 9, 15, 13, 0),
        location: 'ST CLAIR AVE W AT BATHURST ST',
        tapOnLocation: 'ST CLAIR AVE W AT BATHURST ST',
        rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '4420' },
      }),
      // Spadina tap + Union Station Loop on the same day -> both count toward 510 SPADINA
      makeEvent({
        id: 'sc-spadina-dundas',
        time: localIso(2026, 9, 16, 8, 45),
        location: 'SPADINA AVE AT DUNDAS ST W',
        tapOnLocation: 'SPADINA AVE AT DUNDAS ST W',
      }),
      makeEvent({
        id: 'sc-union-loop',
        time: localIso(2026, 9, 16, 17, 45),
        location: 'UNION STATION LOOP',
        tapOnLocation: 'UNION STATION LOOP',
      }),
      // Bare numeric TTC route expands to full numbered name
      makeEvent({
        id: 'sc-bare-504',
        time: localIso(2026, 9, 17, 9, 0),
        route: '504',
        location: 'KING ST W AT BAY ST',
        tapOnLocation: 'KING ST W AT BAY ST',
      }),

      // Real bus taps with stop names only (route: null)
      makeEvent({
        id: 'bus-dufferin-1',
        time: localIso(2026, 9, 18, 8, 15),
        location: 'DUFFERIN ST AT QUEEN ST W',
        tapOnLocation: 'DUFFERIN ST AT QUEEN ST W',
      }),
      makeEvent({
        id: 'bus-dufferin-stn',
        time: localIso(2026, 9, 18, 17, 15),
        location: 'DUFFERIN STATION BUS BAY',
        tapOnLocation: 'DUFFERIN STATION BUS BAY',
      }),
      makeEvent({
        id: 'bus-bare-29',
        time: localIso(2026, 9, 19, 9, 0),
        route: '29',
        location: 'DUFFERIN ST AT EGLINTON AVE W',
        tapOnLocation: 'DUFFERIN ST AT EGLINTON AVE W',
      }),
      makeEvent({
        id: 'bus-cosburn',
        time: localIso(2026, 9, 20, 10, 0),
        location: 'EASTDALE AVE AT GOODWOOD PARK CRES',
        tapOnLocation: 'EASTDALE AVE AT GOODWOOD PARK CRES',
      }),
      makeEvent({
        id: 'bus-ossington',
        time: localIso(2026, 9, 21, 11, 0),
        location: 'OSSINGTON AVE AT BLOOR ST W',
        tapOnLocation: 'OSSINGTON AVE AT BLOOR ST W',
      }),
      // Finch Station Bus Terminal resolved to 53 STEELES EAST via Steeles Ave E tap
      makeEvent({
        id: 'bus-steeles-e',
        time: localIso(2026, 9, 23, 8, 10),
        location: 'STEELES AVE E AT YONGE ST',
        tapOnLocation: 'STEELES AVE E AT YONGE ST',
      }),
      makeEvent({
        id: 'bus-finch-terminal',
        time: localIso(2026, 9, 23, 17, 10),
        location: 'FINCH STATION BUS TERMINAL',
        tapOnLocation: 'FINCH STATION BUS TERMINAL',
      }),
      // Shuttle replacement bus running on King St W -> stays classified as bus and resolves to 504 KING
      makeEvent({
        id: 'bus-shuttle-king',
        time: localIso(2026, 9, 24, 14, 0),
        location: 'KING ST W AT SPADINA AVE',
        tapOnLocation: 'KING ST W AT SPADINA AVE',
        rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '8653' },
      }),
    ];

    const summary = computeWrappedSummary(
      events,
      'year:2026',
      easternWallClockToDate(2026, 12, 4, 12, 0),
    );

    expect(summary.topStreetcarRoutes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: '504 KING', count: 3 }),
        expect.objectContaining({ label: '506 CARLTON', count: 2 }),
        expect.objectContaining({ label: '510 SPADINA', count: 2 }),
      ]),
    );
    expect(summary.topStreetcarRoutes[0].label).toBe('504 KING');
    expect(summary.topBusRoutes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: '29 DUFFERIN', count: 3 }),
        expect.objectContaining({ label: '53 STEELES EAST', count: 2 }),
        expect.objectContaining({ label: '87 COSBURN', count: 1 }),
        expect.objectContaining({ label: '63 OSSINGTON', count: 1 }),
        expect.objectContaining({ label: '504 KING', count: 1 }),
      ]),
    );
    expect(summary.topBusRoutes[0].label).toBe('29 DUFFERIN');
  });

  it('disambiguates Union Station Loop, Broadview Station, Blue Night 300, and standalone Finch Bus Terminal safely', () => {
    // Blue Night 300 bus inferred from Bloor St W stop name without route metadata
    const blueNightSummary = computeWrappedSummary(
      [
        makeEvent({
          id: 'bn-bloor',
          time: localIso(2026, 9, 22, 1, 30),
          location: 'BLOOR ST W AT OSSINGTON AVE',
          tapOnLocation: 'BLOOR ST W AT OSSINGTON AVE',
        }),
      ],
      'year:2026',
      easternWallClockToDate(2026, 12, 4, 12, 0),
    );
    expect(blueNightSummary.topBusRoutes[0]).toMatchObject({
      label: '300 BLOOR-DANFORTH',
      count: 1,
    });

    // UNION STATION fare gate stays subway while UNION STATION LOOP disambiguates to 509 HARBOURFRONT
    expect(
      classifyTransitMode(
        makeEvent({
          id: 'sub-union-check',
          time: localIso(2026, 10, 1, 8, 30),
          location: 'UNION STATION',
          tapOnLocation: 'UNION STATION',
        }),
      ),
    ).toBe('subway');

    // Rider taking Harbourfront 509 + Union Station + Union Station Loop -> UNION STATION stays subway (excluded from streetcar routes)
    const harbourfrontSummary = computeWrappedSummary(
      [
        makeEvent({
          id: 'h-sub-union',
          time: localIso(2026, 10, 1, 8, 30),
          location: 'UNION STATION',
          tapOnLocation: 'UNION STATION',
        }),
        makeEvent({
          id: 'h-1',
          time: localIso(2026, 10, 1, 9, 0),
          location: 'QUEENS QUAY W AT BATHURST ST',
          tapOnLocation: 'QUEENS QUAY W AT BATHURST ST',
        }),
        makeEvent({
          id: 'h-2',
          time: localIso(2026, 10, 1, 18, 0),
          location: 'UNION STATION LOOP',
          tapOnLocation: 'UNION STATION LOOP',
        }),
      ],
      'year:2026',
      easternWallClockToDate(2026, 12, 4, 12, 0),
    );
    expect(harbourfrontSummary.topStreetcarRoutes).toEqual([
      expect.objectContaining({
        label: '509 HARBOURFRONT',
        count: 2,
      }),
    ]);

    // Broadview Station streetcar resolves to 505 DUNDAS for a 505 rider vs 504 KING for a 504 rider
    const broadview505 = computeWrappedSummary(
      [
        makeEvent({
          id: 'b505-1',
          time: localIso(2026, 10, 2, 9, 0),
          location: 'DUNDAS ST E AT PARLIAMENT ST',
          tapOnLocation: 'DUNDAS ST E AT PARLIAMENT ST',
        }),
        makeEvent({
          id: 'b505-2',
          time: localIso(2026, 10, 2, 17, 0),
          location: 'BROADVIEW STATION',
          tapOnLocation: 'BROADVIEW STATION',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '4510' },
        }),
      ],
      'year:2026',
      easternWallClockToDate(2026, 12, 4, 12, 0),
    );
    expect(broadview505.topStreetcarRoutes[0]).toMatchObject({
      label: '505 DUNDAS',
      count: 2,
    });

    // Standalone Finch Station Bus Terminal with no corroborating corridor tap falls back to the stop name rather than hiding the ride
    const finchOnly = computeWrappedSummary(
      [
        makeEvent({
          id: 'f-only',
          time: localIso(2026, 10, 3, 12, 0),
          location: 'FINCH STATION BUS TERMINAL',
          tapOnLocation: 'FINCH STATION BUS TERMINAL',
        }),
      ],
      'year:2026',
      easternWallClockToDate(2026, 12, 4, 12, 0),
    );
    expect(finchOnly.topBusRoutes).toEqual([
      expect.objectContaining({
        label: 'FINCH STATION BUS TERMINAL',
        sublabel: 'Toronto Transit Commission',
        count: 1,
        isFallback: true,
      }),
    ]);
  });

  it('detects Suburb Commuter (GO paired & MiWay+TTC), Reverse Commuter, Campus Commuter, and Cross-Town Commuter', () => {
    const weekdays = [1, 2, 3, 4, 5]; // Mon-Fri Jun 1-5, 2026
    const refNow = easternWallClockToDate(2026, 12, 4, 12, 0);

    // 1a. Suburb Commuter (GO Rail Port Credit <-> Union)
    const goSuburb = computeWrappedSummary(
      weekdays.flatMap((day) => [
        makeEvent({
          id: `go-am-on-${day}`,
          time: localIso(2026, 6, day, 7, 50),
          agency: 'GO Transit',
          location: 'PORT CREDIT GO',
          tapOnLocation: 'PORT CREDIT GO',
          tapPhase: 'tap-on',
          route: 'Lakeshore West',
          amountCents: 440,
        }),
        makeEvent({
          id: `go-am-off-${day}`,
          time: localIso(2026, 6, day, 8, 25),
          agency: 'GO Transit',
          type: 'Tap Off',
          location: 'UNION STATION RAIL',
          tapOffLocation: 'UNION STATION RAIL',
          tapPhase: 'tap-off',
          route: 'Lakeshore West',
          amountCents: 185,
        }),
        makeEvent({
          id: `go-pm-on-${day}`,
          time: localIso(2026, 6, day, 17, 15),
          agency: 'GO Transit',
          location: 'UNION STATION RAIL',
          tapOnLocation: 'UNION STATION RAIL',
          tapPhase: 'tap-on',
          route: 'Lakeshore West',
          amountCents: 440,
        }),
        makeEvent({
          id: `go-pm-off-${day}`,
          time: localIso(2026, 6, day, 17, 50),
          agency: 'GO Transit',
          type: 'Tap Off',
          location: 'PORT CREDIT GO',
          tapOffLocation: 'PORT CREDIT GO',
          tapPhase: 'tap-off',
          route: 'Lakeshore West',
          amountCents: 185,
        }),
      ]),
      'year:2026',
      refNow,
    );
    expect(goSuburb.persona.title).toBe('Suburb Commuter');
    expect(goSuburb.persona.summary).toContain('Mississauga');
    expect(goSuburb.persona.summary).toContain('downtown Toronto');
    expect(goSuburb.secondaryPersona.title).toBe('Train Tripper');

    // 1b. Suburb Commuter (MiWay tap-on morning + TTC Union tap-on evening)
    const miwaySuburb = computeWrappedSummary(
      weekdays.flatMap((day) => [
        makeEvent({
          id: `miway-${day}`,
          time: localIso(2026, 6, day, 8, 10),
          agency: 'MiWay',
          location: 'SQUARE ONE TERMINAL',
          tapOnLocation: 'SQUARE ONE TERMINAL',
          amountCents: 340,
        }),
        makeEvent({
          id: `union-pm-${day}`,
          time: localIso(2026, 6, day, 17, 25),
          location: 'UNION STATION',
          tapOnLocation: 'UNION STATION',
          amountCents: 330,
        }),
      ]),
      'year:2026',
      refNow,
    );
    expect(miwaySuburb.persona.title).toBe('Suburb Commuter');
    expect(miwaySuburb.persona.summary).toContain('Mississauga');

    // 2. Reverse Commuter (Downtown AM -> North York PM)
    const reverse = computeWrappedSummary(
      weekdays.flatMap((day) => [
        makeEvent({
          id: `rev-am-${day}`,
          time: localIso(2026, 6, day, 8, 15),
          location: 'OSGOODE STATION',
          tapOnLocation: 'OSGOODE STATION',
        }),
        makeEvent({
          id: `rev-pm-${day}`,
          time: localIso(2026, 6, day, 17, 30),
          location: '85 SHEPPARD EAST - Sheppard Ave E at Don Mills Rd',
          tapOnLocation: 'Sheppard Ave E at Don Mills Rd',
          route: '85 SHEPPARD EAST',
        }),
      ]),
      'year:2026',
      refNow,
    );
    expect(reverse.persona.title).toBe('Reverse Commuter');
    expect(reverse.persona.summary).toContain('North York');

    // 3. Campus Commuter (York University weekday routine inside North York)
    const campus = computeWrappedSummary(
      [1, 2, 3, 4, 5, 8].flatMap((day) => [
        makeEvent({
          id: `camp-sub-${day}`,
          time: localIso(2026, 6, day, 9, 10),
          location: 'YORK UNIVERSITY STATION',
          tapOnLocation: 'YORK UNIVERSITY STATION',
        }),
        makeEvent({
          id: `camp-bus-${day}`,
          time: localIso(2026, 6, day, 16, 45),
          location: '35 JANE - Ian Macdonald Blvd at The Pond Rd',
          tapOnLocation: 'Ian Macdonald Blvd at The Pond Rd',
          route: '35 JANE',
        }),
      ]),
      'year:2026',
      refNow,
    );
    expect(campus.persona.title).toBe('Campus Commuter');
    expect(campus.persona.summary).toContain('York University');

    // 4. Cross-Town Commuter (Scarborough morning -> Downtown evening across mixed modes)
    const crossTown = computeWrappedSummary(
      weekdays.flatMap((day) => [
        makeEvent({
          id: `xt-bus-${day}`,
          time: localIso(2026, 6, day, 8, 0),
          location: '86 SCARBOROUGH - Meadowvale Rd at Sheppard Ave E',
          tapOnLocation: 'Meadowvale Rd at Sheppard Ave E',
          route: '86 SCARBOROUGH',
        }),
        makeEvent({
          id: `xt-sub-${day}`,
          category: 'transfer',
          type: 'Free Transfer',
          amountCents: 0,
          time: localIso(2026, 6, day, 8, 25),
          location: 'KENNEDY STATION',
          tapOnLocation: 'KENNEDY STATION',
        }),
        makeEvent({
          id: `xt-sc-${day}`,
          time: localIso(2026, 6, day, 17, 40),
          location: '504 KING - King St W at Spadina Ave',
          tapOnLocation: 'King St W at Spadina Ave',
          route: '504 KING',
        }),
      ]),
      'year:2026',
      refNow,
    );
    expect(crossTown.persona.title).toBe('Cross-Town Commuter');
    expect(crossTown.persona.summary).toContain('Scarborough and downtown Toronto');
    expect(crossTown.secondaryPersona.title).toBe('Mode Hopper');
  });

  it('detects mode >80% secondary personas (Subway Surfer, Streetcar Savant, Bus Buddy, Train Tripper)', () => {
    const refNow = easternWallClockToDate(2026, 12, 4, 12, 0);
    // Weekend dates in Jun/Jul 2026
    const days = [6, 7, 13, 14, 20, 21, 27, 28, 4, 5];

    const subwaySurfer = computeWrappedSummary(
      [
        ...days.slice(0, 9).map((d, i) =>
          makeEvent({
            id: `ss-${i}`,
            time: localIso(2026, i < 8 ? 6 : 7, d, 13, 0),
            location: i % 2 === 0 ? 'BLOOR-YONGE STATION' : 'EGLINTON STATION',
          }),
        ),
        makeEvent({
          id: 'ss-bus',
          time: localIso(2026, 7, 5, 16, 0),
          location: '29 DUFFERIN - Dufferin St at Queen St W',
          route: '29 DUFFERIN',
        }),
      ],
      'year:2026',
      refNow,
    );
    expect(subwaySurfer.secondaryPersona.title).toBe('Subway Surfer');
    expect(subwaySurfer.secondaryPersona.summary).toBe(
      '90% of your transit rides were on the subway.',
    );
    expect(subwaySurfer.persona.title).toBe('Plain Jane');

    const streetcarSavant = computeWrappedSummary(
      [
        ...days.slice(0, 9).map((d, i) =>
          makeEvent({
            id: `sc-${i}`,
            time: localIso(2026, i < 8 ? 6 : 7, d, 14, 0),
            location: '504 KING - King St W at Spadina Ave',
            route: '504 KING',
          }),
        ),
        makeEvent({
          id: 'sc-bus',
          time: localIso(2026, 7, 5, 16, 0),
          location: '29 DUFFERIN - Dufferin St at Queen St W',
          route: '29 DUFFERIN',
        }),
      ],
      'year:2026',
      refNow,
    );
    expect(streetcarSavant.secondaryPersona.title).toBe('Streetcar Savant');
    expect(streetcarSavant.secondaryPersona.summary).toBe(
      '90% of your transit rides were on streetcars.',
    );

    const busBuddy = computeWrappedSummary(
      [
        ...days.slice(0, 9).map((d, i) =>
          makeEvent({
            id: `bb-${i}`,
            time: localIso(2026, i < 8 ? 6 : 7, d, 14, 0),
            location: '29 DUFFERIN - Dufferin St at Queen St W',
            route: '29 DUFFERIN',
          }),
        ),
        makeEvent({
          id: 'bb-sub',
          time: localIso(2026, 7, 5, 16, 0),
          location: 'ST GEORGE STATION',
        }),
      ],
      'year:2026',
      refNow,
    );
    expect(busBuddy.secondaryPersona.title).toBe('Bus Buddy');
    expect(busBuddy.secondaryPersona.summary).toBe(
      '90% of your transit rides were on buses.',
    );

    const trainTripper = computeWrappedSummary(
      days.slice(0, 6).flatMap((d, i) => [
        makeEvent({
          id: `tt-on-${i}`,
          time: localIso(2026, 6, d, 11, 0),
          agency: 'GO Transit',
          location: 'OAKVILLE GO',
          tapOnLocation: 'OAKVILLE GO',
          tapPhase: 'tap-on',
          route: 'Lakeshore West',
        }),
        makeEvent({
          id: `tt-off-${i}`,
          time: localIso(2026, 6, d, 11, 20),
          agency: 'GO Transit',
          type: 'Tap Off',
          location: 'PORT CREDIT GO',
          tapOffLocation: 'PORT CREDIT GO',
          tapPhase: 'tap-off',
          route: 'Lakeshore West',
        }),
      ]),
      'year:2026',
      refNow,
    );
    expect(trainTripper.secondaryPersona.title).toBe('Train Tripper');
    expect(trainTripper.secondaryPersona.summary).toBe(
      '100% of your transit rides were on GO and UP Express.',
    );
  });

  it('detects Crodie, Gerber (excluding Ottawa riders), Transit Nomad, and Plain Jane', () => {
    const refNow = easternWallClockToDate(2026, 12, 4, 12, 0);
    const weekends = [6, 7, 13, 14, 20, 21, 27, 28];

    // Crodie: mixed modes all inside Downtown Toronto (>80%)
    const crodie = computeWrappedSummary(
      [
        makeEvent({ id: 'c1', time: localIso(2026, 6, 6, 11, 0), location: 'KING STATION' }),
        makeEvent({ id: 'c2', time: localIso(2026, 6, 6, 15, 0), location: 'ST ANDREW STATION' }),
        makeEvent({ id: 'c3', time: localIso(2026, 6, 7, 12, 0), location: 'UNION STATION' }),
        makeEvent({ id: 'c4', time: localIso(2026, 6, 7, 18, 0), location: 'QUEEN STATION' }),
        makeEvent({
          id: 'c5',
          time: localIso(2026, 6, 13, 12, 0),
          location: '504 KING - King St W at Spadina Ave',
          route: '504 KING',
        }),
        makeEvent({
          id: 'c6',
          time: localIso(2026, 6, 13, 16, 0),
          location: '505 DUNDAS - Dundas St W at Bay St',
          route: '505 DUNDAS',
        }),
        makeEvent({
          id: 'c7',
          time: localIso(2026, 6, 14, 12, 0),
          location: '506 CARLTON - College St at Yonge St',
          route: '506 CARLTON',
        }),
        makeEvent({
          id: 'c8',
          time: localIso(2026, 6, 14, 17, 0),
          location: '19 BAY - Bay St at Front St W',
          route: '19 BAY',
        }),
        makeEvent({
          id: 'c9',
          time: localIso(2026, 6, 20, 13, 0),
          location: '65 PARLIAMENT - Parliament St at Queen St E',
          route: '65 PARLIAMENT',
        }),
        makeEvent({
          id: 'c10',
          time: localIso(2026, 6, 20, 19, 0),
          location: 'KIPLING STATION',
        }),
      ],
      'year:2026',
      refNow,
    );
    expect(crodie.persona.title).toBe('Crodie');
    expect(crodie.persona.summary).toBe(
      '90% of your rides stayed inside downtown Toronto.',
    );
    expect(crodie.secondaryPersona.title).toBe('Subway Regular');

    // Gerber: mixed modes all outside Downtown Toronto (>80%)
    const gerber = computeWrappedSummary(
      [
        makeEvent({ id: 'g1', time: localIso(2026, 6, 6, 11, 0), location: 'KIPLING STATION' }),
        makeEvent({ id: 'g2', time: localIso(2026, 6, 6, 15, 0), location: 'KENNEDY STATION' }),
        makeEvent({ id: 'g3', time: localIso(2026, 6, 7, 12, 0), location: 'FINCH STATION' }),
        makeEvent({ id: 'g4', time: localIso(2026, 6, 7, 18, 0), location: 'DON MILLS STATION' }),
        makeEvent({
          id: 'g5',
          time: localIso(2026, 6, 13, 12, 0),
          location: '86 SCARBOROUGH - Meadowvale Rd at Sheppard Ave E',
          route: '86 SCARBOROUGH',
        }),
        makeEvent({
          id: 'g6',
          time: localIso(2026, 6, 13, 16, 0),
          location: '85 SHEPPARD EAST - Sheppard Ave E at Don Mills Rd',
          route: '85 SHEPPARD EAST',
        }),
        makeEvent({
          id: 'g7',
          time: localIso(2026, 6, 14, 12, 0),
          location: '53 STEELES EAST - Steeles Ave E at Markham Rd',
          route: '53 STEELES EAST',
        }),
        makeEvent({
          id: 'g8',
          time: localIso(2026, 6, 14, 17, 0),
          location: '512 ST CLAIR - St Clair Ave W at Dufferin St',
          route: '512 ST CLAIR',
        }),
        makeEvent({
          id: 'g9',
          time: localIso(2026, 6, 20, 13, 0),
          agency: 'MiWay',
          location: 'SQUARE ONE TERMINAL',
        }),
        makeEvent({
          id: 'g10',
          time: localIso(2026, 6, 20, 19, 0),
          location: 'ST ANDREW STATION',
        }),
      ],
      'year:2026',
      refNow,
    );
    expect(gerber.persona.title).toBe('Gerber');
    expect(gerber.persona.summary).toBe(
      '90% of your rides stayed outside downtown Toronto.',
    );

    // Ottawa OC Transpo rider must NOT trigger Gerber
    const ottawaRider = computeWrappedSummary(
      weekends.slice(0, 6).flatMap((d, i) => [
        makeEvent({
          id: `ott-sub-${i}`,
          time: localIso(2026, 6, d, 11, 0),
          agency: 'OC Transpo',
          location: 'O-TRAIN LINE 1 - RIDEAU',
        }),
        makeEvent({
          id: `ott-bus-${i}`,
          time: localIso(2026, 6, d, 15, 0),
          agency: 'OC Transpo',
          location: 'TUNNEYS PASTURE BAY 1',
        }),
      ]),
      'year:2026',
      refNow,
    );
    expect(ottawaRider.persona.title).not.toBe('Gerber');
    expect(ottawaRider.persona.title).not.toBe('Crodie');

    // Transit Nomad: >=10 distinct routes across balanced downtown & outer zones and mixed modes
    const nomad = computeWrappedSummary(
      [
        makeEvent({ id: 'n1', time: localIso(2026, 6, 6, 10, 0), location: 'UNION STATION' }),
        makeEvent({ id: 'n2', time: localIso(2026, 6, 6, 12, 0), location: 'KIPLING STATION' }),
        makeEvent({ id: 'n3', time: localIso(2026, 6, 6, 14, 0), location: 'DON MILLS STATION' }),
        makeEvent({ id: 'n4', time: localIso(2026, 6, 7, 10, 0), location: '501 QUEEN - Queen St E at Woodbine Ave', route: '501 QUEEN' }),
        makeEvent({ id: 'n5', time: localIso(2026, 6, 7, 12, 0), location: '504 KING - King St W at Spadina Ave', route: '504 KING' }),
        makeEvent({ id: 'n6', time: localIso(2026, 6, 7, 14, 0), location: '505 DUNDAS - Dundas St W at Bay St', route: '505 DUNDAS' }),
        makeEvent({ id: 'n7', time: localIso(2026, 6, 13, 10, 0), location: '506 CARLTON - College St at Yonge St', route: '506 CARLTON' }),
        makeEvent({ id: 'n8', time: localIso(2026, 6, 13, 12, 0), location: '510 SPADINA - Spadina Ave at Queen St W', route: '510 SPADINA' }),
        makeEvent({ id: 'n9', time: localIso(2026, 6, 13, 14, 0), location: '29 DUFFERIN - Dufferin St at Finch Ave W', route: '29 DUFFERIN' }),
        makeEvent({ id: 'n10', time: localIso(2026, 6, 14, 10, 0), location: '7 BATHURST - Bathurst St at Eglinton Ave W', route: '7 BATHURST' }),
        makeEvent({ id: 'n11', time: localIso(2026, 6, 14, 12, 0), location: '25 DON MILLS - Don Mills Rd at Lawrence Ave E', route: '25 DON MILLS' }),
        makeEvent({ id: 'n12', time: localIso(2026, 6, 14, 14, 0), location: '54 LAWRENCE EAST - Lawrence Ave E at Kennedy Rd', route: '54 LAWRENCE EAST' }),
        makeEvent({ id: 'n13', time: localIso(2026, 6, 20, 10, 0), location: '85 SHEPPARD EAST - Sheppard Ave E at Warden Ave', route: '85 SHEPPARD EAST' }),
        makeEvent({ id: 'n14', time: localIso(2026, 6, 20, 12, 0), location: '86 SCARBOROUGH - Meadowvale Rd at Sheppard Ave E', route: '86 SCARBOROUGH' }),
        makeEvent({ id: 'n15', time: localIso(2026, 6, 21, 10, 0), location: '19 BAY - Bay St at Front St W', route: '19 BAY' }),
        makeEvent({ id: 'n16', time: localIso(2026, 6, 21, 12, 0), location: '512 ST CLAIR - St Clair Ave W at Dufferin St', route: '512 ST CLAIR' }),
      ],
      'year:2026',
      refNow,
    );
    expect(nomad.persona.title).toBe('Transit Nomad');
    expect(nomad.persona.summary).toContain('different routes');

    // Plain Jane: >=10 route rides, >=5 active days, only 2 routes across balanced zones & modes
    const plainJane = computeWrappedSummary(
      [
        makeEvent({ id: 'pj1', time: localIso(2026, 6, 6, 11, 0), location: 'UNION STATION' }),
        makeEvent({ id: 'pj2', time: localIso(2026, 6, 6, 16, 0), location: '29 DUFFERIN - Dufferin St at Finch Ave W', route: '29 DUFFERIN' }),
        makeEvent({ id: 'pj3', time: localIso(2026, 6, 7, 11, 0), location: 'KING STATION' }),
        makeEvent({ id: 'pj4', time: localIso(2026, 6, 7, 16, 0), location: '29 DUFFERIN - Dufferin St at Finch Ave W', route: '29 DUFFERIN' }),
        makeEvent({ id: 'pj5', time: localIso(2026, 6, 13, 11, 0), location: 'ST ANDREW STATION' }),
        makeEvent({ id: 'pj6', time: localIso(2026, 6, 13, 16, 0), location: '29 DUFFERIN - Dufferin St at Finch Ave W', route: '29 DUFFERIN' }),
        makeEvent({ id: 'pj7', time: localIso(2026, 6, 14, 11, 0), location: 'COLLEGE STATION' }),
        makeEvent({ id: 'pj8', time: localIso(2026, 6, 14, 16, 0), location: '29 DUFFERIN - Dufferin St at Finch Ave W', route: '29 DUFFERIN' }),
        makeEvent({ id: 'pj9', time: localIso(2026, 6, 20, 11, 0), location: 'WELLESLEY STATION' }),
        makeEvent({ id: 'pj10', time: localIso(2026, 6, 20, 16, 0), location: '29 DUFFERIN - Dufferin St at Finch Ave W', route: '29 DUFFERIN' }),
      ],
      'year:2026',
      refNow,
    );
    expect(plainJane.persona.title).toBe('Plain Jane');
    expect(plainJane.persona.summary).toContain('Pure routine.');
  });

  it('resolves TTC 40-series bus routes, formatted PRESTO stop text, daytime 300 avoidance, electric fleet 6201, and standalone route vs street address', () => {
    const refNow = easternWallClockToDate(2026, 12, 4, 12, 0);

    const ttcBusSummary = computeWrappedSummary(
      [
        makeEvent({
          id: 't41',
          time: localIso(2026, 6, 1, 9, 0),
          location: 'KEELE ST AT FINCH AVE W',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '3510' },
        }),
        makeEvent({
          id: 't43',
          time: localIso(2026, 6, 2, 9, 0),
          location: 'KENNEDY RD AT LAWRENCE AVE E',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '6201' },
        }),
        makeEvent({
          id: 't45',
          time: localIso(2026, 6, 3, 9, 0),
          location: 'KIPLING AVE N OF DIXON RD STOP # 1319',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '8610' },
        }),
        makeEvent({
          id: 't47',
          time: localIso(2026, 6, 4, 9, 0),
          location: 'LANSDOWNE AVE AND DUNDAS ST W',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '3512' },
        }),
        makeEvent({
          id: 't29-amp',
          time: localIso(2026, 6, 5, 11, 0),
          location: 'DUFFERIN & QUEEN',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '6245' },
        }),
        makeEvent({
          id: 't-day-bloor',
          time: localIso(2026, 6, 6, 14, 0),
          location: 'BLOOR ST W AT DUFFERIN ST N/S',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '3514' },
        }),
        makeEvent({
          id: 't29-addr-stop',
          time: localIso(2026, 6, 7, 15, 0),
          location: '450 DUFFERIN ST',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '3518' },
        }),
        // Street address in location without route must NOT extract "29 Dufferin St" as route
        makeEvent({
          id: 't-bad-addr',
          time: localIso(2026, 6, 8, 15, 0),
          location: '29 Dufferin St',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '3519' },
        }),
      ],
      'year:2026',
      refNow,
    );

    const busLabels = ttcBusSummary.topBusRoutes.map((r) => r.label);
    expect(busLabels).toContain('41 KEELE');
    expect(busLabels).toContain('43 KENNEDY');
    expect(busLabels).toContain('45 KIPLING');
    expect(busLabels).toContain('47 LANSDOWNE');
    expect(busLabels).toContain('29 DUFFERIN');
    expect(busLabels).not.toContain('300 BLOOR-DANFORTH');
    expect(busLabels).not.toContain('29 Dufferin St');
    // Electric fleet 6201 & 6245 + 35xx buses all counted as bus taps
    expect(
      ttcBusSummary.modeBreakdown.find((m) => m.id === 'bus')?.taps,
    ).toBe(8);

    const standaloneSummary = computeWrappedSummary(
      [
        makeEvent({
          id: 't12-kingston',
          time: localIso(2026, 6, 9, 10, 0),
          location: '12 Kingston Rd',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '3520' },
        }),
        makeEvent({
          id: 't29-dash',
          time: localIso(2026, 6, 10, 10, 0),
          location: 'TTC - 29 - Dufferin',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '3521' },
        }),
        makeEvent({
          id: 't-bad-addr-only',
          time: localIso(2026, 6, 11, 10, 0),
          location: '29 Dufferin St',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '3522' },
        }),
      ],
      'year:2026',
      refNow,
    );
    const standaloneLabels = standaloneSummary.topBusRoutes.map((r) => r.label);
    expect(standaloneLabels).toContain('12 KINGSTON RD');
    expect(standaloneLabels).toContain('29 DUFFERIN');
    expect(standaloneLabels).not.toContain('29 Dufferin St');
  });

  it('infers regional bus routes across MiWay, GO Bus, YRT/Viva, and Brampton Transit when route is omitted', () => {
    const refNow = easternWallClockToDate(2026, 12, 4, 12, 0);

    const miwayGoSummary = computeWrappedSummary(
      [
        makeEvent({
          id: 'mi-1',
          time: localIso(2026, 6, 1, 9, 0),
          agency: 'MiWay',
          location: 'BURNHAMTHORPE RD AT HURONTARIO ST',
        }),
        makeEvent({
          id: 'mi-2',
          time: localIso(2026, 6, 1, 17, 0),
          agency: 'MiWay',
          location: '19 HURONTARIO',
        }),
        makeEvent({
          id: 'go-bus-1',
          time: localIso(2026, 6, 2, 10, 0),
          agency: 'GO Transit',
          location: 'Square One → Yorkdale Bus Terminal',
          tapOnLocation: 'Square One',
          tapOffLocation: 'Yorkdale Bus Terminal',
          tapPhase: 'trip',
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '8120' },
        }),
      ],
      'year:2026',
      refNow,
    );

    const miwayGoLabels = miwayGoSummary.topBusRoutes.map((r) => r.label);
    expect(miwayGoLabels).toContain('26 BURNHAMTHORPE');
    expect(miwayGoLabels).toContain('19 HURONTARIO');
    expect(
      miwayGoLabels.some((l) => l.startsWith('19 ') && l.includes('MISSISSAUGA')),
    ).toBe(true);

    const yrtBramptonSummary = computeWrappedSummary(
      [
        makeEvent({
          id: 'yrt-1',
          time: localIso(2026, 6, 3, 10, 0),
          agency: 'York Region Transit',
          location: 'ESNA PARK DR STOP # 1319',
        }),
        makeEvent({
          id: 'yrt-viva',
          time: localIso(2026, 6, 4, 10, 0),
          agency: 'YRT / Viva',
          location: 'VIVA BLUE - FINCH TERMINAL',
        }),
        makeEvent({
          id: 'brampton-1',
          time: localIso(2026, 6, 5, 10, 0),
          agency: 'Brampton Transit',
          location: 'QUEEN ST E AT BRAMALEA RD',
        }),
      ],
      'year:2026',
      refNow,
    );

    const yrtBramptonLabels = yrtBramptonSummary.topBusRoutes.map((r) => r.label);
    expect(yrtBramptonLabels).toContain('2 MILLIKEN');
    expect(
      yrtBramptonLabels.some((l) => l.toUpperCase() === 'VIVA BLUE'),
    ).toBe(true);
    expect(
      yrtBramptonLabels.some((l) => l === '501 ZÜM QUEEN' || l === '1 QUEEN'),
    ).toBe(true);

    const markhamSummary = computeWrappedSummary(
      [
        makeEvent({
          id: 'yrt-markham-1827',
          time: localIso(2026, 6, 4, 11, 0),
          agency: 'York Region Transit',
          location: 'MARKVILLE MALL STOP # 1827',
        }),
        makeEvent({
          id: 'yrt-markham-14th',
          time: localIso(2026, 6, 4, 12, 0),
          agency: 'York Region Transit',
          location: '14TH AV / WARDEN AV',
        }),
        makeEvent({
          id: 'yrt-markham-buroak',
          time: localIso(2026, 6, 4, 13, 0),
          agency: 'York Region Transit',
          location: 'BUR OAK AV / MARKHAM RD',
        }),
        makeEvent({
          id: 'yrt-markham-woodbine',
          time: localIso(2026, 6, 4, 14, 0),
          agency: 'York Region Transit',
          location: 'WOODBINE AVE / 16TH AVE',
        }),
        makeEvent({
          id: 'yrt-markham-hwy7',
          time: localIso(2026, 6, 4, 15, 0),
          agency: 'York Region Transit',
          location: 'HWY 7 / MAIN MARKHAM',
        }),
      ],
      'year:2026',
      refNow,
    );
    expect(markhamSummary.topBusRoutes).toHaveLength(5);
    expect(new Set(markhamSummary.topBusRoutes.map((r) => r.label))).toEqual(
      new Set([
        '40 UNIONVILLE',
        '14 14TH AVENUE',
        '18 BUR OAK',
        '24 WOODBINE',
        'Viva Purple',
      ]),
    );

    const yrtBramptonAll = computeWrappedSummary(
      [
        makeEvent({
          id: 'yrt-raw-014',
          time: localIso(2026, 6, 6, 9, 0),
          agency: 'York Region Transit',
          location: 'York Region Transit',
          route: '014',
        }),
        makeEvent({
          id: 'yrt-raw-002',
          time: localIso(2026, 6, 6, 10, 0),
          agency: 'York Region Transit',
          location: 'York Region Transit',
          route: '002',
        }),
        makeEvent({
          id: 'yrt-raw-purple',
          time: localIso(2026, 6, 6, 11, 0),
          agency: 'YRT / Viva',
          location: 'YRT / Viva',
          route: 'purple',
        }),
        makeEvent({
          id: 'drt-1',
          time: localIso(2026, 6, 7, 10, 0),
          agency: 'Durham Region Transit',
          location: 'ADELAIDE AT KING',
        }),
        makeEvent({
          id: 'oak-1',
          time: localIso(2026, 6, 8, 10, 0),
          agency: 'Oakville Transit',
          location: '16 MILE AT DUNDAS',
        }),
        makeEvent({
          id: 'burl-1',
          time: localIso(2026, 6, 9, 10, 0),
          agency: 'Burlington Transit',
          location: 'AUGUSTINE AT UPPER MIDDLE',
        }),
        makeEvent({
          id: 'hsr-1',
          time: localIso(2026, 6, 10, 10, 0),
          agency: 'Hamilton Street Railway',
          location: 'ABERDEEN at DUNDURN',
        }),
      ],
      'year:2026',
      refNow,
    );

    // Check explicit bare code expansion + DRT / Oakville / Burlington / HSR
    const explicitSummary = computeWrappedSummary(
      [
        makeEvent({
          id: 'exp-014',
          time: localIso(2026, 6, 6, 9, 0),
          agency: 'York Region Transit',
          location: 'York Region Transit',
          route: '014',
        }),
        makeEvent({
          id: 'exp-002',
          time: localIso(2026, 6, 6, 10, 0),
          agency: 'York Region Transit',
          location: 'York Region Transit',
          route: '002',
        }),
        makeEvent({
          id: 'exp-purple',
          time: localIso(2026, 6, 6, 11, 0),
          agency: 'YRT / Viva',
          location: 'YRT / Viva',
          route: 'purple',
        }),
        makeEvent({
          id: 'exp-drt',
          time: localIso(2026, 6, 7, 10, 0),
          agency: 'Durham Region Transit',
          location: 'ADELAIDE AT KING',
        }),
        makeEvent({
          id: 'exp-oak',
          time: localIso(2026, 6, 8, 10, 0),
          agency: 'Oakville Transit',
          location: '16 MILE AT DUNDAS',
        }),
      ],
      'year:2026',
      refNow,
    );
    expect(explicitSummary.topBusRoutes.map((r) => r.label)).toEqual([
      '14 14TH AVENUE',
      '2 MILLIKEN',
      'Viva Purple',
      'Route 405',
      '37 GLENORCHY',
    ]);

    const burlHsrLabels = yrtBramptonAll.topBusRoutes.map((r) => r.label);
    expect(burlHsrLabels.length).toBe(5);
    const hamiltonBurlSummary = computeWrappedSummary(
      [
        makeEvent({
          id: 'burl-only',
          time: localIso(2026, 6, 9, 10, 0),
          agency: 'Burlington Transit',
          location: 'AUGUSTINE AT UPPER MIDDLE',
        }),
        makeEvent({
          id: 'hsr-only',
          time: localIso(2026, 6, 10, 10, 0),
          agency: 'Hamilton Street Railway',
          location: 'ABERDEEN at DUNDURN',
        }),
      ],
      'year:2026',
      refNow,
    );
    expect(hamiltonBurlSummary.topBusRoutes.map((r) => r.label)).toEqual([
      '12 UPPER MIDDLE',
      '6 ABERDEEN',
    ]);
  });

  it('computes 50-80% Regular and <50% Mode Hopper secondary personas alongside primary City Hopper zones', () => {
    const refNow = easternWallClockToDate(2026, 12, 4, 12, 0);
    const days = [6, 7, 13, 14, 20, 21, 27, 28];

    // Subway Regular (60% subway, 40% bus) across 4 routes in Downtown & Midtown -> Primary = City Hopper, Secondary = Subway Regular
    const subwayReg = computeWrappedSummary(
      [
        makeEvent({
          id: 'sr-s-0',
          time: localIso(2026, 6, 6, 11, 0),
          location: 'UNION STATION',
        }),
        makeEvent({
          id: 'sr-s-1',
          time: localIso(2026, 6, 6, 13, 0),
          location: 'UNION STATION',
        }),
        makeEvent({
          id: 'sr-s-2',
          time: localIso(2026, 6, 7, 11, 0),
          location: 'EGLINTON STATION',
        }),
        makeEvent({
          id: 'sr-s-3',
          time: localIso(2026, 6, 7, 13, 0),
          location: 'ST GEORGE STATION',
          route: 'Line 2 Bloor-Danforth',
        }),
        makeEvent({
          id: 'sr-s-4',
          time: localIso(2026, 6, 13, 11, 0),
          location: 'BAY STATION',
          route: 'Line 2 Bloor-Danforth',
        }),
        makeEvent({
          id: 'sr-s-5',
          time: localIso(2026, 6, 13, 13, 0),
          location: 'DAVISVILLE STATION',
        }),
        makeEvent({
          id: 'sr-b-0',
          time: localIso(2026, 6, 14, 15, 0),
          location: '29 DUFFERIN - Dufferin St at Queen St W',
          route: '29 DUFFERIN',
        }),
        makeEvent({
          id: 'sr-b-1',
          time: localIso(2026, 6, 14, 17, 0),
          location: '7 BATHURST - Bathurst St at Bloor St W',
          route: '7 BATHURST',
        }),
        makeEvent({
          id: 'sr-b-2',
          time: localIso(2026, 6, 20, 15, 0),
          location: '7 BATHURST - Bathurst St at St Clair Ave W',
          route: '7 BATHURST',
        }),
        makeEvent({
          id: 'sr-b-3',
          time: localIso(2026, 6, 20, 17, 0),
          location: '29 DUFFERIN - Dufferin St at St Clair Ave W',
          route: '29 DUFFERIN',
        }),
      ],
      'year:2026',
      refNow,
    );
    expect(subwayReg.persona.title).toBe('City Hopper');
    expect(subwayReg.persona.summary).toContain('downtown Toronto');
    expect(subwayReg.persona.summary).toContain('Midtown');
    expect(subwayReg.secondaryPersona.title).toBe('Subway Regular');
    expect(subwayReg.secondaryPersona.summary).toContain('60%');

    // Bus Regular (60% bus, 40% subway)
    const busReg = computeWrappedSummary(
      [
        ...days.slice(0, 6).map((d, i) =>
          makeEvent({
            id: `br-b-${i}`,
            time: localIso(2026, 6, d, 12, 0),
            location: '29 DUFFERIN - Dufferin St at Queen St W',
            route: '29 DUFFERIN',
          }),
        ),
        ...days.slice(0, 4).map((d, i) =>
          makeEvent({
            id: `br-s-${i}`,
            time: localIso(2026, 6, d, 16, 0),
            location: 'EGLINTON STATION',
          }),
        ),
      ],
      'year:2026',
      refNow,
    );
    expect(busReg.secondaryPersona.title).toBe('Bus Regular');

    // Streetcar Regular (60% streetcar, 40% subway)
    const scReg = computeWrappedSummary(
      [
        ...days.slice(0, 6).map((d, i) =>
          makeEvent({
            id: `scr-sc-${i}`,
            time: localIso(2026, 6, d, 12, 0),
            location: '504 KING - King St W at Spadina Ave',
            route: '504 KING',
          }),
        ),
        ...days.slice(0, 4).map((d, i) =>
          makeEvent({
            id: `scr-s-${i}`,
            time: localIso(2026, 6, d, 16, 0),
            location: 'EGLINTON STATION',
          }),
        ),
      ],
      'year:2026',
      refNow,
    );
    expect(scReg.secondaryPersona.title).toBe('Streetcar Regular');

    // Rail Regular (60% GO Train, 40% subway)
    const railReg = computeWrappedSummary(
      [
        ...days.slice(0, 6).map((d, i) =>
          makeEvent({
            id: `rr-g-${i}`,
            time: localIso(2026, 6, d, 12, 0),
            agency: 'GO Transit',
            location: 'OAKVILLE GO',
            route: 'Lakeshore West',
          }),
        ),
        ...days.slice(0, 4).map((d, i) =>
          makeEvent({
            id: `rr-s-${i}`,
            time: localIso(2026, 6, d, 16, 0),
            location: 'UNION STATION',
          }),
        ),
      ],
      'year:2026',
      refNow,
    );
    expect(railReg.secondaryPersona.title).toBe('Rail Regular');

    // Mode Hopper (<50% top mode: 40% subway, 30% streetcar, 30% bus)
    const modeHopper = computeWrappedSummary(
      [
        ...days.slice(0, 4).map((d, i) =>
          makeEvent({
            id: `mh-sub-${i}`,
            time: localIso(2026, 6, d, 11, 0),
            location: 'UNION STATION',
          }),
        ),
        ...days.slice(0, 3).map((d, i) =>
          makeEvent({
            id: `mh-sc-${i}`,
            time: localIso(2026, 6, d, 14, 0),
            location: '504 KING - King St W at Spadina Ave',
            route: '504 KING',
          }),
        ),
        ...days.slice(0, 3).map((d, i) =>
          makeEvent({
            id: `mh-bus-${i}`,
            time: localIso(2026, 6, d, 17, 0),
            location: '29 DUFFERIN - Dufferin St at Finch Ave W',
            route: '29 DUFFERIN',
          }),
        ),
      ],
      'year:2026',
      refNow,
    );
    expect(modeHopper.secondaryPersona.title).toBe('Mode Hopper');
    expect(modeHopper.secondaryPersona.summary).toContain('40% subway');
  });

  it('never hides unresolved bus or streetcar rides and falls back to stop name, Stop #<id>, location, or agency', () => {
    const refNow = easternWallClockToDate(2026, 12, 4, 12, 0);

    const summary = computeWrappedSummary(
      [
        makeEvent({
          id: 'known-ttc-bus',
          time: localIso(2026, 6, 1, 9, 0),
          agency: 'Toronto Transit Commission',
          location: '29 DUFFERIN',
          route: '29 DUFFERIN',
        }),
        ...[0, 1, 2, 3, 4].map((i) =>
          makeEvent({
            id: `yrt-generic-${i}`,
            time: localIso(2026, 6, 2 + i, 10, 0),
            agency: 'York Region Transit',
            location: 'York Region Transit',
            route: null,
          }),
        ),
        ...[0, 1, 2].map((i) =>
          makeEvent({
            id: `yrt-unknown-stop-${i}`,
            time: localIso(2026, 6, 10 + i, 11, 0),
            agency: 'York Region Transit',
            location: 'MARKHAM CIVIC CENTRE',
            route: null,
          }),
        ),
        ...[0, 1].map((i) =>
          makeEvent({
            id: `yrt-stop-id-${i}`,
            time: localIso(2026, 6, 15 + i, 12, 0),
            agency: 'York Region Transit',
            location: 'York Region Transit',
            route: null,
            rawDetails: { 'deviceInfo.deviceTopology.locationId': '99999' },
          }),
        ),
        makeEvent({
          id: 'sc-unresolved',
          time: localIso(2026, 6, 18, 13, 0),
          agency: 'Toronto Transit Commission',
          location: 'Toronto Transit Commission',
          route: null,
          rawDetails: { 'deviceInfo.deviceTopology.vehicleId': '4510' },
        }),
      ],
      'year:2026',
      refNow,
    );

    expect(summary.topBusRoutes).toEqual([
      expect.objectContaining({
        label: 'York Region Transit',
        count: 5,
        isFallback: true,
      }),
      expect.objectContaining({
        label: 'MARKHAM CIVIC CENTRE',
        sublabel: 'York Region Transit',
        count: 3,
        isFallback: true,
      }),
      expect.objectContaining({
        label: 'Stop #99999 (York Region Transit)',
        count: 2,
        isFallback: true,
      }),
      expect.objectContaining({
        label: '29 DUFFERIN',
        sublabel: 'Toronto Transit Commission',
        count: 1,
      }),
    ]);
    expect(summary.topBusRoutes[0]?.sublabel).toBeUndefined();
    expect(summary.topBusRoutes[2]?.sublabel).toBeUndefined();
    expect(summary.topBusRoutes[3]?.isFallback).toBeUndefined();

    expect(summary.topStreetcarRoutes).toEqual([
      expect.objectContaining({
        label: 'TTC Streetcar',
        count: 1,
        isFallback: true,
      }),
    ]);
  });
});


