import { animate, useInView, useMotionValue, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { playCountCue } from '@/lib/sound.ts';
import { cn } from '@/lib/utils.ts';

export type AnimatedNumberFormat =
  | 'integer'
  | 'currency-cents'
  | 'currency-dollars'
  | 'percent'
  | 'percent-1dp';

interface AnimatedNumberProps {
  value: number;
  format?: AnimatedNumberFormat;
  duration?: number;
  delay?: number;
  sound?: boolean;
  immediate?: boolean;
  mono?: boolean;
  replayKey?: number;
  className?: string;
  id?: string;
}

function formatAnimatedValue(
  raw: number,
  format: AnimatedNumberFormat,
): string {
  const safe = Number.isFinite(raw) ? raw : 0;
  if (format === 'currency-cents') {
    return `$${(Math.round(safe) / 100).toFixed(2)}`;
  }
  if (format === 'currency-dollars') {
    return `$${Math.round(safe).toLocaleString('en-CA')}`;
  }
  if (format === 'percent-1dp') {
    const roundedTenth = Math.round(safe * 10) / 10;
    return roundedTenth % 1 === 0
      ? `${roundedTenth.toFixed(0)}%`
      : `${roundedTenth.toFixed(1)}%`;
  }
  if (format === 'percent') {
    return `${Math.round(safe)}%`;
  }
  return Math.round(safe).toLocaleString('en-CA');
}

export function AnimatedNumber({
  value,
  format = 'integer',
  duration = 3,
  delay = 0,
  sound = false,
  immediate = false,
  mono = true,
  replayKey = 0,
  className,
  id,
}: AnimatedNumberProps) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const isInView = useInView(ref, { once: true, amount: 0.25 });
  const prefersReducedMotion = useReducedMotion();
  const shouldAnimate = immediate || isInView;

  const safeValue = Number.isFinite(value) ? value : 0;
  const motionVal = useMotionValue(prefersReducedMotion ? safeValue : 0);
  const [initialText] = useState<string>(() =>
    formatAnimatedValue(prefersReducedMotion ? safeValue : 0, format),
  );

  const prevValueRef = useRef<number>(0);
  const prevReplayKeyRef = useRef<number>(replayKey);
  const hasEnteredViewRef = useRef<boolean>(false);

  useEffect(() => {
    if (prefersReducedMotion) {
      motionVal.jump(safeValue);
      if (ref.current) {
        ref.current.textContent = formatAnimatedValue(safeValue, format);
      }
      prevValueRef.current = safeValue;
      prevReplayKeyRef.current = replayKey;
      return;
    }

    if (!shouldAnimate && !hasEnteredViewRef.current) {
      return;
    }

    const isFirstEnter = !hasEnteredViewRef.current && shouldAnimate;
    const isReplay = prevReplayKeyRef.current !== replayKey;
    hasEnteredViewRef.current = true;
    prevReplayKeyRef.current = replayKey;

    const fromValue = isFirstEnter || isReplay ? 0 : prevValueRef.current;
    if (isFirstEnter || isReplay) {
      motionVal.jump(0);
      if (ref.current) {
        ref.current.textContent = formatAnimatedValue(0, format);
      }
    }

    prevValueRef.current = safeValue;

    if (sound && fromValue !== safeValue) {
      playCountCue(
        Math.round(duration * 1000),
        safeValue < fromValue ? 'back' : 'forward',
      );
    }

    const controls = animate(motionVal, safeValue, {
      duration,
      delay,
      ease: [0.25, 0.46, 0.45, 0.94],
      onUpdate: (latest) => {
        if (ref.current) {
          ref.current.textContent = formatAnimatedValue(latest, format);
        }
      },
      onComplete: () => {
        if (ref.current) {
          ref.current.textContent = formatAnimatedValue(safeValue, format);
        }
      },
    });

    return () => {
      controls.stop();
    };
  }, [
    safeValue,
    format,
    duration,
    delay,
    sound,
    replayKey,
    shouldAnimate,
    prefersReducedMotion,
    motionVal,
  ]);

  return (
    <span
      ref={ref}
      id={id}
      className={cn('tabular-nums', mono && 'font-mono', className)}
    >
      {prefersReducedMotion ? formatAnimatedValue(safeValue, format) : initialText}
    </span>
  );
}
