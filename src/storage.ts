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

function normalizeStoredEvent(event: PrestoEvent): PrestoEvent {
  if (
    event.category === 'ride' &&
    event.amountCents === 0 &&
    event.tapPhase !== 'tap-off' &&
    !PASS_TYPE_PATTERN.test(event.type || '')
  ) {
    return { ...event, category: 'transfer' };
  }
  return event;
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
      events: parsed.events.filter(isValidEvent).map(normalizeStoredEvent),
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
    event.type,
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
): PrestoEvent {
  if (!prev) return normalizeStoredEvent(incoming);

  const agency =
    incoming.agency !== 'PRESTO' && incoming.agency.trim().length > 0
      ? incoming.agency
      : prev.agency;
  const tapOnLocation = incoming.tapOnLocation || prev.tapOnLocation || null;
  const tapOffLocation = incoming.tapOffLocation || prev.tapOffLocation || null;
  const tapPhase =
    tapOnLocation && tapOffLocation
      ? ('trip' as const)
      : incoming.tapPhase || prev.tapPhase || null;
  const route = incoming.route || prev.route || null;

  const location =
    tapOnLocation && tapOffLocation
      ? `${tapOnLocation} → ${tapOffLocation}`
      : isSpecificLocation(incoming.location, agency)
        ? incoming.location
        : tapOnLocation ||
          tapOffLocation ||
          (isSpecificLocation(prev.location, agency)
            ? prev.location
            : incoming.location || prev.location);

  const rawDetails =
    prev.rawDetails || incoming.rawDetails
      ? {
          ...(prev.rawDetails ?? {}),
          ...(incoming.rawDetails ?? {}),
        }
      : undefined;

  return normalizeStoredEvent({
    ...prev,
    ...incoming,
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

  const seen = new Map<string, PrestoEvent>();
  if (canMerge) {
    for (const ev of existing.events) {
      seen.set(eventSignature(ev), normalizeStoredEvent(ev));
    }
  }
  for (const ev of incoming.events) {
    const sig = eventSignature(ev);
    seen.set(sig, mergeEventRecord(seen.get(sig), ev));
  }

  const mergedEvents = Array.from(seen.values()).sort((a, b) =>
    b.time.localeCompare(a.time),
  );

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
