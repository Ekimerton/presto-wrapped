import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/lib/utils.ts';
import type { SyncCardFillTarget } from './onboardingState.ts';

function PrestoCardFace({
  variant,
  yearLabel,
}: {
  variant: 'filled' | 'ghost';
  yearLabel: string;
}) {
  const gradId = useId();
  const isFilled = variant === 'filled';
  const limeStroke = isFilled ? '#A2ED86' : 'rgba(162, 237, 134, 0.18)';
  const whiteStroke = isFilled ? '#FFFFFF' : 'rgba(244, 244, 244, 0.16)';
  const wordmarkFill = isFilled ? '#FFFFFF' : 'rgba(244, 244, 244, 0.20)';
  const prestoFill = isFilled ? '#FFFFFF' : 'rgba(244, 244, 244, 0.16)';

  return (
    <svg
      viewBox="0 0 564 354"
      className="block h-full w-full"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {isFilled ? (
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#2D2B2D" />
            <stop offset="100%" stopColor="#252325" />
          </linearGradient>
        </defs>
      ) : null}

      <rect
        x="0"
        y="0"
        width="564"
        height="354"
        fill={isFilled ? `url(#${gradId})` : '#18241B'}
      />

      {/* Lime Metrolinx stripe drawn first so white stripe passes cleanly over it */}
      <path
        d="M42 55.5 H62 L79 41 L114 71.5 H526"
        stroke={limeStroke}
        strokeWidth="9.5"
        strokeLinecap="butt"
        strokeLinejoin="round"
      />
      <path
        d="M42 71.5 H78 L112 41 L132 56 H456"
        stroke={whiteStroke}
        strokeWidth="9.5"
        strokeLinecap="butt"
        strokeLinejoin="round"
      />

      <text
        x="526"
        y="61"
        textAnchor="end"
        fill={wordmarkFill}
        fontSize="20"
        fontWeight="800"
        letterSpacing="1.2"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        {yearLabel}
      </text>

      <text
        x="528"
        y="318"
        textAnchor="end"
        fill={prestoFill}
        fontSize="66"
        fontWeight="800"
        letterSpacing="2.2"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        PRESTO
      </text>
    </svg>
  );
}

interface MarqueeRibbonProps {
  items: readonly string[];
  direction: 'left' | 'right';
  ribbonId: 'upper' | 'lower';
  className: string;
  textClassName?: string;
  dotClassName?: string;
  exitAnimation: { x?: number; y?: number; opacity: number };
  transitionDuration: number;
  transitionEase: readonly [number, number, number, number];
}

function MarqueeRibbon({
  items,
  direction,
  ribbonId,
  className,
  textClassName = 'text-[#F4F4F4]',
  dotClassName = 'bg-[#A2ED86]',
  exitAnimation,
  transitionDuration,
  transitionEase,
}: MarqueeRibbonProps) {
  const repeatedPhrases = [0, 1, 2].flatMap((repeatIndex) =>
    items.map((text, itemIndex) => ({
      key: `${repeatIndex}-${itemIndex}`,
      text,
    })),
  );

  return (
    <motion.div
      data-marquee-ribbon={ribbonId}
      initial={false}
      animate={{ x: 0, y: 0, opacity: 1 }}
      exit={exitAnimation}
      transition={{ duration: transitionDuration, ease: transitionEase }}
      className={cn(
        'pointer-events-none absolute -right-2 -left-2 flex items-center overflow-hidden rounded-[2px] border-y border-white/15',
        className,
      )}
    >
      <div
        className={cn(
          'flex w-max items-center',
          direction === 'left'
            ? 'presto-marquee-track-left'
            : 'presto-marquee-track-right',
        )}
      >
        {[0, 1].map((halfIndex) => (
          <div key={halfIndex} className="flex shrink-0 items-center">
            {repeatedPhrases.map((phrase) => (
              <div key={phrase.key} className="flex shrink-0 items-center">
                <span
                  className={cn(
                    'font-wrapped-mono text-[10px] leading-none font-bold tracking-[0.16em] whitespace-nowrap uppercase',
                    textClassName,
                  )}
                >
                  {phrase.text}
                </span>
                <span
                  className={cn(
                    'mx-2.5 h-1 w-1 shrink-0 rounded-full',
                    dotClassName,
                  )}
                  aria-hidden="true"
                />
              </div>
            ))}
          </div>
        ))}
      </div>
    </motion.div>
  );
}

export interface OnboardingPrestoCardProps {
  mode: 'login' | 'syncing' | 'ready';
  yearLabel: string;
  fillTarget?: SyncCardFillTarget;
  onUnwrapClick?: () => void;
  className?: string;
}

const DEFAULT_SYNC_FILL_TARGET: SyncCardFillTarget = {
  minProgress: 0.12,
  ceilingProgress: 0.28,
};

const READY_FILL_TARGET: SyncCardFillTarget = {
  minProgress: 1,
  ceilingProgress: 1,
};

const READY_SETTLE_DURATION_MS = 420;

export function OnboardingPrestoCard({
  mode,
  yearLabel,
  fillTarget,
  onUnwrapClick,
  className,
}: OnboardingPrestoCardProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const isLogin = mode === 'login';
  const isReady = mode === 'ready';

  const activeTarget = isReady
    ? READY_FILL_TARGET
    : (fillTarget ?? DEFAULT_SYNC_FILL_TARGET);

  const [displayProgress, setDisplayProgress] = useState<number>(() =>
    mode === 'syncing'
      ? prefersReducedMotion
        ? activeTarget.minProgress
        : 0
      : 1,
  );

  const progressRef = useRef<number>(
    mode === 'syncing'
      ? prefersReducedMotion
        ? activeTarget.minProgress
        : 0
      : 1,
  );
  const targetRef = useRef<SyncCardFillTarget>(activeTarget);
  const prevModeRef = useRef<'login' | 'syncing' | 'ready'>(mode);

  useEffect(() => {
    targetRef.current = activeTarget;
  }, [activeTarget]);

  useEffect(() => {
    const prevMode = prevModeRef.current;
    if (mode === 'syncing' && prevMode !== 'syncing') {
      progressRef.current = prefersReducedMotion
        ? targetRef.current.minProgress
        : 0;
    }
    prevModeRef.current = mode;

    if (typeof window === 'undefined') return;

    let rafId = 0;

    if (mode === 'login') {
      progressRef.current = 1;
      rafId = window.requestAnimationFrame(() => {
        setDisplayProgress(1);
      });
      return () => {
        window.cancelAnimationFrame(rafId);
      };
    }

    if (prefersReducedMotion) {
      const reducedValue = mode === 'ready' ? 1 : targetRef.current.minProgress;
      progressRef.current = reducedValue;
      rafId = window.requestAnimationFrame(() => {
        setDisplayProgress(reducedValue);
      });
      return () => {
        window.cancelAnimationFrame(rafId);
      };
    }

    if (mode === 'ready') {
      const startProgress = progressRef.current;
      if (startProgress >= 0.999) {
        progressRef.current = 1;
        rafId = window.requestAnimationFrame(() => {
          setDisplayProgress(1);
        });
        return () => {
          window.cancelAnimationFrame(rafId);
        };
      }

      let startedAt: number | null = null;
      const tickFinish = (now: number) => {
        if (startedAt === null) {
          startedAt = now;
        }
        const t = Math.min(1, (now - startedAt) / READY_SETTLE_DURATION_MS);
        const eased = 1 - (1 - t) ** 3;
        const next = Math.min(1, startProgress + (1 - startProgress) * eased);
        progressRef.current = next;
        setDisplayProgress(next);
        if (t < 1) {
          rafId = window.requestAnimationFrame(tickFinish);
        } else {
          progressRef.current = 1;
          setDisplayProgress(1);
        }
      };

      rafId = window.requestAnimationFrame(tickFinish);
      return () => {
        window.cancelAnimationFrame(rafId);
      };
    }

    let lastTime: number | null = null;
    const tickSync = (now: number) => {
      const dt =
        lastTime === null
          ? 0.016
          : Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const { minProgress, ceilingProgress } = targetRef.current;
      const current = progressRef.current;
      let next = current;

      if (current < minProgress) {
        const approach = (minProgress - current) * (1 - Math.exp(-dt * 1.6));
        next = Math.min(minProgress, current + Math.max(0.08 * dt, approach));
      } else if (current < ceilingProgress) {
        next = Math.min(
          ceilingProgress,
          current + (ceilingProgress - current) * (1 - Math.exp(-dt * 0.28)),
        );
      }

      next = Math.max(current, Math.min(0.98, next));
      progressRef.current = next;
      setDisplayProgress(next);

      rafId = window.requestAnimationFrame(tickSync);
    };

    rafId = window.requestAnimationFrame(tickSync);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [mode, prefersReducedMotion]);

  useEffect(() => {
    if (!prefersReducedMotion || mode !== 'syncing' || typeof window === 'undefined') {
      return;
    }
    const next = Math.max(progressRef.current, activeTarget.minProgress);
    progressRef.current = next;
    const rafId = window.requestAnimationFrame(() => {
      setDisplayProgress(next);
    });
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [activeTarget.minProgress, mode, prefersReducedMotion]);

  const fillPct = Math.min(100, Math.max(0, Math.round(displayProgress * 100)));
  const isSettledReady = isReady && displayProgress >= 0.995;
  const showFrontier =
    mode === 'syncing' || (isReady && displayProgress > 0.005 && displayProgress < 0.995);
  const bottomClipPct = ((1 - displayProgress) * 100).toFixed(2);
  const frontierTopPct = (displayProgress * 100).toFixed(2);

  const cardSurface = isLogin ? (
    <PrestoCardFace variant="filled" yearLabel={yearLabel} />
  ) : (
    <>
      {/* Unfilled base shell */}
      <div className="relative h-full w-full">
        <PrestoCardFace variant="ghost" yearLabel={yearLabel} />
        {!isSettledReady ? (
          <span className="font-wrapped-mono absolute bottom-3.5 left-4 text-[10px] leading-none font-bold tracking-[0.12em] text-[#A2ED86]/75 tabular-nums uppercase">
            SYNCING {fillPct}%
          </span>
        ) : null}
      </div>

      {/* Filled authentic matte-black PRESTO card overlay clipped from top to bottom */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{ clipPath: `inset(0 0 ${bottomClipPct}% 0)` }}
        aria-hidden="true"
      >
        <PrestoCardFace variant="filled" yearLabel={yearLabel} />
        {!isSettledReady ? (
          <span className="font-wrapped-mono absolute bottom-3.5 left-4 text-[10px] leading-none font-bold tracking-[0.12em] text-[#A2ED86] tabular-nums uppercase">
            SYNCING {fillPct}%
          </span>
        ) : null}
      </div>

      {/* Leading-edge progress frontier */}
      {showFrontier && displayProgress > 0.005 ? (
        <div
          className="pointer-events-none absolute inset-x-0 z-10 h-[2px]"
          style={{
            top: `calc(${frontierTopPct}% - 1px)`,
            background:
              'linear-gradient(90deg, rgba(162,237,134,0.45) 0%, #A2ED86 50%, rgba(162,237,134,0.45) 100%)',
            boxShadow: '0 0 12px rgba(162, 237, 134, 0.65)',
          }}
          aria-hidden="true"
        />
      ) : null}
    </>
  );

  const shellClasses = cn(
    'relative block h-full w-full overflow-hidden rounded-[16px] border border-white/14 text-left shadow-[0_16px_32px_rgba(0,0,0,0.45)] select-none',
    isLogin && 'border-white/16 shadow-[0_18px_36px_rgba(0,0,0,0.52)]',
  );

  const transitionEase = [0.22, 1, 0.36, 1] as const;

  return (
    <div className={cn('relative mx-auto w-full select-none', className)}>
      <div
        data-onboarding-card-body
        className="relative aspect-[564/354] w-full"
      >
        {isReady && onUnwrapClick ? (
          <button
            id="ready-card-unwrap-btn"
            type="button"
            data-cuelume-tap
            data-fill-progress={fillPct}
            onClick={onUnwrapClick}
            aria-label={`Tap to unwrap your ${yearLabel} PRESTO Wrapped`}
            className={cn(
              shellClasses,
              'cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-[0_18px_34px_rgba(0,0,0,0.55)] active:translate-y-0 focus-visible:outline-2 focus-visible:outline-[#A2ED86]',
            )}
          >
            {cardSurface}
          </button>
        ) : mode === 'syncing' ? (
          <div
            role="progressbar"
            aria-label="Syncing your PRESTO trips"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={fillPct}
            data-fill-progress={fillPct}
            className={shellClasses}
          >
            {cardSurface}
          </div>
        ) : (
          <div className={shellClasses} aria-hidden="true">
            {cardSurface}
          </div>
        )}

        <AnimatePresence initial={false}>
          {isLogin ? (
            <motion.div
              key="gift-ribbons"
              initial={false}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.3 }}
              className="pointer-events-none absolute inset-0"
              aria-hidden="true"
            >
              {/* Lower deep forest green marquee ribbon */}
              <MarqueeRibbon
                ribbonId="lower"
                items={[`${yearLabel} WRAPPED`, 'TAP IN TO UNWRAP']}
                direction="right"
                className="top-[50%] z-10 h-[28px] -rotate-[4.5deg] border-[#A2ED86]/25 bg-[#1B3A23] shadow-[0_6px_14px_rgba(0,0,0,0.45)]"
                textClassName="text-[#F4F4F4]"
                dotClassName="bg-[#A2ED86]"
                exitAnimation={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { x: -24, y: 8, opacity: 0 }
                }
                transitionDuration={prefersReducedMotion ? 0 : 0.32}
                transitionEase={transitionEase}
              />

              {/* Upper electric PRESTO lime marquee ribbon */}
              <MarqueeRibbon
                ribbonId="upper"
                items={['UNWRAP YOUR YEAR', 'PRESTO WRAPPED']}
                direction="left"
                className="top-[41%] z-20 h-[30px] rotate-[7deg] border-[#111B13]/15 bg-[#A2ED86] shadow-[0_8px_18px_rgba(0,0,0,0.45)]"
                textClassName="text-[#111B13]"
                dotClassName="bg-[#111B13]"
                exitAnimation={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { x: 24, y: -10, opacity: 0 }
                }
                transitionDuration={prefersReducedMotion ? 0 : 0.32}
                transitionEase={transitionEase}
              />
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}
