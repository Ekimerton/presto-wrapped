import type { RankedStatItem } from '@/wrappedStats.ts';
import { AnimatedBar } from './AnimatedBar.tsx';
import { AnimatedNumber } from './AnimatedNumber.tsx';

interface RankedListProps {
  items: RankedStatItem[];
  unitSingular?: string;
  unitPlural?: string;
  showSublabel?: boolean;
  showShare?: boolean;
  immediate?: boolean;
  replayKey?: number;
}

export function RankedList({
  items,
  unitSingular = 'tap',
  unitPlural = 'taps',
  showSublabel = true,
  showShare = false,
  immediate = false,
  replayKey = 0,
}: RankedListProps) {
  const maxCount = Math.max(1, ...items.map((item) => item.count));

  return (
    <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
      {items.map((item, idx) => {
        const widthPct = Math.max(6, Math.round((item.count / maxCount) * 100));
        return (
          <li
            key={`${item.label}-${item.sublabel ?? ''}`}
            className="flex flex-col gap-1.5"
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex min-w-0 items-baseline gap-2">
                <span className="shrink-0 font-mono text-xs font-semibold text-muted-foreground tabular-nums">
                  #{idx + 1}
                </span>
                <div className="flex min-w-0 flex-col">
                  <span className="text-[13.5px] font-semibold break-words text-foreground">
                    {item.label}
                  </span>
                  {showSublabel && item.sublabel ? (
                    <span className="text-[11.5px] text-muted-foreground">
                      {item.sublabel}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end text-xs">
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  <AnimatedNumber
                    value={item.count}
                    delay={idx * 0.04}
                    immediate={immediate}
                    replayKey={replayKey}
                  />{' '}
                  {item.count === 1 ? unitSingular : unitPlural}
                  {showShare ? ` (${item.sharePct}%)` : ''}
                </span>
                <span className="font-mono text-[11.5px] text-muted-foreground tabular-nums">
                  <AnimatedNumber
                    value={item.spentCents}
                    format="currency-cents"
                    delay={idx * 0.04}
                    immediate={immediate}
                    replayKey={replayKey}
                  />
                </span>
              </div>
            </div>
            <AnimatedBar
              widthPct={widthPct}
              delay={idx * 0.045}
              immediate={immediate}
              replayKey={replayKey}
            />
          </li>
        );
      })}
    </ol>
  );
}
