import { describe, expect, it } from 'vitest';
import type { WrappedSummary } from '@/wrappedStats.ts';
import {
  buildWrappedSlides,
  clampSlideDurationSec,
  CONTENT_BEAT4_OFFSET_SEC,
  DEFAULT_SLIDE_DURATION_SEC,
  FLAIR_DOOR_CLOSE_END_PADDING_MS,
  FLAIR_SLIDE_MAX_DURATION_MS,
  getFlairDoorAudioSchedule,
  getNextSlideIndex,
  getPrevSlideIndex,
  getSlideAnimationTimings,
  getSlideDurationMs,
  getSlideTextRevealCueDelaysMs,
  INTRO_SLIDE_EXTRA_DURATION_MS,
  loadSlideDurationSec,
  saveSlideDurationSec,
  splitPersonaHeadline,
  TTC_DOOR_CLOSE_DURATION_MS,
} from './slideshow.ts';
import {
  computeWhiteTileVerticalLayout,
  getScatteredTilesForSlide,
  resolveVisibleTilesForLayout,
} from './whiteTileTheme.ts';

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
    persona: { title: 'Subway Regular', summary: 'Steady transit rider.' },
    secondaryPersona: {
      title: 'Subway Regular',
      summary: 'Steady subway transit rider.',
    },
    modeBreakdown: [
      { id: 'subway', label: 'Subway', taps: 7, spentCents: 1650, sharePct: 58 },
      { id: 'bus', label: 'Bus', taps: 3, spentCents: 990, sharePct: 25 },
      {
        id: 'streetcar',
        label: 'Streetcar',
        taps: 2,
        spentCents: 660,
        sharePct: 17,
      },
    ],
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
    earliestTap: {
      timeLabel: '6:18 a.m.',
      date: 'Feb 14, 2026',
      label: 'ST GEORGE STATION',
    },
    latestTap: {
      timeLabel: '1:52 a.m.',
      date: 'Oct 19, 2026',
      label: '300 BLOOR-DANFORTH',
    },
    ...overrides,
  };
}

describe('slideshow helpers', () => {
  it('clamps slide durations to 2..30s and defaults to 8s', () => {
    expect(DEFAULT_SLIDE_DURATION_SEC).toBe(8);
    expect(clampSlideDurationSec(8)).toBe(8);
    expect(clampSlideDurationSec(1)).toBe(2);
    expect(clampSlideDurationSec(-5)).toBe(2);
    expect(clampSlideDurationSec(45)).toBe(30);
    expect(clampSlideDurationSec(7.6)).toBe(8);
    expect(clampSlideDurationSec(Number.NaN)).toBe(8);
    expect(loadSlideDurationSec()).toBe(8);
    expect(saveSlideDurationSec(12)).toBe(12);
  });

  it('builds all 20 White Tile flair and content slides in section order', () => {
    const full = buildWrappedSlides(makeSummary());
    expect(full).toHaveLength(20);
    expect(full.map((s) => s.id)).toEqual([
      'flair-intro',
      'intro',
      'flair-fares',
      'taps',
      'spend',
      'transfers',
      'flair-modes',
      'top-mode',
      'modes',
      'flair-stations',
      'subway',
      'bus',
      'streetcar',
      'flair-rhythm',
      'time-of-day',
      'earliest-latest',
      'flair-persona',
      'persona',
      'persona-secondary',
      'finale',
    ]);
  });

  it('configures Flair 00 and Slide 00 metadata, period-aware titles, and scattered tile counts', () => {
    const slides2026 = buildWrappedSlides(makeSummary({ period: 'year:2026' }));
    expect(slides2026[0]).toMatchObject({
      id: 'flair-intro',
      section: 'intro',
      accentColor: '#1F4528',
      secondaryColor: '#A2ED86',
      isFlair: true,
      eyebrow: 'Now Boarding',
      flairTitle: '2026 WRAPPED',
    });
    expect(slides2026[1]).toMatchObject({
      id: 'intro',
      section: 'intro',
      accentColor: '#1F4528',
      secondaryColor: '#A2ED86',
      isFlair: false,
      title: 'Across the GTA',
    });

    expect(
      buildWrappedSlides(makeSummary({ period: 'year:2025' }))[0].flairTitle,
    ).toBe('2025 WRAPPED');
    expect(
      buildWrappedSlides(makeSummary({ period: 'last-12m' }))[0].flairTitle,
    ).toBe('12-MONTH WRAPPED');
    expect(
      buildWrappedSlides(makeSummary({ period: 'all' }))[0].flairTitle,
    ).toBe('ALL-TIME WRAPPED');

    expect(getScatteredTilesForSlide('flair-intro')).toHaveLength(12);
    expect(getScatteredTilesForSlide('intro')).toHaveLength(14);
  });

  it('omits empty optional slides, falls back bus slide to top stops when routes are empty, and removes Stations flair when empty', () => {
    const subwayOnly = buildWrappedSlides(
      makeSummary({
        topBusRoutes: [],
        topBusStops: [],
        topStreetcarRoutes: [],
        topStreetcarStops: [],
      }),
    );
    expect(subwayOnly.map((s) => s.id)).toEqual([
      'flair-intro',
      'intro',
      'flair-fares',
      'taps',
      'spend',
      'transfers',
      'flair-modes',
      'top-mode',
      'modes',
      'flair-stations',
      'subway',
      'flair-rhythm',
      'time-of-day',
      'earliest-latest',
      'flair-persona',
      'persona',
      'persona-secondary',
      'finale',
    ]);

    const stopsOnlyWithoutRoutes = buildWrappedSlides(
      makeSummary({
        topSubwayStations: [],
        topBusRoutes: [],
        topStreetcarRoutes: [],
        earliestTap: null,
        latestTap: null,
      }),
    );
    expect(stopsOnlyWithoutRoutes.map((s) => s.id)).toContain('flair-stations');
    expect(stopsOnlyWithoutRoutes.find((s) => s.id === 'bus')?.title).toBe(
      'Top Bus Stops',
    );
    expect(stopsOnlyWithoutRoutes.map((s) => s.id)).not.toContain('streetcar');

    const noStationsOrEndpoints = buildWrappedSlides(
      makeSummary({
        topSubwayStations: [],
        topBusRoutes: [],
        topBusStops: [],
        topStreetcarRoutes: [],
        topStreetcarStops: [],
        earliestTap: null,
        latestTap: null,
      }),
    );
    expect(noStationsOrEndpoints.map((s) => s.id)).toEqual([
      'flair-intro',
      'intro',
      'flair-fares',
      'taps',
      'spend',
      'transfers',
      'flair-modes',
      'top-mode',
      'modes',
      'flair-rhythm',
      'time-of-day',
      'flair-persona',
      'persona',
      'persona-secondary',
      'finale',
    ]);
  });

  it('caps flair slide durations at 6s, extends the intro slide by 2s, and preserves full base duration on other content slides', () => {
    const slides = buildWrappedSlides(makeSummary());
    const flair = slides.find((s) => s.isFlair);
    const intro = slides.find((s) => s.id === 'intro');
    const content = slides.find((s) => s.id === 'taps');
    expect(flair).toBeDefined();
    expect(intro).toBeDefined();
    expect(content).toBeDefined();
    if (!flair || !intro || !content) return;

    expect(FLAIR_SLIDE_MAX_DURATION_MS).toBe(6000);
    expect(INTRO_SLIDE_EXTRA_DURATION_MS).toBe(2000);
    expect(getSlideDurationMs(flair, 8)).toBe(6000);
    expect(getSlideDurationMs(flair, 15)).toBe(6000);
    expect(getSlideDurationMs(flair, 4)).toBe(4000);
    expect(getSlideDurationMs(intro, 8)).toBe(10000);
    expect(getSlideDurationMs(intro, 10)).toBe(12000);
    expect(getSlideDurationMs(content, 8)).toBe(8000);
    expect(getSlideDurationMs(content, 10)).toBe(10000);
  });

  it('computes beat delays and beat 2 animation durations accurately for 8s content and immediate flair slides', () => {
    const slides = buildWrappedSlides(makeSummary());
    const flair = slides.find((s) => s.isFlair);
    const content = slides.find((s) => !s.isFlair);
    expect(flair).toBeDefined();
    expect(content).toBeDefined();
    if (!flair || !content) return;

    expect(getSlideAnimationTimings(content, 8000)).toEqual({
      beat1DelaySec: 0,
      beat2DelaySec: 1,
      beat2AnimDurationSec: 3,
      beat3DelaySec: 4,
    });
    expect(getSlideAnimationTimings(content, 12000)).toEqual({
      beat1DelaySec: 0,
      beat2DelaySec: 1,
      beat2AnimDurationSec: 3,
      beat3DelaySec: 4,
    });
    expect(getSlideAnimationTimings(content, 4000)).toEqual({
      beat1DelaySec: 0,
      beat2DelaySec: 0.5,
      beat2AnimDurationSec: 1.5,
      beat3DelaySec: 2,
    });

    expect(getSlideAnimationTimings(flair, 6000)).toEqual({
      beat1DelaySec: 0,
      beat2DelaySec: 0,
      beat2AnimDurationSec: 0,
      beat3DelaySec: 0,
    });
    expect(getSlideAnimationTimings(flair, 4000)).toEqual({
      beat1DelaySec: 0,
      beat2DelaySec: 0,
      beat2AnimDurationSec: 0,
      beat3DelaySec: 0,
    });
  });

  it('advances and rewinds slide indices cleanly with wrapOnEnd option', () => {
    expect(getNextSlideIndex(0, 18, false)).toBe(1);
    expect(getNextSlideIndex(17, 18, false)).toBe(17);
    expect(getNextSlideIndex(17, 18, true)).toBe(0);
    expect(getPrevSlideIndex(0)).toBe(0);
    expect(getPrevSlideIndex(4)).toBe(3);
  });

  it('keeps exact 844px Stitch bands on desktop and shifts Flair signs up cleanly for iOS URL bars', () => {
    const desktop = computeWhiteTileVerticalLayout(844, 34, 0);
    expect(desktop.bandStartRow).toBe(8);
    expect(desktop.band1TopPx).toBe(288);
    expect(desktop.band2TopPx).toBe(360);
    expect(desktop.band3TopPx).toBe(576);
    expect(desktop.nowArrivingTopPx).toBe(236);
    expect(desktop.contentTopPaddingPx).toBe(110);
    expect(34 + desktop.contentTopPaddingPx).toBe(144);
    expect(desktop.bottomRowShift).toBe(0);
    expect(desktop.isCompactViewport).toBe(false);

    const flairTiles = getScatteredTilesForSlide('flair-fares');
    expect(
      resolveVisibleTilesForLayout(flairTiles, true, desktop),
    ).toHaveLength(flairTiles.length);

    // iPhone with iOS Safari URL bar visible (~664px viewport height)
    const iosUrlBar = computeWhiteTileVerticalLayout(664, 34, 0);
    expect(iosUrlBar.bandStartRow).toBe(6);
    expect(iosUrlBar.band1TopPx).toBe(216);
    expect(iosUrlBar.band2TopPx).toBe(288);
    expect(iosUrlBar.band3TopPx).toBe(504);
    expect(iosUrlBar.nowArrivingTopPx).toBe(164);
    expect(iosUrlBar.contentTopPaddingPx).toBe(110);
    expect(34 + iosUrlBar.contentTopPaddingPx).toBe(144);
    expect(iosUrlBar.isCompactViewport).toBe(true);

    const iosNotch = computeWhiteTileVerticalLayout(664, 81, 0);
    expect(iosNotch.contentTopPaddingPx).toBe(63);
    expect(81 + iosNotch.contentTopPaddingPx).toBe(144);

    const topMargin = iosUrlBar.nowArrivingTopPx - 34;
    const bottomMargin = 664 - (iosUrlBar.band3TopPx + 36);
    expect(Math.abs(topMargin - bottomMargin)).toBeLessThanOrEqual(24);

    const visibleOnIos = resolveVisibleTilesForLayout(
      flairTiles,
      true,
      iosUrlBar,
    );
    for (const tile of visibleOnIos) {
      if (tile.row < iosUrlBar.bandStartRow) {
        expect(tile.row).toBeLessThanOrEqual(iosUrlBar.bandStartRow - 3);
      } else {
        expect(tile.row).toBeGreaterThanOrEqual(iosUrlBar.bandStartRow + 9);
        expect(tile.row).toBeLessThan(iosUrlBar.totalRows);
      }
    }

    // Taller modern iPhone (~745px viewport height)
    const iosTall = computeWhiteTileVerticalLayout(745, 34, 0);
    expect(iosTall.bandStartRow).toBe(7);
    expect(iosTall.band2TopPx).toBe(324);

    // Compact iPhone SE (559px) with home-indicator bottom inset (34px)
    const iosCompactSe = computeWhiteTileVerticalLayout(559, 34, 34);
    expect(iosCompactSe.bandStartRow).toBe(4);
    expect(iosCompactSe.band1TopPx).toBe(144);
    expect(iosCompactSe.band2TopPx).toBe(216);
    expect(iosCompactSe.band3TopPx).toBe(432);
    expect(iosCompactSe.band3TopPx + 36).toBeLessThanOrEqual(559 - 34);
    expect(iosCompactSe.contentTopPaddingPx).toBe(86);
    expect(34 + iosCompactSe.contentTopPaddingPx).toBe(120);
  });

  it('keeps the top-left logo zone below the progress bar free of colored tiles on every slide', () => {
    const slides = buildWrappedSlides(makeSummary());
    for (const slide of slides) {
      const tiles = getScatteredTilesForSlide(slide.id);
      const overlapping = tiles.filter((tile) => tile.row <= 1 && tile.col <= 1);
      expect(overlapping, `slide ${slide.id} top-left logo overlap`).toEqual([]);
    }
  });

  it('schedules TTC door-close before Flair title cards finish', () => {
    const standard = getFlairDoorAudioSchedule(6000);
    expect(standard.playCloseAtMs).toBe(
      6000 - TTC_DOOR_CLOSE_DURATION_MS - FLAIR_DOOR_CLOSE_END_PADDING_MS,
    );
    expect(standard.playCloseAtMs).toBe(2138);
    expect(standard.playCloseAtMs).toBeGreaterThan(0);
    expect(standard.playCloseAtMs + TTC_DOOR_CLOSE_DURATION_MS).toBeLessThanOrEqual(
      6000,
    );

    const fourSec = getFlairDoorAudioSchedule(4000);
    expect(fourSec.playCloseAtMs).toBe(
      4000 - TTC_DOOR_CLOSE_DURATION_MS - FLAIR_DOOR_CLOSE_END_PADDING_MS,
    );
    expect(fourSec.playCloseAtMs).toBe(138);
    expect(fourSec.playCloseAtMs).toBeGreaterThan(0);
    expect(fourSec.playCloseAtMs + TTC_DOOR_CLOSE_DURATION_MS).toBeLessThanOrEqual(
      4000,
    );

    const twoSec = getFlairDoorAudioSchedule(2000);
    expect(twoSec.playCloseAtMs).toBe(0);
  });

  it('schedules mech type cues when text reveals on content slides and excludes flair title slides', () => {
    const slides = buildWrappedSlides(makeSummary());
    const flair = slides.find((s) => s.isFlair);
    const intro = slides.find((s) => s.id === 'intro');
    const taps = slides.find((s) => s.id === 'taps');
    const topMode = slides.find((s) => s.id === 'top-mode');
    const earliestLatest = slides.find((s) => s.id === 'earliest-latest');
    const persona = slides.find((s) => s.id === 'persona');
    const secondaryPersona = slides.find((s) => s.id === 'persona-secondary');
    expect(
      flair &&
        intro &&
        taps &&
        topMode &&
        earliestLatest &&
        persona &&
        secondaryPersona,
    ).toBeDefined();
    if (
      !flair ||
      !intro ||
      !taps ||
      !topMode ||
      !earliestLatest ||
      !persona ||
      !secondaryPersona
    )
      return;

    const flairTimings = getSlideAnimationTimings(flair, 6000);
    const contentTimings = getSlideAnimationTimings(taps, 8000);

    expect(getSlideTextRevealCueDelaysMs(flair, flairTimings)).toEqual([]);
    expect(
      getSlideTextRevealCueDelaysMs(flair, flairTimings, {
        prefersReducedMotion: true,
      }),
    ).toEqual([]);

    expect(getSlideTextRevealCueDelaysMs(taps, contentTimings)).toEqual([
      0, 1000, 4000,
    ]);
    expect(getSlideTextRevealCueDelaysMs(topMode, contentTimings)).toEqual([
      0, 1000, 3160, 4000,
    ]);
    expect(CONTENT_BEAT4_OFFSET_SEC).toBe(2);
    expect(getSlideTextRevealCueDelaysMs(intro, contentTimings)).toEqual([
      0, 1000, 4000, 6000,
    ]);
    expect(getSlideTextRevealCueDelaysMs(earliestLatest, contentTimings)).toEqual([
      0, 1000, 4000,
    ]);
    expect(getSlideTextRevealCueDelaysMs(persona, contentTimings)).toEqual([
      0, 1000, 1750, 4000,
    ]);
    expect(
      getSlideTextRevealCueDelaysMs(secondaryPersona, contentTimings),
    ).toEqual([0, 1000, 1750, 4000]);
    expect(
      getSlideTextRevealCueDelaysMs(taps, contentTimings, {
        prefersReducedMotion: true,
      }),
    ).toEqual([0]);
  });
});

describe('splitPersonaHeadline', () => {
  it('omits top line for 1-word persona titles and splits multi-word titles', () => {
    expect(splitPersonaHeadline('Crodie')).toEqual([null, 'CRODIE']);
    expect(splitPersonaHeadline('Gerber')).toEqual([null, 'GERBER']);
    expect(splitPersonaHeadline('Suburb Commuter')).toEqual([
      'SUBURB',
      'COMMUTER',
    ]);
    expect(splitPersonaHeadline('Early Bird Commuter')).toEqual([
      'EARLY BIRD',
      'COMMUTER',
    ]);
    expect(splitPersonaHeadline('')).toEqual(['TRANSIT', 'RIDER']);
  });
});

