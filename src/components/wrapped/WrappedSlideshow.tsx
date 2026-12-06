import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { ThemeName } from 'cuelume';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  LayoutList,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type TouchEvent,
} from 'react';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Separator } from '@/components/ui/separator.tsx';
import { Switch } from '@/components/ui/switch.tsx';
import { playCue, playRevealCue, SOUND_THEMES } from '@/lib/sound.ts';
import { cn } from '@/lib/utils.ts';
import type {
  ModeBreakdownItem,
  WrappedPeriod,
  WrappedPeriodOption,
  WrappedSummary,
} from '@/wrappedStats.ts';
import { AnimatedBar } from './AnimatedBar.tsx';
import { AnimatedNumber } from './AnimatedNumber.tsx';
import { RankedList } from './RankedList.tsx';
import {
  buildWrappedSlides,
  clampSlideDurationSec,
  getNextSlideIndex,
  getPrevSlideIndex,
  MAX_SLIDE_DURATION_SEC,
  MIN_SLIDE_DURATION_SEC,
} from './slideshow.ts';
import { StoryProgressBar } from './StoryProgressBar.tsx';
import {
  ModeBreakdownChart,
  MonthlyActivityChart,
  TimeOfDayChart,
  WeeklyPatternChart,
} from './WrappedCharts.tsx';

interface WrappedSlideshowProps {
  summary: WrappedSummary;
  visibleModes: ModeBreakdownItem[];
  periodKey: string;
  availablePeriods: WrappedPeriodOption[];
  effectivePeriod: WrappedPeriod;
  onSelectPeriod: (period: WrappedPeriod) => void;
  durationSec: number;
  onDurationSecChange: (nextSec: number) => void;
  soundEnabled: boolean;
  soundTheme: ThemeName;
  onToggleSound: (enabled: boolean) => void;
  onSelectSoundTheme: (theme: ThemeName) => void;
  replayKey: number;
  onReplay: () => void;
  onSwitchToAllPage: () => void;
  onExit?: () => void;
}

function formatCad(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

const slideMotionVariants = {
  enter: (direction: number) => ({
    opacity: 0,
    x: direction > 0 ? 28 : -28,
  }),
  center: {
    opacity: 1,
    x: 0,
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction > 0 ? -28 : 28,
  }),
};

export function WrappedSlideshow({
  summary,
  visibleModes,
  periodKey,
  availablePeriods,
  effectivePeriod,
  onSelectPeriod,
  durationSec,
  onDurationSecChange,
  soundEnabled,
  soundTheme,
  onToggleSound,
  onSelectSoundTheme,
  replayKey,
  onReplay,
  onSwitchToAllPage,
  onExit,
}: WrappedSlideshowProps) {
  const prefersReducedMotion = useReducedMotion();
  const slides = useMemo(() => buildWrappedSlides(summary), [summary]);

  const [slideIndex, setSlideIndex] = useState<number>(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [slideRunKey, setSlideRunKey] = useState<number>(0);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeHandledRef = useRef<boolean>(false);

  const safeIndex = Math.min(slideIndex, Math.max(0, slides.length - 1));
  const currentSlide = slides[safeIndex];
  const isFirstSlide = safeIndex === 0;
  const isLastSlide = safeIndex >= slides.length - 1;

  const goNext = useCallback(
    (isAuto: boolean) => {
      if (slides.length === 0) return;

      if (isAuto && safeIndex >= slides.length - 1) {
        setIsPaused(true);
        playRevealCue('subtle');
        return;
      }

      const next = getNextSlideIndex(safeIndex, slides.length, !isAuto);
      setDirection(1);
      setSlideIndex(next);
      setIsPaused(false);
      if (slides[next]?.id === 'finale') {
        playRevealCue('normal');
      } else {
        playCue('navigate', { direction: 'forward', emphasis: 'subtle' });
      }
    },
    [safeIndex, slides],
  );

  const goPrev = useCallback(() => {
    if (slides.length === 0) return;

    if (safeIndex === 0) {
      setSlideRunKey((k) => k + 1);
      setDirection(-1);
      playCue('navigate', { direction: 'back', emphasis: 'subtle' });
      return;
    }

    setDirection(-1);
    setSlideIndex(getPrevSlideIndex(safeIndex));
    setIsPaused(false);
    playCue('navigate', { direction: 'back', emphasis: 'subtle' });
  }, [safeIndex, slides.length]);

  const jumpToSlide = useCallback(
    (targetIndex: number) => {
      const clamped = Math.min(Math.max(0, targetIndex), slides.length - 1);
      setDirection(clamped >= safeIndex ? 1 : -1);
      setSlideIndex(clamped);
      setSlideRunKey((k) => k + 1);
      setIsPaused(false);
    },
    [safeIndex, slides.length],
  );

  const togglePaused = useCallback(() => {
    setIsPaused((prev) => {
      const next = !prev;
      playCue('toggle', {
        direction: next ? 'back' : 'forward',
        emphasis: 'subtle',
      });
      return next;
    });
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext(false);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === ' ') {
        if (
          target &&
          (target.tagName === 'BUTTON' ||
            target.tagName === 'A' ||
            target.getAttribute('role') === 'switch' ||
            target.getAttribute('role') === 'tab')
        ) {
          return;
        }
        e.preventDefault();
        togglePaused();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [goNext, goPrev, togglePaused]);

  function handleStageClick(e: MouseEvent<HTMLDivElement>) {
    if (swipeHandledRef.current) {
      swipeHandledRef.current = false;
      return;
    }

    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        'button, a, input, select, label, [role="switch"], [data-no-slide-nav]',
      )
    ) {
      return;
    }

    const selection = window.getSelection()?.toString().trim();
    if (selection) return;

    const rect = e.currentTarget.getBoundingClientRect();
    if (e.clientX - rect.left < rect.width / 2) {
      goPrev();
    } else {
      goNext(false);
    }
  }

  function handleTouchStart(e: TouchEvent<HTMLDivElement>) {
    if (e.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }

  function handleTouchEnd(e: TouchEvent<HTMLDivElement>) {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;

    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      swipeHandledRef.current = true;
      window.setTimeout(() => {
        swipeHandledRef.current = false;
      }, 250);
      if (dx < 0) {
        goNext(false);
      } else {
        goPrev();
      }
    }
  }

  function renderSlideContent() {
    if (!currentSlide) return null;

    switch (currentSlide.id) {
      case 'taps':
        return (
          <div className="mx-auto flex w-full max-w-2xl flex-col justify-center gap-6 py-2">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold tracking-wider text-primary uppercase">
                {currentSlide.eyebrow}
              </span>
              <h2 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                You tapped your card
              </h2>
              <div className="flex flex-wrap items-baseline gap-3 pt-1">
                <AnimatedNumber
                  id="wrapped-total-taps"
                  value={summary.totalTaps}
                  sound
                  immediate
                  replayKey={slideRunKey}
                  className="text-6xl font-extrabold tracking-tight text-foreground sm:text-8xl"
                />
                <span className="text-xl font-bold text-muted-foreground sm:text-2xl">
                  {summary.totalTaps === 1 ? 'time' : 'times'}
                </span>
              </div>
              <p className="text-sm text-muted-foreground sm:text-base">
                Across {summary.activeDays}{' '}
                {summary.activeDays === 1 ? 'active day' : 'active days'} in{' '}
                {summary.periodLabel}.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              <div className="flex flex-col gap-1 rounded-xl border border-border bg-card/85 px-4 py-3.5 shadow-xs">
                <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                  Paired Trips
                </span>
                <AnimatedNumber
                  value={summary.totalTrips}
                  immediate
                  replayKey={slideRunKey}
                  className="text-2xl font-bold text-foreground sm:text-3xl"
                />
                <span className="text-xs text-muted-foreground">
                  GO pairs combined
                </span>
              </div>
              <div className="flex flex-col gap-1 rounded-xl border border-border bg-card/85 px-4 py-3.5 shadow-xs">
                <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                  Unique Stops
                </span>
                <AnimatedNumber
                  value={summary.uniqueStopsCount}
                  immediate
                  replayKey={slideRunKey}
                  className="text-2xl font-bold text-foreground sm:text-3xl"
                />
                <span className="text-xs text-muted-foreground">
                  Stations &amp; stops visited
                </span>
              </div>
            </div>
          </div>
        );

      case 'spend':
        return (
          <div className="mx-auto flex w-full max-w-2xl flex-col justify-center gap-6 py-2">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold tracking-wider text-primary uppercase">
                {currentSlide.eyebrow}
              </span>
              <h2 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                Total money spent
              </h2>
              <div className="pt-1">
                <AnimatedNumber
                  id="wrapped-total-spent"
                  value={summary.totalSpentCents}
                  format="currency-cents"
                  sound
                  immediate
                  replayKey={slideRunKey}
                  className="text-6xl font-extrabold tracking-tight text-foreground sm:text-8xl"
                />
              </div>
              <p className="text-sm text-muted-foreground sm:text-base">
                Averaging {formatCad(summary.avgTapCents)} per tap and{' '}
                {formatCad(summary.avgTripCents)} per trip.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              <div className="flex flex-col gap-1 rounded-xl border border-border bg-card/85 px-4 py-3.5 shadow-xs">
                <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                  Total Reloaded
                </span>
                <AnimatedNumber
                  value={summary.totalLoadedCents}
                  format="currency-cents"
                  immediate
                  replayKey={slideRunKey}
                  className="text-2xl font-bold text-foreground sm:text-3xl"
                />
                <span className="text-xs text-muted-foreground">
                  {summary.loadCount}{' '}
                  {summary.loadCount === 1 ? 'card load' : 'card loads'}
                </span>
              </div>
              <div className="flex flex-col gap-1 rounded-xl border border-border bg-card/85 px-4 py-3.5 shadow-xs">
                <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                  Highest Single Fare
                </span>
                {summary.mostExpensiveTrip ? (
                  <>
                    <AnimatedNumber
                      value={summary.mostExpensiveTrip.spentCents}
                      format="currency-cents"
                      immediate
                      replayKey={slideRunKey}
                      className="text-2xl font-bold text-foreground sm:text-3xl"
                    />
                    <span className="text-xs break-words text-muted-foreground">
                      {summary.mostExpensiveTrip.label}
                    </span>
                  </>
                ) : (
                  <span className="text-2xl font-bold text-foreground">—</span>
                )}
              </div>
            </div>
          </div>
        );

      case 'transfers':
        return (
          <div className="mx-auto flex w-full max-w-2xl flex-col justify-center gap-6 py-2">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold tracking-wider text-primary uppercase">
                {currentSlide.eyebrow}
              </span>
              <h2 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                Free transfer share
              </h2>
              <div className="flex flex-wrap items-baseline gap-3 pt-1">
                <AnimatedNumber
                  id="wrapped-free-transfers"
                  value={summary.freeTransferPct}
                  format="percent"
                  sound
                  immediate
                  replayKey={slideRunKey}
                  className="text-6xl font-extrabold tracking-tight text-foreground sm:text-8xl"
                />
                <span className="text-lg font-semibold text-muted-foreground sm:text-2xl">
                  of all taps
                </span>
              </div>
              <p className="text-sm text-muted-foreground sm:text-base">
                {summary.freeTransferCount} of {summary.totalTaps} taps were free
                transfers, saving roughly{' '}
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {formatCad(summary.estimatedTransferSavingsCents)}
                </span>
                .
              </p>
            </div>

            <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card/85 px-4 py-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-foreground sm:text-sm">
                <span>Free transfer ratio</span>
                <span className="font-mono tabular-nums">
                  {summary.freeTransferCount} / {summary.totalTaps}
                </span>
              </div>
              <AnimatedBar
                widthPct={summary.freeTransferPct}
                immediate
                replayKey={slideRunKey}
              />
            </div>
          </div>
        );

      case 'modes':
        return (
          <div
            id="wrapped-mode-breakdown"
            className="mx-auto flex w-full max-w-3xl flex-col gap-4"
          >
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold tracking-wider text-primary uppercase">
                {currentSlide.eyebrow}
              </span>
              <h2 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                Transit Mode Breakdown
              </h2>
              <p className="text-xs text-muted-foreground sm:text-sm">
                Taps across Subway, Bus, Streetcar, GO Train, and UP Express
              </p>
            </div>

            <ModeBreakdownChart
              modes={visibleModes}
              periodKey={`${periodKey}-slide`}
              replayKey={slideRunKey}
              immediate
              expanded
            />
          </div>
        );

      case 'subway':
        return (
          <div
            id="wrapped-subway-section"
            className="mx-auto flex w-full max-w-2xl flex-col gap-4"
          >
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold tracking-wider text-primary uppercase">
                {currentSlide.eyebrow}
              </span>
              <h2 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                Top 5 Subway Stations
              </h2>
            </div>

            <div className="rounded-xl border border-border bg-card/85 p-4 shadow-xs sm:p-5">
              <RankedList
                items={summary.topSubwayStations}
                showSublabel={false}
                showShare
                immediate
                replayKey={slideRunKey}
              />
            </div>

            {summary.mostRiddenSubwayLine ? (
              <div
                id="wrapped-top-subway-line"
                className="flex flex-col gap-1.5 rounded-xl border border-border bg-card/90 px-4 py-3.5 shadow-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                    Most Ridden Line
                  </span>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    #1 Line
                  </Badge>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-base font-bold text-foreground sm:text-lg">
                    {summary.mostRiddenSubwayLine.label}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums sm:text-sm">
                    <AnimatedNumber
                      value={summary.mostRiddenSubwayLine.count}
                      immediate
                      replayKey={slideRunKey}
                    />{' '}
                    {summary.mostRiddenSubwayLine.count === 1 ? 'tap' : 'taps'}{' '}
                    ({summary.mostRiddenSubwayLine.sharePct}%) ·{' '}
                    {formatCad(summary.mostRiddenSubwayLine.spentCents)}
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        );

      case 'bus':
        return (
          <div
            id="wrapped-bus-section"
            className="mx-auto flex w-full max-w-4xl flex-col gap-4"
          >
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold tracking-wider text-primary uppercase">
                {currentSlide.eyebrow}
              </span>
              <h2 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                Top Bus Routes &amp; Stops
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card/85 p-4 shadow-xs">
                <span className="text-xs font-bold text-muted-foreground">
                  Top 5 Bus Routes
                </span>
                {summary.topBusRoutes.length > 0 ? (
                  <RankedList
                    items={summary.topBusRoutes}
                    immediate
                    replayKey={slideRunKey}
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No named bus routes in this period.
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card/85 p-4 shadow-xs">
                <span className="text-xs font-bold text-muted-foreground">
                  Top 5 Bus Stops
                </span>
                {summary.topBusStops.length > 0 ? (
                  <RankedList
                    items={summary.topBusStops}
                    immediate
                    replayKey={slideRunKey}
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No bus stops recorded in this period.
                  </p>
                )}
              </div>
            </div>
          </div>
        );

      case 'streetcar':
        return (
          <div
            id="wrapped-streetcar-section"
            className="mx-auto flex w-full max-w-4xl flex-col gap-4"
          >
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold tracking-wider text-primary uppercase">
                {currentSlide.eyebrow}
              </span>
              <h2 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                Top Streetcar Routes &amp; Stops
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card/85 p-4 shadow-xs">
                <span className="text-xs font-bold text-muted-foreground">
                  Top 5 Streetcar Routes
                </span>
                {summary.topStreetcarRoutes.length > 0 ? (
                  <RankedList
                    items={summary.topStreetcarRoutes}
                    immediate
                    replayKey={slideRunKey}
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No streetcar routes in this period.
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card/85 p-4 shadow-xs">
                <span className="text-xs font-bold text-muted-foreground">
                  Top 5 Streetcar Stops
                </span>
                {summary.topStreetcarStops.length > 0 ? (
                  <RankedList
                    items={summary.topStreetcarStops}
                    immediate
                    replayKey={slideRunKey}
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No streetcar stops recorded in this period.
                  </p>
                )}
              </div>
            </div>
          </div>
        );

      case 'time-of-day':
        return (
          <div
            id="wrapped-tod-section"
            className="mx-auto flex w-full max-w-3xl flex-col gap-4"
          >
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold tracking-wider text-primary uppercase">
                {currentSlide.eyebrow}
              </span>
              <h2 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                When you usually ride
              </h2>
              <p className="text-xs text-muted-foreground sm:text-sm">
                Hour-by-hour taps across TTC service hours (6 AM–2 AM)
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card/85 px-4 py-3 shadow-xs">
                <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                  Average Tap Time
                </span>
                <span
                  id="wrapped-avg-time"
                  className="font-mono text-xl font-bold text-foreground tabular-nums sm:text-2xl"
                >
                  {summary.avgTimeOfDayLabel ?? '—'}
                </span>
              </div>
              <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card/85 px-4 py-3 shadow-xs">
                <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                  Peak Hour
                </span>
                <span className="font-mono text-base font-bold text-foreground tabular-nums sm:text-lg">
                  {summary.peakHourLabel
                    ? `${summary.peakHourLabel} (${summary.peakHourTrips})`
                    : '—'}
                </span>
              </div>
            </div>

            <TimeOfDayChart
              hours={summary.hourlyBreakdown}
              overnightTaps={summary.overnightTaps}
              periodKey={`${periodKey}-slide`}
              replayKey={slideRunKey}
              immediate
              expanded
            />
          </div>
        );

      case 'months':
        return (
          <div
            id="wrapped-months-section"
            className="mx-auto flex w-full max-w-3xl flex-col gap-4"
          >
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold tracking-wider text-primary uppercase">
                {currentSlide.eyebrow}
              </span>
              <h2 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                Your busiest &amp; quietest months
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div
                id="wrapped-busiest-month"
                className="flex flex-col gap-0.5 rounded-xl border border-border bg-card/85 px-4 py-3 shadow-xs"
              >
                <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                  Most Popular Month
                </span>
                <span className="text-base font-bold text-foreground sm:text-lg">
                  {summary.busiestMonth ? summary.busiestMonth.label : '—'}
                </span>
                {summary.busiestMonth ? (
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    <AnimatedNumber
                      value={summary.busiestMonth.taps}
                      immediate
                      replayKey={slideRunKey}
                    />{' '}
                    {summary.busiestMonth.taps === 1 ? 'tap' : 'taps'} ·{' '}
                    {formatCad(summary.busiestMonth.spentCents)}
                  </span>
                ) : null}
              </div>

              <div
                id="wrapped-least-month"
                className="flex flex-col gap-0.5 rounded-xl border border-border bg-card/85 px-4 py-3 shadow-xs"
              >
                <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                  Least Popular Month
                </span>
                <span className="text-base font-bold text-foreground sm:text-lg">
                  {summary.leastPopularMonth
                    ? summary.leastPopularMonth.label
                    : '—'}
                </span>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {summary.leastPopularMonth ? (
                    <>
                      <AnimatedNumber
                        value={summary.leastPopularMonth.taps}
                        immediate
                        replayKey={slideRunKey}
                      />{' '}
                      {summary.leastPopularMonth.taps === 1 ? 'tap' : 'taps'}{' '}
                      · {formatCad(summary.leastPopularMonth.spentCents)}
                    </>
                  ) : (
                    'Need 2+ active months'
                  )}
                </span>
              </div>
            </div>

            <MonthlyActivityChart
              months={summary.monthlyBreakdown}
              busiestKey={summary.busiestMonth?.key ?? null}
              leastKey={summary.leastPopularMonth?.key ?? null}
              periodKey={`${periodKey}-slide`}
              replayKey={slideRunKey}
              immediate
              expanded
            />
          </div>
        );

      case 'persona':
        return (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold tracking-wider text-primary uppercase">
                  {currentSlide.eyebrow}
                </span>
                <Badge variant="outline" className="text-[11px]">
                  Persona
                </Badge>
              </div>
              <div
                id="wrapped-persona-title"
                className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl"
              >
                {summary.persona.title}
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground sm:text-sm">
                {summary.persona.summary}
              </p>
            </div>

            <WeeklyPatternChart
              days={summary.weekdayBreakdown}
              busiestDayIndex={summary.busiestWeekday?.dayIndex ?? null}
              periodKey={`${periodKey}-slide`}
              replayKey={slideRunKey}
              immediate
              expanded
            />

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card/85 px-3 py-2.5 shadow-xs">
                <span className="text-[10.5px] font-bold tracking-wider text-muted-foreground uppercase">
                  Longest Streak
                </span>
                <span className="font-mono text-sm font-bold text-foreground tabular-nums">
                  {summary.longestStreak
                    ? `${summary.longestStreak.days} ${
                        summary.longestStreak.days === 1 ? 'day' : 'days'
                      }`
                    : '—'}
                </span>
              </div>
              <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card/85 px-3 py-2.5 shadow-xs">
                <span className="text-[10.5px] font-bold tracking-wider text-muted-foreground uppercase">
                  Busiest Day
                </span>
                <span className="text-sm font-bold break-words text-foreground">
                  {summary.busiestDay ? summary.busiestDay.date : '—'}
                </span>
              </div>
              <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card/85 px-3 py-2.5 shadow-xs">
                <span className="text-[10.5px] font-bold tracking-wider text-muted-foreground uppercase">
                  Earliest Tap
                </span>
                <span className="font-mono text-sm font-bold text-foreground tabular-nums">
                  {summary.earliestTap ? summary.earliestTap.timeLabel : '—'}
                </span>
              </div>
              <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card/85 px-3 py-2.5 shadow-xs">
                <span className="text-[10.5px] font-bold tracking-wider text-muted-foreground uppercase">
                  Latest Tap
                </span>
                <span className="font-mono text-sm font-bold text-foreground tabular-nums">
                  {summary.latestTap ? summary.latestTap.timeLabel : '—'}
                </span>
              </div>
            </div>
          </div>
        );

      case 'finale': {
        const topMode = [...visibleModes]
          .filter((m) => m.taps > 0)
          .sort((a, b) => b.taps - a.taps)[0];
        return (
          <div className="mx-auto flex w-full max-w-3xl flex-col justify-center gap-5 py-2">
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold tracking-wider text-primary uppercase">
                {currentSlide.eyebrow}
              </span>
              <h2 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-4xl">
                {summary.periodLabel}
              </h2>
              <p className="text-sm text-muted-foreground">
                {summary.persona.title}
                {summary.dateRangeLabel ? ` · ${summary.dateRangeLabel}` : ''}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card/85 px-3.5 py-3 shadow-xs">
                <span className="text-[10.5px] font-bold tracking-wider text-muted-foreground uppercase">
                  Total Taps
                </span>
                <AnimatedNumber
                  value={summary.totalTaps}
                  immediate
                  replayKey={slideRunKey}
                  className="text-xl font-bold text-foreground sm:text-2xl"
                />
              </div>
              <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card/85 px-3.5 py-3 shadow-xs">
                <span className="text-[10.5px] font-bold tracking-wider text-muted-foreground uppercase">
                  Total Spent
                </span>
                <AnimatedNumber
                  value={summary.totalSpentCents}
                  format="currency-cents"
                  immediate
                  replayKey={slideRunKey}
                  className="text-xl font-bold text-foreground sm:text-2xl"
                />
              </div>
              <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card/85 px-3.5 py-3 shadow-xs">
                <span className="text-[10.5px] font-bold tracking-wider text-muted-foreground uppercase">
                  Free Transfers
                </span>
                <AnimatedNumber
                  value={summary.freeTransferPct}
                  format="percent"
                  immediate
                  replayKey={slideRunKey}
                  className="text-xl font-bold text-foreground sm:text-2xl"
                />
              </div>
              <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card/85 px-3.5 py-3 shadow-xs">
                <span className="text-[10.5px] font-bold tracking-wider text-muted-foreground uppercase">
                  Avg Tap Time
                </span>
                <span className="font-mono text-xl font-bold text-foreground tabular-nums sm:text-2xl">
                  {summary.avgTimeOfDayLabel ?? '—'}
                </span>
              </div>
              <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card/85 px-3.5 py-3 shadow-xs">
                <span className="text-[10.5px] font-bold tracking-wider text-muted-foreground uppercase">
                  Top Mode
                </span>
                <span className="text-sm font-bold text-foreground sm:text-base">
                  {topMode ? `${topMode.label} (${topMode.sharePct}%)` : '—'}
                </span>
              </div>
              <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-card/85 px-3.5 py-3 shadow-xs">
                <span className="text-[10.5px] font-bold tracking-wider text-muted-foreground uppercase">
                  Busiest Month
                </span>
                <span className="text-sm font-bold text-foreground sm:text-base">
                  {summary.busiestMonth ? summary.busiestMonth.label : '—'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1" data-no-slide-nav>
              <Button
                id="wrapped-replay-slide-btn"
                type="button"
                size="sm"
                data-cuelume-tap
                onClick={onReplay}
              >
                <RotateCcw className="size-3.5" />
                Replay Slideshow
              </Button>
              <Button
                id="wrapped-all-stats-slide-btn"
                type="button"
                variant="outline"
                size="sm"
                data-cuelume-tap
                onClick={onSwitchToAllPage}
              >
                <LayoutList className="size-3.5" />
                View All Stats on One Page
              </Button>
              {onExit ? (
                <Button
                  id="wrapped-finale-exit-btn"
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-cuelume-close
                  onClick={onExit}
                >
                  <ArrowLeft className="size-3.5" />
                  Back to History
                </Button>
              ) : null}
            </div>
          </div>
        );
      }
    }
  }

  return (
    <div
      id="wrapped-slide-stage"
      onClick={handleStageClick}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="flex min-h-dvh w-full flex-col justify-between bg-[radial-gradient(circle_at_50%_0%,#ffffff_0%,#f6f5f1_62%)] text-foreground"
      aria-label="PRESTO Wrapped slideshow"
    >
      <header
        className="flex w-full flex-col gap-2 px-4 pt-3 sm:px-8 sm:pt-4"
        data-no-slide-nav
      >
        <StoryProgressBar
          slides={slides}
          currentIndex={safeIndex}
          durationMs={durationSec * 1000}
          isPaused={isPaused}
          runKey={replayKey + slideRunKey}
          onAdvance={() => goNext(true)}
          onSelectSlide={jumpToSlide}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-2">
            {onExit ? (
              <Button
                id="wrapped-exit-btn"
                type="button"
                variant="ghost"
                size="sm"
                data-cuelume-close
                aria-label="Back to Trip History"
                onClick={onExit}
                className="h-8 gap-1.5 px-2 text-xs font-semibold"
              >
                <ArrowLeft className="size-3.5" />
                <span className="hidden sm:inline">History</span>
              </Button>
            ) : null}

            <span
              id="wrapped-slide-counter"
              className="font-mono text-xs font-bold text-foreground tabular-nums"
            >
              {safeIndex + 1} / {slides.length}
            </span>
            <span className="hidden text-xs font-medium text-muted-foreground sm:inline">
              {currentSlide?.title}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div
              className="inline-flex items-center rounded-md border border-border bg-card/85 p-0.5 shadow-xs"
              title="Seconds per slide"
            >
              <button
                id="wrapped-duration-dec"
                type="button"
                data-cuelume-select
                aria-label="Decrease seconds per slide"
                disabled={durationSec <= MIN_SLIDE_DURATION_SEC}
                onClick={() =>
                  onDurationSecChange(clampSlideDurationSec(durationSec - 1))
                }
                className="inline-flex size-6 items-center justify-center rounded-sm text-foreground transition-colors hover:bg-secondary disabled:pointer-events-none disabled:opacity-40"
              >
                <Minus className="size-3" />
              </button>
              <span
                id="wrapped-duration-value"
                className="min-w-[2.1rem] text-center font-mono text-xs font-semibold text-foreground tabular-nums"
              >
                {durationSec}s
              </span>
              <button
                id="wrapped-duration-inc"
                type="button"
                data-cuelume-select
                aria-label="Increase seconds per slide"
                disabled={durationSec >= MAX_SLIDE_DURATION_SEC}
                onClick={() =>
                  onDurationSecChange(clampSlideDurationSec(durationSec + 1))
                }
                className="inline-flex size-6 items-center justify-center rounded-sm text-foreground transition-colors hover:bg-secondary disabled:pointer-events-none disabled:opacity-40"
              >
                <Plus className="size-3" />
              </button>
            </div>

            <Button
              id="wrapped-play-pause-btn"
              type="button"
              variant="outline"
              size="sm"
              aria-pressed={isPaused}
              aria-label={isPaused ? 'Resume slideshow' : 'Pause slideshow'}
              onClick={togglePaused}
              className="h-7 bg-card/85 px-2 text-xs"
            >
              {isPaused ? (
                <>
                  <Play className="size-3" />
                  <span className="hidden xs:inline sm:inline">Play</span>
                </>
              ) : (
                <>
                  <Pause className="size-3" />
                  <span className="hidden xs:inline sm:inline">Pause</span>
                </>
              )}
            </Button>

            <div className="flex items-center gap-1.5 rounded-md border border-border bg-card/85 px-2 py-1 shadow-xs">
              {soundEnabled ? (
                <Volume2 className="size-3.5 text-primary" aria-hidden="true" />
              ) : (
                <VolumeX
                  className="size-3.5 text-muted-foreground"
                  aria-hidden="true"
                />
              )}
              <Switch
                id="wrapped-sound-toggle"
                size="sm"
                checked={soundEnabled}
                aria-label="Toggle interaction sounds"
                onCheckedChange={onToggleSound}
              />
            </div>

            <Button
              id="wrapped-replay-btn"
              type="button"
              variant="outline"
              size="sm"
              data-cuelume-tap
              aria-label="Replay slideshow"
              onClick={onReplay}
              className="h-7 bg-card/85 px-2 text-xs"
            >
              <RotateCcw className="size-3" />
              <span className="hidden sm:inline">Replay</span>
            </Button>

            <Button
              id="wrapped-mode-all"
              type="button"
              variant="outline"
              size="sm"
              data-cuelume-select
              onClick={onSwitchToAllPage}
              className="h-7 bg-card/85 px-2 text-xs"
            >
              <LayoutList className="size-3" />
              <span className="hidden sm:inline">All Stats</span>
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            role="group"
            aria-label="Wrapped time period"
          >
            {availablePeriods.map((opt) => {
              const active = effectivePeriod === opt.id;
              return (
                <button
                  key={opt.id}
                  id={`wrapped-period-${opt.id.replace(':', '-')}`}
                  type="button"
                  data-cuelume-select
                  aria-pressed={active}
                  onClick={() => onSelectPeriod(opt.id)}
                  className={cn(
                    'relative shrink-0 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-colors',
                    active
                      ? 'border-primary text-primary-foreground'
                      : 'border-border bg-card/85 text-muted-foreground hover:text-foreground',
                  )}
                >
                  {active ? (
                    <motion.span
                      layoutId="wrapped-period-active"
                      className="absolute inset-0 rounded-full bg-primary"
                      transition={{
                        type: 'spring',
                        stiffness: 450,
                        damping: 35,
                      }}
                      aria-hidden="true"
                    />
                  ) : null}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>

          {soundEnabled ? (
            <div
              className="hidden flex-wrap items-center gap-1 sm:flex"
              role="group"
              aria-label="Sound theme"
            >
              <span className="mr-0.5 text-[11px] font-medium text-muted-foreground">
                Sound:
              </span>
              {SOUND_THEMES.map((themeOpt) => {
                const active = soundTheme === themeOpt.id;
                return (
                  <button
                    key={themeOpt.id}
                    id={`wrapped-sound-theme-${themeOpt.id}`}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSelectSoundTheme(themeOpt.id)}
                    className={cn(
                      'rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors',
                      active
                        ? 'border-primary/40 bg-accent text-accent-foreground'
                        : 'border-border bg-card/85 text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {themeOpt.label}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 cursor-pointer flex-col justify-center px-5 py-4 select-none sm:px-10 sm:py-6">
        <AnimatePresence mode="wait" custom={direction} initial={false}>
          <motion.div
            key={`${currentSlide?.id ?? 'empty'}-${slideRunKey}`}
            custom={direction}
            variants={prefersReducedMotion ? undefined : slideMotionVariants}
            initial={prefersReducedMotion ? false : 'enter'}
            animate="center"
            exit={prefersReducedMotion ? undefined : 'exit'}
            transition={{
              duration: prefersReducedMotion ? 0 : 0.28,
              ease: [0.16, 1, 0.3, 1],
            }}
          >
            {renderSlideContent()}
          </motion.div>
        </AnimatePresence>
      </main>

      <footer
        className="flex w-full items-center justify-between gap-2 border-t border-border/70 px-4 py-3 sm:px-8"
        data-no-slide-nav
      >
        <Button
          id="wrapped-prev-btn"
          type="button"
          variant="ghost"
          size="sm"
          disabled={isFirstSlide}
          onClick={goPrev}
          className="h-8 px-2.5 text-xs"
        >
          <ChevronLeft className="size-3.5" />
          Back
        </Button>

        <span className="text-[11px] text-muted-foreground">
          Tap left / right to navigate
        </span>

        <Button
          id="wrapped-next-btn"
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => goNext(false)}
          className="h-8 px-2.5 text-xs"
        >
          {isLastSlide ? (
            <>
              Restart
              <RotateCcw className="size-3" />
            </>
          ) : (
            <>
              Next
              <ChevronRight className="size-3.5" />
            </>
          )}
        </Button>
      </footer>

      <Separator className="hidden" />
    </div>
  );
}
