import { useMemo } from 'react';
import { MobilePhoneFrame } from '@/components/MobilePhoneFrame.tsx';
import type { SyncProgressEvent } from '@/types.ts';
import type { WrappedSummary } from '@/wrappedStats.ts';
import {
  buildReadyWhimsyCopy,
  buildSyncingWhimsyCopy,
  getOnboardingChecklistSteps,
  getSyncCardFillTarget,
  type OnboardingPhase,
} from './onboardingState.ts';
import { UnwrappedPrestoCard } from './PrestoCardArt.tsx';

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

  const fillTarget = useMemo(
    () =>
      getSyncCardFillTarget({
        phase,
        mode,
        progress,
        demoStep,
      }),
    [phase, mode, progress, demoStep],
  );

  return (
    <MobilePhoneFrame
      backdropClassName="bg-[#F6F5F0] sm:bg-[#E7E4DC]"
      frameClassName="font-wrapped-sans presto-dot-matrix-light bg-[#F6F5F0] text-[#141415]"
      desktopFrameClassName="shadow-[0_24px_70px_rgba(20,20,21,0.18)] ring-[#141415]/10"
    >
      {isReady && onSwitchAccount ? (
        <button
          id="ready-switch-account-btn"
          type="button"
          onClick={onSwitchAccount}
          className="font-wrapped-mono absolute top-[calc(1rem+env(safe-area-inset-top,0px))] right-5 z-10 cursor-pointer text-[11px] font-medium text-[#141415]/45 transition-colors hover:text-[#141415]/85 sm:top-4"
        >
          {mode === 'demo' ? 'Connect real card' : 'Sign out'}
        </button>
      ) : null}

      <main className="flex min-h-0 flex-1 flex-col justify-between gap-5 px-6 pt-[calc(3.25rem+env(safe-area-inset-top,0px))] pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] sm:pt-14 sm:pb-7 [@media(max-height:700px)]:gap-3 [@media(max-height:700px)]:pt-10 [@media(max-height:700px)]:pb-4">
        <div>
          <h1 className="font-display text-[34px] leading-tight font-black tracking-tight text-[#141415] [@media(max-height:700px)]:text-[30px]">
            {isReady ? (
              <>
                Mind the gap—your{' '}
                <span className="text-[#1D5244]">{yearLabel}</span> is ready.
              </>
            ) : (
              <>
                All aboard—pulling your{' '}
                <span className="text-[#1D5244]">{yearLabel}</span> rides.
              </>
            )}
          </h1>
          <p
            id="whimsy-line"
            className="mt-3 text-[15px] leading-relaxed text-[#141415]/68"
          >
            {whimsyCopy}
          </p>
        </div>

        <div className="space-y-6 [@media(max-height:700px)]:space-y-4">
          <UnwrappedPrestoCard
            yearLabel={yearLabel}
            isReady={isReady}
            fillTarget={fillTarget}
            onClick={isReady ? onGetStarted : undefined}
            className="[@media(max-height:700px)]:max-w-[224px]"
          />

          <ul className="space-y-3 text-sm [@media(max-height:700px)]:space-y-2.5">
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
                          ? 'font-wrapped-mono w-4 shrink-0 text-center font-bold text-[#1D5244]'
                          : step.status === 'active'
                            ? 'font-wrapped-mono w-4 shrink-0 animate-pulse text-center font-bold text-[#1D5244]'
                            : 'font-wrapped-mono w-4 shrink-0 text-center font-bold text-[#141415]/25'
                      }
                      aria-hidden="true"
                    >
                      {glyph}
                    </span>
                    <span
                      className={
                        step.status === 'pending'
                          ? 'text-[#141415]/40'
                          : 'text-[#141415]/85'
                      }
                    >
                      {step.label}
                    </span>
                  </span>
                  <span
                    className={
                      step.status === 'done'
                        ? 'font-wrapped-mono shrink-0 text-[11px] font-bold text-[#1D5244]'
                        : step.status === 'active'
                          ? 'font-wrapped-mono shrink-0 text-[11px] font-bold text-[#1D5244]/90'
                          : 'font-wrapped-mono shrink-0 text-[11px] font-bold text-[#141415]/35'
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
                ? 'font-display presto-lime-btn-shadow flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#B2CC6D] py-3.5 text-base font-black tracking-tight text-[#141415] transition-all hover:bg-[#C0D87C]'
                : 'font-display flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-[#B2CC6D]/35 py-3.5 text-base font-black tracking-tight text-[#141415]/50 transition-all'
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
                ? 'font-display flex w-full cursor-pointer items-center justify-center py-2 text-xs font-bold text-[#141415]/60 transition-colors hover:text-[#1D5244]'
                : 'font-display pointer-events-none invisible flex w-full items-center justify-center py-2 text-xs font-bold text-[#141415]/60'
            }
          >
            See all time wrapped
          </button>
        </div>
      </main>
    </MobilePhoneFrame>
  );
}
