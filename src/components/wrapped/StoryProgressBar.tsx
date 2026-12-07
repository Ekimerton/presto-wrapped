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
  onAdvance: () => void;
  onSelectSlide: (index: number) => void;
}

export function StoryProgressBar({
  slides,
  currentIndex,
  durationMs,
  activeColor = '#155748',
  isPaused,
  runKey,
  onAdvance,
  onSelectSlide,
}: StoryProgressBarProps) {
  const activeFillRef = useRef<HTMLDivElement | null>(null);
  const elapsedRef = useRef<number>(0);
  const lastFrameRef = useRef<number | null>(null);
  const completedRef = useRef<boolean>(false);
  const onAdvanceRef = useRef(onAdvance);

  useEffect(() => {
    onAdvanceRef.current = onAdvance;
  }, [onAdvance]);

  useLayoutEffect(() => {
    elapsedRef.current = 0;
    lastFrameRef.current = null;
    completedRef.current = false;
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
            data-cuelume-select
            onClick={() => onSelectSlide(idx)}
            className="group relative block flex-1 py-1.5 focus-visible:outline-2"
          >
            <span className="block h-1 w-full overflow-hidden rounded-full bg-[#141415]/15">
              <span
                ref={isActive ? activeFillRef : undefined}
                className={cn(
                  'block h-full w-full origin-left rounded-full',
                  isCompleted && 'bg-[#141415]',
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
