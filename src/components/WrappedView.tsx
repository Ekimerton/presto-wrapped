import { motion, MotionConfig } from 'framer-motion';
import {
  ArrowLeft,
  LayoutList,
  PlaySquare,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.tsx';
import { Separator } from '@/components/ui/separator.tsx';
import { Switch } from '@/components/ui/switch.tsx';
import {
  getSoundEnabled,
  getSoundTheme,
  playCountCue,
  playRevealCue,
  preloadTtcDoorAudio,
  setSoundEnabledPref,
  setSoundThemePref,
  SOUND_THEMES,
  stopTtcDoorSounds,
  unlockTtcDoorAudio,
} from '@/lib/sound.ts';
import { cn } from '@/lib/utils.ts';
import type { PrestoEvent } from '@/types.ts';
import {
  computeWrappedSummary,
  getAvailableWrappedPeriods,
  getDefaultWrappedPeriod,
  type WrappedPeriod,
} from '@/wrappedStats.ts';
import { AnimatedNumber } from './wrapped/AnimatedNumber.tsx';
import { RankedList } from './wrapped/RankedList.tsx';
import { loadSlideDurationSec, saveSlideDurationSec } from './wrapped/slideshow.ts';
import {
  ModeBreakdownChart,
  MonthlyActivityChart,
  TimeOfDayChart,
  WeeklyPatternChart,
} from './wrapped/WrappedCharts.tsx';
import { WrappedSlideshow } from './wrapped/WrappedSlideshow.tsx';

interface WrappedViewProps {
  events: PrestoEvent[];
  referenceNow: number;
  initialPeriod?: WrappedPeriod;
  onExit?: () => void;
}

function formatCad(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function MotionSection({
  children,
  delay = 0,
}: {
  children: React.ReactNode;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.42, delay, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

export function WrappedView({
  events,
  referenceNow,
  initialPeriod,
  onExit,
}: WrappedViewProps) {
  const nowDate = useMemo(() => new Date(referenceNow), [referenceNow]);

  const availablePeriods = useMemo(
    () => getAvailableWrappedPeriods(events, nowDate),
    [events, nowDate],
  );

  const defaultPeriod = useMemo(
    () => getDefaultWrappedPeriod(events, nowDate),
    [events, nowDate],
  );

  const [selectedPeriod, setSelectedPeriod] = useState<WrappedPeriod>(
    initialPeriod ?? defaultPeriod,
  );
  const [viewMode, setViewMode] = useState<'slideshow' | 'all'>('slideshow');
  const [slideDurationSec, setSlideDurationSec] = useState<number>(() =>
    loadSlideDurationSec(),
  );
  const [replayKey, setReplayKey] = useState<number>(0);
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() =>
    getSoundEnabled(),
  );
  const [soundTheme, setSoundThemeState] = useState(() => getSoundTheme());

  const effectivePeriod: WrappedPeriod =
    selectedPeriod.startsWith('year:') ||
    availablePeriods.some((opt) => opt.id === selectedPeriod)
      ? selectedPeriod
      : defaultPeriod;

  const summary = useMemo(
    () => computeWrappedSummary(events, effectivePeriod, nowDate),
    [events, effectivePeriod, nowDate],
  );

  const visibleModes = useMemo(
    () =>
      summary.modeBreakdown.filter(
        (mode) => mode.id !== 'other' || mode.taps > 0,
      ),
    [summary.modeBreakdown],
  );

  function handleReplay() {
    unlockTtcDoorAudio();
    setReplayKey((k) => k + 1);
    if (viewMode === 'all') {
      playCountCue(2000, 'forward');
      window.setTimeout(() => {
        playRevealCue('subtle');
      }, 2950);
    }
  }

  useEffect(() => {
    preloadTtcDoorAudio();
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute(
        'content',
        summary.totalTaps === 0 ? '#141415' : '#F6F5F0',
      );
  }, [summary.totalTaps]);

  function handleToggleSound(checked: boolean) {
    setSoundEnabledState(checked);
    void setSoundEnabledPref(checked);
  }

  function handleSelectSoundTheme(nextTheme: typeof soundTheme) {
    setSoundThemeState(nextTheme);
    setSoundThemePref(nextTheme);
  }

  if (summary.totalTaps === 0) {
    const emptyYear = effectivePeriod.startsWith('year:')
      ? effectivePeriod.slice(5)
      : null;

    return (
      <MotionConfig reducedMotion="user">
        <div
          id="wrapped-empty-state"
          className="min-h-dvh w-full bg-[#141415] sm:flex sm:items-center sm:justify-center sm:bg-[#0D0D0E] sm:px-4 sm:py-6"
          aria-labelledby="wrapped-heading"
        >
          <div className="font-wrapped-sans presto-dot-matrix relative flex min-h-dvh w-full flex-col overflow-x-hidden bg-[#141415] text-white sm:h-[844px] sm:min-h-[844px] sm:w-[390px] sm:overflow-y-auto sm:rounded-[28px] sm:shadow-[0_24px_70px_rgba(0,0,0,0.48)] sm:ring-1 sm:ring-white/10">
            {onExit ? (
              <button
                id="wrapped-exit-btn"
                type="button"
                data-cuelume-close
                aria-label="Back to Get Started"
                onClick={() => {
                  stopTtcDoorSounds();
                  onExit();
                }}
                className="font-display absolute top-[calc(1rem+env(safe-area-inset-top,0px))] left-5 z-10 inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-white/60 transition-colors hover:text-white sm:top-4"
              >
                <ArrowLeft className="size-3.5" />
                Back
              </button>
            ) : null}

            <main className="flex flex-1 flex-col justify-between gap-8 px-6 pt-[calc(4rem+env(safe-area-inset-top,0px))] pb-[calc(2rem+env(safe-area-inset-bottom,0px))] sm:pt-16 sm:pb-8">
              <div className="flex flex-1 flex-col justify-center">
                <p className="font-wrapped-mono text-xs font-bold tracking-[0.2em] text-[#B5D36A] uppercase">
                  {emptyYear ? `${emptyYear} WRAPPED` : 'PRESTO WRAPPED'}
                </p>
                <h1
                  id="wrapped-heading"
                  className="font-display mt-3 text-[34px] leading-tight font-black tracking-tight text-white"
                >
                  {emptyYear ? `No data found for ${emptyYear}` : 'No data found'}
                </h1>
                <p className="mt-3 text-[15px] leading-relaxed text-white/70">
                  {emptyYear
                    ? `We couldn’t find any PRESTO rides for ${emptyYear} on this card.`
                    : 'We couldn’t find any PRESTO rides on this card.'}
                </p>
              </div>

              <div>
                {effectivePeriod !== 'all' ? (
                  <button
                    id="wrapped-switch-all-btn"
                    type="button"
                    data-cuelume-tap
                    onClick={() => {
                      unlockTtcDoorAudio();
                      setSelectedPeriod('all');
                    }}
                    className="font-display presto-lime-glow flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#B5D36A] py-3.5 text-base font-black tracking-tight text-[#141415] transition-all hover:bg-[#C7E37D]"
                  >
                    <span>Go to All-Time Wrapped</span>
                    <span aria-hidden="true">→</span>
                  </button>
                ) : onExit ? (
                  <button
                    id="wrapped-switch-all-btn"
                    type="button"
                    data-cuelume-close
                    onClick={() => {
                      stopTtcDoorSounds();
                      onExit();
                    }}
                    className="font-display presto-lime-glow flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#B5D36A] py-3.5 text-base font-black tracking-tight text-[#141415] transition-all hover:bg-[#C7E37D]"
                  >
                    <span>Back to Start</span>
                  </button>
                ) : null}
              </div>
            </main>
          </div>
        </div>
      </MotionConfig>
    );
  }

  if (viewMode === 'slideshow') {
    return (
      <MotionConfig reducedMotion="user">
        <WrappedSlideshow
          key={`${effectivePeriod}-${replayKey}`}
          summary={summary}
          visibleModes={visibleModes}
          periodKey={effectivePeriod}
          availablePeriods={availablePeriods}
          effectivePeriod={effectivePeriod}
          onSelectPeriod={setSelectedPeriod}
          durationSec={slideDurationSec}
          onDurationSecChange={(nextSec) =>
            setSlideDurationSec(saveSlideDurationSec(nextSec))
          }
          soundEnabled={soundEnabled}
          soundTheme={soundTheme}
          onToggleSound={handleToggleSound}
          onSelectSoundTheme={handleSelectSoundTheme}
          replayKey={replayKey}
          onReplay={handleReplay}
          onSwitchToAllPage={() => {
            stopTtcDoorSounds();
            setViewMode('all');
          }}
          onExit={
            onExit
              ? () => {
                  stopTtcDoorSounds();
                  onExit();
                }
              : undefined
          }
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="min-h-dvh w-full bg-[radial-gradient(circle_at_50%_0%,#ffffff_0%,#f6f5f1_62%)] px-4 py-4 sm:px-6 sm:py-6"
        aria-labelledby="wrapped-heading"
      >
        <section className="mx-auto mb-6 flex w-full max-w-2xl flex-col gap-3.5">
          <Card className="gap-3 py-4 shadow-xs">
            <CardHeader className="px-4 pb-0">
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="flex items-start gap-2">
                  {onExit ? (
                    <Button
                      id="wrapped-exit-btn"
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-cuelume-close
                      aria-label="Back to Get Started"
                      onClick={onExit}
                      className="-ml-1.5 h-8 px-2 text-xs font-semibold"
                    >
                      <ArrowLeft className="size-3.5" />
                      Back
                    </Button>
                  ) : null}
                  <div>
                    <CardTitle
                      id="wrapped-heading"
                      className="text-[19px] font-extrabold tracking-tight"
                    >
                      PRESTO Wrapped
                    </CardTitle>
                    <CardDescription className="mt-0.5 text-[12.5px]">
                      {summary.periodLabel}
                      {summary.dateRangeLabel ? ` · ${summary.dateRangeLabel}` : ''}
                    </CardDescription>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className="inline-flex items-center rounded-md border border-border bg-secondary/60 p-0.5"
                    role="group"
                    aria-label="Wrapped display mode"
                  >
                    <button
                      id="wrapped-mode-slideshow"
                      type="button"
                      data-cuelume-select
                      aria-pressed={false}
                      onClick={() => {
                        unlockTtcDoorAudio();
                        setViewMode('slideshow');
                      }}
                      className="inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <PlaySquare className="size-3" />
                      Slideshow
                    </button>
                    <button
                      id="wrapped-mode-all"
                      type="button"
                      data-cuelume-select
                      aria-pressed
                      onClick={() => setViewMode('all')}
                      className="inline-flex items-center gap-1 rounded-sm bg-background px-2 py-1 text-xs font-semibold text-foreground shadow-xs transition-colors"
                    >
                      <LayoutList className="size-3" />
                      All Stats
                    </button>
                  </div>

                  <Button
                    id="wrapped-replay-btn"
                    type="button"
                    variant="outline"
                    size="sm"
                    data-cuelume-tap
                    onClick={handleReplay}
                  >
                    <RotateCcw className="size-3.5" />
                    Replay
                  </Button>

                  <div className="flex items-center gap-1.5 rounded-md border border-border bg-secondary/60 px-2.5 py-1">
                    {soundEnabled ? (
                      <Volume2 className="size-3.5 text-primary" aria-hidden="true" />
                    ) : (
                      <VolumeX
                        className="size-3.5 text-muted-foreground"
                        aria-hidden="true"
                      />
                    )}
                    <label
                      htmlFor="wrapped-sound-toggle"
                      className="cursor-pointer text-xs font-medium text-foreground select-none"
                    >
                      Sound
                    </label>
                    <Switch
                      id="wrapped-sound-toggle"
                      size="sm"
                      checked={soundEnabled}
                      aria-label="Toggle interaction sounds"
                      onCheckedChange={handleToggleSound}
                    />
                  </div>
                </div>
              </div>

              {soundEnabled ? (
                <div
                  className="flex flex-wrap items-center gap-1.5 pt-1"
                  role="group"
                  aria-label="Sound theme"
                >
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Sound pack:
                  </span>
                  {SOUND_THEMES.map((themeOpt) => {
                    const active = soundTheme === themeOpt.id;
                    return (
                      <button
                        key={themeOpt.id}
                        id={`wrapped-sound-theme-${themeOpt.id}`}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleSelectSoundTheme(themeOpt.id)}
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors',
                          active
                            ? 'border-primary/40 bg-accent text-accent-foreground'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {themeOpt.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </CardHeader>

            <CardContent className="px-4 pt-0">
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
                      onClick={() => setSelectedPeriod(opt.id)}
                      className={cn(
                        'relative shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors',
                        active
                          ? 'border-primary text-primary-foreground'
                          : 'border-border bg-card text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {active ? (
                        <motion.span
                          layoutId="wrapped-period-active-all"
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
            </CardContent>
          </Card>

          <div
            className="grid grid-cols-2 gap-2.5"
            aria-label="Core stats"
          >
              <MotionSection delay={0}>
                <Card className="h-full gap-1.5 py-3.5 shadow-xs">
                  <CardContent className="flex flex-col gap-1 px-3.5">
                    <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                      Total Taps
                    </span>
                    <AnimatedNumber
                      id="wrapped-total-taps"
                      value={summary.totalTaps}
                      sound
                      replayKey={replayKey}
                      className="text-[22px] leading-tight font-bold text-foreground"
                    />
                    <span className="text-xs text-muted-foreground">
                      {summary.totalTrips}{' '}
                      {summary.totalTrips === 1 ? 'trip' : 'trips'} ·{' '}
                      {summary.activeDays}{' '}
                      {summary.activeDays === 1 ? 'day' : 'days'}
                    </span>
                  </CardContent>
                </Card>
              </MotionSection>

              <MotionSection delay={0.05}>
                <Card className="h-full gap-1.5 py-3.5 shadow-xs">
                  <CardContent className="flex flex-col gap-1 px-3.5">
                    <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                      Total Spent
                    </span>
                    <AnimatedNumber
                      id="wrapped-total-spent"
                      value={summary.totalSpentCents}
                      format="currency-cents"
                      delay={0.06}
                      replayKey={replayKey}
                      className="text-[22px] leading-tight font-bold text-foreground"
                    />
                    <span className="text-xs text-muted-foreground">
                      Avg {formatCad(summary.avgTapCents)} / tap ·{' '}
                      {formatCad(summary.avgTripCents)} / trip
                    </span>
                  </CardContent>
                </Card>
              </MotionSection>

              <MotionSection delay={0.1}>
                <Card className="h-full gap-1.5 py-3.5 shadow-xs">
                  <CardContent className="flex flex-col gap-1 px-3.5">
                    <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                      Free Transfers
                    </span>
                    <AnimatedNumber
                      id="wrapped-free-transfers"
                      value={summary.freeTransferPct}
                      format="percent"
                      delay={0.12}
                      replayKey={replayKey}
                      className="text-[22px] leading-tight font-bold text-foreground"
                    />
                    <span className="text-xs text-muted-foreground">
                      {summary.freeTransferCount} of {summary.totalTaps} taps (~
                      {formatCad(summary.estimatedTransferSavingsCents)} saved)
                    </span>
                  </CardContent>
                </Card>
              </MotionSection>

              <MotionSection delay={0.15}>
                <Card className="h-full gap-1.5 py-3.5 shadow-xs">
                  <CardContent className="flex flex-col gap-1 px-3.5">
                    <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                      Avg Time of Day
                    </span>
                    <span
                      id="wrapped-avg-time"
                      className="font-mono text-[22px] leading-tight font-bold text-foreground tabular-nums"
                    >
                      {summary.avgTimeOfDayLabel ?? '—'}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {summary.peakHourLabel
                        ? `Peak hour: ${summary.peakHourLabel}`
                        : 'No peak hour'}
                    </span>
                  </CardContent>
                </Card>
              </MotionSection>
            </div>

            <MotionSection>
              <Card id="wrapped-mode-breakdown" className="gap-3 py-4 shadow-xs">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="text-sm font-bold">
                    Transit Mode Breakdown
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Taps across Subway, Bus, Streetcar, GO Train, and UP Express
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-4">
                  <ModeBreakdownChart
                    modes={visibleModes}
                    periodKey={effectivePeriod}
                    replayKey={replayKey}
                  />
                </CardContent>
              </Card>
            </MotionSection>

            <MotionSection>
              <Card id="wrapped-subway-section" className="gap-3 py-4 shadow-xs">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="text-sm font-bold">Subway</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 px-4">
                  {summary.topSubwayStations.length === 0 ? (
                    <p className="text-[12.5px] text-muted-foreground">
                      No subway station taps recorded in {summary.periodLabel}.
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-col gap-2">
                        <span className="text-xs font-bold text-muted-foreground">
                          Top 5 Subway Stations
                        </span>
                        <RankedList
                          items={summary.topSubwayStations}
                          showSublabel={false}
                          showShare
                          replayKey={replayKey}
                        />
                      </div>

                      {summary.mostRiddenSubwayLine ? (
                        <div
                          id="wrapped-top-subway-line"
                          className="flex flex-col gap-1.5 rounded-lg border border-border bg-secondary/45 px-3 py-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                              Most Ridden Line
                            </span>
                            <Badge variant="secondary" className="font-mono text-[11px]">
                              #1 Line
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-baseline justify-between gap-x-2.5 gap-y-1">
                            <span className="text-[14.5px] font-bold text-foreground">
                              {summary.mostRiddenSubwayLine.label}
                            </span>
                            <span className="font-mono text-xs text-muted-foreground tabular-nums">
                              <AnimatedNumber
                                value={summary.mostRiddenSubwayLine.count}
                                replayKey={replayKey}
                              />{' '}
                              {summary.mostRiddenSubwayLine.count === 1
                                ? 'tap'
                                : 'taps'}{' '}
                              ({summary.mostRiddenSubwayLine.sharePct}% of
                              subway) ·{' '}
                              {formatCad(summary.mostRiddenSubwayLine.spentCents)}
                            </span>
                          </div>
                        </div>
                      ) : null}
                    </>
                  )}
                </CardContent>
              </Card>
            </MotionSection>

            <MotionSection>
              <Card id="wrapped-bus-section" className="gap-3 py-4 shadow-xs">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="text-sm font-bold">Bus</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3.5 px-4">
                  {summary.topBusRoutes.length === 0 &&
                  summary.topBusStops.length === 0 ? (
                    <p className="text-[12.5px] text-muted-foreground">
                      No bus taps recorded in {summary.periodLabel}.
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-col gap-2">
                        <span className="text-xs font-bold text-muted-foreground">
                          Top 5 Bus Routes
                        </span>
                        {summary.topBusRoutes.length > 0 ? (
                          <RankedList
                            items={summary.topBusRoutes}
                            replayKey={replayKey}
                          />
                        ) : (
                          <p className="text-[12.5px] text-muted-foreground">
                            No named bus routes in this period.
                          </p>
                        )}
                      </div>

                      <Separator />

                      <div className="flex flex-col gap-2">
                        <span className="text-xs font-bold text-muted-foreground">
                          Top 5 Bus Stops
                        </span>
                        {summary.topBusStops.length > 0 ? (
                          <RankedList
                            items={summary.topBusStops}
                            replayKey={replayKey}
                          />
                        ) : (
                          <p className="text-[12.5px] text-muted-foreground">
                            No bus stops recorded in this period.
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            </MotionSection>

            <MotionSection>
              <Card id="wrapped-streetcar-section" className="gap-3 py-4 shadow-xs">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="text-sm font-bold">Streetcar</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3.5 px-4">
                  {summary.topStreetcarRoutes.length === 0 &&
                  summary.topStreetcarStops.length === 0 ? (
                    <p className="text-[12.5px] text-muted-foreground">
                      No streetcar taps recorded in {summary.periodLabel}.
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-col gap-2">
                        <span className="text-xs font-bold text-muted-foreground">
                          Top 5 Streetcar Routes
                        </span>
                        {summary.topStreetcarRoutes.length > 0 ? (
                          <RankedList
                            items={summary.topStreetcarRoutes}
                            replayKey={replayKey}
                          />
                        ) : (
                          <p className="text-[12.5px] text-muted-foreground">
                            No streetcar routes in this period.
                          </p>
                        )}
                      </div>

                      <Separator />

                      <div className="flex flex-col gap-2">
                        <span className="text-xs font-bold text-muted-foreground">
                          Top 5 Streetcar Stops
                        </span>
                        {summary.topStreetcarStops.length > 0 ? (
                          <RankedList
                            items={summary.topStreetcarStops}
                            replayKey={replayKey}
                          />
                        ) : (
                          <p className="text-[12.5px] text-muted-foreground">
                            No streetcar stops recorded in this period.
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            </MotionSection>

            <MotionSection>
              <Card id="wrapped-tod-section" className="gap-3 py-4 shadow-xs">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="text-sm font-bold">Time of Day</CardTitle>
                  <CardDescription className="text-xs">
                    Hour-by-hour taps across TTC service hours (6 AM–2 AM ET)
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 px-4">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/45 px-3 py-2.5">
                      <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                        Average Tap Time
                      </span>
                      <span className="font-mono text-[15px] font-bold text-foreground tabular-nums">
                        {summary.avgTimeOfDayLabel ?? '—'}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/45 px-3 py-2.5">
                      <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                        Peak Hour
                      </span>
                      <span className="font-mono text-[15px] font-bold text-foreground tabular-nums">
                        {summary.peakHourLabel
                          ? `${summary.peakHourLabel} (${summary.peakHourTrips} ${
                              summary.peakHourTrips === 1 ? 'tap' : 'taps'
                            })`
                          : '—'}
                      </span>
                    </div>
                  </div>

                  <TimeOfDayChart
                    hours={summary.hourlyBreakdown}
                    overnightTaps={summary.overnightTaps}
                    periodKey={effectivePeriod}
                    replayKey={replayKey}
                  />
                </CardContent>
              </Card>
            </MotionSection>

            <MotionSection>
              <Card id="wrapped-months-section" className="gap-3 py-4 shadow-xs">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="text-sm font-bold">Months</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 px-4">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div
                      id="wrapped-busiest-month"
                      className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/45 px-3 py-2.5"
                    >
                      <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                        Most Popular Month
                      </span>
                      <span className="text-[15px] font-bold text-foreground">
                        {summary.busiestMonth ? summary.busiestMonth.label : '—'}
                      </span>
                      {summary.busiestMonth ? (
                        <span className="font-mono text-xs text-muted-foreground tabular-nums">
                          <AnimatedNumber
                            value={summary.busiestMonth.taps}
                            replayKey={replayKey}
                          />{' '}
                          {summary.busiestMonth.taps === 1 ? 'tap' : 'taps'} ·{' '}
                          {formatCad(summary.busiestMonth.spentCents)}
                        </span>
                      ) : null}
                    </div>

                    <div
                      id="wrapped-least-month"
                      className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/45 px-3 py-2.5"
                    >
                      <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                        Least Popular Month
                      </span>
                      <span className="text-[15px] font-bold text-foreground">
                        {summary.leastPopularMonth
                          ? summary.leastPopularMonth.label
                          : '—'}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground tabular-nums">
                        {summary.leastPopularMonth ? (
                          <>
                            <AnimatedNumber
                              value={summary.leastPopularMonth.taps}
                              replayKey={replayKey}
                            />{' '}
                            {summary.leastPopularMonth.taps === 1
                              ? 'tap'
                              : 'taps'}{' '}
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
                    periodKey={effectivePeriod}
                    replayKey={replayKey}
                  />
                </CardContent>
              </Card>
            </MotionSection>

            <MotionSection>
              <Card className="gap-2.5 py-4 shadow-xs">
                <CardHeader className="px-4 pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-sm font-bold">
                      Your Transit Style
                    </CardTitle>
                    <Badge variant="outline" className="text-[11px]">
                      Persona
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-1 px-4">
                  <div
                    id="wrapped-persona-title"
                    className="text-lg font-extrabold tracking-tight text-primary"
                  >
                    {summary.persona.title}
                  </div>
                  <p className="text-[13.5px] leading-relaxed text-muted-foreground">
                    {summary.persona.summary}
                  </p>
                </CardContent>
              </Card>
            </MotionSection>

            <MotionSection>
              <Card className="gap-3 py-4 shadow-xs">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="text-sm font-bold">
                    Weekly Pattern
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4">
                  <WeeklyPatternChart
                    days={summary.weekdayBreakdown}
                    busiestDayIndex={summary.busiestWeekday?.dayIndex ?? null}
                    periodKey={effectivePeriod}
                    replayKey={replayKey}
                  />
                </CardContent>
              </Card>
            </MotionSection>

            {summary.topTrips.length > 0 ? (
              <MotionSection>
                <Card className="gap-3 py-4 shadow-xs">
                  <CardHeader className="px-4 pb-0">
                    <CardTitle className="text-sm font-bold">
                      Top Stops Overall
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="px-4">
                    <RankedList
                      items={summary.topTrips}
                      unitSingular="trip"
                      unitPlural="trips"
                      replayKey={replayKey}
                    />
                  </CardContent>
                </Card>
              </MotionSection>
            ) : null}

            <MotionSection>
              <Card className="gap-3 py-4 shadow-xs">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="text-sm font-bold">
                    Streaks &amp; Highlights
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
                      <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                        Longest Streak
                      </span>
                      <span className="font-mono text-[15px] font-bold text-foreground tabular-nums">
                        {summary.longestStreak ? (
                          <>
                            <AnimatedNumber
                              value={summary.longestStreak.days}
                              replayKey={replayKey}
                            />{' '}
                            {summary.longestStreak.days === 1 ? 'day' : 'days'}
                          </>
                        ) : (
                          '—'
                        )}
                      </span>
                      {summary.longestStreak ? (
                        <span className="text-xs text-muted-foreground">
                          {summary.longestStreak.startDate ===
                          summary.longestStreak.endDate
                            ? summary.longestStreak.startDate
                            : `${summary.longestStreak.startDate} – ${summary.longestStreak.endDate}`}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
                      <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                        Busiest Single Day
                      </span>
                      <span className="text-[15px] font-bold break-words text-foreground">
                        {summary.busiestDay ? summary.busiestDay.date : '—'}
                      </span>
                      {summary.busiestDay ? (
                        <span className="font-mono text-xs text-muted-foreground tabular-nums">
                          <AnimatedNumber
                            value={summary.busiestDay.taps}
                            replayKey={replayKey}
                          />{' '}
                          {summary.busiestDay.taps === 1 ? 'tap' : 'taps'} ·{' '}
                          {formatCad(summary.busiestDay.spentCents)}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
                      <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                        Most Expensive Trip
                      </span>
                      <span className="font-mono text-[15px] font-bold text-foreground tabular-nums">
                        {summary.mostExpensiveTrip ? (
                          <AnimatedNumber
                            value={summary.mostExpensiveTrip.spentCents}
                            format="currency-cents"
                            replayKey={replayKey}
                          />
                        ) : (
                          '—'
                        )}
                      </span>
                      {summary.mostExpensiveTrip ? (
                        <span className="text-xs break-words text-muted-foreground">
                          {summary.mostExpensiveTrip.label} ·{' '}
                          {summary.mostExpensiveTrip.date}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
                      <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                        Total Reloaded
                      </span>
                      <AnimatedNumber
                        value={summary.totalLoadedCents}
                        format="currency-cents"
                        replayKey={replayKey}
                        className="text-[15px] font-bold text-foreground"
                      />
                      <span className="text-xs text-muted-foreground">
                        Across {summary.loadCount}{' '}
                        {summary.loadCount === 1 ? 'load' : 'loads'}
                      </span>
                    </div>

                    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
                      <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                        Earliest Tap
                      </span>
                      <span className="font-mono text-[15px] font-bold text-foreground tabular-nums">
                        {summary.earliestTap ? summary.earliestTap.timeLabel : '—'}
                      </span>
                      {summary.earliestTap ? (
                        <span className="text-xs break-words text-muted-foreground">
                          {summary.earliestTap.label} · {summary.earliestTap.date}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
                      <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                        Latest Tap
                      </span>
                      <span className="font-mono text-[15px] font-bold text-foreground tabular-nums">
                        {summary.latestTap ? summary.latestTap.timeLabel : '—'}
                      </span>
                      {summary.latestTap ? (
                        <span className="text-xs break-words text-muted-foreground">
                          {summary.latestTap.label} · {summary.latestTap.date}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
                      <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                        Unique Stops Visited
                      </span>
                      <AnimatedNumber
                        value={summary.uniqueStopsCount}
                        replayKey={replayKey}
                        className="text-[15px] font-bold text-foreground"
                      />
                      <span className="text-xs text-muted-foreground">
                        Distinct stations &amp; stops
                      </span>
                    </div>

                    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
                      <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                        Busiest Day of Week
                      </span>
                      <span className="text-[15px] font-bold text-foreground">
                        {summary.busiestWeekday
                          ? summary.busiestWeekday.label
                          : '—'}
                      </span>
                      {summary.busiestWeekday ? (
                        <span className="font-mono text-xs text-muted-foreground tabular-nums">
                          {summary.busiestWeekday.trips}{' '}
                          {summary.busiestWeekday.trips === 1 ? 'trip' : 'trips'}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </MotionSection>
        </section>
      </div>
    </MotionConfig>
  );
}
