import { useEffect, useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/utils.ts';
import type { WrappedSlideMeta } from './slideshow.ts';

interface StoryProgressBarProps {
  slides: WrappedSlideMeta[];
  currentIndex: number;
  durationMs: number;
  activeColor?: string;
  isPaused: boolean;
  runKey: number;
  milestoneAtMs?: number | null;
  onMilestone?: () => void;
  onAdvance: () => void;
  onSelectSlide: (index: number) => void;
  dark?: boolean;
}

export function StoryProgressBar({
  slides,
  currentIndex,
  durationMs,
  activeColor = '#155748',
  isPaused,
  runKey,
  milestoneAtMs,
  onMilestone,
  onAdvance,
  onSelectSlide,
  dark = false,
}: StoryProgressBarProps) {
  const activeFillRef = useRef<HTMLDivElement | null>(null);
  const elapsedRef = useRef<number>(0);
  const lastFrameRef = useRef<number | null>(null);
  const completedRef = useRef<boolean>(false);
  const milestoneFiredRef = useRef<boolean>(false);
  const milestoneAtMsRef = useRef<number | null | undefined>(milestoneAtMs);
  const onMilestoneRef = useRef(onMilestone);
  const onAdvanceRef = useRef(onAdvance);

  useEffect(() => {
    onAdvanceRef.current = onAdvance;
  }, [onAdvance]);

  useEffect(() => {
    milestoneAtMsRef.current = milestoneAtMs;
  }, [milestoneAtMs]);

  useEffect(() => {
    onMilestoneRef.current = onMilestone;
  }, [onMilestone]);

  useLayoutEffect(() => {
    elapsedRef.current = 0;
    lastFrameRef.current = null;
    completedRef.current = false;
    milestoneFiredRef.current = false;
    if (activeFillRef.current) {
      activeFillRef.current.style.transform = 'scaleX(0)';
    }
  }, [currentIndex, durationMs, runKey]);

  useEffect(() => {
    if (isPaused || slides.length === 0) {
      lastFrameRef.current = null;
      return;
    }

    const safeDurationMs = Math.max(500, durationMs);
    let rafId = 0;

    function handleVisibilityChange() {
      if (document.hidden) {
        lastFrameRef.current = null;
      } else {
        lastFrameRef.current = performance.now();
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);

    function tick(now: number) {
      if (!document.hidden) {
        if (lastFrameRef.current !== null) {
          elapsedRef.current += now - lastFrameRef.current;
        }
        lastFrameRef.current = now;

        const progress = Math.min(1, elapsedRef.current / safeDurationMs);
        if (activeFillRef.current) {
          activeFillRef.current.style.transform = `scaleX(${progress})`;
        }

        const targetMilestoneMs = milestoneAtMsRef.current;
        if (
          targetMilestoneMs !== null &&
          targetMilestoneMs !== undefined &&
          !milestoneFiredRef.current &&
          elapsedRef.current >= targetMilestoneMs
        ) {
          milestoneFiredRef.current = true;
          onMilestoneRef.current?.();
        }

        if (progress >= 1 && !completedRef.current) {
          completedRef.current = true;
          onAdvanceRef.current();
          return;
        }
      }

      rafId = window.requestAnimationFrame(tick);
    }

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      lastFrameRef.current = null;
    };
  }, [currentIndex, durationMs, isPaused, runKey, slides.length]);

  return (
    <div
      className="flex w-full items-center gap-1"
      role="tablist"
      aria-label="PRESTO Wrapped slides"
      data-no-slide-nav
    >
      {slides.map((slide, idx) => {
        const isCompleted = idx < currentIndex;
        const isActive = idx === currentIndex;
        return (
          <button
            key={slide.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-label={`Go to slide ${idx + 1}: ${slide.title}`}
            onClick={() => onSelectSlide(idx)}
            className="group relative block flex-1 py-1.5 focus-visible:outline-2"
          >
            <span
              className={cn(
                'block h-1 w-full overflow-hidden rounded-full',
                dark ? 'bg-white/20' : 'bg-[#141415]/15',
              )}
            >
              <span
                ref={isActive ? activeFillRef : undefined}
                className={cn(
                  'block h-full w-full origin-left rounded-full',
                  isCompleted && (dark ? 'bg-[#F4F4F4]/85' : 'bg-[#141415]'),
                  !isActive && !isCompleted && 'bg-transparent',
                )}
                style={
                  isActive
                    ? {
                        backgroundColor: activeColor,
                        transformOrigin: 'left center',
                      }
                    : {
                        transformOrigin: 'left center',
                        transform: isCompleted ? 'scaleX(1)' : 'scaleX(0)',
                      }
                }
              />
            </span>
          </button>
        );
      })}
    </div>
  );
}
