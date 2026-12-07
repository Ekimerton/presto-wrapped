import { animate, useInView, useMotionValue, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { playCountCue } from '@/lib/sound.ts';
import { cn } from '@/lib/utils.ts';

export type AnimatedNumberFormat =
  | 'integer'
  | 'currency-cents'
  | 'currency-dollars'
  | 'percent'
  | 'percent-1dp'
  | 'millions-1dp';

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
  centsClassName?: string;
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
  if (format === 'millions-1dp') {
    const roundedTenth = Math.round(safe * 10) / 10;
    return `${roundedTenth.toFixed(1)}M`;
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

function formatSplitCurrencyCents(raw: number): {
  dollars: string;
  cents: string;
} {
  const safe = Number.isFinite(raw) ? raw : 0;
  const totalCents = Math.round(safe);
  const sign = totalCents < 0 ? '-' : '';
  const absCents = Math.abs(totalCents);
  const whole = Math.floor(absCents / 100);
  const centsPadded = String(absCents % 100).padStart(2, '0');
  return {
    dollars: `${sign}$${whole.toLocaleString('en-CA')}`,
    cents: `.${centsPadded}`,
  };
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
  centsClassName,
  id,
}: AnimatedNumberProps) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const dollarsRef = useRef<HTMLSpanElement | null>(null);
  const centsRef = useRef<HTMLSpanElement | null>(null);
  const isInView = useInView(ref, { once: true, amount: 0.25 });
  const prefersReducedMotion = useReducedMotion();
  const shouldAnimate = immediate || isInView;
  const isSplitCents = format === 'currency-cents' && Boolean(centsClassName);

  const safeValue = Number.isFinite(value) ? value : 0;
  const motionVal = useMotionValue(prefersReducedMotion ? safeValue : 0);
  const [initialText] = useState<string>(() =>
    formatAnimatedValue(prefersReducedMotion ? safeValue : 0, format),
  );
  const [initialSplit] = useState<{ dollars: string; cents: string }>(() =>
    formatSplitCurrencyCents(prefersReducedMotion ? safeValue : 0),
  );

  const prevValueRef = useRef<number>(0);
  const prevReplayKeyRef = useRef<number>(replayKey);
  const hasEnteredViewRef = useRef<boolean>(false);

  useEffect(() => {
    function writeFormattedValue(rawVal: number) {
      if (isSplitCents) {
        const split = formatSplitCurrencyCents(rawVal);
        if (dollarsRef.current) {
          dollarsRef.current.textContent = split.dollars;
        }
        if (centsRef.current) {
          centsRef.current.textContent = split.cents;
        }
        return;
      }
      if (ref.current) {
        ref.current.textContent = formatAnimatedValue(rawVal, format);
      }
    }

    if (prefersReducedMotion) {
      motionVal.jump(safeValue);
      writeFormattedValue(safeValue);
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
      writeFormattedValue(0);
    }

    prevValueRef.current = safeValue;

    let soundTimer: number | undefined;
    if (sound && fromValue !== safeValue) {
      const cueDurationMs = Math.round(duration * 1000);
      const cueDirection = safeValue < fromValue ? 'back' : 'forward';
      if (delay > 0) {
        soundTimer = window.setTimeout(() => {
          playCountCue(cueDurationMs, cueDirection);
        }, Math.round(delay * 1000));
      } else {
        playCountCue(cueDurationMs, cueDirection);
      }
    }

    const controls = animate(motionVal, safeValue, {
      duration,
      delay,
      ease: [0.25, 0.46, 0.45, 0.94],
      onUpdate: (latest) => {
        writeFormattedValue(latest);
      },
      onComplete: () => {
        writeFormattedValue(safeValue);
      },
    });

    return () => {
      if (soundTimer !== undefined) {
        window.clearTimeout(soundTimer);
      }
      controls.stop();
    };
  }, [
    safeValue,
    format,
    isSplitCents,
    duration,
    delay,
    sound,
    replayKey,
    shouldAnimate,
    prefersReducedMotion,
    motionVal,
  ]);

  if (isSplitCents) {
    const displaySplit = prefersReducedMotion
      ? formatSplitCurrencyCents(safeValue)
      : initialSplit;
    return (
      <span
        ref={ref}
        id={id}
        className={cn('tabular-nums', mono && 'font-mono', className)}
      >
        <span ref={dollarsRef}>{displaySplit.dollars}</span>
        <span ref={centsRef} className={centsClassName}>
          {displaySplit.cents}
        </span>
      </span>
    );
  }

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
