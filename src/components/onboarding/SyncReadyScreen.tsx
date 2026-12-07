import { useMemo } from 'react';
import type { SyncProgressEvent } from '@/types.ts';
import type { WrappedSummary } from '@/wrappedStats.ts';
import {
  buildReadyWhimsyCopy,
  buildSyncingWhimsyCopy,
  getOnboardingChecklistSteps,
  type OnboardingPhase,
} from './onboardingState.ts';

interface SyncReadyScreenProps {
  phase: OnboardingPhase;
  mode: 'real' | 'demo';
  yearLabel: string;
  progress: SyncProgressEvent | null;
  demoStep: number;
  summary: WrappedSummary | null;
  onGetStarted: () => void;
  onSeeAllTime: () => void;
  onSwitchAccount?: () => void;
}

const DOT_DELAYS = [
  '0s',
  '0.12s',
  '0.24s',
  '0.36s',
  '0.48s',
  '0.60s',
  '0.72s',
] as const;

export function SyncReadyScreen({
  phase,
  mode,
  yearLabel,
  progress,
  demoStep,
  summary,
  onGetStarted,
  onSeeAllTime,
  onSwitchAccount,
}: SyncReadyScreenProps) {
  const isReady = phase === 'ready';

  const whimsyCopy = useMemo(() => {
    if (isReady && summary) {
      return buildReadyWhimsyCopy(summary);
    }
    return buildSyncingWhimsyCopy(progress, mode, yearLabel);
  }, [isReady, mode, progress, summary, yearLabel]);

  const steps = useMemo(
    () =>
      getOnboardingChecklistSteps({
        phase,
        mode,
        progress,
        demoStep,
        summary,
        yearLabel,
      }),
    [phase, mode, progress, demoStep, summary, yearLabel],
  );

  return (
    <div className="min-h-dvh w-full bg-[#141415] sm:flex sm:items-center sm:justify-center sm:bg-[#0D0D0E] sm:px-4 sm:py-6">
      <div className="font-wrapped-sans presto-dot-matrix relative flex min-h-dvh w-full flex-col overflow-x-hidden bg-[#141415] text-white sm:h-[844px] sm:min-h-[844px] sm:w-[390px] sm:overflow-y-auto sm:rounded-[28px] sm:shadow-[0_24px_70px_rgba(0,0,0,0.48)] sm:ring-1 sm:ring-white/10">
        {isReady && onSwitchAccount ? (
          <button
            id="ready-switch-account-btn"
            type="button"
            onClick={onSwitchAccount}
            className="font-wrapped-mono absolute top-[calc(1rem+env(safe-area-inset-top,0px))] right-5 z-10 cursor-pointer text-[11px] font-medium text-white/45 transition-colors hover:text-white/80 sm:top-4"
          >
            {mode === 'demo' ? 'Connect real card' : 'Sign out'}
          </button>
        ) : null}

        <main className="flex flex-1 flex-col justify-between gap-8 px-6 pt-[calc(4rem+env(safe-area-inset-top,0px))] pb-[calc(2rem+env(safe-area-inset-bottom,0px))] sm:pt-16 sm:pb-8">
          <div>
            <h1 className="font-display text-[34px] leading-tight font-black tracking-tight text-white">
              {isReady ? (
                <>
                  Mind the gap—your{' '}
                  <span className="text-[#B5D36A]">{yearLabel}</span> is ready.
                </>
              ) : (
                <>
                  All aboard—pulling your{' '}
                  <span className="text-[#B5D36A]">{yearLabel}</span> rides.
                </>
              )}
            </h1>
            <p
              id="whimsy-line"
              className="mt-3 text-[15px] leading-relaxed text-white/70"
            >
              {whimsyCopy}
            </p>
          </div>

          <div className="space-y-8">
            <div
              className="flex items-center justify-center gap-3 py-2"
              role="status"
              aria-label={isReady ? 'Ready' : 'Syncing your PRESTO trips'}
            >
              {DOT_DELAYS.map((delay) => (
                <span
                  key={delay}
                  className={
                    isReady
                      ? 'h-3 w-3 rounded-full bg-[#B5D36A]'
                      : 'presto-dot-bounce h-3 w-3 rounded-full bg-[#B5D36A]'
                  }
                  style={isReady ? undefined : { animationDelay: delay }}
                />
              ))}
            </div>

            <ul className="space-y-3.5 text-sm">
              {steps.map((step) => {
                const glyph =
                  step.status === 'done'
                    ? '✓'
                    : step.status === 'active'
                      ? '•'
                      : '○';
                return (
                  <li
                    key={step.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span
                        className={
                          step.status === 'done'
                            ? 'font-wrapped-mono w-4 shrink-0 text-center font-bold text-[#B5D36A]'
                            : step.status === 'active'
                              ? 'font-wrapped-mono w-4 shrink-0 animate-pulse text-center font-bold text-[#B5D36A]'
                              : 'font-wrapped-mono w-4 shrink-0 text-center font-bold text-white/30'
                        }
                        aria-hidden="true"
                      >
                        {glyph}
                      </span>
                      <span
                        className={
                          step.status === 'pending'
                            ? 'text-white/45'
                            : 'text-white/85'
                        }
                      >
                        {step.label}
                      </span>
                    </span>
                    <span
                      className={
                        step.status === 'done'
                          ? 'font-wrapped-mono shrink-0 text-[11px] font-bold text-[#B5D36A]'
                          : step.status === 'active'
                            ? 'font-wrapped-mono shrink-0 text-[11px] font-bold text-[#B5D36A]/90'
                            : 'font-wrapped-mono shrink-0 text-[11px] font-bold text-white/35'
                      }
                    >
                      {step.badge}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="space-y-2.5">
            <button
              id="ready-get-started-btn"
              type="button"
              data-cuelume-tap
              disabled={!isReady}
              onClick={onGetStarted}
              className={
                isReady
                  ? 'font-display presto-lime-glow flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#B5D36A] py-3.5 text-base font-black tracking-tight text-[#141415] transition-all hover:bg-[#C7E37D]'
                  : 'font-display flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-[#B5D36A]/35 py-3.5 text-base font-black tracking-tight text-[#141415]/60 transition-all'
              }
            >
              {isReady ? (
                <>
                  <span>Get Started</span>
                  <span aria-hidden="true">→</span>
                </>
              ) : (
                <span>Syncing your rides…</span>
              )}
            </button>

            <button
              id="ready-all-time-btn"
              type="button"
              data-cuelume-tap
              disabled={!isReady}
              tabIndex={isReady ? 0 : -1}
              aria-hidden={!isReady}
              onClick={onSeeAllTime}
              className={
                isReady
                  ? 'font-display flex w-full cursor-pointer items-center justify-center py-2 text-xs font-bold text-white/70 transition-colors hover:text-[#B5D36A]'
                  : 'font-display pointer-events-none invisible flex w-full items-center justify-center py-2 text-xs font-bold text-white/70'
              }
            >
              See all time wrapped
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
