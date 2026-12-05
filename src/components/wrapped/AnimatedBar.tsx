import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/utils.ts';

interface AnimatedBarProps {
  widthPct: number;
  delay?: number;
  color?: string;
  immediate?: boolean;
  replayKey?: number;
  className?: string;
}

export function AnimatedBar({
  widthPct,
  delay = 0,
  color,
  immediate = false,
  replayKey = 0,
  className,
}: AnimatedBarProps) {
  const prefersReducedMotion = useReducedMotion();
  const clamped = Math.min(100, Math.max(0, widthPct));

  return (
    <div
      className={cn(
        'h-1.5 w-full overflow-hidden rounded-full bg-secondary',
        className,
      )}
      aria-hidden="true"
    >
      <motion.div
        key={replayKey}
        className="h-full rounded-full bg-primary"
        initial={prefersReducedMotion ? false : { scaleX: 0 }}
        animate={immediate ? { scaleX: 1 } : undefined}
        whileInView={immediate ? undefined : { scaleX: 1 }}
        viewport={immediate ? undefined : { once: true, amount: 0.2 }}
        transition={{
          duration: prefersReducedMotion ? 0 : 3,
          delay: prefersReducedMotion ? 0 : delay,
          ease: [0.25, 0.46, 0.45, 0.94],
        }}
        style={{
          width: `${clamped}%`,
          transformOrigin: 'left center',
          ...(color ? { backgroundColor: color } : {}),
        }}
      />
    </div>
  );
}
