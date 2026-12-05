import type { PrestoEvent } from '../types.ts';

interface StatsStripProps {
  events: PrestoEvent[];
}

function formatCad(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function StatsStrip({ events }: StatsStripProps) {
  const rides = events.filter(
    (e) => e.category === 'ride' || e.category === 'transfer',
  );
  const paidRides = rides.filter((e) => (e.amountCents ?? 0) > 0);
  const spentCents = paidRides.reduce(
    (sum, e) => sum + (e.amountCents ?? 0),
    0,
  );
  const loadsCents = events
    .filter((e) => e.category === 'load')
    .reduce((sum, e) => sum + (e.amountCents ?? 0), 0);

  const avgRideCents =
    paidRides.length > 0 ? Math.round(spentCents / paidRides.length) : 0;

  return (
    <section className="stats-strip" aria-label="Filtered trip summary">
      <div className="stat-cell">
        <span className="stat-label">Spent</span>
        <span className="stat-value" id="stat-spent">
          {formatCad(spentCents)}
        </span>
      </div>
      <div className="stat-cell">
        <span className="stat-label">Taps / Rides</span>
        <span className="stat-value" id="stat-rides">
          {rides.length}
        </span>
      </div>
      <div className="stat-cell">
        <span className="stat-label">
          {loadsCents > 0 && paidRides.length === 0 ? 'Loaded' : 'Avg Fare'}
        </span>
        <span className="stat-value" id="stat-avg">
          {loadsCents > 0 && paidRides.length === 0
            ? formatCad(loadsCents)
            : formatCad(avgRideCents)}
        </span>
      </div>
    </section>
  );
}
