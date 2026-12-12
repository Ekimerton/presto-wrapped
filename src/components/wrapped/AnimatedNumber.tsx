import { animate, useInView, useMotionValue, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { getCountTapMinGapMs, playCountTapCue } from '@/lib/sound.ts';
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
  currencySymbolClassName?: string;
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
  sign: string;
  whole: string;
  dollars: string;
  cents: string;
} {
  const safe = Number.isFinite(raw) ? raw : 0;
  const totalCents = Math.round(safe);
  const sign = totalCents < 0 ? '-' : '';
  const absCents = Math.abs(totalCents);
  const whole = Math.floor(absCents / 100).toLocaleString('en-CA');
  const centsPadded = String(absCents % 100).padStart(2, '0');
  return {
    sign,
    whole,
    dollars: `${sign}$${whole}`,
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
  currencySymbolClassName,
  id,
}: AnimatedNumberProps) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const symbolRef = useRef<HTMLSpanElement | null>(null);
  const dollarsRef = useRef<HTMLSpanElement | null>(null);
  const centsRef = useRef<HTMLSpanElement | null>(null);
  const isInView = useInView(ref, { once: true, amount: 0.25 });
  const prefersReducedMotion = useReducedMotion();
  const shouldAnimate = immediate || isInView;
  const isSplitCents = format === 'currency-cents' && Boolean(centsClassName);
  const isSplitSymbol = isSplitCents && Boolean(currencySymbolClassName);

  const safeValue = Number.isFinite(value) ? value : 0;
  const motionVal = useMotionValue(prefersReducedMotion ? safeValue : 0);
  const [initialText] = useState<string>(() =>
    formatAnimatedValue(prefersReducedMotion ? safeValue : 0, format),
  );
  const [initialSplit] = useState<{
    sign: string;
    whole: string;
    dollars: string;
    cents: string;
  }>(() => formatSplitCurrencyCents(prefersReducedMotion ? safeValue : 0));

  const prevValueRef = useRef<number>(0);
  const prevReplayKeyRef = useRef<number>(replayKey);
  const hasEnteredViewRef = useRef<boolean>(false);

  useEffect(() => {
    function writeFormattedValue(rawVal: number) {
      if (isSplitCents) {
        const split = formatSplitCurrencyCents(rawVal);
        if (isSplitSymbol) {
          if (symbolRef.current) {
            symbolRef.current.textContent = `${split.sign}$`;
          }
          if (dollarsRef.current) {
            dollarsRef.current.textContent = split.whole;
          }
        } else if (dollarsRef.current) {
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

    const shouldPlayTaps = sound && fromValue !== safeValue;
    const cueDirection: 'forward' | 'back' =
      safeValue < fromValue ? 'back' : 'forward';
    const valueSpan = Math.abs(safeValue - fromValue);
    const formatDisplayKey = (rawVal: number): string => {
      if (isSplitCents) {
        const split = formatSplitCurrencyCents(rawVal);
        return `${split.dollars}${split.cents}`;
      }
      return formatAnimatedValue(rawVal, format);
    };

    let lastDisplayedKey = formatDisplayKey(fromValue);
    let lastTappedKey = lastDisplayedKey;
    let lastTapAtMs = -Infinity;

    const controls = animate(motionVal, safeValue, {
      duration,
      delay,
      ease: [0.25, 0.46, 0.45, 0.94],
      onUpdate: (latest) => {
        writeFormattedValue(latest);
        if (!shouldPlayTaps) return;
        const nextKey = formatDisplayKey(latest);
        if (nextKey === lastDisplayedKey) return;
        lastDisplayedKey = nextKey;
        const progress =
          valueSpan > 0
            ? Math.min(1, Math.max(0, Math.abs(latest - fromValue) / valueSpan))
            : 1;
        const nowMs =
          typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (nowMs - lastTapAtMs >= getCountTapMinGapMs(progress)) {
          lastTapAtMs = nowMs;
          lastTappedKey = nextKey;
          playCountTapCue(progress, cueDirection);
        }
      },
      onComplete: () => {
        writeFormattedValue(safeValue);
        if (!shouldPlayTaps) return;
        const finalKey = formatDisplayKey(safeValue);
        if (lastTappedKey !== finalKey) {
          lastTappedKey = finalKey;
          playCountTapCue(1, cueDirection, { final: true });
        }
      },
    });

    return () => {
      controls.stop();
    };
  }, [
    safeValue,
    format,
    isSplitCents,
    isSplitSymbol,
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
        className={cn(
          isSplitSymbol && 'inline-flex items-baseline',
          'tabular-nums',
          mono && 'font-mono',
          className,
        )}
      >
        {isSplitSymbol ? (
          <span ref={symbolRef} className={currencySymbolClassName}>
            {displaySplit.sign}$
          </span>
        ) : null}
        <span ref={dollarsRef}>
          {isSplitSymbol ? displaySplit.whole : displaySplit.dollars}
        </span>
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
