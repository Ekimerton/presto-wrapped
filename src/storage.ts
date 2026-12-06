import type { PrestoCard, PrestoEvent, StoredDataset, SyncResponse } from './types.ts';

export const STORAGE_KEY = 'presto_wrapped_v1';

function isValidCard(value: unknown): value is PrestoCard {
  if (!value || typeof value !== 'object') return false;
  const c = value as Record<string, unknown>;
  return typeof c.dpan === 'string' && typeof c.visibleCardNumber === 'string';
}

function isValidEvent(value: unknown): value is PrestoEvent {
  if (!value || typeof value !== 'object') return false;
  const e = value as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    typeof e.cardId === 'string' &&
    typeof e.time === 'string' &&
    typeof e.category === 'string'
  );
}

function isValidSyncMeta(value: unknown): value is SyncResponse['meta'] {
  if (!value || typeof value !== 'object') return false;
  const m = value as Record<string, unknown>;
  return typeof m.pagesFetched === 'number' && typeof m.hasMore === 'boolean';
}

const PASS_TYPE_PATTERN = /(?:^|[\s_-])pass(?:es)?(?:$|[\s_-])/i;

const TRANSACTION_TYPE_NAMES: Record<number, string> = {
  1: 'Load Amount',
  2: 'Load Transit Pass',
  3: 'Card Issuance Fee',
  7: 'Refund',
  8: 'Transit Pass Refund',
  10: 'Block Event',
  11: 'Card Setting Change',
  12: 'Card Activation',
  13: 'Purchase',
  14: 'Fare Payment',
  15: 'Transit Pass Payment',
  16: 'Transfer',
  17: 'Fare Inspection',
  19: 'Operations Card Configuration Event',
  20: 'Operations Card Block Event',
  21: 'Device Report',
  22: 'Payment by Card Balance',
  23: 'Payment By Credit',
  25: 'Open Payment Tap',
  26: 'Open Payment Fare Payment Travel',
  27: 'Open Payment Period Pass Travel',
  28: 'Open Payment Free Transfer Travel',
  30: 'Load Fixed Ride Product',
  31: 'Fixed Ride Product Payment',
};

function normalizeEventType(rawType: string): string {
  const trimmed = rawType.trim();
  if (/^\d+$/.test(trimmed)) {
    const mapped = TRANSACTION_TYPE_NAMES[Number(trimmed)];
    if (mapped) return mapped;
  }
  return rawType;
}

function normalizeStoredEvent(event: PrestoEvent): PrestoEvent {
  const normalizedType = normalizeEventType(event.type || '');
  const shouldUpgradeTransfer =
    event.category === 'ride' &&
    event.amountCents === 0 &&
    event.tapPhase !== 'tap-off' &&
    !PASS_TYPE_PATTERN.test(normalizedType);

  if (normalizedType !== event.type || shouldUpgradeTransfer) {
    return {
      ...event,
      type: normalizedType,
      ...(shouldUpgradeTransfer ? { category: 'transfer' as const } : {}),
    };
  }
  return event;
}

function getLocationId(event: PrestoEvent): string | null {
  const raw =
    event.rawDetails?.['deviceInfo.deviceTopology.locationId']?.trim() ?? '';
  if (/^\d+$/.test(raw) && Number(raw) > 0) {
    return String(Number(raw));
  }
  return null;
}

function hasSpecificEventLocation(event: PrestoEvent): boolean {
  return (
    Boolean(event.tapOnLocation) ||
    Boolean(event.tapOffLocation) ||
    isSpecificLocation(event.location, event.agency)
  );
}

interface NormalizedEntry {
  event: PrestoEvent;
  hadNumericType: boolean;
}

function scoreEventRichness(
  event: PrestoEvent,
  hadNumericType: boolean,
): number {
  let score = 0;
  if (hasSpecificEventLocation(event)) score += 4;
  if (event.tapOnLocation && event.tapOffLocation) score += 2;
  if (event.route && event.route.trim()) score += 1;
  if (!hadNumericType) score += 2;
  return score;
}

function mergeRawDetailsRecords(
  fallbackDetails: Record<string, string> | undefined,
  preferredDetails: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!fallbackDetails && !preferredDetails) return undefined;
  const merged: Record<string, string> = { ...(fallbackDetails ?? {}) };
  if (preferredDetails) {
    for (const [key, val] of Object.entries(preferredDetails)) {
      const existingVal = merged[key];
      const isIdField =
        /(?:^|\.)(?:locationid|stopid|vehicleid|vehiclenumber)$/i.test(key);
      if (
        isIdField &&
        existingVal &&
        existingVal.trim() !== '' &&
        existingVal.trim() !== '0' &&
        (val.trim() === '' || val.trim() === '0')
      ) {
        continue;
      }
      merged[key] = val;
    }
  }
  return merged;
}

function healAndDeduplicateEvents(rawEvents: PrestoEvent[]): PrestoEvent[] {
  // Pass 1: Primary dedup by normalized eventSignature
  const seen = new Map<string, NormalizedEntry>();
  for (const rawEv of rawEvents) {
    const hadNumericType = /^\d+$/.test((rawEv.type || '').trim());
    const normalized = normalizeStoredEvent(rawEv);
    const sig = eventSignature(normalized);
    const prev = seen.get(sig);
    if (!prev) {
      seen.set(sig, { event: normalized, hadNumericType });
    } else {
      seen.set(sig, {
        event: mergeEventRecord(
          prev.event,
          normalized,
          prev.hadNumericType,
          hadNumericType,
        ),
        hadNumericType: prev.hadNumericType && hadNumericType,
      });
    }
  }

  // Pass 2: Secondary dedup for legacy tripPrice vs deductedFare / numeric-type twins
  const deduped: NormalizedEntry[] = [];
  const byBalanceKey = new Map<string, number[]>();

  for (const cur of seen.values()) {
    const ev = cur.event;
    if (ev.balanceCents !== null) {
      const balanceKey = [
        ev.cardId,
        ev.time,
        ev.discriminator,
        ev.balanceCents,
      ].join('|');
      const existingIndices = byBalanceKey.get(balanceKey);
      let matchedIdx = -1;
      if (existingIndices) {
        const curHasLoc = hasSpecificEventLocation(ev);
        const curLocId = getLocationId(ev);
        for (const idx of existingIndices) {
          const prev = deduped[idx];
          const prevHasLoc = hasSpecificEventLocation(prev.event);
          const prevLocId = getLocationId(prev.event);
          if (
            prevHasLoc !== curHasLoc ||
            prev.hadNumericType !== cur.hadNumericType ||
            (curLocId !== null && curLocId === prevLocId)
          ) {
            matchedIdx = idx;
            break;
          }
        }
      }

      if (matchedIdx !== -1) {
        const prev = deduped[matchedIdx];
        deduped[matchedIdx] = {
          event: mergeEventRecord(
            prev.event,
            cur.event,
            prev.hadNumericType,
            cur.hadNumericType,
          ),
          hadNumericType: prev.hadNumericType && cur.hadNumericType,
        };
        continue;
      }

      const nextIdx = deduped.length;
      deduped.push(cur);
      if (existingIndices) existingIndices.push(nextIdx);
      else byBalanceKey.set(balanceKey, [nextIdx]);
    } else {
      deduped.push(cur);
    }
  }

  // Pass 3: Client-side learned (agency, locationId) -> resolvedStationName backfill
  const stopLabelCounts = new Map<string, Map<string, number>>();
  for (const { event: ev } of deduped) {
    if (ev.category !== 'ride' && ev.category !== 'transfer') continue;
    const locId = getLocationId(ev);
    if (!locId) continue;

    const rawLabel =
      ev.tapPhase === 'tap-off'
        ? ev.tapOffLocation || (!ev.location.includes('→') ? ev.location : null)
        : ev.tapOnLocation ||
          ev.tapOffLocation ||
          (!ev.location.includes('→') ? ev.location : null);
    if (!rawLabel) continue;
    const clean = rawLabel.trim();
    if (
      !clean ||
      clean.includes('→') ||
      !isSpecificLocation(clean, ev.agency)
    ) {
      continue;
    }
    const key = `${ev.agency.trim().toLowerCase()}:${locId}`;
    let counts = stopLabelCounts.get(key);
    if (!counts) {
      counts = new Map<string, number>();
      stopLabelCounts.set(key, counts);
    }
    counts.set(clean, (counts.get(clean) ?? 0) + 1);
  }

  const learnedStops = new Map<string, string>();
  for (const [key, counts] of stopLabelCounts.entries()) {
    let bestLabel = '';
    let bestCount = 0;
    for (const [label, count] of counts.entries()) {
      if (count > bestCount) {
        bestCount = count;
        bestLabel = label;
      }
    }
    if (bestLabel) {
      learnedStops.set(key, bestLabel);
    }
  }

  const backfilled = deduped.map(({ event: ev }) => {
    if (ev.category !== 'ride' && ev.category !== 'transfer') return ev;
    if (
      ev.tapOnLocation ||
      ev.tapOffLocation ||
      isSpecificLocation(ev.location, ev.agency)
    ) {
      return ev;
    }
    const locId = getLocationId(ev);
    if (!locId) return ev;
    const resolved = learnedStops.get(
      `${ev.agency.trim().toLowerCase()}:${locId}`,
    );
    if (!resolved) return ev;

    if (ev.tapPhase === 'tap-off') {
      return {
        ...ev,
        location: resolved,
        tapOffLocation: resolved,
        tapPhase: 'tap-off' as const,
      };
    }
    return {
      ...ev,
      location: resolved,
      tapOnLocation: resolved,
      tapPhase: 'tap-on' as const,
    };
  });

  // Pass 4: Sort newest-first
  return backfilled.sort((a, b) => b.time.localeCompare(a.time));
}

export function loadStoredDataset(): StoredDataset | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDataset>;
    if (
      !parsed ||
      !Array.isArray(parsed.cards) ||
      !Array.isArray(parsed.events) ||
      typeof parsed.syncedAt !== 'string'
    ) {
      return null;
    }
    return {
      cards: parsed.cards.filter(isValidCard),
      events: healAndDeduplicateEvents(parsed.events.filter(isValidEvent)),
      syncedAt: parsed.syncedAt,
      isDemo: Boolean(parsed.isDemo),
      ...(isValidSyncMeta(parsed.meta) ? { meta: parsed.meta } : {}),
    };
  } catch {
    return null;
  }
}

export function saveStoredDataset(dataset: StoredDataset): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(dataset));
}

export function clearStoredDataset(): void {
  window.localStorage.removeItem(STORAGE_KEY);
}

/**
 * Stable signature used to deduplicate events across repeated syncs even if
 * upstream event ordering, indices, or enriched location metadata change.
 */
export function eventSignature(event: PrestoEvent): string {
  return [
    event.cardId,
    event.time,
    event.discriminator,
    normalizeEventType(event.type || ''),
    event.amountCents ?? '',
    event.balanceCents ?? '',
  ].join('|');
}

function isSpecificLocation(location: string, agency: string): boolean {
  const trimmed = location.trim();
  return (
    trimmed.length > 0 &&
    !/^Stop #\d+(?:\s*\(.+\))?$/i.test(trimmed) &&
    trimmed !== agency &&
    trimmed !== 'PRESTO' &&
    trimmed !== 'PRESTO Load'
  );
}

function mergeEventRecord(
  prev: PrestoEvent | undefined,
  incoming: PrestoEvent,
  prevHadNumericType = false,
  incomingHadNumericType = false,
): PrestoEvent {
  if (!prev) return normalizeStoredEvent(incoming);

  const prevScore = scoreEventRichness(prev, prevHadNumericType);
  const incomingScore = scoreEventRichness(incoming, incomingHadNumericType);
  const preferred = incomingScore >= prevScore ? incoming : prev;
  const fallback = preferred === incoming ? prev : incoming;

  const agency =
    preferred.agency !== 'PRESTO' && preferred.agency.trim().length > 0
      ? preferred.agency
      : fallback.agency !== 'PRESTO' && fallback.agency.trim().length > 0
        ? fallback.agency
        : preferred.agency;
  const tapOnLocation =
    preferred.tapOnLocation || fallback.tapOnLocation || null;
  const tapOffLocation =
    preferred.tapOffLocation || fallback.tapOffLocation || null;
  const tapPhase =
    tapOnLocation && tapOffLocation
      ? ('trip' as const)
      : preferred.tapPhase || fallback.tapPhase || null;
  const route = preferred.route || fallback.route || null;

  const location =
    tapOnLocation && tapOffLocation
      ? `${tapOnLocation} → ${tapOffLocation}`
      : isSpecificLocation(preferred.location, agency)
        ? preferred.location
        : isSpecificLocation(fallback.location, agency)
          ? fallback.location
          : tapOnLocation ||
            tapOffLocation ||
            preferred.location ||
            fallback.location;

  const rawDetails = mergeRawDetailsRecords(
    fallback.rawDetails,
    preferred.rawDetails,
  );

  return normalizeStoredEvent({
    ...fallback,
    ...preferred,
    agency,
    location,
    ...(tapOnLocation ? { tapOnLocation } : { tapOnLocation: null }),
    ...(tapOffLocation ? { tapOffLocation } : { tapOffLocation: null }),
    ...(tapPhase ? { tapPhase } : { tapPhase: null }),
    ...(route ? { route } : { route: null }),
    ...(rawDetails ? { rawDetails } : {}),
  });
}

export function mergeDatasets(
  existing: StoredDataset | null,
  incoming: SyncResponse,
  isDemo = false,
): StoredDataset {
  // Never merge real user cards/events into sample demo data or vice versa.
  const canMerge = existing !== null && existing.isDemo === isDemo;

  const cardMap = new Map<string, PrestoCard>();
  if (canMerge) {
    for (const card of existing.cards) {
      cardMap.set(card.dpan, card);
    }
  }
  for (const card of incoming.cards) {
    const prev = cardMap.get(card.dpan);
    cardMap.set(card.dpan, {
      ...prev,
      ...card,
      balanceCents: card.balanceCents ?? prev?.balanceCents ?? null,
      nickname: card.nickname || prev?.nickname || null,
    });
  }

  const mergedEvents = healAndDeduplicateEvents([
    ...(canMerge ? existing.events : []),
    ...incoming.events,
  ]);

  return {
    cards: Array.from(cardMap.values()),
    events: mergedEvents,
    syncedAt: incoming.syncedAt,
    isDemo,
    ...(incoming.meta ? { meta: incoming.meta } : {}),
  };
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatMoneyFromCents(cents: number | null): string {
  if (cents === null || Number.isNaN(cents)) return '';
  return (cents / 100).toFixed(2);
}

export function maskCardNumber(raw: string): string {
  const compact = raw.replace(/\s+/g, '');
  if (compact.length < 10) return raw;
  const prefix = compact.slice(0, 6);
  const suffix = compact.slice(-3);
  return `${prefix} •••• •••• ${suffix}`;
}

export function formatBalance(cents: number | null): string {
  if (cents === null || Number.isNaN(cents)) return '—';
  return `$${(cents / 100).toFixed(2)}`;
}

export function exportEventsToCsv(events: PrestoEvent[]): string {
  const headers = [
    'Time',
    'Card Number',
    'Agency',
    'Location',
    'Tap On',
    'Tap Off',
    'Route',
    'Category',
    'Type',
    'Amount (CAD)',
    'Balance (CAD)',
  ];
  const rows = events.map((ev) => [
    escapeCsvCell(ev.time),
    escapeCsvCell(ev.cardNumber),
    escapeCsvCell(ev.agency),
    escapeCsvCell(ev.location),
    escapeCsvCell(ev.tapOnLocation ?? ''),
    escapeCsvCell(ev.tapOffLocation ?? ''),
    escapeCsvCell(ev.route ?? ''),
    escapeCsvCell(ev.category),
    escapeCsvCell(ev.type),
    escapeCsvCell(formatMoneyFromCents(ev.amountCents)),
    escapeCsvCell(formatMoneyFromCents(ev.balanceCents)),
  ]);
  return [headers.join(','), ...rows.map((row) => row.join(','))].join('\r\n');
}

export function exportDatasetToJson(dataset: StoredDataset): string {
  return JSON.stringify(dataset, null, 2);
}
