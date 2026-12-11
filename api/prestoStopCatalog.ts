export interface StopCatalogStore {
  get(key: string): Promise<string | null>;
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number },
  ): Promise<void>;
}

export const ALLOWED_CATALOG_PROVIDER_IDS = new Set<number>([
  1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14,
]);

export const DOMAIN_CATALOG_KEY = 'stops:v1:domain';
export const MAX_ENTRIES_PER_BUCKET = 25_000;
export const L1_TTL_MS = 15 * 60_000;
export const L1_REFRESH_COOLDOWN_MS = 60_000;

export function getAgencyCatalogKey(spId: number): string {
  return `stops:v1:sp:${spId}`;
}

export function isValidCatalogStopId(stopId: number): boolean {
  return Number.isInteger(stopId) && stopId > 0 && stopId < 10_000_000;
}

const NON_STOP_ACTIVITY_RE =
  /^(?:load|reload|refund|top[- ]?up|fare inspection|block event|card activation|purchase|adjustment|presto app|presto website|autoload)\b/i;

function passesBaseStopLabelChecks(clean: string): boolean {
  if (clean.length < 2 || clean.length > 120) return false;
  if (clean.includes('→')) return false;
  if (/^Stop\s*#\s*\d+/i.test(clean)) return false;
  if (NON_STOP_ACTIVITY_RE.test(clean)) return false;
  if (/\S+@\S+\.\S+/.test(clean)) return false;
  if (/https?:\/\//i.test(clean)) return false;
  if (/\d{9,}/.test(clean)) return false;
  return true;
}

export function sanitizeCatalogStopLabel(
  rawLabel: string,
  agencyName: string,
  isGenericLocationLabel: (label: string, agency: string) => boolean,
): string | null {
  const clean = rawLabel.trim().replace(/\s+/g, ' ');
  if (!passesBaseStopLabelChecks(clean)) return null;
  if (isGenericLocationLabel(clean, agencyName)) return null;
  return clean;
}

interface L1BucketEntry {
  map: Map<number, string>;
  loadedAt: number;
}

const l1CatalogCache = new Map<string, L1BucketEntry>();

export function clearSharedStopCatalogMemoryForTests(): void {
  l1CatalogCache.clear();
}

function parseCatalogBucketJson(raw: string | null): Map<number, string> {
  const out = new Map<number, string>();
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return out;
    }
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const stopId = Number(k);
      if (!isValidCatalogStopId(stopId)) continue;
      if (typeof v !== 'string') continue;
      const clean = v.trim().replace(/\s+/g, ' ');
      if (!passesBaseStopLabelChecks(clean)) continue;
      out.set(stopId, clean);
      if (out.size >= MAX_ENTRIES_PER_BUCKET) break;
    }
  } catch {
    return new Map();
  }
  return out;
}

export function serializeCatalogBucketMap(map: Map<number, string>): string {
  const obj: Record<string, string> = {};
  const sortedIds = Array.from(map.keys()).sort((a, b) => a - b);
  for (const id of sortedIds) {
    if (!isValidCatalogStopId(id)) continue;
    const label = map.get(id);
    if (!label) continue;
    obj[String(id)] = label;
    if (Object.keys(obj).length >= MAX_ENTRIES_PER_BUCKET) break;
  }
  return JSON.stringify(obj);
}

export function getCatalogBucketCacheAgeMs(key: string): number | null {
  const entry = l1CatalogCache.get(key);
  return entry ? Date.now() - entry.loadedAt : null;
}

export async function readCatalogBucket(
  store: StopCatalogStore | undefined,
  key: string,
  forceKvRefresh = false,
): Promise<Map<number, string>> {
  const now = Date.now();
  const cached = l1CatalogCache.get(key);
  if (cached && now - cached.loadedAt < L1_TTL_MS) {
    if (!forceKvRefresh || now - cached.loadedAt < L1_REFRESH_COOLDOWN_MS) {
      return new Map(cached.map);
    }
  }

  if (!store) {
    return cached ? new Map(cached.map) : new Map();
  }

  try {
    const raw = await store.get(key);
    const parsed = parseCatalogBucketJson(raw);
    l1CatalogCache.set(key, { map: parsed, loadedAt: Date.now() });
    return new Map(parsed);
  } catch {
    return cached ? new Map(cached.map) : new Map();
  }
}

export async function loadSharedStopCatalogMaps(
  store: StopCatalogStore | undefined,
  spIds: number[],
  options?: { includeDomain?: boolean; forceRefreshSpIds?: Set<number> },
): Promise<{ bySp: Map<number, Map<number, string>>; domain: Map<number, string> }> {
  const validSpIds = Array.from(
    new Set(spIds.filter((id) => ALLOWED_CATALOG_PROVIDER_IDS.has(id))),
  );
  const includeDomain = options?.includeDomain ?? true;
  const forceRefreshSpIds = options?.forceRefreshSpIds;

  const bySp = new Map<number, Map<number, string>>();
  const [spMaps, domain] = await Promise.all([
    Promise.all(
      validSpIds.map(async (spId) => {
        const force = forceRefreshSpIds?.has(spId) ?? false;
        const map = await readCatalogBucket(store, getAgencyCatalogKey(spId), force);
        return [spId, map] as const;
      }),
    ),
    includeDomain
      ? readCatalogBucket(
          store,
          DOMAIN_CATALOG_KEY,
          Boolean(forceRefreshSpIds && forceRefreshSpIds.size > 0),
        )
      : Promise.resolve(new Map<number, string>()),
  ]);

  for (const [spId, map] of spMaps) {
    bySp.set(spId, map);
  }

  return { bySp, domain };
}

function mergeBucketMaps(
  target: Map<number, string>,
  incoming: Map<number, string>,
  allowOverride: boolean,
): boolean {
  let changed = false;
  for (const [id, label] of incoming.entries()) {
    if (!isValidCatalogStopId(id)) continue;
    if (!passesBaseStopLabelChecks(label)) continue;
    const prev = target.get(id);
    if (prev === undefined) {
      if (target.size < MAX_ENTRIES_PER_BUCKET) {
        target.set(id, label);
        changed = true;
      }
    } else if (allowOverride && prev !== label) {
      target.set(id, label);
      changed = true;
    }
  }
  return changed;
}

async function upsertCatalogBucket(
  store: StopCatalogStore | undefined,
  key: string,
  incoming: Map<number, string>,
  allowOverride: boolean,
): Promise<void> {
  if (incoming.size === 0) return;

  const currentL1 = l1CatalogCache.get(key)?.map ?? new Map<number, string>();
  const l1Merged = new Map(currentL1);
  const hasDelta = mergeBucketMaps(l1Merged, incoming, allowOverride);
  if (!hasDelta) {
    return;
  }

  l1CatalogCache.set(key, { map: l1Merged, loadedAt: Date.now() });

  if (!store) return;

  try {
    const existingRaw = await store.get(key);
    const kvMap = parseCatalogBucketJson(existingRaw);
    const kvChanged = mergeBucketMaps(kvMap, incoming, allowOverride);
    if (kvChanged) {
      await store.put(key, serializeCatalogBucketMap(kvMap));
    }
    l1CatalogCache.set(key, { map: kvMap, loadedAt: Date.now() });
  } catch {
    // Non-fatal: sync response still succeeds if KV is unavailable or quota-limited.
  }
}

export async function persistSharedStopCatalogUpdates(
  store: StopCatalogStore | undefined,
  updates: {
    bySp: Map<number, Map<number, string>>;
    domain: Map<number, string>;
    authoritativeDomainOverride?: boolean;
    authoritativeOverrideSpIds?: Set<number>;
  },
): Promise<void> {
  const allowDomainOverride = Boolean(updates.authoritativeDomainOverride);
  const tasks: Array<Promise<void>> = [];

  for (const [spId, spUpdates] of updates.bySp.entries()) {
    if (!ALLOWED_CATALOG_PROVIDER_IDS.has(spId) || spUpdates.size === 0) {
      continue;
    }
    const allowOverride =
      updates.authoritativeOverrideSpIds?.has(spId) ?? false;
    tasks.push(
      upsertCatalogBucket(
        store,
        getAgencyCatalogKey(spId),
        spUpdates,
        allowOverride,
      ),
    );
  }

  if (updates.domain.size > 0) {
    tasks.push(
      upsertCatalogBucket(
        store,
        DOMAIN_CATALOG_KEY,
        updates.domain,
        allowDomainOverride,
      ),
    );
  }

  await Promise.all(tasks);
}
