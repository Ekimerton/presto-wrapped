import {
  animate,
  AnimatePresence,
  motion,
  useReducedMotion,
} from 'framer-motion';
import {
  ArrowLeft,
  Check,
  Pause,
  Play,
  RotateCcw,
  Share,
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
import { MobilePhoneFrame } from '@/components/MobilePhoneFrame.tsx';
import { getEasternDateParts } from '@/lib/easternTime.ts';
import {
  getCountTapMinGapMs,
  playCountTapCue,
  playCue,
  playMechTypeCue,
  playTtcDoorCloseSound,
  preloadTtcDoorAudio,
  stopTtcDoorSounds,
  unlockTtcDoorAudio,
} from '@/lib/sound.ts';
import { cn } from '@/lib/utils.ts';
import {
  getSubwayLineNumbersForStation,
  type ModeBreakdownItem,
  type RankedStatItem,
  type WrappedPeriod,
  type WrappedSummary,
} from '@/wrappedStats.ts';
import { AnimatedNumber } from './AnimatedNumber.tsx';
import {
  buildShareCardData,
  preloadShareCardLogo,
  shareOrDownloadWrappedCard,
} from './shareCard.ts';
import {
  buildWrappedSlides,
  CONTENT_BEAT4_OFFSET_SEC,
  getFlairDoorAudioSchedule,
  getNextSlideIndex,
  getPrevSlideIndex,
  getSlideAnimationTimings,
  getSlideDurationMs,
  getSlideTextRevealCueDelaysMs,
  splitPersonaHeadline,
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
  effectivePeriod: WrappedPeriod;
  durationSec: number;
  soundEnabled: boolean;
  replayKey: number;
  onReplay: () => void;
  onExit?: () => void;
}

const BEEF_PATTY_PRICE_CENTS = 350;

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
      .replace(/(^|[\s\-/])([a-z])/g, (_, sep: string, ch: string) => {
        return `${sep}${ch.toUpperCase()}`;
      });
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

function formatFallbackProseLabel(raw: string): string {
  const clean = raw.trim();
  if (/^Stop\s*#/i.test(clean) || clean !== clean.toUpperCase()) {
    return clean;
  }
  return toShortLocationLabel(clean);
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
        'drop-shadow-[0_10px_24px_rgba(0,0,0,0.45)]',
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
            stroke="#111B13"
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

function buildRankedListSlide({
  items,
  isSubway,
  beat1,
  beat3,
  slideRunKey,
  showSubwayBadges,
  showRouteBadges = true,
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
  showRouteBadges?: boolean;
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
    '#A2ED86',
    '#F4F4F4',
    'rgba(244, 244, 244, 0.65)',
    'rgba(244, 244, 244, 0.45)',
    'rgba(244, 244, 244, 0.30)',
  ];
  const badgeStyles = [
    { bg: '#A2ED86', fg: '#111B13' },
    { bg: '#F4F4F4', fg: '#111B13' },
    { bg: 'rgba(244, 244, 244, 0.22)', fg: '#F4F4F4' },
    { bg: 'rgba(244, 244, 244, 0.16)', fg: '#F4F4F4' },
    { bg: 'rgba(244, 244, 244, 0.11)', fg: '#F4F4F4' },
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
          'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#F4F4F4]',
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
                        idx === 0 ? 'text-[#A2ED86]' : 'text-[#F4F4F4]/50',
                      )}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span
                      className={cn(
                        'font-display truncate tracking-wide text-[#F4F4F4]',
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
                              className="font-display inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] leading-none font-black ring-1 ring-white/15"
                              style={{
                                backgroundColor: style?.bg ?? '#F4F4F4',
                                color: style?.fg ?? '#111B13',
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
                      idx === 0 ? 'text-[#A2ED86]' : 'text-[#F4F4F4]',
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
                    <span className="text-xs font-normal text-[#F4F4F4]/55">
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
                    'overflow-hidden rounded-full bg-white/12',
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
                      backgroundColor: barFills[idx] ?? 'rgba(244, 244, 244, 0.30)',
                    }}
                  />
                </div>
              </div>
            );
          }

          const parsed =
            showRouteBadges && !item.isFallback
              ? splitRouteBadgeAndName(item.label)
              : { code: null, name: item.label.toUpperCase() };
          const badgeStyle = badgeStyles[idx] ?? {
            bg: 'rgba(244, 244, 244, 0.11)',
            fg: '#F4F4F4',
          };
          return (
            <div
              key={`${item.label}-${item.sublabel ?? ''}-${idx}`}
              className={compact ? 'space-y-1' : 'space-y-1.5'}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="font-wrapped-mono shrink-0 rounded px-2 py-0.5 text-xs font-bold"
                    style={{
                      backgroundColor: badgeStyle.bg,
                      color: badgeStyle.fg,
                    }}
                  >
                    {parsed.code ?? `#${idx + 1}`}
                  </span>
                  <span
                    className={cn(
                      'font-display truncate tracking-wide text-[#F4F4F4]',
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
                    idx === 0 ? 'text-[#A2ED86]' : 'text-[#F4F4F4]',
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
                  'overflow-hidden rounded-full bg-white/12',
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
                    backgroundColor: barFills[idx] ?? 'rgba(244, 244, 244, 0.30)',
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <p
        className={cn(
          'wrapped-beat-3 font-display leading-snug font-bold text-[#F4F4F4]/85',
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
  effectivePeriod,
  durationSec,
  soundEnabled,
  replayKey,
  onReplay,
  onExit,
}: WrappedSlideshowProps) {
  const prefersReducedMotion = useReducedMotion();
  const slides = useMemo(() => buildWrappedSlides(summary), [summary]);

  const [slideIndex, setSlideIndex] = useState<number>(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [slideRunKey, setSlideRunKey] = useState<number>(0);
  const [shareState, setShareState] = useState<{
    status: 'idle' | 'working' | 'saved';
    key: string;
  }>({ status: 'idle', key: '' });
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
  const activeAccent = currentSlide?.accentColor ?? '#1F4528';
  const activeSecondary = currentSlide?.secondaryColor ?? '#A2ED86';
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
    stopTtcDoorSounds();
    return () => {
      stopTtcDoorSounds();
    };
  }, [currentSlide?.id, currentSlide?.isFlair, slideRunKey, replayKey]);

  useEffect(() => {
    if (isPaused || !soundEnabled) {
      stopTtcDoorSounds();
    }
  }, [isPaused, soundEnabled]);

  const handleFlairDoorClose = useCallback(() => {
    if (currentSlide?.isFlair && soundEnabled) {
      playTtcDoorCloseSound();
    }
  }, [currentSlide?.isFlair, soundEnabled]);

  const isFinaleSlide = currentSlide?.id === 'finale';

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (isFinaleSlide) {
      preloadShareCardLogo();
    }
    themeMeta?.setAttribute('content', '#111B13');
    document.documentElement.style.backgroundColor = '#111B13';
    document.body.style.backgroundColor = '#111B13';
    document.body.style.backgroundImage = 'none';
    return () => {
      themeMeta?.setAttribute('content', '#111B13');
      document.documentElement.style.backgroundColor = '';
      document.body.style.backgroundColor = '';
      document.body.style.backgroundImage = '';
    };
  }, [isFinaleSlide]);

  const shareRunKey = `${currentSlide?.id ?? ''}-${slideRunKey}`;
  const activeShareStatus =
    shareState.key === shareRunKey ? shareState.status : 'idle';

  const handleShareCard = useCallback(async () => {
    const targetKey = shareRunKey;
    if (activeShareStatus === 'working') return;
    setShareState({ status: 'working', key: targetKey });
    try {
      const outcome = await shareOrDownloadWrappedCard(
        summary,
        effectivePeriod,
      );
      if (outcome === 'cancelled') {
        setShareState({ status: 'idle', key: targetKey });
        return;
      }
      setShareState({ status: 'saved', key: targetKey });
      window.setTimeout(() => {
        setShareState((prev) =>
          prev.key === targetKey && prev.status === 'saved'
            ? { status: 'idle', key: targetKey }
            : prev,
        );
      }, 2200);
    } catch {
      setShareState({ status: 'idle', key: targetKey });
    }
  }, [activeShareStatus, effectivePeriod, shareRunKey, summary]);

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

      if (safeIndex >= slides.length - 1) {
        setIsPaused(true);
        return;
      }

      const next = getNextSlideIndex(safeIndex, slides.length, false);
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
      } else if (e.key === 'Escape' && onExit) {
        e.preventDefault();
        onExit();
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
  }, [goNext, goPrev, onExit, togglePaused]);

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
        color: WHITE_TILE_MODE_COLORS[idx] ?? '#224E32',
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
            <div className="font-display text-lg font-extrabold tracking-[0.2em] text-[#F4F4F4] uppercase">
              {currentSlide.eyebrow}
            </div>
          </div>
          <div
            className="absolute inset-x-6 flex h-[180px] items-center justify-center"
            style={{ top: `${band2MainTop}px` }}
          >
            <div className="w-full border-t border-white/15 border-b-[6px] border-[#A2ED86] bg-[#0B120D] px-5 py-6 text-center shadow-[0_20px_44px_rgba(0,0,0,0.55)]">
              <h1 className="font-display text-[30px] leading-[1.06] font-black tracking-[0.08em] text-[#F4F4F4] uppercase sm:text-[34px]">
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
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#F4F4F4]',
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
                  'font-display block leading-none font-black tracking-tight text-[#A2ED86]',
                  compact ? 'text-[60px]' : 'text-[72px]',
                )}
              />
              <div className="font-display mt-0.5 text-3xl font-extrabold tracking-tight text-[#F4F4F4]">
                riders
              </div>
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#F4F4F4]/85',
                compact ? 'text-[18px]' : 'text-xl',
              )}
            >
              But none took transit quite like you.
            </p>

            <p
              className={cn(
                'wrapped-beat-4 font-display leading-snug font-bold text-[#F4F4F4]/85',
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
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#F4F4F4]',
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
                  'font-display block leading-none font-black tracking-tight text-[#A2ED86]',
                  compact ? 'text-[60px]' : 'text-[72px]',
                )}
              />
              <div className="font-display mt-0.5 text-3xl font-extrabold tracking-tight text-[#F4F4F4]">
                {summary.totalTaps === 1 ? 'time' : 'times'}
              </div>
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#F4F4F4]/85',
                compact ? 'text-[18px]' : 'text-xl',
              )}
            >
              {summary.freeTransferCount > 0 ? (
                <>
                  <span className="font-black text-[#A2ED86]">
                    {summary.freeTransferCount.toLocaleString('en-CA')}
                  </span>{' '}
                  of those were free transfers. Not too shabby!
                </>
              ) : (
                <>
                  Across{' '}
                  <span className="font-black text-[#A2ED86]">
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
        const beefPatties = Math.round(
          summary.totalSpentCents / BEEF_PATTY_PRICE_CENTS,
        );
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
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#F4F4F4]',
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
                  'font-display block leading-none font-black tracking-tight text-[#A2ED86] tabular-nums',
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
                'wrapped-beat-3 font-display leading-snug font-bold text-[#F4F4F4]/85',
                compact ? 'text-[18px]' : 'text-xl',
              )}
            >
              {beefPatties >= 1 ? (
                <>
                  That would buy roughly{' '}
                  <span className="font-black text-[#A2ED86]">
                    ~{beefPatties.toLocaleString('en-CA')}
                  </span>{' '}
                  beef {beefPatties === 1 ? 'patty' : 'patties'}.
                </>
              ) : summary.totalSpentCents > 0 ? (
                'That’s not quite enough for a beef patty yet.'
              ) : (
                <>
                  That’s <span className="font-black text-[#A2ED86]">~0</span> beef
                  patties—you rode for free.
                </>
              )}
            </p>
          </div>
        );
      }

      case 'transfers': {
        const wholePct =
          summary.totalTaps > 0
            ? Math.round((summary.freeTransferCount / summary.totalTaps) * 100)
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
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#F4F4F4]',
                compact ? 'text-[21px]' : 'text-2xl',
              )}
            >
              You knew how to work the 2-hour window. Without paying a cent
              extra…
            </p>

            <div className="wrapped-beat-2 space-y-2">
              <AnimatedNumber
                id="wrapped-free-transfers"
                value={wholePct}
                format="percent"
                duration={slideTimings.beat2AnimDurationSec}
                delay={slideTimings.beat2DelaySec}
                immediate
                mono={false}
                sound
                replayKey={slideRunKey}
                className={cn(
                  'font-display block leading-none font-black tracking-tight text-[#A2ED86]',
                  compact ? 'text-[60px]' : 'text-[72px]',
                )}
              />
              <div className="font-display text-2xl font-extrabold text-[#F4F4F4]">
                of your taps cost $0.00
              </div>
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#F4F4F4]/85',
                compact ? 'text-[18px]' : 'text-xl',
              )}
            >
              {summary.freeTransferCount > 0 ? (
                <>
                  {summary.freeTransferCount.toLocaleString('en-CA')} free{' '}
                  {summary.freeTransferCount === 1 ? 'transfer' : 'transfers'}{' '}
                  kept roughly{' '}
                  <span className="font-black text-[#A2ED86]">
                    ~{formatCad(summary.estimatedTransferSavingsCents)}
                  </span>{' '}
                  in your pocket.
                </>
              ) : (
                <>
                  Every single ride was charged individually on{' '}
                  <span className="font-black text-[#A2ED86]">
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
        const countDuration = +(slideTimings.beat2AnimDurationSec * 0.7).toFixed(2);
        const modeRevealDelay =
          slideTimings.beat2DelaySec + slideTimings.beat2AnimDurationSec * 0.72;
        const modeRevealDuration = Math.min(
          0.45,
          slideTimings.beat2AnimDurationSec * 0.2,
        );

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
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#F4F4F4]',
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
                  'font-display font-extrabold tracking-tight text-[#F4F4F4] tabular-nums',
                  compact ? 'text-2xl' : 'text-3xl',
                )}
              >
                <AnimatedNumber
                  value={topMode.taps}
                  duration={countDuration}
                  delay={slideTimings.beat2DelaySec}
                  immediate
                  mono={false}
                  sound
                  replayKey={slideRunKey}
                />{' '}
                {topMode.taps === 1 ? 'tap' : 'taps'}
              </div>
              <motion.div
                initial={isReduced ? false : { opacity: 0, y: 18, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{
                  duration: isReduced ? 0 : modeRevealDuration,
                  delay: isReduced ? 0 : modeRevealDelay,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className={cn(
                  'font-display mt-2 leading-none font-black tracking-tight text-[#A2ED86]',
                  sizeClass,
                )}
              >
                {topMode.label}
              </motion.div>
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#F4F4F4]/85',
                compact ? 'text-[18px]' : 'text-xl',
              )}
            >
              That’s <span className="font-black text-[#A2ED86]">{topMode.sharePct}%</span>{' '}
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
                'wrapped-beat-1 font-display max-w-[330px] font-bold text-[#F4F4F4]',
                compact ? 'text-[21px]' : 'text-2xl',
                'leading-snug',
              )}
            >
              Digging a bit further, here are the rest of your transit modes,
              ranked.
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
                <p className="text-sm text-[#F4F4F4]/60">
                  No transit mode taps recorded in this period.
                </p>
              )}
            </div>

            <div
              className={cn(
                'wrapped-beat-3 w-full',
                compact ? 'space-y-1.5' : 'space-y-2.5',
              )}
            >
              {rankedModes.map((mode, idx) => {
                const swatchColor =
                  WHITE_TILE_MODE_COLORS[idx] ?? '#224E32';
                return (
                  <div
                    key={mode.id}
                    data-mode={mode.id}
                    className={cn(
                      'flex items-center justify-between gap-3',
                      compact ? 'text-base' : 'text-lg',
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={cn(
                          'shrink-0 rounded-[3px] ring-1 ring-white/15',
                          compact ? 'h-3.5 w-3.5' : 'h-4 w-4',
                        )}
                        style={{ backgroundColor: swatchColor }}
                        aria-hidden="true"
                      />
                      <span className="font-display font-extrabold text-[#F4F4F4]">
                        {mode.label}
                      </span>
                    </div>
                    <span
                      className={cn(
                        'font-wrapped-mono shrink-0 font-semibold text-[#F4F4F4]/80 tabular-nums',
                        compact ? 'text-[15px]' : 'text-base',
                      )}
                    >
                      <strong
                        className={
                          idx === 0 ? 'text-[#A2ED86]' : 'text-[#F4F4F4]'
                        }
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
                  <span className="font-black text-[#A2ED86]">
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
        const hasRoutes = summary.topBusRoutes.length > 0;
        const items = hasRoutes ? summary.topBusRoutes : summary.topBusStops;
        const topItem = items[0];
        if (!topItem) return null;
        const allFallback = hasRoutes && items.every((i) => i.isFallback);
        const isTopFallback = !hasRoutes || Boolean(topItem.isFallback);
        const parsedTop = !isTopFallback
          ? splitRouteBadgeAndName(topItem.label)
          : null;

        return (
          <div id="wrapped-bus-section" className="flex min-h-0 flex-1 flex-col">
            {buildRankedListSlide({
              items,
              showRouteBadges: hasRoutes,
              beat1: allFallback
                ? 'Above ground, you kept things moving. Your top bus rides were…'
                : hasRoutes
                  ? 'Above ground, you kept things moving. Your top bus routes were…'
                  : 'Above ground, you kept things moving. Your top bus stops were…',
              beat3: !isTopFallback && parsedTop ? (
                <>
                  {parsedTop.code ? 'The ' : ''}
                  <span className="font-black text-[#A2ED86]">
                    {parsedTop.prose}
                  </span>{' '}
                  was your go-to bus, with {topItem.count.toLocaleString('en-CA')}{' '}
                  {topItem.count === 1 ? 'tap' : 'taps'}{' '}
                  {periodCopy.trailingClause}.
                </>
              ) : (
                <>
                  <span className="font-black text-[#A2ED86]">
                    {formatFallbackProseLabel(topItem.label)}
                  </span>{' '}
                  {hasRoutes ? 'led your bus rides' : 'was your go-to bus stop'},
                  with {topItem.count.toLocaleString('en-CA')}{' '}
                  {topItem.count === 1 ? 'tap' : 'taps'}{' '}
                  {periodCopy.trailingClause}.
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
        const items = summary.topStreetcarRoutes;
        const topItem = items[0];
        if (!topItem) return null;
        const parsedTop = !topItem.isFallback
          ? splitRouteBadgeAndName(topItem.label)
          : null;

        return (
          <div
            id="wrapped-streetcar-section"
            className="flex min-h-0 flex-1 flex-col"
          >
            {buildRankedListSlide({
              items,
              beat1:
                'And when you rode the rails downtown, these streetcars carried you…',
              beat3: (
                <>
                  <span className="font-black text-[#A2ED86]">
                    {parsedTop
                      ? parsedTop.prose
                      : formatFallbackProseLabel(topItem.label)}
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
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#F4F4F4]',
                compact ? 'text-[21px]' : 'text-2xl',
              )}
            >
              {riderIdentity} Your average tap was{' '}
              <span
                id="wrapped-avg-time"
                className="font-black text-[#A2ED86]"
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
                <span className="font-display text-4xl font-black tracking-tight text-[#A2ED86] tabular-nums sm:text-5xl">
                  {summary.peakHourLabel
                    ? formatCompactHourRange(summary.peakHourLabel)
                    : '—'}
                </span>
                <span className="font-wrapped-mono text-sm font-bold text-[#F4F4F4]/75 tabular-nums">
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
                  'flex items-end gap-[5px] border-b border-white/20 pb-2',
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
                    0.52,
                    Math.max(0.16, +(0.14 + ratio * 0.4).toFixed(2)),
                  );
                  const backgroundColor = isPrimary
                    ? '#A2ED86'
                    : isSecondary
                      ? '#F4F4F4'
                      : `rgba(244, 244, 244, ${bucket.taps === 0 ? 0.08 : opacity})`;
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
                        !isPeakTick && 'text-[#F4F4F4]/55',
                      )}
                      style={
                        isPeakTick
                          ? {
                              color:
                                bucket.hour === primaryPeakHour
                                  ? '#A2ED86'
                                  : '#F4F4F4',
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
                'wrapped-beat-3 font-display leading-snug font-bold text-[#F4F4F4]/85',
                compact ? 'text-[17px]' : 'text-xl',
              )}
            >
              <span className="font-black text-[#A2ED86]">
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
                'wrapped-beat-1 font-display max-w-[330px] leading-snug font-bold text-[#F4F4F4]',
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
                        'font-display leading-none font-black tracking-tight text-[#A2ED86] tabular-nums',
                        compact ? 'text-[52px]' : 'text-[64px]',
                      )}
                    />
                    {earlyParts.meridiem ? (
                      <span className="font-display text-2xl font-extrabold tracking-tight text-[#F4F4F4]">
                        {earlyParts.meridiem}
                      </span>
                    ) : null}
                  </div>
                  <div className="font-wrapped-sans mt-1.5 text-sm font-medium text-[#F4F4F4]/70">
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
                  className="border-t border-white/15"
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
                        'font-display leading-none font-black tracking-tight text-[#A2ED86] tabular-nums',
                        compact ? 'text-[52px]' : 'text-[64px]',
                      )}
                    />
                    {lateParts.meridiem ? (
                      <span className="font-display text-2xl font-extrabold tracking-tight text-[#F4F4F4]">
                        {lateParts.meridiem}
                      </span>
                    ) : null}
                  </div>
                  <div className="font-wrapped-sans mt-1.5 text-sm font-medium text-[#F4F4F4]/70">
                    {summary.latestTap.date} ·{' '}
                    {toShortLocationLabel(summary.latestTap.label)} · ET
                  </div>
                </div>
              ) : null}
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display leading-snug font-bold text-[#F4F4F4]/85',
                compact ? 'text-[18px]' : 'text-xl',
              )}
            >
              Whether it’s before dawn or after last call, your PRESTO card
              never clocked out.
            </p>
          </div>
        );
      }

      case 'persona':
      case 'persona-secondary': {
        const isSecondary = currentSlide.id === 'persona-secondary';
        const activePersona = isSecondary
          ? summary.secondaryPersona
          : summary.persona;
        const [line1, line2] = splitPersonaHeadline(activePersona.title);
        const longestWordLen = Math.max(
          ...[line1, line2]
            .filter((s): s is string => Boolean(s))
            .join(' ')
            .split(/\s+/)
            .map((w) => w.length),
        );
        const headingSizeClass = !line1
          ? compact
            ? 'text-[50px]'
            : 'text-[60px] sm:text-[66px]'
          : compact
            ? longestWordLen >= 10
              ? 'text-[38px]'
              : 'text-[44px]'
            : longestWordLen >= 10
              ? 'text-[42px] sm:text-[46px]'
              : 'text-[52px] sm:text-[56px]';

        return (
          <div
            key={`${currentSlide.id}-${slideRunKey}`}
            className={cn(
              'flex min-h-0 flex-1 flex-col justify-start px-6',
              compact ? 'gap-4 pb-4' : 'gap-7 pb-10',
            )}
            style={contentTopStyle}
          >
            <p
              className={cn(
                'wrapped-beat-1 font-display max-w-[330px] font-bold text-[#F4F4F4]',
                compact ? 'text-[21px]' : 'text-2xl',
                'leading-snug',
              )}
            >
              {isSecondary ? (
                'And based on what you rode to get there, your secondary persona is…'
              ) : (
                <>
                  Based on where you travelled over{' '}
                  {summary.activeDays.toLocaleString('en-CA')}{' '}
                  {summary.activeDays === 1 ? 'day' : 'days'}, your primary
                  persona is…
                </>
              )}
            </p>

            <div className="wrapped-beat-2">
              <h1
                id={
                  isSecondary
                    ? 'wrapped-secondary-persona-title'
                    : 'wrapped-persona-title'
                }
                className={cn(
                  'font-display font-black tracking-tight text-[#A2ED86] uppercase',
                  headingSizeClass,
                  'leading-[0.9]',
                )}
              >
                {line1 ? (
                  <motion.span
                    className="block"
                    initial={isReduced ? false : { opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: isReduced
                        ? 0
                        : slideTimings.beat2AnimDurationSec * 0.32,
                      delay: isReduced ? 0 : slideTimings.beat2DelaySec,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                  >
                    {line1}
                  </motion.span>
                ) : null}
                <motion.span
                  className="block"
                  initial={isReduced ? false : { opacity: 0, y: 24, scale: 0.94 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{
                    duration: isReduced
                      ? 0
                      : slideTimings.beat2AnimDurationSec * 0.35,
                    delay: isReduced
                      ? 0
                      : slideTimings.beat2DelaySec +
                        (line1 ? slideTimings.beat2AnimDurationSec * 0.25 : 0),
                    ease: [0.22, 1, 0.36, 1],
                  }}
                >
                  {line2}
                </motion.span>
              </h1>
            </div>

            <p
              className={cn(
                'wrapped-beat-3 font-display font-bold text-[#F4F4F4]/85',
                compact ? 'text-[17px]' : 'text-xl',
                'leading-snug',
              )}
            >
              {activePersona.summary}
            </p>
          </div>
        );
      }

      case 'finale': {
        const card = buildShareCardData(summary, effectivePeriod);
        const isLargeRow1 =
          card.totalTapsText.length >= 5 || card.faresPaid.dollars.length >= 5;
        const row1Size = compact
          ? isLargeRow1
            ? 'text-[34px]'
            : 'text-[42px]'
          : isLargeRow1
            ? 'text-[38px]'
            : 'text-[48px]';
        const row2Size = compact ? 'text-[36px]' : 'text-[42px]';
        const statLabelClass = cn(
          'font-display mt-2 text-left font-extrabold tracking-[0.04em] text-[#A2ED86] uppercase',
          compact ? 'text-[12px]' : 'text-[13.5px]',
          'leading-tight',
        );
        const highlightLabelClass = cn(
          'font-display font-extrabold tracking-[0.04em] text-[#A2ED86] uppercase',
          compact ? 'text-[12px]' : 'text-[13.5px]',
          'leading-tight',
        );
        const highlightValueClass = (text: string) =>
          cn(
            'font-display mt-0.5 font-black tracking-tight text-[#F4F4F4] uppercase',
            text.length > 22
              ? compact
                ? 'text-[17px]'
                : 'text-[19px]'
              : text.length > 15
                ? compact
                  ? 'text-[19px]'
                  : 'text-[22px]'
                : compact
                  ? 'text-[22px]'
                  : 'text-[26px]',
            'leading-[1.12]',
          );

        return (
          <div
            key={`finale-${slideRunKey}`}
            className={cn(
              'flex min-h-0 flex-1 flex-col justify-between bg-[#111B13] text-[#F4F4F4]',
              compact ? 'pt-1.5' : 'pt-2.5',
            )}
          >
            <div>
              <div
                className={cn(
                  'flex items-center justify-between gap-4 px-6 sm:px-7',
                  compact ? 'pb-3' : 'pb-4',
                )}
              >
                <img
                  src="/logo-dark.png"
                  alt="PRESTO Wrapped"
                  className={cn(
                    'w-auto select-none',
                    compact ? 'h-[48px]' : 'h-[56px]',
                  )}
                />
                <div
                  className={cn(
                    'font-display text-right font-black tracking-tight text-[#F4F4F4] uppercase tabular-nums',
                    card.yearLines[0].length <= 2
                      ? compact
                        ? 'text-[30px]'
                        : 'text-[36px]'
                      : compact
                        ? 'text-[22px]'
                        : 'text-[26px]',
                    'leading-[0.88]',
                  )}
                >
                  <div>{card.yearLines[0]}</div>
                  {card.yearLines[1] ? <div>{card.yearLines[1]}</div> : null}
                </div>
              </div>

              <div className="w-full shrink-0 space-y-[4px]" aria-hidden="true">
                <div className="h-[5px] w-full bg-[#F4F4F4]" />
                <div className="h-[5px] w-full bg-[#A2ED86]" />
              </div>
            </div>

            <div
              className={cn(
                'flex min-h-0 flex-1 flex-col justify-evenly px-6 sm:px-7',
                compact ? 'py-2' : 'py-4',
              )}
            >
              <div
                className={cn(
                  'grid grid-cols-2 grid-rows-2 items-start gap-x-4',
                  compact ? 'gap-y-7' : 'gap-y-9',
                )}
              >
                <div className="flex min-w-0 flex-col items-start justify-start text-left">
                  <div
                    className={cn(
                      'font-display flex items-baseline justify-start font-black tracking-tight whitespace-nowrap text-[#F4F4F4] tabular-nums',
                      row1Size,
                      'leading-none',
                    )}
                  >
                    <AnimatedNumber
                      value={summary.totalTaps}
                      duration={1.3}
                      delay={0.12}
                      immediate
                      mono={false}
                      sound
                      replayKey={slideRunKey}
                    />
                  </div>
                  <div className={statLabelClass}>TOTAL TAPS</div>
                </div>

                <div className="flex min-w-0 flex-col items-start justify-start text-left">
                  <div
                    className={cn(
                      'font-display flex items-baseline justify-start font-black tracking-tight whitespace-nowrap text-[#F4F4F4] tabular-nums',
                      row1Size,
                      'leading-none',
                    )}
                  >
                    <AnimatedNumber
                      value={summary.totalSpentCents}
                      format="currency-cents"
                      duration={1.3}
                      delay={0.18}
                      immediate
                      mono={false}
                      replayKey={slideRunKey}
                      className="leading-none"
                      currencySymbolClassName="relative -top-[0.34em] mr-0.5 text-[0.52em] leading-none font-black"
                      centsClassName="relative -top-[0.34em] ml-0.5 text-[0.52em] leading-none font-black"
                    />
                  </div>
                  <div className={statLabelClass}>FARES PAID</div>
                </div>

                <div className="flex min-w-0 flex-col items-start justify-start text-left">
                  <div
                    className={cn(
                      'font-display flex items-baseline justify-start font-black tracking-tight whitespace-nowrap text-[#F4F4F4] tabular-nums',
                      row2Size,
                      'leading-none',
                    )}
                  >
                    {card.earliestTap ? (
                      <span className="inline-flex items-baseline">
                        <AnimatedClockTime
                          clock={card.earliestTap.clock}
                          delay={0.24}
                          duration={1.2}
                          replayKey={slideRunKey}
                          prefersReducedMotion={isReduced}
                        />
                        {card.earliestTap.meridiem ? (
                          <span className="relative -top-[0.36em] ml-0.5 text-[0.42em] leading-none font-black">
                            {card.earliestTap.meridiem}
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      '—'
                    )}
                  </div>
                  <div className={statLabelClass}>EARLIEST TAP</div>
                </div>

                <div className="flex min-w-0 flex-col items-start justify-start text-left">
                  <div
                    className={cn(
                      'font-display flex items-baseline justify-start font-black tracking-tight whitespace-nowrap text-[#F4F4F4] tabular-nums',
                      row2Size,
                      'leading-none',
                    )}
                  >
                    {card.latestTap ? (
                      <span className="inline-flex items-baseline">
                        <AnimatedClockTime
                          clock={card.latestTap.clock}
                          delay={0.3}
                          duration={1.2}
                          replayKey={slideRunKey}
                          prefersReducedMotion={isReduced}
                        />
                        {card.latestTap.meridiem ? (
                          <span className="relative -top-[0.36em] ml-0.5 text-[0.42em] leading-none font-black">
                            {card.latestTap.meridiem}
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      '—'
                    )}
                  </div>
                  <div className={statLabelClass}>LATEST TAP</div>
                </div>
              </div>

              <motion.div
                initial={isReduced ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: isReduced ? 0 : 0.4,
                  delay: isReduced ? 0 : 0.45,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className={cn('flex flex-col', compact ? 'gap-4' : 'gap-5')}
              >
                {card.topStation ? (
                  <div>
                    <div className={highlightLabelClass}>
                      {card.topStation.label}
                    </div>
                    <div className={highlightValueClass(card.topStation.value)}>
                      {card.topStation.value}
                    </div>
                  </div>
                ) : null}

                {card.topBusRoute ? (
                  <div>
                    <div className={highlightLabelClass}>
                      {card.topBusRoute.label}
                    </div>
                    <div className={highlightValueClass(card.topBusRoute.value)}>
                      {card.topBusRoute.value}
                    </div>
                  </div>
                ) : null}

                <div>
                  <div className={highlightLabelClass}>
                    {card.personas.label}
                  </div>
                  <div
                    className={cn(
                      'font-display mt-0.5 font-black tracking-tight text-[#F4F4F4] uppercase',
                      compact ? 'text-[19px]' : 'text-[22px]',
                      'leading-[1.12]',
                    )}
                  >
                    {card.personas.lines.map((line) => (
                      <div key={line}>{line}</div>
                    ))}
                  </div>
                </div>
              </motion.div>
            </div>

            <div className="shrink-0">
              <div className="w-full space-y-[4px]" aria-hidden="true">
                <div className="h-[5px] w-full bg-[#F4F4F4]" />
                <div className="h-[5px] w-full bg-[#A2ED86]" />
              </div>

              <div
                className={cn(
                  'flex items-center justify-between gap-2 px-6 sm:px-7',
                  compact ? 'pt-2.5 pb-2.5' : 'pt-3 pb-3.5',
                )}
                data-no-slide-nav
              >
                <div className="flex items-center gap-1.5">
                  <button
                    id="wrapped-share-card-btn"
                    type="button"
                    data-cuelume-tap
                    disabled={activeShareStatus === 'working'}
                    onClick={handleShareCard}
                    className="font-display inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-[#A2ED86] px-3 text-xs font-extrabold text-[#111B13] shadow-xs transition-opacity hover:opacity-90 disabled:opacity-65"
                  >
                    {activeShareStatus === 'saved' ? (
                      <Check className="size-3.5" />
                    ) : (
                      <Share className="size-3.5" />
                    )}
                    {activeShareStatus === 'working'
                      ? 'Saving…'
                      : activeShareStatus === 'saved'
                        ? 'Saved!'
                        : 'Share'}
                  </button>
                  <button
                    id="wrapped-replay-slide-btn"
                    type="button"
                    data-cuelume-tap
                    aria-label="Replay slideshow"
                    title="Replay"
                    onClick={onReplay}
                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/8 text-[#F4F4F4]/85 transition-colors hover:bg-white/15 hover:text-white"
                  >
                    <RotateCcw className="size-3.5" />
                  </button>
                  {onExit ? (
                    <button
                      id="wrapped-finale-exit-btn"
                      type="button"
                      data-cuelume-close
                      aria-label="Back"
                      title="Back"
                      onClick={onExit}
                      className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/8 text-[#F4F4F4]/85 transition-colors hover:bg-white/15 hover:text-white"
                    >
                      <ArrowLeft className="size-3.5" />
                    </button>
                  ) : null}
                </div>

                <span className="font-display text-[11px] font-black tracking-[0.04em] text-[#F4F4F4] uppercase sm:text-xs">
                  {card.footerDomain}
                </span>
              </div>
            </div>
          </div>
        );
      }
    }
  }

  return (
    <MobilePhoneFrame
      outerAriaLabel="PRESTO Wrapped slideshow"
      backdropClassName="bg-[#111B13] sm:bg-[#090F0A]"
      frameRef={stageRef}
      frameId="wrapped-slide-stage"
      frameClassName="font-wrapped-sans cursor-pointer select-none bg-[#111B13] text-[#F4F4F4] transition-colors duration-200"
      desktopFrameClassName="shadow-[0_24px_70px_rgba(0,0,0,0.65)] ring-white/12"
      frameProps={{
        onClick: handleStageClick,
        onTouchStart: handleTouchStart,
        onTouchEnd: handleTouchEnd,
      }}
    >
        {/* z-0: Colored TTC Ceramic Tiles (bands on flair + scattered tiles aligned to 6x36 grid) */}
        {!isFinaleSlide ? (
          <>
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
                      backgroundColor: activeSecondary,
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
                      backgroundColor: activeSecondary,
                    }}
                  />
                </>
              ) : null}

              {visibleScatteredTiles.map((tile, idx) => {
                const tileOpacity =
                  !currentSlide?.isFlair &&
                  tile.tone === 'secondary' &&
                  tile.row >= 6 &&
                  tile.row <= 17
                    ? +(tile.opacity * 0.45).toFixed(2)
                    : tile.tone === 'secondary'
                      ? +(tile.opacity * 0.85).toFixed(2)
                      : tile.opacity;
                return (
                  <div
                    key={`${currentSlide?.id ?? 'slide'}-${tile.col}-${tile.row}-${idx}`}
                    className="absolute h-[36px]"
                    style={{
                      left: `calc(${tile.col} * 100% / 6)`,
                      width: 'calc(100% / 6)',
                      top: `${tile.row * 36}px`,
                      backgroundColor:
                        tile.tone === 'secondary' ? activeSecondary : activeAccent,
                      opacity: tileOpacity,
                    }}
                  />
                );
              })}
            </div>

            {/* z-10: TTC Ceramic Tile Mortar Grid Overlay */}
            <div
              className="ttc-mortar pointer-events-none absolute inset-0 z-10"
              aria-hidden="true"
            />
          </>
        ) : null}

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
            activeColor="#A2ED86"
            dark
            isPaused={isPaused}
            runKey={replayKey + slideRunKey}
            milestoneAtMs={flairDoorSchedule?.playCloseAtMs ?? null}
            onMilestone={handleFlairDoorClose}
            onAdvance={() => goNext(true)}
            onSelectSlide={jumpToSlide}
          />
        </header>

        {/* Persistent PRESTO Wrapped logo tucked neatly below the progress bar */}
        {!isFinaleSlide ? (
          <div
            className="pointer-events-none absolute top-[calc(1.75rem+env(safe-area-inset-top,0px))] left-4 z-30 flex h-7 items-center select-none sm:top-7"
          >
            <img
              id="wrapped-slide-logo"
              src="/logo-dark.png"
              alt="PRESTO Wrapped"
              className="h-[22px] w-auto sm:h-6"
            />
          </div>
        ) : null}

        {/* Discreet pause/unpause trigger tucked neatly below the progress bar */}
        {!isFinaleSlide ? (
          <button
            id="wrapped-play-pause-btn"
            type="button"
            data-no-slide-nav
            aria-pressed={isPaused}
            aria-label={isPaused ? 'Resume slideshow' : 'Pause slideshow'}
            onClick={togglePaused}
            className="absolute top-[calc(1.75rem+env(safe-area-inset-top,0px))] right-3 z-30 inline-flex size-7 items-center justify-center rounded-full border border-white/15 bg-[#111B13]/75 text-[#F4F4F4]/85 backdrop-blur-xs transition-colors hover:bg-white/15 hover:text-white sm:top-7"
          >
            {isPaused ? (
              <Play className="size-3.5" />
            ) : (
              <Pause className="size-3.5" />
            )}
          </button>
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
                  '--wrapped-beat-4-offset': `${CONTENT_BEAT4_OFFSET_SEC}s`,
                } as CSSProperties
              }
              className="flex min-h-0 flex-1 flex-col"
            >
              <SlideTextRevealAudio delaysKey={textRevealCueDelaysKey} />
              {renderSlideBody()}
            </motion.div>
          </AnimatePresence>
        </main>
      </MobilePhoneFrame>
  );
}
