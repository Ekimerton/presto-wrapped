import { MotionConfig } from 'framer-motion';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { MobilePhoneFrame } from '@/components/MobilePhoneFrame.tsx';
import {
  getSoundEnabled,
  preloadTtcDoorAudio,
  stopTtcDoorSounds,
  unlockTtcDoorAudio,
} from '@/lib/sound.ts';
import type { PrestoEvent } from '@/types.ts';
import {
  computeWrappedSummary,
  getAvailableWrappedPeriods,
  getDefaultWrappedPeriod,
  type WrappedPeriod,
} from '@/wrappedStats.ts';
import { loadSlideDurationSec } from './wrapped/slideshow.ts';
import { WrappedSlideshow } from './wrapped/WrappedSlideshow.tsx';

interface WrappedViewProps {
  events: PrestoEvent[];
  referenceNow: number;
  initialPeriod?: WrappedPeriod;
  onExit?: () => void;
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
  const [slideDurationSec] = useState<number>(() => loadSlideDurationSec());
  const [replayKey, setReplayKey] = useState<number>(0);
  const [soundEnabled] = useState<boolean>(() => getSoundEnabled());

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
  }

  useEffect(() => {
    preloadTtcDoorAudio();
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined' || summary.totalTaps > 0) return;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', '#F6F5F0');
  }, [summary.totalTaps]);

  if (summary.totalTaps === 0) {
    const emptyYear = effectivePeriod.startsWith('year:')
      ? effectivePeriod.slice(5)
      : null;

    return (
      <MotionConfig reducedMotion="user">
        <MobilePhoneFrame
          outerId="wrapped-empty-state"
          outerAriaLabelledBy="wrapped-heading"
          backdropClassName="bg-[#F6F5F0] sm:bg-[#E7E4DC]"
          frameClassName="font-wrapped-sans bg-[#F6F5F0] text-[#141415]"
          desktopFrameClassName="shadow-[0_24px_70px_rgba(20,20,21,0.18)] ring-[#141415]/10"
        >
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
              className="font-display absolute top-[calc(1rem+env(safe-area-inset-top,0px))] left-5 z-10 inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-[#141415]/55 transition-colors hover:text-[#141415] sm:top-4"
            >
              <ArrowLeft className="size-3.5" />
              Back
            </button>
          ) : null}

          <main className="flex min-h-0 flex-1 flex-col justify-between gap-6 px-6 pt-[calc(3.25rem+env(safe-area-inset-top,0px))] pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] sm:pt-14 sm:pb-7">
            <div className="flex flex-1 flex-col justify-center">
              <p className="font-wrapped-mono text-xs font-bold tracking-[0.2em] text-[#1D5244] uppercase">
                {emptyYear ? `${emptyYear} WRAPPED` : 'PRESTO WRAPPED'}
              </p>
              <h1
                id="wrapped-heading"
                className="font-display mt-3 text-[34px] leading-tight font-black tracking-tight text-[#141415]"
              >
                {emptyYear ? `No data found for ${emptyYear}` : 'No data found'}
              </h1>
              <p className="mt-3 text-[15px] leading-relaxed text-[#141415]/68">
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
                  className="font-display presto-lime-btn-shadow flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#B2CC6D] py-3.5 text-base font-black tracking-tight text-[#141415] transition-all hover:bg-[#C0D87C]"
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
                  className="font-display presto-lime-btn-shadow flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#B2CC6D] py-3.5 text-base font-black tracking-tight text-[#141415] transition-all hover:bg-[#C0D87C]"
                >
                  <span>Back to Start</span>
                </button>
              ) : null}
            </div>
          </main>
        </MobilePhoneFrame>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <WrappedSlideshow
        key={`${effectivePeriod}-${replayKey}`}
        summary={summary}
        visibleModes={visibleModes}
        effectivePeriod={effectivePeriod}
        durationSec={slideDurationSec}
        soundEnabled={soundEnabled}
        replayKey={replayKey}
        onReplay={handleReplay}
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
