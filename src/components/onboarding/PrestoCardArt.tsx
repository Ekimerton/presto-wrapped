import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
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

function PrestoCardFace({
  variant,
  yearLabel,
}: {
  variant: 'filled' | 'ghost';
  yearLabel: string;
}) {
  const gradId = useId();
  const isFilled = variant === 'filled';
  const limeStroke = isFilled ? '#BAD879' : 'rgba(20, 20, 21, 0.10)';
  const whiteStroke = isFilled ? '#FFFFFF' : 'rgba(20, 20, 21, 0.14)';
  const wordmarkFill = isFilled ? '#FFFFFF' : 'rgba(20, 20, 21, 0.16)';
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

function SatinGiftBow() {
  const idPrefix = useId();
  const tailLeftGrad = `${idPrefix}-tail-l`;
  const tailRightGrad = `${idPrefix}-tail-r`;
  const innerCavGrad = `${idPrefix}-inner`;
  const loopLeftGrad = `${idPrefix}-loop-l`;
  const loopRightGrad = `${idPrefix}-loop-r`;
  const knotGrad = `${idPrefix}-knot`;

  return (
    <svg
      viewBox="0 0 88 56"
      className="pointer-events-none absolute -top-[14px] right-[14px] h-[54px] w-[84px] drop-shadow-[0_6px_10px_rgba(0,0,0,0.45)]"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={tailLeftGrad} x1="0%" y1="0%" x2="30%" y2="100%">
          <stop offset="0%" stopColor="#B8211B" />
          <stop offset="55%" stopColor="#941612" />
          <stop offset="100%" stopColor="#6B0E0B" />
        </linearGradient>
        <linearGradient id={tailRightGrad} x1="70%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#C12620" />
          <stop offset="55%" stopColor="#961813" />
          <stop offset="100%" stopColor="#6D0F0C" />
        </linearGradient>
        <linearGradient id={innerCavGrad} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#520907" />
          <stop offset="100%" stopColor="#7C130F" />
        </linearGradient>
        <linearGradient id={loopLeftGrad} x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stopColor="#EC5D53" />
          <stop offset="38%" stopColor="#CB2B24" />
          <stop offset="100%" stopColor="#881410" />
        </linearGradient>
        <linearGradient id={loopRightGrad} x1="85%" y1="0%" x2="15%" y2="100%">
          <stop offset="0%" stopColor="#EE6258" />
          <stop offset="40%" stopColor="#CC2B24" />
          <stop offset="100%" stopColor="#8A1510" />
        </linearGradient>
        <linearGradient id={knotGrad} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#E64F45" />
          <stop offset="48%" stopColor="#BE231D" />
          <stop offset="100%" stopColor="#861410" />
        </linearGradient>
      </defs>

      {/* Descending V-notched ribbon tails */}
      <path
        d="M39 27 L21 51 L30 46.5 L34.5 53.5 L43.5 31 Z"
        fill={`url(#${tailLeftGrad})`}
      />
      <path
        d="M49 27 L67 51 L58 46.5 L53.5 53.5 L44.5 31 Z"
        fill={`url(#${tailRightGrad})`}
      />

      {/* Inner loop shadow cavities for 3D depth */}
      <path
        d="M39 22 C29 10, 12 10, 10.5 21.5 C9.5 31, 25 32.5, 39 26 Z"
        fill={`url(#${innerCavGrad})`}
      />
      <path
        d="M49 22 C59 10, 76 10, 77.5 21.5 C78.5 31, 63 32.5, 49 26 Z"
        fill={`url(#${innerCavGrad})`}
      />

      {/* Outer sculpted crimson silk wings */}
      <path
        d="M39 20.5 C29 3, 7.5 4.5, 6 19.5 C4.5 33, 24.5 36.5, 39 26.5 C27 28, 14 26, 15 20 C15.8 14.5, 28 15, 39 22 Z"
        fill={`url(#${loopLeftGrad})`}
      />
      <path
        d="M49 20.5 C59 3, 80.5 4.5, 82 19.5 C83.5 33, 63.5 36.5, 49 26.5 C61 28, 74 26, 73 20 C72.2 14.5, 60 15, 49 22 Z"
        fill={`url(#${loopRightGrad})`}
      />

      {/* Delicate silk specular sheen highlights */}
      <path
        d="M11 15.5 C15 9.5, 27 9.5, 36.5 18.5"
        stroke="rgba(255, 255, 255, 0.30)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M77 15.5 C73 9.5, 61 9.5, 51.5 18.5"
        stroke="rgba(255, 255, 255, 0.30)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      {/* Pinched center satin knot with side crease shading */}
      <rect
        x="37.5"
        y="15.5"
        width="13"
        height="15"
        rx="4"
        fill={`url(#${knotGrad})`}
      />
      <path
        d="M38.5 18 V28"
        stroke="rgba(0, 0, 0, 0.25)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        d="M49.5 18 V28"
        stroke="rgba(0, 0, 0, 0.25)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        d="M40.5 17.5 H47.5"
        stroke="rgba(255, 255, 255, 0.32)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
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
    <div className="relative h-full w-full overflow-hidden rounded-[16px] border border-[#141415]/14 shadow-[0_16px_32px_rgba(20,20,21,0.20)]">
      <PrestoCardFace variant="filled" yearLabel={yearLabel} />
    </div>
  ) : (
    <>
      {/* Unfilled base shell */}
      <div className="relative h-full w-full">
        <PrestoCardFace variant="ghost" yearLabel={yearLabel} />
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
        <PrestoCardFace variant="filled" yearLabel={yearLabel} />
        {!isSettledReady ? (
          <span className="font-wrapped-mono absolute bottom-3.5 left-4 text-[10px] leading-none font-bold tracking-[0.12em] text-[#BAD879] tabular-nums uppercase">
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
              'linear-gradient(90deg, rgba(186,216,121,0.45) 0%, #BAD879 50%, rgba(186,216,121,0.45) 100%)',
            boxShadow: '0 0 12px rgba(186, 216, 121, 0.65)',
          }}
          aria-hidden="true"
        />
      ) : null}
    </>
  );

  const shellClasses = cn(
    'relative block h-full w-full overflow-hidden rounded-[16px] border border-[#141415]/12 text-left shadow-[0_14px_28px_rgba(20,20,21,0.16)] select-none',
    isLogin && 'border-[#141415]/14 shadow-[0_16px_32px_rgba(20,20,21,0.20)]',
  );

  const transitionEase = [0.22, 1, 0.36, 1] as const;

  return (
    <div className={cn('relative mx-auto w-full select-none', className)}>
      <motion.div
        animate={{ rotate: isLogin ? -1.5 : 0 }}
        transition={{
          duration: prefersReducedMotion ? 0 : 0.45,
          ease: transitionEase,
        }}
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
              'cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-[0_18px_34px_rgba(20,20,21,0.16)] active:translate-y-0 focus-visible:outline-2 focus-visible:outline-[#1D5244]',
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
              {/* Lower deep transit green satin ribbon */}
              <motion.div
                initial={false}
                animate={{ x: 0, y: 0, opacity: 1 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { x: -24, y: 8, opacity: 0 }
                }
                transition={{
                  duration: prefersReducedMotion ? 0 : 0.32,
                  ease: transitionEase,
                }}
                className="absolute top-[55%] -right-[3px] -left-[3px] z-10 flex h-[30px] -rotate-[1.5deg] items-center rounded-[3px] px-5"
                style={{
                  background:
                    'linear-gradient(180deg, #276B59 0%, #1B5445 28%, #154538 72%, #0F352B 100%)',
                  boxShadow:
                    'inset 6px 0 6px -4px rgba(0,0,0,0.48), inset -6px 0 6px -4px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -1px 0 rgba(0,0,0,0.32), 0 5px 12px rgba(0,0,0,0.34)',
                }}
              >
                <span className="pointer-events-none absolute inset-x-1 top-[3px] h-px bg-white/18" />
                <span className="pointer-events-none absolute inset-x-1 bottom-[3px] h-px bg-white/18" />
                <span className="font-wrapped-mono relative z-10 text-[10.5px] leading-none font-bold tracking-[0.17em] text-white/95 uppercase drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]">
                  {yearLabel} WRAPPED
                </span>
              </motion.div>

              {/* Upper crimson satin ribbon + sculpted 3D satin bow */}
              <motion.div
                initial={false}
                animate={{ x: 0, y: 0, opacity: 1 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { x: 24, y: -10, opacity: 0 }
                }
                transition={{
                  duration: prefersReducedMotion ? 0 : 0.32,
                  ease: transitionEase,
                }}
                className="absolute top-[37%] -right-[3px] -left-[3px] z-20 flex h-[32px] rotate-[7.5deg] items-center rounded-[3px] px-5"
                style={{
                  background:
                    'linear-gradient(180deg, #D93B33 0%, #BD2720 26%, #A31D17 72%, #7D130E 100%)',
                  boxShadow:
                    'inset 7px 0 7px -4px rgba(0,0,0,0.50), inset -7px 0 7px -4px rgba(0,0,0,0.50), inset 0 1px 0 rgba(255,255,255,0.26), inset 0 -1px 0 rgba(0,0,0,0.36), 0 8px 18px rgba(0,0,0,0.44)',
                }}
              >
                <span className="pointer-events-none absolute inset-x-1 top-[3px] h-px bg-white/22" />
                <span className="pointer-events-none absolute inset-x-1 bottom-[3px] h-px bg-white/22" />
                <span className="font-wrapped-mono relative z-10 text-[10.5px] leading-none font-bold tracking-[0.17em] text-white uppercase drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]">
                  UNWRAP YOUR YEAR
                </span>
                <SatinGiftBow />
              </motion.div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
