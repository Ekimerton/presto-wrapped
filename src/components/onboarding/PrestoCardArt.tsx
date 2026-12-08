import { useEffect, useRef, useState } from 'react';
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
      className={cn('relative mx-auto w-full max-w-[262px] py-2 select-none', className)}
      aria-hidden="true"
    >
      <div className="relative aspect-[1.586/1] w-full -rotate-[2deg]">
        <div
          className="relative h-full w-full overflow-hidden rounded-[18px] border border-[#141415]/10 shadow-[0_14px_28px_rgba(20,20,21,0.14)]"
          style={{
            background: 'linear-gradient(150deg, #C3DB7E 0%, #B0C969 100%)',
          }}
        >
          <div className="flex items-baseline justify-between px-4 pt-3.5">
            <span className="font-display text-[17px] leading-none font-black tracking-tight text-[#141415]">
              PRESTO
            </span>
            <span className="font-display text-[13px] leading-none font-extrabold text-[#141415]">
              {yearLabel}
            </span>
          </div>

          <div className="absolute inset-x-4 bottom-3.5 flex items-end justify-between">
            <PrestoTrackMark
              primaryColor="#141415"
              secondaryColor="#1D5244"
              className="h-3.5 w-10"
            />
            <span className="font-wrapped-mono text-[10px] leading-none font-bold tracking-[0.11em] text-[#141415]/85 uppercase">
              GIFT EDITION
            </span>
          </div>
        </div>

        {/* Lower dark green ribbon */}
        <div
          className="absolute top-[55%] -right-3 -left-3 z-10 flex h-[28px] -rotate-[1deg] items-center px-5 shadow-[0_4px_10px_rgba(20,20,21,0.22)]"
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
          className="absolute top-[34%] -right-3 -left-3 z-20 flex h-[30px] rotate-[9.5deg] items-center justify-between px-5 shadow-[0_6px_14px_rgba(20,20,21,0.28)]"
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
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-[63] items-start justify-between bg-[#FAF9F5] px-4 pt-3.5">
          <span className="font-display text-[17px] leading-none font-black tracking-tight text-[#141415]/20">
            PRESTO
          </span>
          <span className="font-display text-[13px] leading-none font-extrabold text-[#141415]/20">
            {yearLabel}
          </span>
        </div>

        <div className="flex flex-[37] items-center justify-between border-t border-[#141415]/6 bg-[#F3F2EC] px-4">
          <PrestoTrackMark
            primaryColor="#D6D4CC"
            secondaryColor="#E0DED6"
            className="h-3.5 w-11"
          />
          {isSettledReady ? (
            <span className="font-wrapped-mono text-[10.5px] leading-none font-bold tracking-[0.12em] text-[#141415]/25 uppercase">
              TAP TO UNWRAP
            </span>
          ) : (
            <span className="font-wrapped-mono text-[10px] leading-none font-bold tracking-[0.12em] text-[#1D5244]/70 tabular-nums uppercase">
              SYNCING {fillPct}%
            </span>
          )}
        </div>
      </div>

      {/* Filled full-color PRESTO card overlay clipped from top to bottom */}
      <div
        className="pointer-events-none absolute inset-0 flex flex-col"
        style={{ clipPath: `inset(0 0 ${bottomClipPct}% 0)` }}
        aria-hidden="true"
      >
        <div
          className="flex flex-[63] items-start justify-between px-4 pt-3.5"
          style={{
            background: 'linear-gradient(155deg, #C2DA7D 0%, #AEC867 100%)',
          }}
        >
          <span className="font-display text-[17px] leading-none font-black tracking-tight text-[#141415]">
            PRESTO
          </span>
          <span className="font-display text-[13px] leading-none font-extrabold text-[#141415]">
            {yearLabel}
          </span>
        </div>

        <div className="flex flex-[37] items-center justify-between border-t border-[#141415]/8 bg-[#EAE8E0] px-4">
          <PrestoTrackMark
            primaryColor="#9A9892"
            secondaryColor="#B4B2AC"
            className="h-3.5 w-11"
          />
          {isSettledReady ? (
            <span className="font-wrapped-mono text-[10.5px] leading-none font-bold tracking-[0.12em] text-[#141415]/80 uppercase">
              TAP TO UNWRAP
            </span>
          ) : (
            <span className="font-wrapped-mono text-[10px] leading-none font-bold tracking-[0.12em] text-[#1D5244] tabular-nums uppercase">
              SYNCING {fillPct}%
            </span>
          )}
        </div>
      </div>

      {/* Leading-edge progress frontier */}
      {showFrontier ? (
        <div
          className="pointer-events-none absolute inset-x-0 z-10 h-[2px]"
          style={{
            top: `calc(${frontierTopPct}% - 1px)`,
            background:
              'linear-gradient(90deg, rgba(29,82,68,0.28) 0%, rgba(29,82,68,0.68) 50%, rgba(29,82,68,0.28) 100%)',
            boxShadow: '0 -4px 12px rgba(174, 200, 103, 0.45)',
          }}
          aria-hidden="true"
        />
      ) : null}
    </>
  );

  const sharedClasses = cn(
    'relative mx-auto flex aspect-[1.586/1] w-full max-w-[266px] flex-col overflow-hidden rounded-[18px] border border-[#141415]/10 text-left shadow-[0_14px_28px_rgba(20,20,21,0.12)] select-none',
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
