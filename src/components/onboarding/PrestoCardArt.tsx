import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/lib/utils.ts';
import type { SyncCardFillTarget } from './onboardingState.ts';

interface PrestoTrackMarkProps {
  primaryColor?: string;
  secondaryColor?: string;
  className?: string;
}

export function PrestoTrackMark({
  primaryColor = '#141415',
  secondaryColor = '#1D5244',
  className,
}: PrestoTrackMarkProps) {
  return (
    <svg
      viewBox="0 0 120 26"
      className={cn('shrink-0', className)}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M2 10 H24 L36 3 L48 21 H118"
        stroke={primaryColor}
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M2 21 H28 L42 3 L54 12 H108"
        stroke={secondaryColor}
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PrestoCardFace({ variant }: { variant: 'filled' | 'ghost' }) {
  const gradId = useId();
  const isFilled = variant === 'filled';
  const limeStroke = isFilled ? '#BAD879' : 'rgba(20, 20, 21, 0.10)';
  const whiteStroke = isFilled ? '#FFFFFF' : 'rgba(20, 20, 21, 0.14)';
  const wordmarkFill = isFilled ? '#FFFFFF' : 'rgba(20, 20, 21, 0.16)';
  const dotsFill = isFilled ? '#828282' : 'rgba(20, 20, 21, 0.12)';
  const prestoFill = isFilled ? '#FFFFFF' : 'rgba(20, 20, 21, 0.14)';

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
        fill={isFilled ? `url(#${gradId})` : '#F3F2EC'}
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
        d="M42 71.5 H78 L112 41 L132 56 H391"
        stroke={whiteStroke}
        strokeWidth="9.5"
        strokeLinecap="butt"
        strokeLinejoin="round"
      />

      <text
        x="526"
        y="60.5"
        textAnchor="end"
        fill={wordmarkFill}
        fontSize="19"
        fontWeight="800"
        letterSpacing="1.1"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        METROLINX
      </text>

      {/* Braille "P" tactile dots */}
      <circle cx="496" cy="90" r="4.2" fill={dotsFill} />
      <circle cx="510" cy="90" r="4.2" fill={dotsFill} />
      <circle cx="496" cy="105" r="4.2" fill={dotsFill} />
      <circle cx="496" cy="120" r="4.2" fill={dotsFill} />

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

interface WrappedPrestoCardProps {
  yearLabel: string;
  className?: string;
}

export function WrappedPrestoCard({
  yearLabel,
  className,
}: WrappedPrestoCardProps) {
  return (
    <div
      className={cn(
        'relative mx-auto w-full max-w-[262px] py-2 select-none',
        className,
      )}
      aria-hidden="true"
    >
      <div className="relative aspect-[564/354] w-full -rotate-[2deg]">
        <div className="relative h-full w-full overflow-hidden rounded-[16px] border border-[#141415]/15 shadow-[0_16px_32px_rgba(20,20,21,0.22)]">
          <PrestoCardFace variant="filled" />
        </div>

        {/* Lower dark green ribbon */}
        <div
          className="absolute top-[53%] -right-3 -left-3 z-10 flex h-[28px] -rotate-[1deg] items-center px-5 shadow-[0_4px_10px_rgba(20,20,21,0.28)]"
          style={{
            background: 'linear-gradient(90deg, #1F5647 0%, #17463A 100%)',
          }}
        >
          <span className="font-wrapped-mono text-[10.5px] leading-none font-bold tracking-[0.14em] text-white uppercase">
            {yearLabel} WRAPPED
          </span>
        </div>

        {/* Upper festive crimson red ribbon */}
        <div
          className="absolute top-[35%] -right-3 -left-3 z-20 flex h-[30px] rotate-[8.5deg] items-center justify-between px-5 shadow-[0_6px_14px_rgba(20,20,21,0.34)]"
          style={{
            background: 'linear-gradient(90deg, #BA2E25 0%, #9E221A 100%)',
          }}
        >
          <span className="font-wrapped-mono text-[10.5px] leading-none font-bold tracking-[0.14em] text-white uppercase">
            UNWRAP YOUR YEAR
          </span>

          <svg
            viewBox="0 0 46 22"
            className="h-[18px] w-[38px] shrink-0"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M19 11 C13 4, 2 4.5, 2.5 11 C2 17.5, 13 18, 19 11 Z"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
            <path
              d="M27 11 C33 4, 44 4.5, 43.5 11 C44 17.5, 33 18, 27 11 Z"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
            <rect
              x="18.5"
              y="6.5"
              width="9"
              height="9"
              rx="2.5"
              fill="#B8D270"
              stroke="#141415"
              strokeWidth="1.8"
            />
          </svg>
        </div>
      </div>
    </div>
  );
}

interface UnwrappedPrestoCardProps {
  yearLabel: string;
  isReady: boolean;
  fillTarget?: SyncCardFillTarget;
  onClick?: () => void;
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

export function UnwrappedPrestoCard({
  yearLabel,
  isReady,
  fillTarget,
  onClick,
  className,
}: UnwrappedPrestoCardProps) {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const activeTarget = isReady
    ? READY_FILL_TARGET
    : (fillTarget ?? DEFAULT_SYNC_FILL_TARGET);

  const [displayProgress, setDisplayProgress] = useState<number>(() =>
    isReady ? 1 : prefersReducedMotion ? activeTarget.minProgress : 0,
  );

  const progressRef = useRef<number>(
    isReady ? 1 : prefersReducedMotion ? activeTarget.minProgress : 0,
  );
  const targetRef = useRef<SyncCardFillTarget>(activeTarget);
  const wasReadyRef = useRef<boolean>(isReady);

  useEffect(() => {
    targetRef.current = activeTarget;
  }, [activeTarget]);

  useEffect(() => {
    if (wasReadyRef.current && !isReady) {
      progressRef.current = prefersReducedMotion
        ? targetRef.current.minProgress
        : 0;
    }
    wasReadyRef.current = isReady;

    if (typeof window === 'undefined') return;

    let rafId = 0;

    if (prefersReducedMotion) {
      const reducedValue = isReady ? 1 : targetRef.current.minProgress;
      progressRef.current = reducedValue;
      rafId = window.requestAnimationFrame(() => {
        setDisplayProgress(reducedValue);
      });
      return () => {
        window.cancelAnimationFrame(rafId);
      };
    }

    if (isReady) {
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
        lastTime === null ? 0.016 : Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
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
  }, [isReady, prefersReducedMotion]);

  useEffect(() => {
    if (!prefersReducedMotion || isReady || typeof window === 'undefined') {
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
  }, [activeTarget.minProgress, isReady, prefersReducedMotion]);

  const fillPct = Math.min(100, Math.max(0, Math.round(displayProgress * 100)));
  const isSettledReady = isReady && displayProgress >= 0.995;
  const showFrontier = displayProgress > 0.005 && displayProgress < 0.995;
  const bottomClipPct = ((1 - displayProgress) * 100).toFixed(2);
  const frontierTopPct = (displayProgress * 100).toFixed(2);

  const cardContent = (
    <>
      {/* Unfilled base shell */}
      <div className="relative h-full w-full">
        <PrestoCardFace variant="ghost" />
        {!isSettledReady ? (
          <span className="font-wrapped-mono absolute bottom-3.5 left-4 text-[10px] leading-none font-bold tracking-[0.12em] text-[#1D5244]/75 tabular-nums uppercase">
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
        <PrestoCardFace variant="filled" />
        {!isSettledReady ? (
          <span className="font-wrapped-mono absolute bottom-3.5 left-4 text-[10px] leading-none font-bold tracking-[0.12em] text-[#BAD879] tabular-nums uppercase">
            SYNCING {fillPct}%
          </span>
        ) : null}
      </div>

      {/* Leading-edge progress frontier */}
      {showFrontier ? (
        <div
          className="pointer-events-none absolute inset-x-0 z-10 h-[2px]"
          style={{
            top: `calc(${frontierTopPct}% - 1px)`,
            background:
              'linear-gradient(90deg, rgba(186,216,121,0.45) 0%, #BAD879 50%, rgba(186,216,121,0.45) 100%)',
            boxShadow: '0 0 12px rgba(186, 216, 121, 0.65)',
          }}
          aria-hidden="true"
        />
      ) : null}
    </>
  );

  const sharedClasses = cn(
    'relative mx-auto block aspect-[564/354] w-full max-w-[266px] overflow-hidden rounded-[16px] border border-[#141415]/12 text-left shadow-[0_14px_28px_rgba(20,20,21,0.16)] select-none',
    className,
  );

  if (isReady && onClick) {
    return (
      <button
        id="ready-card-unwrap-btn"
        type="button"
        data-cuelume-tap
        data-fill-progress={fillPct}
        onClick={onClick}
        aria-label={`Tap to unwrap your ${yearLabel} PRESTO Wrapped`}
        className={cn(
          sharedClasses,
          'cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-[0_18px_34px_rgba(20,20,21,0.16)] active:translate-y-0 focus-visible:outline-2 focus-visible:outline-[#1D5244]',
        )}
      >
        {cardContent}
      </button>
    );
  }

  return (
    <div
      role="progressbar"
      aria-label={isReady ? 'Ready' : 'Syncing your PRESTO trips'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={fillPct}
      data-fill-progress={fillPct}
      className={sharedClasses}
    >
      {cardContent}
    </div>
  );
}
