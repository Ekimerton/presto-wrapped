import staticStopCatalogJson from './prestoStopCatalog.json' with { type: 'json' };

export const ALLOWED_CATALOG_PROVIDER_IDS = new Set<number>([
  1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14,
]);

export const MAX_ENTRIES_PER_BUCKET = 25_000;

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

function parseBundledStopCatalog(
  raw: unknown,
): ReadonlyMap<number, ReadonlyMap<number, string>> {
  const catalog = new Map<number, ReadonlyMap<number, string>>();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return catalog;
  }

  for (const [spKey, rawBucket] of Object.entries(
    raw as Record<string, unknown>,
  )) {
    const spId = Number(spKey);
    if (!Number.isInteger(spId) || !ALLOWED_CATALOG_PROVIDER_IDS.has(spId)) {
      continue;
    }
    if (!rawBucket || typeof rawBucket !== 'object' || Array.isArray(rawBucket)) {
      continue;
    }
    const bucket = new Map<number, string>();
    for (const [stopKey, rawVal] of Object.entries(
      rawBucket as Record<string, unknown>,
    )) {
      const stopId = Number(stopKey);
      if (!isValidCatalogStopId(stopId) || typeof rawVal !== 'string') {
        continue;
      }
      const clean = rawVal.trim().replace(/\s+/g, ' ');
      if (!passesBaseStopLabelChecks(clean)) continue;
      bucket.set(stopId, clean);
      if (bucket.size >= MAX_ENTRIES_PER_BUCKET) break;
    }
    if (bucket.size > 0) {
      catalog.set(spId, bucket);
    }
  }

  return catalog;
}

const STATIC_STOP_CATALOG: ReadonlyMap<number, ReadonlyMap<number, string>> =
  parseBundledStopCatalog(staticStopCatalogJson);

const runtimeStopsBySp = new Map<number, Map<number, string>>();
const runtimeDomainStops = new Map<number, string>();

export function getBundledStopCatalog(): ReadonlyMap<
  number,
  ReadonlyMap<number, string>
> {
  return STATIC_STOP_CATALOG;
}

export function clearRuntimeStopCatalogForTests(): void {
  runtimeStopsBySp.clear();
  runtimeDomainStops.clear();
}

export function getRuntimeStopCatalogMaps(
  spIds: number[],
  staticCatalog: ReadonlyMap<
    number,
    ReadonlyMap<number, string>
  > = STATIC_STOP_CATALOG,
): { bySp: Map<number, Map<number, string>>; domain: Map<number, string> } {
  const validSpIds = Array.from(
    new Set(spIds.filter((id) => ALLOWED_CATALOG_PROVIDER_IDS.has(id))),
  );
  const bySp = new Map<number, Map<number, string>>();

  for (const spId of validSpIds) {
    const staticMap = staticCatalog.get(spId);
    const runtimeMap = runtimeStopsBySp.get(spId);
    if (
      (!staticMap || staticMap.size === 0) &&
      (!runtimeMap || runtimeMap.size === 0)
    ) {
      bySp.set(spId, new Map());
      continue;
    }
    const merged = new Map<number, string>();
    if (staticMap) {
      for (const [k, v] of staticMap.entries()) {
        merged.set(k, v);
      }
    }
    if (runtimeMap) {
      for (const [k, v] of runtimeMap.entries()) {
        if (!merged.has(k)) {
          merged.set(k, v);
        } else {
          // Runtime authoritative updates can refine static values within the isolate
          merged.set(k, v);
        }
      }
    }
    bySp.set(spId, merged);
  }

  return {
    bySp,
    domain: new Map(runtimeDomainStops),
  };
}

function mergeBucketMaps(
  target: Map<number, string>,
  incoming: Map<number, string>,
  allowOverride: boolean,
): void {
  for (const [id, label] of incoming.entries()) {
    if (!isValidCatalogStopId(id)) continue;
    if (!passesBaseStopLabelChecks(label)) continue;
    const prev = target.get(id);
    if (prev === undefined) {
      if (target.size < MAX_ENTRIES_PER_BUCKET) {
        target.set(id, label);
      }
    } else if (allowOverride && prev !== label) {
      target.set(id, label);
    }
  }
}

export function recordRuntimeStopCatalogUpdates(updates: {
  bySp: Map<number, Map<number, string>>;
  domain: Map<number, string>;
  authoritativeDomainOverride?: boolean;
  authoritativeOverrideSpIds?: Set<number>;
}): void {
  for (const [spId, spUpdates] of updates.bySp.entries()) {
    if (!ALLOWED_CATALOG_PROVIDER_IDS.has(spId) || spUpdates.size === 0) {
      continue;
    }
    let target = runtimeStopsBySp.get(spId);
    if (!target) {
      target = new Map<number, string>();
      runtimeStopsBySp.set(spId, target);
    }
    const allowOverride =
      updates.authoritativeOverrideSpIds?.has(spId) ?? false;
    mergeBucketMaps(target, spUpdates, allowOverride);
  }

  if (updates.domain.size > 0) {
    mergeBucketMaps(
      runtimeDomainStops,
      updates.domain,
      Boolean(updates.authoritativeDomainOverride),
    );
  }
}
