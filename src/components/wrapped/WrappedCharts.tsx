import { useInView, useReducedMotion } from 'framer-motion';
import { useRef } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ChartContainer,
  ChartTooltip,
  type ChartConfig,
} from '@/components/ui/chart.tsx';
import type {
  ModeBreakdownItem,
  MonthBucket,
  TimeOfDayBucket,
  TransitModeId,
  WeekdayBucket,
} from '@/wrappedStats.ts';
import { AnimatedNumber } from './AnimatedNumber.tsx';

const MODE_COLORS: Record<TransitModeId, string> = {
  subway: '#c8232c',
  bus: '#1e6b3a',
  streetcar: '#b4690e',
  'go-train': '#26602a',
  'up-express': '#1d578a',
  other: '#767a82',
};

function formatCad(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

interface TooltipPayloadEntry<T> {
  payload?: T;
}

interface CustomTooltipProps<T> {
  active?: boolean;
  payload?: ReadonlyArray<TooltipPayloadEntry<T>>;
  render: (item: T) => { title: string; subtitle?: string; metric: string };
}

function WrappedChartTooltip<T>({
  active,
  payload,
  render,
}: CustomTooltipProps<T>) {
  if (!active || !payload?.length || !payload[0]?.payload) {
    return null;
  }
  const content = render(payload[0].payload);
  return (
    <div className="grid min-w-[8.5rem] gap-1 rounded-lg border border-border/70 bg-background px-2.5 py-1.5 text-xs shadow-lg">
      <div className="font-semibold text-foreground">{content.title}</div>
      {content.subtitle ? (
        <div className="text-[11px] text-muted-foreground">{content.subtitle}</div>
      ) : null}
      <div className="font-mono font-semibold text-primary tabular-nums">
        {content.metric}
      </div>
    </div>
  );
}

const modeChartConfig: ChartConfig = {
  taps: { label: 'Taps', color: 'var(--chart-2)' },
};

export function ModeBreakdownChart({
  modes,
  periodKey,
  replayKey,
  immediate = false,
  expanded = false,
}: {
  modes: ModeBreakdownItem[];
  periodKey: string;
  replayKey: number;
  immediate?: boolean;
  expanded?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isInView = useInView(containerRef, { once: true, amount: 0.2 });
  const prefersReducedMotion = useReducedMotion();
  const shouldRenderChart = immediate || isInView;

  const chartHeight = expanded
    ? Math.max(210, modes.length * 46 + 18)
    : Math.max(150, modes.length * 36 + 16);

  return (
    <div className="flex flex-col gap-3" ref={containerRef}>
      {shouldRenderChart ? (
        <ChartContainer
          config={modeChartConfig}
          className="aspect-auto w-full"
          style={{ height: chartHeight }}
        >
          <BarChart
            key={`mode-${periodKey}-${replayKey}`}
            data={modes}
            layout="vertical"
            margin={{ top: 4, right: 16, left: 2, bottom: 4 }}
          >
            <CartesianGrid horizontal={false} strokeDasharray="3 3" />
            <XAxis type="number" hide />
            <YAxis
              dataKey="label"
              type="category"
              width={86}
              tickLine={false}
              axisLine={false}
              fontSize={12}
            />
            <ChartTooltip
              cursor={{ fill: 'rgba(30, 107, 58, 0.06)' }}
              content={({ active, payload }) => (
                <WrappedChartTooltip<ModeBreakdownItem>
                  active={active}
                  payload={payload}
                  render={(m) => ({
                    title: m.label,
                    metric: `${m.taps} ${m.taps === 1 ? 'tap' : 'taps'} (${m.sharePct}%) · ${formatCad(m.spentCents)}`,
                  })}
                />
              )}
            />
            <Bar
              dataKey="taps"
              radius={[0, 6, 6, 0]}
              maxBarSize={expanded ? 30 : 22}
              isAnimationActive={!prefersReducedMotion}
              animationDuration={3000}
              animationEasing="ease-out"
            >
              {modes.map((m) => (
                <Cell key={m.id} fill={MODE_COLORS[m.id]} />
              ))}
            </Bar>
          </BarChart>
        </ChartContainer>
      ) : (
        <div style={{ height: chartHeight }} aria-hidden="true" />
      )}

      <div className="grid gap-1.5">
        {modes.map((mode, idx) => (
          <div
            key={mode.id}
            data-mode={mode.id}
            className="flex items-center justify-between gap-2 rounded-md bg-secondary/45 px-2.5 py-1.5 text-xs"
          >
            <div className="flex items-center gap-2 font-medium text-foreground">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-xs"
                style={{ backgroundColor: MODE_COLORS[mode.id] }}
                aria-hidden="true"
              />
              <span>{mode.label}</span>
            </div>
            <div className="flex items-center gap-1.5 font-mono text-foreground tabular-nums">
              <AnimatedNumber
                value={mode.taps}
                delay={idx * 0.04}
                immediate={immediate}
                replayKey={replayKey}
              />
              <span className="text-muted-foreground">
                (
                <AnimatedNumber
                  value={mode.sharePct}
                  format="percent"
                  delay={idx * 0.04}
                  immediate={immediate}
                  replayKey={replayKey}
                />
                )
              </span>
              <span className="text-muted-foreground">·</span>
              <AnimatedNumber
                value={mode.spentCents}
                format="currency-cents"
                delay={idx * 0.04}
                immediate={immediate}
                replayKey={replayKey}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const todChartConfig: ChartConfig = {
  taps: { label: 'Taps', color: 'var(--chart-2)' },
};

export function TimeOfDayChart({
  buckets,
  periodKey,
  replayKey,
  immediate = false,
  expanded = false,
}: {
  buckets: TimeOfDayBucket[];
  periodKey: string;
  replayKey: number;
  immediate?: boolean;
  expanded?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isInView = useInView(containerRef, { once: true, amount: 0.2 });
  const prefersReducedMotion = useReducedMotion();
  const shouldRenderChart = immediate || isInView;

  const maxTaps = Math.max(0, ...buckets.map((b) => b.taps));
  const chartHeightClass = expanded ? 'h-[235px] sm:h-[275px]' : 'h-[185px]';

  return (
    <div className="flex flex-col gap-3" ref={containerRef}>
      {shouldRenderChart ? (
        <ChartContainer
          config={todChartConfig}
          className={`aspect-auto w-full ${chartHeightClass}`}
        >
          <BarChart
            key={`tod-${periodKey}-${replayKey}`}
            data={buckets}
            margin={{ top: 8, right: 8, left: 0, bottom: 2 }}
          >
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              fontSize={11.5}
              interval={0}
            />
            <YAxis
              width={28}
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              fontSize={11}
            />
            <ChartTooltip
              cursor={{ fill: 'rgba(30, 107, 58, 0.06)' }}
              content={({ active, payload }) => (
                <WrappedChartTooltip<TimeOfDayBucket>
                  active={active}
                  payload={payload}
                  render={(b) => ({
                    title: b.label,
                    subtitle: b.range,
                    metric: `${b.taps} ${b.taps === 1 ? 'tap' : 'taps'} (${b.sharePct}%)`,
                  })}
                />
              )}
            />
            <Bar
              dataKey="taps"
              radius={[6, 6, 0, 0]}
              maxBarSize={expanded ? 58 : 44}
              isAnimationActive={!prefersReducedMotion}
              animationDuration={3000}
              animationEasing="ease-out"
            >
              {buckets.map((b) => (
                <Cell
                  key={b.id}
                  fill={b.taps === maxTaps && maxTaps > 0 ? '#1e6b3a' : '#7fb491'}
                />
              ))}
            </Bar>
          </BarChart>
        </ChartContainer>
      ) : (
        <div className={`w-full ${chartHeightClass}`} aria-hidden="true" />
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {buckets.map((bucket, idx) => (
          <div
            key={bucket.id}
            data-bucket={bucket.id}
            className="flex flex-col gap-0.5 rounded-md border border-border bg-secondary/40 px-2.5 py-2"
          >
            <span className="text-[11px] font-semibold text-foreground">
              {bucket.label}
            </span>
            <span className="text-[10.5px] text-muted-foreground">
              {bucket.range}
            </span>
            <div className="mt-0.5 flex items-baseline gap-1 text-xs">
              <AnimatedNumber
                value={bucket.taps}
                delay={idx * 0.05}
                immediate={immediate}
                replayKey={replayKey}
                className="font-bold text-foreground"
              />
              <span className="font-mono text-[11px] text-muted-foreground">
                ({bucket.sharePct}%)
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const monthlyChartConfig: ChartConfig = {
  taps: { label: 'Taps', color: 'var(--chart-2)' },
};

export function MonthlyActivityChart({
  months,
  busiestKey,
  leastKey,
  periodKey,
  replayKey,
  immediate = false,
  expanded = false,
}: {
  months: MonthBucket[];
  busiestKey: string | null;
  leastKey: string | null;
  periodKey: string;
  replayKey: number;
  immediate?: boolean;
  expanded?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isInView = useInView(containerRef, { once: true, amount: 0.2 });
  const prefersReducedMotion = useReducedMotion();
  const shouldRenderChart = immediate || isInView;
  const chartHeightClass = expanded ? 'h-[235px] sm:h-[280px]' : 'h-[195px]';

  if (months.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2" ref={containerRef}>
      {shouldRenderChart ? (
        <ChartContainer
          config={monthlyChartConfig}
          className={`aspect-auto w-full ${chartHeightClass}`}
        >
          <BarChart
            key={`month-${periodKey}-${replayKey}`}
            data={months}
            margin={{ top: 8, right: 8, left: 0, bottom: 2 }}
          >
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              fontSize={11}
              interval={months.length > 7 ? 'preserveStartEnd' : 0}
              tickFormatter={(value: string) => value.split(' ')[0]}
            />
            <YAxis
              width={28}
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              fontSize={11}
            />
            <ChartTooltip
              cursor={{ fill: 'rgba(30, 107, 58, 0.06)' }}
              content={({ active, payload }) => (
                <WrappedChartTooltip<MonthBucket>
                  active={active}
                  payload={payload}
                  render={(m) => ({
                    title: m.label,
                    subtitle: `${m.trips} ${m.trips === 1 ? 'trip' : 'trips'}`,
                    metric: `${m.taps} ${m.taps === 1 ? 'tap' : 'taps'} · ${formatCad(m.spentCents)}`,
                  })}
                />
              )}
            />
            <Bar
              dataKey="taps"
              radius={[6, 6, 0, 0]}
              maxBarSize={expanded ? 46 : 34}
              isAnimationActive={!prefersReducedMotion}
              animationDuration={3000}
              animationEasing="ease-out"
            >
              {months.map((m) => {
                let fill = '#8fc09f';
                if (busiestKey && m.key === busiestKey) fill = '#1e6b3a';
                else if (leastKey && m.key === leastKey) fill = '#b4690e';
                return <Cell key={m.key} fill={fill} />;
              })}
            </Bar>
          </BarChart>
        </ChartContainer>
      ) : (
        <div className={`w-full ${chartHeightClass}`} aria-hidden="true" />
      )}

      {busiestKey || leastKey ? (
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground">
          {busiestKey ? (
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-xs bg-[#1e6b3a]"
                aria-hidden="true"
              />
              Most popular
            </span>
          ) : null}
          {leastKey ? (
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-xs bg-[#b4690e]"
                aria-hidden="true"
              />
              Least popular
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const weeklyChartConfig: ChartConfig = {
  trips: { label: 'Trips', color: 'var(--chart-2)' },
};

export function WeeklyPatternChart({
  days,
  busiestDayIndex,
  periodKey,
  replayKey,
  immediate = false,
  expanded = false,
}: {
  days: WeekdayBucket[];
  busiestDayIndex: number | null;
  periodKey: string;
  replayKey: number;
  immediate?: boolean;
  expanded?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isInView = useInView(containerRef, { once: true, amount: 0.2 });
  const prefersReducedMotion = useReducedMotion();
  const shouldRenderChart = immediate || isInView;
  const chartHeightClass = expanded ? 'h-[205px] sm:h-[245px]' : 'h-[175px]';

  return (
    <div ref={containerRef}>
      {shouldRenderChart ? (
        <ChartContainer
          config={weeklyChartConfig}
          className={`aspect-auto w-full ${chartHeightClass}`}
        >
          <BarChart
            key={`week-${periodKey}-${replayKey}`}
            data={days}
            margin={{ top: 8, right: 8, left: 0, bottom: 2 }}
          >
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              fontSize={11.5}
              interval={0}
            />
            <YAxis
              width={28}
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              fontSize={11}
            />
            <ChartTooltip
              cursor={{ fill: 'rgba(30, 107, 58, 0.06)' }}
              content={({ active, payload }) => (
                <WrappedChartTooltip<WeekdayBucket>
                  active={active}
                  payload={payload}
                  render={(w) => ({
                    title: w.label,
                    metric: `${w.trips} ${w.trips === 1 ? 'trip' : 'trips'}`,
                  })}
                />
              )}
            />
            <Bar
              dataKey="trips"
              radius={[6, 6, 0, 0]}
              maxBarSize={expanded ? 48 : 36}
              isAnimationActive={!prefersReducedMotion}
              animationDuration={3000}
              animationEasing="ease-out"
            >
              {days.map((d) => (
                <Cell
                  key={d.dayIndex}
                  fill={
                    busiestDayIndex !== null && d.dayIndex === busiestDayIndex
                      ? '#1e6b3a'
                      : '#8fc09f'
                  }
                />
              ))}
            </Bar>
          </BarChart>
        </ChartContainer>
      ) : (
        <div className={`w-full ${chartHeightClass}`} aria-hidden="true" />
      )}
    </div>
  );
}
