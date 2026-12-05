import { useState } from 'react';
import { maskCardNumber } from '../storage.ts';
import type { PrestoEvent } from '../types.ts';

interface ActivityListProps {
  events: PrestoEvent[];
  hasActiveFilters: boolean;
  onResetFilters: () => void;
}

interface DayGroup {
  dayKey: string;
  label: string;
  spentCents: number;
  items: PrestoEvent[];
}

function getAgencyMeta(
  agency: string,
  category: PrestoEvent['category'],
): { abbr: string; shortName: string; badgeClass: string } {
  if (category === 'load') {
    return { abbr: '+$', shortName: 'PRESTO Load', badgeClass: 'agency-load' };
  }
  const lower = agency.toLowerCase();
  if (lower.includes('toronto transit') || lower === 'ttc') {
    return { abbr: 'TTC', shortName: 'TTC', badgeClass: 'agency-ttc' };
  }
  if (lower.includes('go transit')) {
    return { abbr: 'GO', shortName: 'GO Transit', badgeClass: 'agency-go' };
  }
  if (lower.includes('up express')) {
    return { abbr: 'UP', shortName: 'UP Express', badgeClass: 'agency-up' };
  }
  if (lower.includes('miway') || lower.includes('mississauga')) {
    return { abbr: 'MW', shortName: 'MiWay', badgeClass: 'agency-miway' };
  }
  if (lower.includes('york') || lower === 'yrt') {
    return { abbr: 'YRT', shortName: 'YRT', badgeClass: 'agency-up' };
  }
  if (lower.includes('oc transpo')) {
    return { abbr: 'OC', shortName: 'OC Transpo', badgeClass: 'agency-ttc' };
  }
  const letters = agency
    .split(/\s+/)
    .map((w) => w[0] || '')
    .join('')
    .slice(0, 3)
    .toUpperCase();
  return {
    abbr: letters || 'PR',
    shortName: agency,
    badgeClass: 'agency-default',
  };
}

function formatDayLabel(iso: string): { dayKey: string; label: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return { dayKey: iso.slice(0, 10), label: iso.slice(0, 10) };
  }
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const dayKey = `${yyyy}-${mm}-${dd}`;

  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  const yestKey = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(yest.getDate()).padStart(2, '0')}`;

  if (dayKey === todayKey) return { dayKey, label: 'Today' };
  if (dayKey === yestKey) return { dayKey, label: 'Yesterday' };

  const label = new Intl.DateTimeFormat('en-CA', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  }).format(date);

  return { dayKey, label };
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-CA', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function formatFullTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-CA', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function formatAmountDisplay(ev: PrestoEvent): {
  text: string;
  cls: string;
} {
  if (ev.amountCents === null) {
    return { text: '—', cls: '' };
  }
  if (ev.category === 'load') {
    return {
      text: `+$${(Math.abs(ev.amountCents) / 100).toFixed(2)}`,
      cls: 'is-load',
    };
  }
  if (ev.amountCents === 0) {
    return { text: '$0.00', cls: 'is-free' };
  }
  return {
    text: `-$${(Math.abs(ev.amountCents) / 100).toFixed(2)}`,
    cls: '',
  };
}

function groupByDay(events: PrestoEvent[]): DayGroup[] {
  const map = new Map<string, DayGroup>();
  for (const ev of events) {
    const { dayKey, label } = formatDayLabel(ev.time);
    let group = map.get(dayKey);
    if (!group) {
      group = { dayKey, label, spentCents: 0, items: [] };
      map.set(dayKey, group);
    }
    group.items.push(ev);
    if (
      (ev.category === 'ride' || ev.category === 'transfer') &&
      (ev.amountCents ?? 0) > 0
    ) {
      group.spentCents += ev.amountCents ?? 0;
    }
  }
  return Array.from(map.values());
}

export function ActivityList({
  events,
  hasActiveFilters,
  onResetFilters,
}: ActivityListProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (events.length === 0) {
    return (
      <div className="panel empty-box">
        <h3>No matching trips</h3>
        <p>
          {hasActiveFilters
            ? 'Try widening your date range, category, or search term.'
            : 'No activity has been recorded on this card yet.'}
        </p>
        {hasActiveFilters ? (
          <button
            id="reset-filters-btn"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onResetFilters}
          >
            Reset filters
          </button>
        ) : null}
      </div>
    );
  }

  const dayGroups = groupByDay(events);

  return (
    <div className="timeline" role="region" aria-label="Trip history timeline">
      {dayGroups.map((group) => (
        <section key={group.dayKey} className="day-group">
          <div className="day-header">
            <span>{group.label}</span>
            {group.spentCents > 0 ? (
              <span className="day-total">
                -${(group.spentCents / 100).toFixed(2)}
              </span>
            ) : null}
          </div>

          <div className="day-list">
            {group.items.map((ev, index) => {
              const isExpanded = expandedId === ev.id;
              const agency = getAgencyMeta(ev.agency, ev.category);
              const amount = formatAmountDisplay(ev);
              const detailId = `event-detail-${group.dayKey}-${index}`;

              return (
                <div key={ev.id} className="event-item">
                  <button
                    type="button"
                    className="event-row"
                    aria-expanded={isExpanded}
                    aria-controls={detailId}
                    onClick={() =>
                      setExpandedId((prev) => (prev === ev.id ? null : ev.id))
                    }
                  >
                    <div className="event-left">
                      <span
                        className={`agency-badge ${agency.badgeClass}`}
                        aria-hidden="true"
                      >
                        {agency.abbr}
                      </span>
                      <div className="event-main">
                        <div className="event-location">
                          {ev.tapOnLocation && ev.tapOffLocation ? (
                            <>
                              {ev.tapOnLocation}
                              <span
                                className="route-arrow"
                                aria-hidden="true"
                              >
                                {' '}
                                →{' '}
                              </span>
                              {ev.tapOffLocation}
                            </>
                          ) : (
                            ev.location
                          )}
                        </div>
                        <div className="event-sub">
                          <span className="mono">{formatTime(ev.time)}</span>
                          <span>·</span>
                          <span>{agency.shortName}</span>
                          {ev.route &&
                          !(
                            ev.tapOnLocation && ev.tapOffLocation
                              ? `${ev.tapOnLocation} ${ev.tapOffLocation}`
                              : ev.location
                          )
                            .toLowerCase()
                            .includes(ev.route.toLowerCase()) ? (
                            <>
                              <span>·</span>
                              <span>{ev.route}</span>
                            </>
                          ) : null}
                          {ev.tapPhase === 'trip' ? (
                            <span className="cat-tag cat-trip">
                              Tap On → Off
                            </span>
                          ) : null}
                          {ev.tapPhase === 'tap-on' ? (
                            <span className="cat-tag cat-tapon">Tap On</span>
                          ) : null}
                          {ev.tapPhase === 'tap-off' ? (
                            <span className="cat-tag cat-tapoff">Tap Off</span>
                          ) : null}
                          {ev.category === 'transfer' ? (
                            <span className="cat-tag cat-transfer">Transfer</span>
                          ) : null}
                          {ev.category === 'load' ? (
                            <span className="cat-tag cat-load">{ev.type}</span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="event-right">
                      <div className={`event-amount ${amount.cls}`}>
                        {amount.text}
                      </div>
                      {ev.balanceCents !== null ? (
                        <div className="event-balance">
                          Bal ${(ev.balanceCents / 100).toFixed(2)}
                        </div>
                      ) : null}
                    </div>
                  </button>

                  {isExpanded ? (
                    <div id={detailId} className="event-details">
                      {ev.category === 'ride' || ev.category === 'transfer' ? (
                        <>
                          <div className="detail-item">
                            <span className="detail-label">Tap On</span>
                            <span className="detail-val">
                              {ev.tapOnLocation || 'Not listed in API'}
                            </span>
                          </div>
                          <div className="detail-item">
                            <span className="detail-label">Tap Off</span>
                            <span className="detail-val">
                              {ev.tapOffLocation ||
                                (ev.agency === 'GO Transit' ||
                                ev.agency === 'UP Express'
                                  ? 'No tap-off recorded'
                                  : ev.category === 'ride'
                                    ? 'Flat fare / no tap-off'
                                    : '—')}
                            </span>
                          </div>
                          {ev.route ? (
                            <div className="detail-item">
                              <span className="detail-label">Route</span>
                              <span className="detail-val">{ev.route}</span>
                            </div>
                          ) : null}
                        </>
                      ) : null}
                      <div className="detail-item">
                        <span className="detail-label">Agency</span>
                        <span className="detail-val">{ev.agency}</span>
                      </div>
                      <div className="detail-item">
                        <span className="detail-label">Timestamp</span>
                        <span className="detail-val mono">
                          {formatFullTimestamp(ev.time)}
                        </span>
                      </div>
                      <div className="detail-item">
                        <span className="detail-label">Type</span>
                        <span className="detail-val">{ev.type}</span>
                      </div>
                      <div className="detail-item">
                        <span className="detail-label">Card</span>
                        <span className="detail-val mono">
                          {maskCardNumber(ev.cardNumber)}
                        </span>
                      </div>
                      <div className="detail-item">
                        <span className="detail-label">Post-Tap Balance</span>
                        <span className="detail-val mono">
                          {ev.balanceCents !== null
                            ? `$${(ev.balanceCents / 100).toFixed(2)}`
                            : 'Unavailable'}
                        </span>
                      </div>
                      {ev.rawDetails &&
                      Object.keys(ev.rawDetails).length > 0 ? (
                        <div className="detail-item detail-item-full">
                          <details className="raw-details">
                            <summary>Inspect raw PRESTO fields</summary>
                            <dl className="raw-details-grid mono">
                              {Object.entries(ev.rawDetails).map(
                                ([key, val]) => (
                                  <div key={key} className="raw-detail-row">
                                    <dt>{key}</dt>
                                    <dd>{val}</dd>
                                  </div>
                                ),
                              )}
                            </dl>
                          </details>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
