import {
  animate,
  AnimatePresence,
  motion,
  useReducedMotion,
} from 'framer-motion';
import type { ThemeName } from 'cuelume';
import {
  ArrowLeft,
  LayoutList,
  Minus,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type TouchEvent,
} from 'react';
import { Switch } from '@/components/ui/switch.tsx';
import { getEasternDateParts } from '@/lib/easternTime.ts';
import {
  getCountTapMinGapMs,
  getSoundEnabled,
  playCountTapCue,
  playCue,
  playMechTypeCue,
  playTtcDoorSound,
  preloadTtcDoorAudio,
  stopTtcDoorSounds,
  unlockTtcDoorAudio,
  SOUND_THEMES,
} from '@/lib/sound.ts';
import { cn } from '@/lib/utils.ts';
import {
  getSubwayLineNumbersForStation,
  type ModeBreakdownItem,
  type MonthBucket,
  type RankedStatItem,
  type WrappedPeriod,
  type WrappedPeriodOption,
  type WrappedSummary,
} from '@/wrappedStats.ts';
import { AnimatedNumber } from './AnimatedNumber.tsx';
import {
  buildWrappedSlides,
  clampSlideDurationSec,
  getFlairDoorAudioSchedule,
  getNextSlideIndex,
  getPrevSlideIndex,
  getSlideAnimationTimings,
  getSlideDurationMs,
  getSlideTextRevealCueDelaysMs,
  MAX_SLIDE_DURATION_SEC,
  MIN_SLIDE_DURATION_SEC,
  type SlideAnimationTimings,
  type WrappedSlideMeta,
} from './slideshow.ts';
import { StoryProgressBar } from './StoryProgressBar.tsx';
import {
  computeWhiteTileVerticalLayout,
  getScatteredTilesForSlide,
  resolveVisibleTilesForLayout,
  TTC_LINE_BADGE_STYLE,
  WHITE_TILE_MODE_COLORS,
} from './whiteTileTheme.ts';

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

const UTC_FULL_MONTH_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'UTC',
  month: 'long',
});

const UTC_SHORT_MONTH_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'UTC',
  month: 'short',
});

const MONTH_LETTERS = [
  'J',
  'F',
  'M',
  'A',
  'M',
  'J',
  'J',
  'A',
  'S',
  'O',
  'N',
  'D',
] as const;

const AGENCY_SHORT_LABELS: Array<[RegExp, string]> = [
  [/toronto transit commission|\bttc\b/i, 'TTC'],
  [/\bgo\s*transit\b|^go$/i, 'GO'],
  [/up\s*express|union\s*pearson/i, 'UP Express'],
  [/york\s*region|\byrt\b|viva/i, 'YRT'],
  [/miway|mississauga/i, 'MiWay'],
  [/brampton/i, 'Brampton'],
  [/durham|\bdrt\b/i, 'DRT'],
  [/hamilton|\bhsr\b/i, 'HSR'],
  [/oakville/i, 'Oakville'],
  [/burlington/i, 'Burlington'],
  [/oc\s*transpo/i, 'OC Transpo'],
];

const slideMotionVariants = {
  enter: (direction: number) => ({
    opacity: 0,
    x: direction > 0 ? 22 : -22,
  }),
  center: {
    opacity: 1,
    x: 0,
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction > 0 ? -22 : 22,
  }),
};

function formatCad(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function getCompactCadAnimatedProps(cents: number): {
  value: number;
  format: 'currency-dollars' | 'currency-cents';
} {
  if (cents >= 10000) {
    return {
      value: Math.round(cents / 100),
      format: 'currency-dollars',
    };
  }
  return {
    value: cents,
    format: 'currency-cents',
  };
}

function getPeriodCopyParts(period: WrappedPeriod): {
  openingClause: string;
  trailingClause: string;
  ofClause: string;
  adjLabel: string;
  wrappedTitle: string;
} {
  if (period.startsWith('year:')) {
    const year = period.slice(5);
    return {
      openingClause: `In ${year}`,
      trailingClause: `in ${year}`,
      ofClause: `of ${year}`,
      adjLabel: year,
      wrappedTitle: `${year} PRESTO Wrapped`,
    };
  }
  if (period === 'last-12m') {
    return {
      openingClause: 'Over the past 12 months',
      trailingClause: 'over the past 12 months',
      ofClause: 'of the past 12 months',
      adjLabel: '12-month',
      wrappedTitle: '12-Month PRESTO Wrapped',
    };
  }
  return {
    openingClause: 'Across your PRESTO history',
    trailingClause: 'across all your trips',
    ofClause: 'on record',
    adjLabel: 'all-time',
    wrappedTitle: 'All-Time PRESTO Wrapped',
  };
}

function shortenAgencyName(agency: string): string {
  for (const [pattern, short] of AGENCY_SHORT_LABELS) {
    if (pattern.test(agency)) return short;
  }
  return agency.trim();
}

function formatEnglishList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function cleanSubwayStationUpper(raw: string): string {
  const firstSegment = raw.split('→')[0]?.trim() || raw.trim();
  const stripped = firstSegment
    .replace(/\s+(?:SUBWAY\s+)?STATION$/i, '')
    .replace(/\s+STN$/i, '')
    .trim();
  return (stripped || firstSegment).toUpperCase();
}

function toStationProseName(raw: string): string {
  const upper = cleanSubwayStationUpper(raw);
  return upper
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

function splitRouteBadgeAndName(raw: string): {
  code: string | null;
  name: string;
  prose: string;
} {
  const clean = raw.trim();
  const match = /^(\d{1,3}[A-Z]?)\s+(.+)$/i.exec(clean);
  if (match) {
    const code = match[1].toUpperCase();
    const rest = match[2].trim();
    const proseRest = rest
      .toLowerCase()
      .replace(/\b([a-z])/g, (m) => m.toUpperCase());
    return {
      code,
      name: rest.toUpperCase(),
      prose: `${code} ${proseRest}`,
    };
  }
  return {
    code: null,
    name: clean.toUpperCase(),
    prose: clean,
  };
}

function formatCompactHourRange(range: string): string {
  const parts = range.split('–').map((p) => p.trim());
  if (parts.length !== 2) return range;
  const startMatch = /^(\d+)\s*(AM|PM)$/i.exec(parts[0]);
  const endMatch = /^(\d+)\s*(AM|PM)$/i.exec(parts[1]);
  if (!startMatch || !endMatch) return range;
  const startMer = startMatch[2].toUpperCase();
  const endMer = endMatch[2].toUpperCase();
  if (startMer === endMer) {
    return `${startMatch[1]}–${endMatch[1]} ${endMer}`;
  }
  return `${startMatch[1]} ${startMer}–${endMatch[1]} ${endMer}`;
}

function formatAxisHourCode(hour: number): string {
  const wrapped = ((hour % 24) + 24) % 24;
  const h12 = wrapped % 12 === 0 ? 12 : wrapped % 12;
  return `${h12}${wrapped < 12 ? 'A' : 'P'}`;
}

function parseClockTimeParts(timeLabel: string): {
  clock: string;
  meridiem: string;
} {
  const trimmed = timeLabel.trim();
  const match = /^(\d{1,2}:\d{2})\s*([ap]\.?m\.?)/i.exec(trimmed);
  if (match) {
    return {
      clock: match[1],
      meridiem: match[2].toLowerCase().startsWith('p') ? 'PM' : 'AM',
    };
  }
  return { clock: trimmed, meridiem: '' };
}

function toShortLocationLabel(raw: string): string {
  const first = raw.split('→')[0]?.trim() || raw.trim();
  const withoutTrailingStation = first
    .replace(/\s+(?:SUBWAY\s+)?STATION$/i, '')
    .trim();
  if (
    /^[A-Z0-9\s\-.'&/]+$/.test(withoutTrailingStation) &&
    /[A-Z]{2,}/.test(withoutTrailingStation)
  ) {
    return withoutTrailingStation
      .toLowerCase()
      .replace(/\b([a-z])/g, (m) => m.toUpperCase());
  }
  return withoutTrailingStation;
}

function formatFullMonth(monthKey: string, includeYear: boolean): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return monthKey;
  const date = new Date(Date.UTC(y, m - 1, 1));
  const full = UTC_FULL_MONTH_FORMATTER.format(date);
  return includeYear ? `${full} ${y}` : full;
}

function buildTwelveMonthSeries(
  year: number,
  buckets: MonthBucket[],
): Array<{
  key: string;
  axisTick: string;
  fullLabel: string;
  taps: number;
  spentCents: number;
}> {
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  return MONTH_LETTERS.map((letter, idx) => {
    const key = `${year}-${String(idx + 1).padStart(2, '0')}`;
    const existing = byKey.get(key);
    const fullLabel = UTC_FULL_MONTH_FORMATTER.format(
      new Date(Date.UTC(year, idx, 1)),
    );
    return {
      key,
      axisTick: letter,
      fullLabel,
      taps: existing?.taps ?? 0,
      spentCents: existing?.spentCents ?? 0,
    };
  });
}

function buildPieSlicePath(
  cx: number,
  cy: number,
  r: number,
  startAngleRad: number,
  endAngleRad: number,
): string {
  const x1 = cx + r * Math.cos(startAngleRad);
  const y1 = cy + r * Math.sin(startAngleRad);
  const x2 = cx + r * Math.cos(endAngleRad);
  const y2 = cy + r * Math.sin(endAngleRad);
  const largeArcFlag = endAngleRad - startAngleRad > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

interface PieSliceSpec {
  mode: ModeBreakdownItem;
  color: string;
  start: number;
  end: number;
}

const FULL_CIRCLE_PATH =
  'M 110 14 A 96 96 0 1 1 110 206 A 96 96 0 1 1 110 14 Z';

function AnimatedPieChart({
  slices,
  delay,
  duration,
  replayKey,
  prefersReducedMotion,
  compact = false,
}: {
  slices: PieSliceSpec[];
  delay: number;
  duration: number;
  replayKey: number;
  prefersReducedMotion: boolean;
  compact?: boolean;
}) {
  const pathRefs = useRef<Array<SVGPathElement | null>>([]);

  useEffect(() => {
    const writeSweep = (sweepProgress: number) => {
      const currentAngle = -Math.PI / 2 + Math.PI * 2 * sweepProgress;
      for (let i = 0; i < slices.length; i += 1) {
        const el = pathRefs.current[i];
        const slice = slices[i];
        if (!el || !slice) continue;
        if (currentAngle <= slice.start) {
          el.setAttribute('d', '');
          continue;
        }
        const visibleEnd = Math.min(currentAngle, slice.end);
        const delta = visibleEnd - slice.start;
        if (delta <= 0.001) {
          el.setAttribute('d', '');
        } else if (delta >= Math.PI * 2 - 0.001) {
          el.setAttribute('d', FULL_CIRCLE_PATH);
        } else {
          el.setAttribute(
            'd',
            buildPieSlicePath(110, 110, 96, slice.start, visibleEnd),
          );
        }
      }
    };

    if (prefersReducedMotion || duration <= 0) {
      writeSweep(1);
      return;
    }

    writeSweep(0);
    const controls = animate(0, 1, {
      duration,
      delay,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        writeSweep(latest);
      },
      onComplete: () => {
        writeSweep(1);
      },
    });

    return () => {
      controls.stop();
    };
  }, [slices, delay, duration, replayKey, prefersReducedMotion]);

  return (
    <svg
      viewBox="0 0 220 220"
      className={cn(
        'drop-shadow-[0_10px_22px_rgba(20,20,21,0.14)]',
        compact ? 'h-[164px] w-[164px]' : 'h-[200px] w-[200px]',
      )}
      role="img"
      aria-label="Transit mode breakdown pie chart"
    >
      {slices.map((s, idx) => {
        const initialD = prefersReducedMotion
          ? slices.length === 1
            ? FULL_CIRCLE_PATH
            : buildPieSlicePath(110, 110, 96, s.start, s.end)
          : '';
        return (
          <path
            key={s.mode.id}
            ref={(el) => {
              pathRefs.current[idx] = el;
            }}
            d={initialD}
            fill={s.color}
            stroke="#F6F5F0"
            strokeWidth={3}
            strokeLinejoin="round"
          >
            <title>
              {s.mode.label}: {s.mode.taps} taps ({s.mode.sharePct}%)
            </title>
          </path>
        );
      })}
    </svg>
  );
}

function AnimatedClockTime({
  clock,
  delay,
  duration,
  replayKey,
  prefersReducedMotion,
  sound = false,
  className,
}: {
  clock: string;
  delay: number;
  duration: number;
  replayKey: number;
  prefersReducedMotion: boolean;
  sound?: boolean;
  className?: string;
}) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock.trim());
  const parsedHour = match ? Number(match[1]) : NaN;
  const parsedMin = match ? Number(match[2]) : NaN;
  const isParseable =
    Number.isFinite(parsedHour) &&
    Number.isFinite(parsedMin) &&
    parsedHour >= 0 &&
    parsedHour <= 12 &&
    parsedMin >= 0 &&
    parsedMin <= 59;
  const totalTargetMins = isParseable
    ? (parsedHour === 0 || parsedHour === 12 ? 12 : parsedHour % 12) * 60 +
      parsedMin
    : 0;

  useEffect(() => {
    const formatMinutesToClock = (rawMins: number): string => {
      const rounded = Math.max(0, Math.round(rawMins));
      const h24 = Math.floor(rounded / 60);
      const m = rounded % 60;
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      return `${h12}:${String(m).padStart(2, '0')}`;
    };

    if (prefersReducedMotion || !isParseable || duration <= 0) {
      if (spanRef.current) {
        spanRef.current.textContent = clock;
      }
      return;
    }

    if (spanRef.current) {
      spanRef.current.textContent = '12:00';
    }

    const shouldPlayTaps = sound && totalTargetMins > 0;
    let lastClockText = '12:00';
    let lastTappedClock = '12:00';
    let lastTapAtMs = -Infinity;

    const controls = animate(0, totalTargetMins, {
      duration,
      delay,
      ease: [0.25, 0.46, 0.45, 0.94],
      onUpdate: (latest) => {
        const formatted = formatMinutesToClock(latest);
        if (spanRef.current) {
          spanRef.current.textContent = formatted;
        }
        if (!shouldPlayTaps || formatted === lastClockText) return;
        lastClockText = formatted;
        const progress = Math.min(1, Math.max(0, latest / totalTargetMins));
        const nowMs =
          typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (nowMs - lastTapAtMs >= getCountTapMinGapMs(progress)) {
          lastTapAtMs = nowMs;
          lastTappedClock = formatted;
          playCountTapCue(progress, 'forward');
        }
      },
      onComplete: () => {
        if (spanRef.current) {
          spanRef.current.textContent = clock;
        }
        if (shouldPlayTaps && lastTappedClock !== clock) {
          lastTappedClock = clock;
          playCountTapCue(1, 'forward', { final: true });
        }
      },
    });

    return () => {
      controls.stop();
    };
  }, [
    clock,
    isParseable,
    totalTargetMins,
    delay,
    duration,
    replayKey,
    prefersReducedMotion,
    sound,
  ]);

  return (
    <span ref={spanRef} className={className}>
      {prefersReducedMotion || !isParseable ? clock : '12:00'}
    </span>
  );
}

function SlideTextRevealAudio({ delaysKey }: { delaysKey: string }) {
  useEffect(() => {
    if (!delaysKey) return;
    const delays = delaysKey
      .split(',')
      .map((value) => Number(value))
      .filter((ms) => Number.isFinite(ms) && ms >= 0);
    const timers = delays.map((ms) =>
      window.setTimeout(() => {
        playMechTypeCue();
      }, ms),
    );
    return () => {
      for (const id of timers) {
        window.clearTimeout(id);
      }
    };
  }, [delaysKey]);

  return null;
}

function splitPersonaHeadline(title: string): [string, string] {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['TRANSIT', 'RIDER'];
  if (words.length === 1) return [words[0].toUpperCase(), 'RIDER'];
  if (words.length === 2) {
    return [words[0].toUpperCase(), words[1].toUpperCase()];
  }
  const last = words[words.length - 1].toUpperCase();
  const rest = words.slice(0, -1).join(' ').toUpperCase();
  return [rest, last];
}

function buildRankedListSlide({
  items,
  isSubway,
  beat1,
  beat3,
  slideRunKey,
  showSubwayBadges,
  contentTopPaddingPx,
  timings,
  prefersReducedMotion,
  compact,
}: {
  items: RankedStatItem[];
  isSubway?: boolean;
  beat1: string;
  beat3: React.ReactNode;
  slideRunKey: number;
  showSubwayBadges?: boolean;
  contentTopPaddingPx: number;
  timings: SlideAnimationTimings;
  prefersReducedMotion: boolean;
  compact: boolean;
}) {
  const visible = items.slice(0, 5);
  const maxCount = Math.max(1, ...visible.map((item) => item.count));
  const rowStagger =
    visible.length > 1
      ? (timings.beat2AnimDurationSec * 0.24) / (visible.length - 1)
      : 0;
  const barFills = [
    '#B8522E',
    '#141415',
    'rgba(20, 20, 21, 0.8)',
    'rgba(20, 20, 21, 0.6)',
    'rgba(20, 20, 21, 0.45)',
  ];
  const badgeFills = [
    '#B8522E',
    '#141415',
    'rgba(20, 20, 21, 0.85)',
    'rgba(20, 20, 21, 0.7)',
    'rgba(20, 20, 21, 0.55)',
  ];

  return (
    <div
      key={`ranked-${slideRunKey}`}
      className={cn(
        'flex min-h-0 flex-1 flex-col justify-start px-6',
        compact ? 'gap-4 pb-4' : 'gap-7 pb-10',
      )}
      style={{ paddingTop: `${contentTopPaddingPx}px` }}
    >
      <p
        className={cn(
          'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#141415]',
          compact ? 'text-[21px]' : 'text-2xl',
        )}
      >
        {beat1}
      </p>

      <div
        className={cn(
          'wrapped-beat-2',
          compact ? 'space-y-2.5' : 'space-y-4',
        )}
      >
        {visible.map((item, idx) => {
          const widthPct = Math.max(6, Math.round((item.count / maxCount) * 100));
          const rowDelay = timings.beat2DelaySec + idx * rowStagger;
          const rowDuration = Math.max(
            0.4,
            timings.beat2AnimDurationSec - idx * rowStagger,
          );
          if (isSubway) {
            const stationUpper = cleanSubwayStationUpper(item.label);
            const lineNums = showSubwayBadges
              ? getSubwayLineNumbersForStation(item.label)
              : [];
            return (
              <div
                key={item.label}
                className={compact ? 'space-y-1' : 'space-y-1.5'}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        'font-wrapped-mono shrink-0 text-sm font-bold',
                        idx === 0 ? 'text-[#B8522E]' : 'text-[#141415]/55',
                      )}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span
                      className={cn(
                        'font-display truncate tracking-wide text-[#141415]',
                        compact
                          ? idx === 0
                            ? 'text-lg font-black'
                            : 'text-base font-extrabold'
                          : idx === 0
                            ? 'text-xl font-black'
                            : 'text-lg font-extrabold',
                      )}
                    >
                      {stationUpper}
                    </span>
                    {lineNums.length > 0 ? (
                      <span className="inline-flex shrink-0 items-center gap-1">
                        {lineNums.map((num) => {
                          const style = TTC_LINE_BADGE_STYLE[num];
                          return (
                            <span
                              key={num}
                              className="font-display inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] leading-none font-black"
                              style={{
                                backgroundColor: style?.bg ?? '#141415',
                                color: style?.fg ?? '#FFFFFF',
                              }}
                              aria-label={style?.name ?? `Line ${num}`}
                            >
                              {num}
                            </span>
                          );
                        })}
                      </span>
                    ) : null}
                  </div>
                  <span
                    className={cn(
                      'font-wrapped-mono shrink-0 text-sm font-bold tabular-nums',
                      idx === 0 ? 'text-[#B8522E]' : 'text-[#141415]',
                    )}
                  >
                    <AnimatedNumber
                      value={item.count}
                      delay={rowDelay}
                      duration={rowDuration}
                      sound={idx === 0}
                      immediate
                      mono={false}
                      replayKey={slideRunKey}
                    />{' '}
                    <span className="text-xs font-normal text-[#141415]/55">
                      (
                      <AnimatedNumber
                        value={item.sharePct}
                        format="percent"
                        delay={rowDelay}
                        duration={rowDuration}
                        immediate
                        mono={false}
                        replayKey={slideRunKey}
                      />
                      )
                    </span>
                  </span>
                </div>
                <div
                  className={cn(
                    'overflow-hidden rounded-full bg-[#141415]/10',
                    idx === 0 ? 'h-2.5' : 'h-2',
                  )}
                >
                  <motion.div
                    initial={prefersReducedMotion ? false : { scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{
                      duration: prefersReducedMotion ? 0 : rowDuration,
                      delay: prefersReducedMotion ? 0 : rowDelay,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className="h-full rounded-full"
                    style={{
                      width: `${widthPct}%`,
                      transformOrigin: 'left center',
                      backgroundColor: barFills[idx] ?? 'rgba(20,20,21,0.45)',
                    }}
                  />
                </div>
              </div>
            );
          }

          const parsed = splitRouteBadgeAndName(item.label);
          return (
            <div
              key={item.label}
              className={compact ? 'space-y-1' : 'space-y-1.5'}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="font-wrapped-mono shrink-0 rounded px-2 py-0.5 text-xs font-bold text-white"
                    style={{
                      backgroundColor:
                        badgeFills[idx] ?? 'rgba(20, 20, 21, 0.55)',
                    }}
                  >
                    {parsed.code ?? `#${idx + 1}`}
                  </span>
                  <span
                    className={cn(
                      'font-display truncate tracking-wide text-[#141415]',
                      compact
                        ? idx === 0
                          ? 'text-lg font-black'
                          : 'text-base font-extrabold'
                        : idx === 0
                          ? 'text-xl font-black'
                          : 'text-lg font-extrabold',
                    )}
                  >
                    {parsed.name}
                  </span>
                </div>
                <span
                  className={cn(
                    'font-wrapped-mono shrink-0 text-sm font-bold tabular-nums',
                    idx === 0 ? 'text-[#B8522E]' : 'text-[#141415]',
                  )}
                >
                  <AnimatedNumber
                    value={item.count}
                    delay={rowDelay}
                    duration={rowDuration}
                    sound={idx === 0}
                    immediate
                    mono={false}
                    replayKey={slideRunKey}
                  />{' '}
                  {item.count === 1 ? 'tap' : 'taps'}
                </span>
              </div>
              <div
                className={cn(
                  'overflow-hidden rounded-full bg-[#141415]/10',
                  idx === 0 ? 'h-2.5' : 'h-2',
                )}
              >
                <motion.div
                  initial={prefersReducedMotion ? false : { scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{
                    duration: prefersReducedMotion ? 0 : rowDuration,
                    delay: prefersReducedMotion ? 0 : rowDelay,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className="h-full rounded-full"
                  style={{
                    width: `${widthPct}%`,
                    transformOrigin: 'left center',
                    backgroundColor: barFills[idx] ?? 'rgba(20,20,21,0.45)',
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <p
        className={cn(
          'wrapped-beat-3 font-display leading-snug font-bold text-[#141415]/85',
          compact ? 'text-[17px]' : 'text-xl',
        )}
      >
        {beat3}
      </p>
    </div>
  );
}

export function WrappedSlideshow({
  summary,
  visibleModes,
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
  const [controlsOpen, setControlsOpen] = useState<boolean>(false);
  const [slideRunKey, setSlideRunKey] = useState<number>(0);
  const [viewportMetrics, setViewportMetrics] = useState<{
    stageHeight: number;
    headerHeight: number;
    bottomInset: number;
  }>({
    stageHeight: 844,
    headerHeight: 34,
    bottomInset: 0,
  });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeHandledRef = useRef<boolean>(false);

  useLayoutEffect(() => {
    function measure() {
      const stageEl = stageRef.current;
      if (!stageEl) return;

      const isMobile = window.innerWidth < 640;
      const stageHeightRaw = stageEl.clientHeight;
      const vv = window.visualViewport;
      const vvHeight =
        isMobile && vv && vv.scale <= 1.05
          ? Math.round(vv.height)
          : stageHeightRaw;
      const nextStageHeight = Math.max(
        360,
        Math.min(stageHeightRaw || 844, vvHeight || stageHeightRaw || 844),
      );
      const nextHeaderHeight = headerRef.current?.offsetHeight || 34;
      const mainStyles = mainRef.current
        ? window.getComputedStyle(mainRef.current)
        : null;
      const nextBottomInset = mainStyles
        ? Math.round(parseFloat(mainStyles.paddingBottom) || 0)
        : 0;

      setViewportMetrics((prev) =>
        prev.stageHeight === nextStageHeight &&
        prev.headerHeight === nextHeaderHeight &&
        prev.bottomInset === nextBottomInset
          ? prev
          : {
              stageHeight: nextStageHeight,
              headerHeight: nextHeaderHeight,
              bottomInset: nextBottomInset,
            },
      );
    }

    measure();

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => measure())
        : null;
    if (observer) {
      if (stageRef.current) observer.observe(stageRef.current);
      if (headerRef.current) observer.observe(headerRef.current);
    }

    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, []);

  const safeIndex = Math.min(slideIndex, Math.max(0, slides.length - 1));
  const currentSlide: WrappedSlideMeta | undefined = slides[safeIndex];
  const activeAccent = currentSlide?.accentColor ?? '#155748';
  const activeSecondary = currentSlide?.secondaryColor ?? '#B5D36A';
  const isSlidePaused = isPaused || controlsOpen;
  const activeSlideDurationMs = currentSlide
    ? getSlideDurationMs(currentSlide, durationSec)
    : durationSec * 1000;
  const slideTimings = useMemo(
    () =>
      getSlideAnimationTimings(
        currentSlide ?? { isFlair: false },
        activeSlideDurationMs,
      ),
    [currentSlide, activeSlideDurationMs],
  );
  const flairDoorSchedule = useMemo(
    () =>
      currentSlide?.isFlair
        ? getFlairDoorAudioSchedule(activeSlideDurationMs)
        : null,
    [currentSlide?.isFlair, activeSlideDurationMs],
  );
  const textRevealCueDelaysKey = useMemo(() => {
    if (!currentSlide) return '';
    return getSlideTextRevealCueDelaysMs(currentSlide, slideTimings, {
      prefersReducedMotion: Boolean(prefersReducedMotion),
    }).join(',');
  }, [currentSlide, prefersReducedMotion, slideTimings]);
  const periodCopy = useMemo(
    () => getPeriodCopyParts(effectivePeriod),
    [effectivePeriod],
  );

  useEffect(() => {
    preloadTtcDoorAudio();
  }, []);

  useEffect(() => {
    if (!currentSlide?.isFlair) {
      stopTtcDoorSounds();
      return;
    }
    if (getSoundEnabled()) {
      playTtcDoorSound('open');
    }
    return () => {
      stopTtcDoorSounds();
    };
  }, [currentSlide?.id, currentSlide?.isFlair, slideRunKey, replayKey]);

  useEffect(() => {
    if (isSlidePaused || !soundEnabled) {
      stopTtcDoorSounds();
    }
  }, [isSlidePaused, soundEnabled]);

  const handleFlairDoorClose = useCallback(() => {
    if (currentSlide?.isFlair && soundEnabled) {
      playTtcDoorSound('close');
    }
  }, [currentSlide?.isFlair, soundEnabled]);

  const scatteredTiles = useMemo(
    () => (currentSlide ? getScatteredTilesForSlide(currentSlide.id) : []),
    [currentSlide],
  );

  const tileLayout = useMemo(
    () =>
      computeWhiteTileVerticalLayout(
        viewportMetrics.stageHeight,
        viewportMetrics.headerHeight,
        viewportMetrics.bottomInset,
      ),
    [viewportMetrics],
  );

  const visibleScatteredTiles = useMemo(
    () =>
      resolveVisibleTilesForLayout(
        scatteredTiles,
        Boolean(currentSlide?.isFlair),
        tileLayout,
      ),
    [scatteredTiles, currentSlide?.isFlair, tileLayout],
  );

  const goNext = useCallback(
    (isAuto: boolean) => {
      if (slides.length === 0) return;

      if (!isAuto) {
        unlockTtcDoorAudio();
      }

      if (isAuto && safeIndex >= slides.length - 1) {
        setIsPaused(true);
        return;
      }

      const next = getNextSlideIndex(safeIndex, slides.length, !isAuto);
      setDirection(1);
      setSlideIndex(next);
      setIsPaused(false);
    },
    [safeIndex, slides],
  );

  const goPrev = useCallback(() => {
    if (slides.length === 0) return;
    unlockTtcDoorAudio();

    if (safeIndex === 0) {
      setSlideRunKey((k) => k + 1);
      setDirection(-1);
      return;
    }

    const prev = getPrevSlideIndex(safeIndex);
    setDirection(-1);
    setSlideIndex(prev);
    setIsPaused(false);
  }, [safeIndex, slides]);

  const jumpToSlide = useCallback(
    (targetIndex: number) => {
      unlockTtcDoorAudio();
      const clamped = Math.min(Math.max(0, targetIndex), slides.length - 1);
      setDirection(clamped >= safeIndex ? 1 : -1);
      setSlideIndex(clamped);
      setSlideRunKey((k) => k + 1);
      setIsPaused(false);
    },
    [safeIndex, slides.length],
  );

  const togglePaused = useCallback(() => {
    unlockTtcDoorAudio();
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
      } else if (e.key === 'Escape') {
        if (controlsOpen) {
          e.preventDefault();
          setControlsOpen(false);
        } else if (onExit) {
          e.preventDefault();
          onExit();
        }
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
  }, [controlsOpen, goNext, goPrev, onExit, togglePaused]);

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

    unlockTtcDoorAudio();

    if (controlsOpen) {
      setControlsOpen(false);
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
    if (!start || e.changedTouches.length !== 1 || controlsOpen) return;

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

  const rankedModes = useMemo(
    () =>
      [...visibleModes]
        .filter((m) => m.taps > 0)
        .sort((a, b) => b.taps - a.taps),
    [visibleModes],
  );

  const modePieSlices = useMemo<PieSliceSpec[]>(() => {
    const totalModeTaps = Math.max(
      1,
      rankedModes.reduce((sum, m) => sum + m.taps, 0),
    );
    const out: PieSliceSpec[] = [];
    let cursorRad = -Math.PI / 2;
    for (let idx = 0; idx < rankedModes.length; idx += 1) {
      const mode = rankedModes[idx];
      const frac = mode.taps / totalModeTaps;
      const start = cursorRad;
      const end = start + frac * Math.PI * 2;
      cursorRad = end;
      out.push({
        mode,
        color: WHITE_TILE_MODE_COLORS[idx] ?? '#D9E3F0',
        start,
        end,
      });
    }
    return out;
  }, [rankedModes]);

  function renderSlideBody() {
    if (!currentSlide) return null;

    if (currentSlide.isFlair) {
      const nowArrivingMainTop = Math.max(
        16,
        tileLayout.nowArrivingTopPx - viewportMetrics.headerHeight,
      );
      const band2MainTop = Math.max(
        68,
        tileLayout.band2TopPx - viewportMetrics.headerHeight,
      );
      return (
        <div
          key={`${currentSlide.id}-${slideRunKey}`}
          className="pointer-events-none relative h-full w-full flex-1"
        >
          <div
            className="absolute inset-x-0 px-6 text-center"
            style={{ top: `${nowArrivingMainTop}px` }}
          >
            <div className="font-display text-lg font-extrabold tracking-[0.2em] text-[#141415] uppercase">
              {currentSlide.eyebrow}
            </div>
          </div>
          <div
            className="absolute inset-x-6 flex h-[180px] items-center justify-center"
            style={{ top: `${band2MainTop}px` }}
          >
            <div className="w-full border-b-[6px] border-white bg-[#0B0B0C] px-5 py-6 text-center shadow-2xl">
              <h1 className="font-display text-[30px] leading-[1.06] font-black tracking-[0.08em] text-white uppercase sm:text-[34px]">
                {currentSlide.flairTitle ?? currentSlide.title}
              </h1>
            </div>
          </div>
        </div>
      );
    }

    const contentTopStyle = {
      paddingTop: `${tileLayout.contentTopPaddingPx}px`,
    };
    const isReduced = Boolean(prefersReducedMotion);
    const compact = tileLayout.isCompactViewport;

    switch (currentSlide.id) {
      case 'intro': {
        const currentEasternYear = String(
          getEasternDateParts(new Date()).year,
        );
        const introOpeningLine =
          effectivePeriod === `year:${currentEasternYear}`
            ? 'This year, public transit in the GTA was shared by…'
            : effectivePeriod.startsWith('year:')
              ? `In ${effectivePeriod.slice(5)}, public transit in the GTA was shared by…`
              : effectivePeriod === 'last-12m'
                ? 'Over the past 12 months, public transit in the GTA was shared by…'
                : 'Every year, public transit in the GTA is shared by…';

        return (
          <div
            key={`intro-${slideRunKey}`}
            className={cn(
              'flex min-h-0 flex-1 flex-col justify-start px-6',
              compact ? 'gap-4 pb-5' : 'gap-7 pb-10',
            )}
            style={contentTopStyle}
          >
            <p
              className={cn(
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#141415]',
                compact ? 'text-[21px]' : 'text-2xl',
              )}
            >
              {introOpeningLine}
            </p>

            <div className="wrapped-beat-2">
              <AnimatedNumber
                id="wrapped-gta-riders"
                value={2.4}
                format="millions-1dp"
                duration={slideTimings.beat2AnimDurationSec}
                delay={slideTimings.beat2DelaySec}
                immediate
                mono={false}
                sound
                replayKey={slideRunKey}
                className={cn(
                  'font-display block leading-none font-black tracking-tight text-[#2A7D52]',
                  compact ? 'text-[60px]' : 'text-[72px]',
                )}
              />
              <div className="font-display mt-0.5 text-3xl font-extrabold tracking-tight text-[#141415]">
                riders
              </div>
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#141415]/85',
                compact ? 'text-[18px]' : 'text-xl',
              )}
            >
              But none took transit quite like you.
            </p>

            <p
              className={cn(
                'wrapped-beat-4 font-display leading-snug font-bold text-[#141415]/85',
                compact ? 'text-[18px]' : 'text-xl',
              )}
            >
              Let’s start by looking at how you tapped your card.
            </p>
          </div>
        );
      }

      case 'taps':
        return (
          <div
            key={`taps-${slideRunKey}`}
            className={cn(
              'flex min-h-0 flex-1 flex-col justify-start px-6',
              compact ? 'gap-5 pb-5' : 'gap-7 pb-10',
            )}
            style={contentTopStyle}
          >
            <p
              className={cn(
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#141415]',
                compact ? 'text-[21px]' : 'text-2xl',
              )}
            >
              {periodCopy.openingClause}, you tapped your PRESTO card all over
              the city. To be precise, you tapped it…
            </p>

            <div className="wrapped-beat-2">
              <AnimatedNumber
                id="wrapped-total-taps"
                value={summary.totalTaps}
                duration={slideTimings.beat2AnimDurationSec}
                delay={slideTimings.beat2DelaySec}
                immediate
                mono={false}
                sound
                replayKey={slideRunKey}
                className={cn(
                  'font-display block leading-none font-black tracking-tight text-[#155748]',
                  compact ? 'text-[60px]' : 'text-[72px]',
                )}
              />
              <div className="font-display mt-0.5 text-3xl font-extrabold tracking-tight text-[#141415]">
                {summary.totalTaps === 1 ? 'time' : 'times'}
              </div>
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#141415]/85',
                compact ? 'text-[18px]' : 'text-xl',
              )}
            >
              {summary.freeTransferCount > 0 ? (
                <>
                  <span className="font-black text-[#155748]">
                    {summary.freeTransferCount.toLocaleString('en-CA')}
                  </span>{' '}
                  of those were free transfers. Not too shabby!
                </>
              ) : (
                <>
                  Across{' '}
                  <span className="font-black text-[#155748]">
                    {summary.activeDays.toLocaleString('en-CA')}
                  </span>{' '}
                  active {summary.activeDays === 1 ? 'day' : 'days'} and{' '}
                  {summary.uniqueStopsCount.toLocaleString('en-CA')} unique{' '}
                  {summary.uniqueStopsCount === 1 ? 'stop' : 'stops'}.
                </>
              )}
            </p>
          </div>
        );

      case 'spend': {
        const agencyNames = Array.from(
          new Set(
            summary.topAgencies
              .slice(0, 3)
              .map((a) => shortenAgencyName(a.label))
              .filter(Boolean),
          ),
        );
        const agencyClause = formatEnglishList(agencyNames);
        const isFiveDigitsOrMore =
          Math.floor(summary.totalSpentCents / 100) >= 10000;

        return (
          <div
            key={`spend-${slideRunKey}`}
            className={cn(
              'flex min-h-0 flex-1 flex-col justify-start px-6',
              compact ? 'gap-5 pb-5' : 'gap-7 pb-10',
            )}
            style={contentTopStyle}
          >
            <p
              className={cn(
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#141415]',
                compact ? 'text-[21px]' : 'text-2xl',
              )}
            >
              All those trips added up. Across the GTA, you spent…
            </p>

            <div className="wrapped-beat-2">
              <AnimatedNumber
                id="wrapped-total-spent"
                value={summary.totalSpentCents}
                format="currency-cents"
                duration={slideTimings.beat2AnimDurationSec}
                delay={slideTimings.beat2DelaySec}
                immediate
                mono={false}
                sound
                replayKey={slideRunKey}
                className={cn(
                  'font-display block leading-none font-black tracking-tight text-[#155748] tabular-nums',
                  compact
                    ? isFiveDigitsOrMore
                      ? 'text-[48px]'
                      : 'text-[58px]'
                    : isFiveDigitsOrMore
                      ? 'text-[56px] sm:text-[62px]'
                      : 'text-[66px] sm:text-[72px]',
                )}
                centsClassName={cn(
                  isFiveDigitsOrMore ? 'text-[32px]' : 'text-[40px]',
                )}
              />
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#141415]/85',
                compact ? 'text-[18px]' : 'text-xl',
              )}
            >
              That’s an average of{' '}
              <span className="font-wrapped-mono font-bold text-[#155748]">
                {formatCad(summary.avgTapCents)}
              </span>{' '}
              per tap{agencyClause ? ` across ${agencyClause}` : ''}.
            </p>
          </div>
        );
      }

      case 'transfers': {
        const exactPct =
          summary.totalTaps > 0
            ? Math.round(
                (summary.freeTransferCount / summary.totalTaps) * 1000,
              ) / 10
            : 0;
        return (
          <div
            key={`transfers-${slideRunKey}`}
            className={cn(
              'flex min-h-0 flex-1 flex-col justify-start px-6',
              compact ? 'gap-5 pb-5' : 'gap-7 pb-10',
            )}
            style={contentTopStyle}
          >
            <p
              className={cn(
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#141415]',
                compact ? 'text-[21px]' : 'text-2xl',
              )}
            >
              You knew how to work the 2-hour window. Without paying a cent
              extra…
            </p>

            <div className="wrapped-beat-2 space-y-2">
              <AnimatedNumber
                id="wrapped-free-transfers"
                value={exactPct}
                format="percent-1dp"
                duration={slideTimings.beat2AnimDurationSec}
                delay={slideTimings.beat2DelaySec}
                immediate
                mono={false}
                sound
                replayKey={slideRunKey}
                className={cn(
                  'font-display block leading-none font-black tracking-tight text-[#155748]',
                  compact ? 'text-[60px]' : 'text-[72px]',
                )}
              />
              <div className="font-display text-2xl font-extrabold text-[#141415]">
                of your taps cost $0.00
              </div>
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#141415]/85',
                compact ? 'text-[18px]' : 'text-xl',
              )}
            >
              {summary.freeTransferCount > 0 ? (
                <>
                  {summary.freeTransferCount.toLocaleString('en-CA')} free{' '}
                  {summary.freeTransferCount === 1 ? 'transfer' : 'transfers'}{' '}
                  kept roughly{' '}
                  <span className="font-black text-[#155748]">
                    ~{formatCad(summary.estimatedTransferSavingsCents)}
                  </span>{' '}
                  in your pocket.
                </>
              ) : (
                <>
                  Every single ride was charged individually on{' '}
                  <span className="font-black text-[#155748]">
                    {summary.totalTaps.toLocaleString('en-CA')}
                  </span>{' '}
                  paid taps.
                </>
              )}
            </p>
          </div>
        );
      }

      case 'top-mode': {
        const topMode = rankedModes[0];
        if (!topMode) return null;
        const labelLen = topMode.label.length;
        const sizeClass = compact
          ? labelLen <= 6
            ? 'text-[58px]'
            : labelLen <= 9
              ? 'text-[48px]'
              : 'text-[40px]'
          : labelLen <= 6
            ? 'text-[68px] sm:text-[72px]'
            : labelLen <= 9
              ? 'text-[54px] sm:text-[58px]'
              : 'text-[46px] sm:text-[50px]';

        return (
          <div
            key={`top-mode-${slideRunKey}`}
            className={cn(
              'flex min-h-0 flex-1 flex-col justify-start px-6',
              compact ? 'gap-5 pb-5' : 'gap-7 pb-10',
            )}
            style={contentTopStyle}
          >
            <p
              className={cn(
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#141415]',
                compact ? 'text-[21px]' : 'text-2xl',
              )}
            >
              {rankedModes.length > 1
                ? 'You took buses, subways, streetcars, and trains. But one mode was clearly your favourite:'
                : 'One transit mode carried your PRESTO card everywhere you went:'}
            </p>

            <div className="wrapped-beat-2">
              <div
                className={cn(
                  'font-display leading-none font-black tracking-tight text-[#1B3B6F]',
                  sizeClass,
                )}
              >
                {topMode.label}
              </div>
              <div className="font-display mt-1 text-3xl font-extrabold tracking-tight text-[#141415] tabular-nums">
                <AnimatedNumber
                  value={topMode.taps}
                  duration={slideTimings.beat2AnimDurationSec}
                  delay={slideTimings.beat2DelaySec}
                  immediate
                  mono={false}
                  sound
                  replayKey={slideRunKey}
                />{' '}
                {topMode.taps === 1 ? 'tap' : 'taps'}
              </div>
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#141415]/85',
                compact ? 'text-[18px]' : 'text-xl',
              )}
            >
              That’s <span className="font-black text-[#1B3B6F]">{topMode.sharePct}%</span>{' '}
              of every tap you made {periodCopy.trailingClause}.
            </p>
          </div>
        );
      }

      case 'modes': {
        return (
          <div
            id="wrapped-mode-breakdown"
            key={`modes-${slideRunKey}`}
            className={cn(
              'flex min-h-0 flex-1 flex-col justify-start px-6',
              compact ? 'gap-4 pb-4' : 'gap-6 pb-8',
            )}
            style={contentTopStyle}
          >
            <p
              className={cn(
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#141415]',
                compact ? 'text-[21px]' : 'text-2xl',
              )}
            >
              Subways, buses, streetcars, and trains—here’s how you got around…
            </p>

            <div className="wrapped-beat-2 flex flex-col items-center">
              {rankedModes.length > 0 ? (
                <AnimatedPieChart
                  slices={modePieSlices}
                  delay={slideTimings.beat2DelaySec}
                  duration={slideTimings.beat2AnimDurationSec}
                  replayKey={slideRunKey}
                  prefersReducedMotion={isReduced}
                  compact={compact}
                />
              ) : (
                <p className="text-sm text-[#141415]/60">
                  No transit mode taps recorded in this period.
                </p>
              )}
            </div>

            <div
              className={cn(
                'wrapped-beat-3 w-full',
                compact ? 'space-y-1.5' : 'space-y-2',
              )}
            >
              {rankedModes.map((mode, idx) => {
                const swatchColor =
                  WHITE_TILE_MODE_COLORS[idx] ?? '#D9E3F0';
                return (
                  <div
                    key={mode.id}
                    data-mode={mode.id}
                    className={cn(
                      'flex items-center justify-between',
                      compact ? 'text-[13px]' : 'text-sm',
                    )}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-3 w-3 shrink-0 rounded-xs"
                        style={{ backgroundColor: swatchColor }}
                        aria-hidden="true"
                      />
                      <span className="font-display font-extrabold text-[#141415]">
                        {mode.label}
                      </span>
                    </div>
                    <span className="font-wrapped-mono text-[#141415]/85 tabular-nums">
                      <strong
                        className={idx === 1 ? 'text-[#1B3B6F]' : undefined}
                      >
                        {mode.taps.toLocaleString('en-CA')}
                      </strong>{' '}
                      · {mode.sharePct}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      case 'subway': {
        const topStation = summary.topSubwayStations[0];
        if (!topStation) return null;
        return (
          <div
            id="wrapped-subway-section"
            className="flex min-h-0 flex-1 flex-col"
          >
            {buildRankedListSlide({
              items: summary.topSubwayStations,
              isSubway: true,
              showSubwayBadges: true,
              beat1:
                'Every commuter has their home turf. Your most-tapped subway stations were…',
              beat3: (
                <>
                  <span className="font-black text-[#B8522E]">
                    {toStationProseName(topStation.label)}
                  </span>{' '}
                  took #1—{topStation.sharePct}% of all your subway taps.
                </>
              ),
              slideRunKey,
              contentTopPaddingPx: tileLayout.contentTopPaddingPx,
              timings: slideTimings,
              prefersReducedMotion: isReduced,
              compact,
            })}
          </div>
        );
      }

      case 'bus': {
        const usingRoutes = summary.topBusRoutes.length > 0;
        const items = usingRoutes
          ? summary.topBusRoutes
          : summary.topBusStops;
        const topItem = items[0];
        if (!topItem) return null;
        const parsedTop = splitRouteBadgeAndName(topItem.label);

        return (
          <div id="wrapped-bus-section" className="flex min-h-0 flex-1 flex-col">
            {buildRankedListSlide({
              items,
              beat1: usingRoutes
                ? 'Above ground, you kept things moving. Your top bus routes were…'
                : 'Above ground, you kept things moving. Your top bus stops were…',
              beat3: usingRoutes ? (
                <>
                  The{' '}
                  <span className="font-black text-[#B8522E]">
                    {parsedTop.prose}
                  </span>{' '}
                  was your go-to bus, with {topItem.count.toLocaleString('en-CA')}{' '}
                  {topItem.count === 1 ? 'tap' : 'taps'}{' '}
                  {periodCopy.trailingClause}.
                </>
              ) : (
                <>
                  <span className="font-black text-[#B8522E]">
                    {topItem.label}
                  </span>{' '}
                  was your top bus stop, with{' '}
                  {topItem.count.toLocaleString('en-CA')}{' '}
                  {topItem.count === 1 ? 'tap' : 'taps'}.
                </>
              ),
              slideRunKey,
              contentTopPaddingPx: tileLayout.contentTopPaddingPx,
              timings: slideTimings,
              prefersReducedMotion: isReduced,
              compact,
            })}
          </div>
        );
      }

      case 'streetcar': {
        const usingRoutes = summary.topStreetcarRoutes.length > 0;
        const items = usingRoutes
          ? summary.topStreetcarRoutes
          : summary.topStreetcarStops;
        const topItem = items[0];
        if (!topItem) return null;
        const parsedTop = splitRouteBadgeAndName(topItem.label);

        return (
          <div
            id="wrapped-streetcar-section"
            className="flex min-h-0 flex-1 flex-col"
          >
            {buildRankedListSlide({
              items,
              beat1: usingRoutes
                ? 'And when you rode the rails downtown, these streetcars carried you…'
                : 'And when you rode the rails downtown, these streetcar stops led the way…',
              beat3: (
                <>
                  <span className="font-black text-[#B8522E]">
                    {usingRoutes ? parsedTop.prose : topItem.label}
                  </span>{' '}
                  led your downtown trips with{' '}
                  {topItem.count.toLocaleString('en-CA')}{' '}
                  {topItem.count === 1 ? 'tap' : 'taps'}.
                </>
              ),
              slideRunKey,
              contentTopPaddingPx: tileLayout.contentTopPaddingPx,
              timings: slideTimings,
              prefersReducedMotion: isReduced,
              compact,
            })}
          </div>
        );
      }

      case 'time-of-day': {
        const hours = summary.hourlyBreakdown;
        const maxHourTaps = Math.max(1, ...hours.map((h) => h.taps));
        const primaryPeakHour =
          hours.reduce<(typeof hours)[number] | null>(
            (best, cur) =>
              cur.taps > (best?.taps ?? 0) ? cur : best,
            null,
          )?.hour ?? null;

        const isPrimaryMorning =
          primaryPeakHour !== null && primaryPeakHour >= 6 && primaryPeakHour < 12;
        const secondaryCandidate = hours
          .filter((h) => {
            if (h.hour === primaryPeakHour || h.taps <= 0) return false;
            if (isPrimaryMorning) {
              return h.hour >= 15 && h.hour <= 20;
            }
            return h.hour >= 6 && h.hour < 12;
          })
          .reduce<(typeof hours)[number] | null>(
            (best, cur) =>
              cur.taps > (best?.taps ?? 0) ? cur : best,
            null,
          );
        const secondaryPeakHour =
          secondaryCandidate && secondaryCandidate.taps >= maxHourTaps * 0.4
            ? secondaryCandidate.hour
            : null;

        const dominantTod = [...summary.timeOfDayBuckets].sort(
          (a, b) => b.taps - a.taps,
        )[0];

        let riderIdentity = "You're a steady all-hours rider.";
        let rushDescriptor = 'midday';
        if (dominantTod?.id === 'early-day') {
          riderIdentity = 'You’re definitely a morning regular.';
          rushDescriptor = 'morning-rush';
        } else if (dominantTod?.id === 'mid-day') {
          riderIdentity = 'You’re mostly a midday rider.';
          rushDescriptor = 'midday';
        } else if (dominantTod?.id === 'evening') {
          riderIdentity = 'You’re an evening commuter at heart.';
          rushDescriptor = 'evening-rush';
        } else if (dominantTod?.id === 'late') {
          riderIdentity = 'You thrive on the late-night network.';
          rushDescriptor = 'late-night';
        }

        const fixedAnchorIndices = new Set([0, 6, 15, 19]);
        const hourStaggerSpan =
          hours.length > 1 ? slideTimings.beat2AnimDurationSec * 0.4 : 0;
        const hourBarDuration = Math.max(
          0.35,
          slideTimings.beat2AnimDurationSec - hourStaggerSpan,
        );

        return (
          <div
            id="wrapped-tod-section"
            key={`tod-${slideRunKey}`}
            className={cn(
              'flex min-h-0 flex-1 flex-col justify-start px-6',
              compact ? 'gap-4 pb-4' : 'gap-7 pb-10',
            )}
            style={contentTopStyle}
          >
            <p
              className={cn(
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#141415]',
                compact ? 'text-[21px]' : 'text-2xl',
              )}
            >
              {riderIdentity} Your average tap was{' '}
              <span
                id="wrapped-avg-time"
                className="font-black text-[#4E2647]"
              >
                {summary.avgTimeOfDayLabel ?? '—'}
              </span>
              , peaking at…
            </p>

            <div className="wrapped-beat-2">
              <div
                className={cn(
                  'flex items-baseline justify-between gap-2',
                  compact ? 'mb-3' : 'mb-6',
                )}
              >
                <span className="font-display text-4xl font-black tracking-tight text-[#4E2647] tabular-nums sm:text-5xl">
                  {summary.peakHourLabel
                    ? formatCompactHourRange(summary.peakHourLabel)
                    : '—'}
                </span>
                <span className="font-wrapped-mono text-sm font-bold text-[#141415]/75 tabular-nums">
                  <AnimatedNumber
                    value={summary.peakHourTrips}
                    duration={slideTimings.beat2AnimDurationSec}
                    delay={slideTimings.beat2DelaySec}
                    immediate
                    mono={false}
                    sound
                    replayKey={slideRunKey}
                  />{' '}
                  {summary.peakHourTrips === 1 ? 'tap' : 'taps'}
                </span>
              </div>

              <div
                className={cn(
                  'flex items-end gap-[5px] border-b border-[#141415]/20 pb-2',
                  compact ? 'h-32' : 'h-44',
                )}
              >
                {hours.map((bucket, idx) => {
                  const ratio = bucket.taps / maxHourTaps;
                  const heightPct =
                    bucket.taps === 0 ? 3 : Math.max(8, Math.round(ratio * 100));
                  const isPrimary = bucket.hour === primaryPeakHour;
                  const isSecondary = bucket.hour === secondaryPeakHour;
                  const opacity = Math.min(
                    0.58,
                    Math.max(0.14, +(0.12 + ratio * 0.48).toFixed(2)),
                  );
                  const backgroundColor = isPrimary
                    ? '#4E2647'
                    : isSecondary
                      ? '#B8522E'
                      : `rgba(20, 20, 21, ${bucket.taps === 0 ? 0.08 : opacity})`;
                  const barDelay =
                    slideTimings.beat2DelaySec +
                    (hours.length > 1
                      ? (idx / (hours.length - 1)) * hourStaggerSpan
                      : 0);

                  return (
                    <motion.div
                      key={bucket.hour}
                      initial={isReduced ? false : { scaleY: 0 }}
                      animate={{ scaleY: 1 }}
                      transition={{
                        duration: isReduced ? 0 : hourBarDuration,
                        delay: isReduced ? 0 : barDelay,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      className="flex-1 rounded-t"
                      style={{
                        height: `${heightPct}%`,
                        transformOrigin: 'bottom center',
                        backgroundColor,
                      }}
                      title={`${bucket.range}: ${bucket.taps} ${bucket.taps === 1 ? 'tap' : 'taps'} (${bucket.sharePct}%)`}
                    />
                  );
                })}
              </div>

              <div
                className={cn(
                  'font-wrapped-mono grid gap-[5px] text-center text-[11px] font-bold tabular-nums',
                  compact ? 'pt-2' : 'pt-2.5',
                )}
                style={{
                  gridTemplateColumns: `repeat(${Math.max(1, hours.length)}, minmax(0, 1fr))`,
                }}
              >
                {hours.map((bucket, idx) => {
                  const isPeakTick =
                    bucket.hour === primaryPeakHour ||
                    bucket.hour === secondaryPeakHour;
                  const isFixedAnchor = fixedAnchorIndices.has(idx);
                  const tooCloseToFixedAnchor =
                    !isFixedAnchor &&
                    Array.from(fixedAnchorIndices).some(
                      (a) => Math.abs(a - idx) <= 1,
                    );
                  const shouldShow =
                    isFixedAnchor || (isPeakTick && !tooCloseToFixedAnchor);
                  const labelText =
                    idx === 19
                      ? '2A'
                      : formatAxisHourCode(bucket.hour);

                  return (
                    <span
                      key={bucket.hour}
                      className={cn(
                        'whitespace-nowrap',
                        idx === 0 && 'text-left',
                        idx === hours.length - 1 && 'text-right',
                        !isPeakTick && 'text-[#141415]/60',
                      )}
                      style={
                        isPeakTick
                          ? {
                              color:
                                bucket.hour === primaryPeakHour
                                  ? '#4E2647'
                                  : '#B8522E',
                            }
                          : undefined
                      }
                    >
                      {shouldShow ? labelText : ''}
                    </span>
                  );
                })}
              </div>
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#141415]/85',
                compact ? 'text-[17px]' : 'text-xl',
              )}
            >
              <span className="font-black text-[#4E2647]">
                {(dominantTod?.taps ?? summary.peakHourTrips).toLocaleString(
                  'en-CA',
                )}
              </span>{' '}
              {rushDescriptor} taps
              {summary.overnightTaps > 0 && dominantTod?.id !== 'late'
                ? `—plus ${summary.overnightTaps.toLocaleString('en-CA')} late-night Blue Night ${summary.overnightTaps === 1 ? 'ride' : 'rides'}.`
                : ' across TTC service hours (ET).'}
            </p>
          </div>
        );
      }

      case 'earliest-latest': {
        const earlyParts = summary.earliestTap
          ? parseClockTimeParts(summary.earliestTap.timeLabel)
          : null;
        const lateParts = summary.latestTap
          ? parseClockTimeParts(summary.latestTap.timeLabel)
          : null;

        return (
          <div
            key={`earliest-latest-${slideRunKey}`}
            className={cn(
              'flex min-h-0 flex-1 flex-col justify-start px-6',
              compact ? 'gap-4 pb-4' : 'gap-7 pb-10',
            )}
            style={contentTopStyle}
          >
            <p
              className={cn(
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#141415]',
                compact ? 'text-[21px]' : 'text-2xl',
              )}
            >
              Your earliest and latest taps {periodCopy.ofClause} were:
            </p>

            <div
              className={cn(
                'wrapped-beat-2',
                compact ? 'space-y-3.5' : 'space-y-6',
              )}
            >
              {summary.earliestTap && earlyParts ? (
                <div>
                  <div className="flex items-baseline gap-2">
                    <AnimatedClockTime
                      clock={earlyParts.clock}
                      delay={slideTimings.beat2DelaySec}
                      duration={slideTimings.beat2AnimDurationSec}
                      replayKey={slideRunKey}
                      prefersReducedMotion={isReduced}
                      sound
                      className={cn(
                        'font-display leading-none font-black tracking-tight text-[#4E2647] tabular-nums',
                        compact ? 'text-[52px]' : 'text-[64px]',
                      )}
                    />
                    {earlyParts.meridiem ? (
                      <span className="font-display text-2xl font-extrabold tracking-tight text-[#141415]">
                        {earlyParts.meridiem}
                      </span>
                    ) : null}
                  </div>
                  <div className="font-wrapped-sans mt-1.5 text-sm font-medium text-[#141415]/70">
                    {summary.earliestTap.date} ·{' '}
                    {toShortLocationLabel(summary.earliestTap.label)} · ET
                  </div>
                </div>
              ) : null}

              {summary.earliestTap && summary.latestTap ? (
                <motion.div
                  initial={isReduced ? false : { scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{
                    duration: isReduced ? 0 : 0.45,
                    delay: isReduced ? 0 : slideTimings.beat2DelaySec,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  style={{ transformOrigin: 'left center' }}
                  className="border-t border-[#141415]/15"
                />
              ) : null}

              {summary.latestTap && lateParts ? (
                <div>
                  <div className="flex items-baseline gap-2">
                    <AnimatedClockTime
                      clock={lateParts.clock}
                      delay={slideTimings.beat2DelaySec}
                      duration={slideTimings.beat2AnimDurationSec}
                      replayKey={slideRunKey}
                      prefersReducedMotion={isReduced}
                      sound={!summary.earliestTap || !earlyParts}
                      className={cn(
                        'font-display leading-none font-black tracking-tight text-[#4E2647] tabular-nums',
                        compact ? 'text-[52px]' : 'text-[64px]',
                      )}
                    />
                    {lateParts.meridiem ? (
                      <span className="font-display text-2xl font-extrabold tracking-tight text-[#141415]">
                        {lateParts.meridiem}
                      </span>
                    ) : null}
                  </div>
                  <div className="font-wrapped-sans mt-1.5 text-sm font-medium text-[#141415]/70">
                    {summary.latestTap.date} ·{' '}
                    {toShortLocationLabel(summary.latestTap.label)} · ET
                  </div>
                </div>
              ) : null}
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#141415]/85',
                compact ? 'text-[18px]' : 'text-xl',
              )}
            >
              Whether it’s before dawn or after last call, your PRESTO card
              never clocked out.
            </p>
          </div>
        );
      }

      case 'months': {
        const isSingleYear = effectivePeriod.startsWith('year:');
        const series = isSingleYear
          ? buildTwelveMonthSeries(
              Number(effectivePeriod.slice(5)),
              summary.monthlyBreakdown,
            )
          : summary.monthlyBreakdown.map((b) => {
              const [y, m] = b.key.split('-').map(Number);
              const date = new Date(Date.UTC(y, m - 1, 1));
              return {
                key: b.key,
                axisTick:
                  summary.monthlyBreakdown.length <= 12
                    ? UTC_SHORT_MONTH_FORMATTER.format(date)
                        .charAt(0)
                        .toUpperCase()
                    : UTC_SHORT_MONTH_FORMATTER.format(date).slice(0, 3),
                fullLabel: formatFullMonth(b.key, true),
                taps: b.taps,
                spentCents: b.spentCents,
              };
            });

        const busiestKey = summary.busiestMonth?.key ?? null;
        const maxMonthTaps = Math.max(1, ...series.map((s) => s.taps));
        const busiestFullName = summary.busiestMonth
          ? formatFullMonth(summary.busiestMonth.key, !isSingleYear)
          : '—';
        const leastFullName = summary.leastPopularMonth
          ? formatFullMonth(summary.leastPopularMonth.key, !isSingleYear)
          : null;
        const monthStaggerSpan =
          series.length > 1 ? slideTimings.beat2AnimDurationSec * 0.4 : 0;
        const monthBarDuration = Math.max(
          0.35,
          slideTimings.beat2AnimDurationSec - monthStaggerSpan,
        );

        return (
          <div
            id="wrapped-months-section"
            key={`months-${slideRunKey}`}
            className={cn(
              'flex min-h-0 flex-1 flex-col justify-start px-6',
              compact ? 'gap-4 pb-4' : 'gap-7 pb-10',
            )}
            style={contentTopStyle}
          >
            <p
              className={cn(
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#141415]',
                compact ? 'text-[21px]' : 'text-2xl',
              )}
            >
              Some months were busier than others. Your biggest transit month
              was…
            </p>

            <div className="wrapped-beat-2">
              <div
                id="wrapped-busiest-month"
                className={cn(
                  'flex items-baseline justify-between gap-2',
                  compact ? 'mb-3' : 'mb-6',
                )}
              >
                <span
                  className={cn(
                    'font-display font-black tracking-tight text-[#4E2647]',
                    compact ? 'text-3xl sm:text-4xl' : 'text-4xl sm:text-5xl',
                  )}
                >
                  {busiestFullName}
                </span>
                <span className="font-wrapped-mono shrink-0 text-sm font-bold text-[#141415]/75 tabular-nums">
                  {summary.busiestMonth ? (
                    <>
                      <AnimatedNumber
                        value={summary.busiestMonth.taps}
                        duration={slideTimings.beat2AnimDurationSec}
                        delay={slideTimings.beat2DelaySec}
                        immediate
                        mono={false}
                        sound
                        replayKey={slideRunKey}
                      />{' '}
                      {summary.busiestMonth.taps === 1 ? 'tap' : 'taps'}
                    </>
                  ) : (
                    '—'
                  )}
                </span>
              </div>

              {series.length > 0 ? (
                <>
                  <div
                    className={cn(
                      'flex items-end gap-2 border-b border-[#141415]/20 pb-2',
                      compact ? 'h-32' : 'h-44',
                    )}
                  >
                    {series.map((bar, idx) => {
                      const ratio = bar.taps / maxMonthTaps;
                      const heightPct =
                        bar.taps === 0
                          ? 4
                          : Math.max(10, Math.round(ratio * 100));
                      const isBusiest = bar.key === busiestKey;
                      const opacity = Math.min(
                        0.58,
                        Math.max(0.18, +(0.15 + ratio * 0.42).toFixed(2)),
                      );
                      const barDelay =
                        slideTimings.beat2DelaySec +
                        (series.length > 1
                          ? (idx / (series.length - 1)) * monthStaggerSpan
                          : 0);
                      return (
                        <motion.div
                          key={bar.key}
                          initial={isReduced ? false : { scaleY: 0 }}
                          animate={{ scaleY: 1 }}
                          transition={{
                            duration: isReduced ? 0 : monthBarDuration,
                            delay: isReduced ? 0 : barDelay,
                            ease: [0.22, 1, 0.36, 1],
                          }}
                          className="flex-1 rounded-t"
                          style={{
                            height: `${heightPct}%`,
                            transformOrigin: 'bottom center',
                            backgroundColor: isBusiest
                              ? '#4E2647'
                              : `rgba(20, 20, 21, ${bar.taps === 0 ? 0.08 : opacity})`,
                          }}
                          title={`${bar.fullLabel}: ${bar.taps} ${bar.taps === 1 ? 'tap' : 'taps'}`}
                        />
                      );
                    })}
                  </div>

                  <div
                    className={cn(
                      'font-wrapped-mono grid gap-2 text-center text-[11px] font-bold text-[#141415]/60',
                      compact ? 'pt-2' : 'pt-2.5',
                    )}
                    style={{
                      gridTemplateColumns: `repeat(${series.length}, minmax(0, 1fr))`,
                    }}
                  >
                    {series.map((bar, idx) => {
                      const isBusiest = bar.key === busiestKey;
                      const showLabel =
                        series.length <= 12 ||
                        isBusiest ||
                        idx === 0 ||
                        idx === series.length - 1 ||
                        idx % Math.ceil(series.length / 6) === 0;
                      return (
                        <span
                          key={bar.key}
                          className={cn(isBusiest && 'text-[#4E2647]')}
                        >
                          {showLabel ? bar.axisTick : ''}
                        </span>
                      );
                    })}
                  </div>
                </>
              ) : null}
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#141415]/85',
                compact ? 'text-[17px]' : 'text-xl',
              )}
            >
              Across{' '}
              <span className="font-black text-[#4E2647]">
                {summary.activeDays.toLocaleString('en-CA')} active{' '}
                {summary.activeDays === 1 ? 'day' : 'days'}
              </span>
              , {busiestFullName} topped them all
              {leastFullName && summary.leastPopularMonth
                ? ` (and ${leastFullName} was quietest at ${summary.leastPopularMonth.taps.toLocaleString('en-CA')})`
                : ''}
              .
            </p>
          </div>
        );
      }

      case 'persona': {
        const [line1, line2] = splitPersonaHeadline(summary.persona.title);
        const longestWordLen = Math.max(
          ...`${line1} ${line2}`.split(/\s+/).map((w) => w.length),
        );
        const headingSizeClass = compact
          ? longestWordLen >= 10
            ? 'text-[38px]'
            : 'text-[44px]'
          : longestWordLen >= 10
            ? 'text-[42px] sm:text-[46px]'
            : 'text-[52px] sm:text-[56px]';
        const personaDots = [true, true, true, false, true, false];

        return (
          <div
            key={`persona-${slideRunKey}`}
            className={cn(
              'flex min-h-0 flex-1 flex-col justify-start px-6',
              compact ? 'gap-4 pb-4' : 'gap-7 pb-10',
            )}
            style={contentTopStyle}
          >
            <p
              className={cn(
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#141415]',
                compact ? 'text-[21px]' : 'text-2xl',
              )}
            >
              After {summary.activeDays.toLocaleString('en-CA')}{' '}
              {summary.activeDays === 1 ? 'day' : 'days'} on the move
              {summary.longestStreak && summary.longestStreak.days > 1
                ? ` and a ${summary.longestStreak.days}-day streak`
                : ''}
              , your {periodCopy.adjLabel} commuter persona is…
            </p>

            <div className="wrapped-beat-2">
              <div
                className={cn(
                  'inline-grid grid-cols-2',
                  compact ? 'mb-4 gap-2' : 'mb-7 gap-2.5',
                )}
                aria-hidden="true"
              >
                {personaDots.map((isRed, idx) => (
                  <motion.span
                    key={idx}
                    initial={isReduced ? false : { scale: 0, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{
                      duration: isReduced
                        ? 0
                        : Math.min(0.35, slideTimings.beat2AnimDurationSec * 0.14),
                      delay: isReduced
                        ? 0
                        : slideTimings.beat2DelaySec +
                          idx * (slideTimings.beat2AnimDurationSec * 0.065),
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className={cn(
                      'h-3.5 w-3.5 rounded-full',
                      isRed ? 'bg-[#7A232B]' : 'bg-[#141415]/15',
                    )}
                  />
                ))}
              </div>

              <h1
                id="wrapped-persona-title"
                className={cn(
                  'font-display leading-[0.94] font-black tracking-tight text-[#141415] uppercase',
                  headingSizeClass,
                )}
              >
                <motion.span
                  className="block"
                  initial={isReduced ? false : { opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: isReduced
                      ? 0
                      : slideTimings.beat2AnimDurationSec * 0.32,
                    delay: isReduced
                      ? 0
                      : slideTimings.beat2DelaySec +
                        slideTimings.beat2AnimDurationSec * 0.38,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                >
                  {line1}
                </motion.span>
                <motion.span
                  className="block text-[#7A232B]"
                  initial={isReduced ? false : { opacity: 0, y: 24, scale: 0.94 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{
                    duration: isReduced
                      ? 0
                      : slideTimings.beat2AnimDurationSec * 0.35,
                    delay: isReduced
                      ? 0
                      : slideTimings.beat2DelaySec +
                        slideTimings.beat2AnimDurationSec * 0.65,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                >
                  {line2}
                </motion.span>
              </h1>
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#141415]/85',
                compact ? 'text-[17px]' : 'text-xl',
              )}
            >
              {summary.earliestTap && summary.latestTap ? (
                <>
                  From your earliest{' '}
                  <span className="font-wrapped-mono font-bold text-[#7A232B]">
                    {summary.earliestTap.timeLabel}
                  </span>{' '}
                  tap at {toShortLocationLabel(summary.earliestTap.label)} to
                  your latest{' '}
                  <span className="font-wrapped-mono font-bold text-[#141415]">
                    {summary.latestTap.timeLabel}
                  </span>{' '}
                  tap at {toShortLocationLabel(summary.latestTap.label)}.
                </>
              ) : (
                summary.persona.summary
              )}
            </p>
          </div>
        );
      }

      case 'finale': {
        const topMode = rankedModes[0];
        const topStation = summary.topSubwayStations[0];
        const topHighlight = topStation
          ? { label: 'Top Station', value: toStationProseName(topStation.label) }
          : summary.topTrips[0]
            ? { label: 'Top Stop', value: toShortLocationLabel(summary.topTrips[0].label) }
            : null;
        const fareAnimated = getCompactCadAnimatedProps(summary.totalSpentCents);
        const savingsAnimated = getCompactCadAnimatedProps(
          summary.estimatedTransferSavingsCents,
        );
        const metricTimings = [0, 0.06, 0.12, 0.18].map((frac) => {
          const offset = slideTimings.beat2AnimDurationSec * frac;
          return {
            delay: slideTimings.beat2DelaySec + offset,
            duration: Math.max(0.4, slideTimings.beat2AnimDurationSec - offset),
          };
        });

        return (
          <div
            key={`finale-${slideRunKey}`}
            className={cn(
              'flex min-h-0 flex-1 flex-col justify-start px-6',
              compact ? 'gap-4 pb-4' : 'gap-7 pb-10',
            )}
            style={contentTopStyle}
          >
            <p
              className={cn(
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#141415]',
                compact ? 'text-[21px]' : 'text-2xl',
              )}
            >
              What a ride across the GTA. Here’s your {periodCopy.wrappedTitle}
              …
            </p>

            <div
              className={cn(
                'wrapped-beat-2 grid grid-cols-2',
                compact ? 'gap-x-5 gap-y-4' : 'gap-x-6 gap-y-7',
              )}
            >
              <div>
                <div
                  className={cn(
                    'font-display leading-none font-black tracking-tight text-[#7A232B] tabular-nums',
                    compact ? 'text-[36px]' : 'text-[44px] sm:text-[48px]',
                  )}
                >
                  <AnimatedNumber
                    value={summary.totalTaps}
                    duration={metricTimings[0].duration}
                    delay={metricTimings[0].delay}
                    immediate
                    mono={false}
                    sound
                    replayKey={slideRunKey}
                  />
                </div>
                <div
                  className={cn(
                    'font-display font-bold text-[#141415]/75',
                    compact ? 'mt-1 text-base' : 'mt-1.5 text-lg',
                  )}
                >
                  Total Taps
                </div>
              </div>

              <div>
                <div
                  className={cn(
                    'font-display leading-none font-black tracking-tight text-[#7A232B] tabular-nums',
                    compact ? 'text-[36px]' : 'text-[44px] sm:text-[48px]',
                  )}
                >
                  <AnimatedNumber
                    value={fareAnimated.value}
                    format={fareAnimated.format}
                    duration={metricTimings[1].duration}
                    delay={metricTimings[1].delay}
                    immediate
                    mono={false}
                    replayKey={slideRunKey}
                  />
                </div>
                <div
                  className={cn(
                    'font-display font-bold text-[#141415]/75',
                    compact ? 'mt-1 text-base' : 'mt-1.5 text-lg',
                  )}
                >
                  Fares Paid
                </div>
              </div>

              <div>
                <div
                  className={cn(
                    'font-display leading-none font-black tracking-tight text-[#7A232B] tabular-nums',
                    compact ? 'text-[36px]' : 'text-[44px] sm:text-[48px]',
                  )}
                >
                  <AnimatedNumber
                    value={summary.freeTransferCount}
                    duration={metricTimings[2].duration}
                    delay={metricTimings[2].delay}
                    immediate
                    mono={false}
                    replayKey={slideRunKey}
                  />
                </div>
                <div
                  className={cn(
                    'font-display font-bold text-[#141415]/75',
                    compact ? 'mt-1 text-base' : 'mt-1.5 text-lg',
                  )}
                >
                  Free Transfers
                </div>
              </div>

              <div>
                <div
                  className={cn(
                    'font-display leading-none font-black tracking-tight text-[#7A232B] tabular-nums',
                    compact ? 'text-[36px]' : 'text-[44px] sm:text-[48px]',
                  )}
                >
                  <AnimatedNumber
                    value={savingsAnimated.value}
                    format={savingsAnimated.format}
                    duration={metricTimings[3].duration}
                    delay={metricTimings[3].delay}
                    immediate
                    mono={false}
                    replayKey={slideRunKey}
                  />
                </div>
                <div
                  className={cn(
                    'font-display font-bold text-[#141415]/75',
                    compact ? 'mt-1 text-base' : 'mt-1.5 text-lg',
                  )}
                >
                  Transfer Savings
                </div>
              </div>
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#141415]/85',
                compact ? 'text-[17px]' : 'text-xl',
              )}
            >
              {topHighlight ? (
                <>
                  {topHighlight.label}:{' '}
                  <span className="font-black text-[#7A232B]">
                    {topHighlight.value}
                  </span>{' '}
                  ·{' '}
                </>
              ) : null}
              {topMode ? <>Top Mode: {topMode.label} · </> : null}
              Persona: {summary.persona.title}.
            </p>

            <div
              className="wrapped-beat-3 flex flex-wrap items-center gap-2 pt-1"
              data-no-slide-nav
            >
              <button
                id="wrapped-replay-slide-btn"
                type="button"
                data-cuelume-tap
                onClick={onReplay}
                className="font-display inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#7A232B] px-3.5 text-xs font-bold text-white shadow-xs transition-opacity hover:opacity-90"
              >
                <RotateCcw className="size-3.5" />
                Replay
              </button>
              <button
                id="wrapped-all-stats-slide-btn"
                type="button"
                data-cuelume-tap
                onClick={onSwitchToAllPage}
                className="font-display inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#141415]/20 bg-[#F6F5F0]/90 px-3.5 text-xs font-bold text-[#141415] transition-colors hover:bg-[#ECEAE2]"
              >
                <LayoutList className="size-3.5" />
                All Stats
              </button>
              {onExit ? (
                <button
                  id="wrapped-finale-exit-btn"
                  type="button"
                  data-cuelume-close
                  onClick={onExit}
                  className="font-display inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-bold text-[#141415]/75 transition-colors hover:bg-[#141415]/8 hover:text-[#141415]"
                >
                  <ArrowLeft className="size-3.5" />
                  Back
                </button>
              ) : null}
            </div>
          </div>
        );
      }
    }
  }

  return (
    <div
      className="flex h-full w-full flex-col items-center justify-center overflow-hidden bg-[#F6F5F0] sm:bg-[#E7E4DC] sm:px-4 sm:py-4"
      aria-label="PRESTO Wrapped slideshow"
    >
      {/* 390x844 White Tile Story Canvas */}
      <div
        ref={stageRef}
        id="wrapped-slide-stage"
        onClick={handleStageClick}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="font-wrapped-sans relative flex h-full min-h-0 w-full cursor-pointer flex-col overflow-hidden bg-[#F6F5F0] text-[#141415] select-none sm:max-h-[844px] sm:w-[390px] sm:rounded-[28px] sm:shadow-[0_24px_70px_rgba(20,20,21,0.18)] sm:ring-1 sm:ring-[#141415]/10"
      >
        {/* z-0: Colored TTC Ceramic Tiles (bands on flair + scattered tiles aligned to 6x36 grid) */}
        <div
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
          aria-hidden="true"
        >
          {currentSlide?.isFlair ? (
            <>
              <div
                className="absolute inset-x-0 h-[36px]"
                style={{
                  top: `${tileLayout.band1TopPx}px`,
                  backgroundColor: activeAccent,
                }}
              />
              <div
                className="absolute inset-x-0 h-[180px]"
                style={{
                  top: `${tileLayout.band2TopPx}px`,
                  backgroundColor: activeAccent,
                }}
              />
              <div
                className="absolute inset-x-0 h-[36px]"
                style={{
                  top: `${tileLayout.band3TopPx}px`,
                  backgroundColor: activeAccent,
                }}
              />
            </>
          ) : null}

          {visibleScatteredTiles.map((tile, idx) => (
            <div
              key={`${currentSlide?.id ?? 'slide'}-${tile.col}-${tile.row}-${idx}`}
              className="absolute h-[36px]"
              style={{
                left: `calc(${tile.col} * 100% / 6)`,
                width: 'calc(100% / 6)',
                top: `${tile.row * 36}px`,
                backgroundColor:
                  tile.tone === 'secondary' ? activeSecondary : activeAccent,
                opacity: tile.opacity,
              }}
            />
          ))}
        </div>

        {/* z-10: TTC Ceramic Tile Mortar Grid Overlay */}
        <div
          className="ttc-mortar pointer-events-none absolute inset-0 z-10"
          aria-hidden="true"
        />

        {/* z-20: Minimal Slim Top Story Progress Bar ONLY */}
        <header
          ref={headerRef}
          className="relative z-20 shrink-0 px-4 pt-[calc(0.875rem+env(safe-area-inset-top,0px))] pb-1 sm:pt-3.5"
          data-no-slide-nav
        >
          <StoryProgressBar
            slides={slides}
            currentIndex={safeIndex}
            durationMs={activeSlideDurationMs}
            activeColor={
              currentSlide?.section === 'intro' ? activeSecondary : activeAccent
            }
            isPaused={isSlidePaused}
            runKey={replayKey + slideRunKey}
            milestoneAtMs={flairDoorSchedule?.playCloseAtMs ?? null}
            onMilestone={handleFlairDoorClose}
            onAdvance={() => goNext(true)}
            onSelectSlide={jumpToSlide}
          />
        </header>

        {/* Mobile-only discreet pause/unpause trigger tucked neatly below the progress bar */}
        <button
          id="wrapped-mobile-play-pause-btn"
          type="button"
          data-no-slide-nav
          aria-pressed={isPaused}
          aria-label={isPaused ? 'Resume slideshow' : 'Pause slideshow'}
          onClick={togglePaused}
          className="absolute top-[calc(1.75rem+env(safe-area-inset-top,0px))] right-3 z-30 inline-flex size-7 items-center justify-center rounded-full border border-[#141415]/10 bg-[#F6F5F0]/75 text-[#141415]/70 backdrop-blur-xs transition-colors hover:bg-[#F6F5F0] hover:text-[#141415] sm:hidden"
        >
          {isPaused ? (
            <Play className="size-3.5" />
          ) : (
            <Pause className="size-3.5" />
          )}
        </button>

        {/* Desktop-only discreet options trigger tucked neatly below the progress bar */}
        <button
          type="button"
          data-no-slide-nav
          aria-expanded={controlsOpen}
          aria-label="Open slideshow controls"
          onClick={() => setControlsOpen((v) => !v)}
          className="absolute top-[calc(1.75rem+env(safe-area-inset-top,0px))] right-3 z-30 hidden size-7 items-center justify-center rounded-full border border-[#141415]/10 bg-[#F6F5F0]/75 text-[#141415]/60 backdrop-blur-xs transition-colors hover:bg-[#F6F5F0] hover:text-[#141415] sm:top-7 sm:inline-flex"
        >
          <MoreHorizontal className="size-3.5" />
        </button>

        {/* Desktop-only Discreet Controls Popover when opened via more button */}
        {controlsOpen ? (
          <div
            data-no-slide-nav
            className="absolute top-[calc(3rem+env(safe-area-inset-top,0px))] right-3 left-3 z-40 hidden max-h-[calc(100%-3.75rem)] overflow-y-auto rounded-2xl border border-[#141415]/15 bg-[#F6F5F0]/95 p-4 text-xs text-[#141415] shadow-xl backdrop-blur-md sm:top-12 sm:block"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="font-display text-sm font-extrabold">
                Slideshow Controls
              </span>
              <button
                type="button"
                aria-label="Close controls"
                onClick={() => setControlsOpen(false)}
                className="inline-flex size-6 items-center justify-center rounded-full text-[#141415]/70 hover:bg-[#141415]/10"
              >
                <X className="size-3.5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <div className="font-wrapped-mono mb-1.5 text-[10px] font-semibold tracking-wider text-[#141415]/55 uppercase">
                  Period
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {availablePeriods.map((opt) => {
                    const active = effectivePeriod === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          onSelectPeriod(opt.id);
                          setControlsOpen(false);
                        }}
                        className={cn(
                          'font-display rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors',
                          active
                            ? 'border-[#141415] bg-[#141415] text-white'
                            : 'border-[#141415]/15 bg-white/75 text-[#141415]/75 hover:text-[#141415]',
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold">Slide Duration</span>
                <div className="inline-flex items-center rounded-lg border border-[#141415]/15 bg-white/80 p-0.5">
                  <button
                    id="wrapped-duration-dec"
                    type="button"
                    data-cuelume-select
                    aria-label="Decrease seconds per slide"
                    disabled={durationSec <= MIN_SLIDE_DURATION_SEC}
                    onClick={() =>
                      onDurationSecChange(clampSlideDurationSec(durationSec - 1))
                    }
                    className="inline-flex size-6 items-center justify-center rounded text-[#141415] hover:bg-[#141415]/10 disabled:opacity-40"
                  >
                    <Minus className="size-3" />
                  </button>
                  <span
                    id="wrapped-duration-value"
                    className="font-wrapped-mono min-w-[2.2rem] text-center font-bold tabular-nums"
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
                    className="inline-flex size-6 items-center justify-center rounded text-[#141415] hover:bg-[#141415]/10 disabled:opacity-40"
                  >
                    <Plus className="size-3" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {soundEnabled ? (
                    <Volume2 className="size-3.5 text-[#155748]" />
                  ) : (
                    <VolumeX className="size-3.5 text-[#141415]/50" />
                  )}
                  <label
                    htmlFor="wrapped-sound-toggle"
                    className="font-display cursor-pointer font-bold"
                  >
                    Sound Cues
                  </label>
                </div>
                <Switch
                  id="wrapped-sound-toggle"
                  size="sm"
                  checked={soundEnabled}
                  aria-label="Toggle interaction sounds"
                  onCheckedChange={onToggleSound}
                />
              </div>

              {soundEnabled ? (
                <div className="flex flex-wrap gap-1.5">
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
                          'font-display rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors',
                          active
                            ? 'border-[#155748] bg-[#155748] text-white'
                            : 'border-[#141415]/15 bg-white/75 text-[#141415]/75',
                        )}
                      >
                        {themeOpt.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 border-t border-[#141415]/10 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    togglePaused();
                    setControlsOpen(false);
                  }}
                  className="font-display inline-flex h-8 items-center gap-1 rounded-lg border border-[#141415]/15 bg-white px-2.5 font-bold"
                >
                  {isPaused ? (
                    <>
                      <Play className="size-3" />
                      Resume
                    </>
                  ) : (
                    <>
                      <Pause className="size-3" />
                      Pause
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setControlsOpen(false);
                    onReplay();
                  }}
                  className="font-display inline-flex h-8 items-center gap-1 rounded-lg border border-[#141415]/15 bg-white px-2.5 font-bold"
                >
                  <RotateCcw className="size-3" />
                  Replay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setControlsOpen(false);
                    onSwitchToAllPage();
                  }}
                  className="font-display inline-flex h-8 items-center gap-1 rounded-lg border border-[#141415]/15 bg-white px-2.5 font-bold"
                >
                  <LayoutList className="size-3" />
                  All Stats
                </button>
                {onExit ? (
                  <button
                    type="button"
                    onClick={onExit}
                    className="font-display inline-flex h-8 items-center gap-1 rounded-lg border border-[#141415]/15 bg-white px-2.5 font-bold"
                  >
                    <ArrowLeft className="size-3" />
                    Back
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {/* z-20: Main White Tile Slide Content */}
        <main
          ref={mainRef}
          className="relative z-20 flex min-h-0 flex-1 flex-col overflow-hidden pb-[env(safe-area-inset-bottom,0px)]"
        >
          <AnimatePresence mode="wait" custom={direction} initial={false}>
            <motion.div
              key={`${currentSlide?.id ?? 'empty'}-${slideRunKey}`}
              custom={direction}
              variants={prefersReducedMotion ? undefined : slideMotionVariants}
              initial={prefersReducedMotion ? false : 'enter'}
              animate="center"
              exit={prefersReducedMotion ? undefined : 'exit'}
              transition={{
                duration: prefersReducedMotion ? 0 : 0.24,
                ease: [0.16, 1, 0.3, 1],
              }}
              style={
                {
                  '--wrapped-beat-1-delay': `${slideTimings.beat1DelaySec}s`,
                  '--wrapped-beat-2-delay': `${slideTimings.beat2DelaySec}s`,
                  '--wrapped-beat-3-delay': `${slideTimings.beat3DelaySec}s`,
                } as CSSProperties
              }
              className="flex min-h-0 flex-1 flex-col"
            >
              <SlideTextRevealAudio delaysKey={textRevealCueDelaysKey} />
              {renderSlideBody()}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
