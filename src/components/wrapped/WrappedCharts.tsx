import { useInView, useReducedMotion } from 'framer-motion';
import { useRef } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ChartContainer,
  ChartTooltip,
  type ChartConfig,
} from '@/components/ui/chart.tsx';
import type {
  HourlyTapBucket,
  ModeBreakdownItem,
  MonthBucket,
  TransitModeId,
  WeekdayBucket,
} from '@/wrappedStats.ts';
import { AnimatedNumber } from './AnimatedNumber.tsx';

const MODE_COLORS: Record<TransitModeId, string> = {
  subway: '#c8232c',
  bus: '#1e6b3a',
  streetcar: '#d97706',
  'go-train': '#0f766e',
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

  const activeModes = modes.filter((m) => m.taps > 0);
  const chartHeight = expanded ? 248 : 210;

  return (
    <div
      className={
        expanded
          ? 'grid grid-cols-1 items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]'
          : 'flex flex-col gap-3'
      }
      ref={containerRef}
    >
      {shouldRenderChart && activeModes.length > 0 ? (
        <ChartContainer
          config={modeChartConfig}
          className="aspect-auto w-full"
          style={{ height: chartHeight }}
        >
          <PieChart key={`mode-${periodKey}-${replayKey}`}>
            <ChartTooltip
              content={({ active, payload }) => {
                const raw = payload?.[0]?.payload as
                  | (ModeBreakdownItem & { payload?: ModeBreakdownItem })
                  | undefined;
                const item =
                  raw && typeof raw.taps === 'number' ? raw : raw?.payload;
                return (
                  <WrappedChartTooltip<ModeBreakdownItem>
                    active={active}
                    payload={item ? [{ payload: item }] : undefined}
                    render={(m) => ({
                      title: m.label,
                      metric: `${m.taps.toLocaleString('en-CA')} ${m.taps === 1 ? 'tap' : 'taps'} (${m.sharePct}%)`,
                    })}
                  />
                );
              }}
            />
            <Pie
              data={activeModes}
              dataKey="taps"
              nameKey="label"
              cx="50%"
              cy="50%"
              innerRadius={0}
              outerRadius={expanded ? 104 : 84}
              startAngle={90}
              endAngle={-270}
              paddingAngle={activeModes.length > 1 ? 1.5 : 0}
              stroke="#ffffff"
              strokeWidth={2}
              isAnimationActive={!prefersReducedMotion}
              animationDuration={1200}
              animationEasing="ease-out"
            >
              {activeModes.map((m) => (
                <Cell key={m.id} fill={MODE_COLORS[m.id]} />
              ))}
            </Pie>
          </PieChart>
        </ChartContainer>
      ) : (
        <div style={{ height: chartHeight }} aria-hidden="true" />
      )}

      <div className="grid gap-1.5">
        {modes.map((mode, idx) => (
          <div
            key={mode.id}
            data-mode={mode.id}
            className={`flex items-center justify-between gap-2 rounded-md bg-secondary/45 px-2.5 py-1.5 text-xs${mode.taps === 0 ? ' opacity-55' : ''}`}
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
              <span>
                <AnimatedNumber
                  value={mode.taps}
                  delay={idx * 0.04}
                  immediate={immediate}
                  replayKey={replayKey}
                />{' '}
                {mode.taps === 1 ? 'tap' : 'taps'}
              </span>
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

const VISIBLE_HOUR_TICKS = new Set([
  '6 AM',
  '9 AM',
  '12 PM',
  '3 PM',
  '6 PM',
  '9 PM',
  '12 AM',
]);

export function TimeOfDayChart({
  hours,
  overnightTaps = 0,
  periodKey,
  replayKey,
  immediate = false,
  expanded = false,
}: {
  hours: HourlyTapBucket[];
  overnightTaps?: number;
  periodKey: string;
  replayKey: number;
  immediate?: boolean;
  expanded?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isInView = useInView(containerRef, { once: true, amount: 0.2 });
  const prefersReducedMotion = useReducedMotion();
  const shouldRenderChart = immediate || isInView;

  const maxTaps = Math.max(0, ...hours.map((b) => b.taps));
  const chartHeightClass = expanded ? 'h-[235px] sm:h-[275px]' : 'h-[190px]';

  return (
    <div className="flex flex-col gap-2.5" ref={containerRef}>
      {shouldRenderChart ? (
        <ChartContainer
          config={todChartConfig}
          className={`aspect-auto w-full ${chartHeightClass}`}
        >
          <BarChart
            key={`tod-${periodKey}-${replayKey}`}
            data={hours}
            barCategoryGap="14%"
            margin={{ top: 8, right: 8, left: 0, bottom: 2 }}
          >
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              fontSize={10.5}
              interval={0}
              tickFormatter={(value: string) =>
                VISIBLE_HOUR_TICKS.has(value) ? value : ''
              }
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
                <WrappedChartTooltip<HourlyTapBucket>
                  active={active}
                  payload={payload}
                  render={(b) => ({
                    title: b.range,
                    metric: `${b.taps} ${b.taps === 1 ? 'tap' : 'taps'} (${b.sharePct}%)`,
                  })}
                />
              )}
            />
            <Bar
              dataKey="taps"
              radius={[4, 4, 0, 0]}
              maxBarSize={expanded ? 28 : 22}
              isAnimationActive={!prefersReducedMotion}
              animationDuration={3000}
              animationEasing="ease-out"
            >
              {hours.map((b) => (
                <Cell
                  key={b.hour}
                  fill={b.taps === maxTaps && maxTaps > 0 ? '#1e6b3a' : '#7fb491'}
                />
              ))}
            </Bar>
          </BarChart>
        </ChartContainer>
      ) : (
        <div className={`w-full ${chartHeightClass}`} aria-hidden="true" />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-3">
          {maxTaps > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-xs bg-[#1e6b3a]"
                aria-hidden="true"
              />
              Peak hour
            </span>
          ) : null}
          <span>TTC service hours: 6 AM–2 AM ET</span>
        </div>
        {overnightTaps > 0 ? (
          <span className="font-mono tabular-nums">
            Blue Night (2 AM–6 AM): {overnightTaps}{' '}
            {overnightTaps === 1 ? 'tap' : 'taps'}
          </span>
        ) : null}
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
