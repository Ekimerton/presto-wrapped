import {
  BRAMPTON_HUB_ROUTES,
  BRAMPTON_ROUTE_NAMES,
  BRAMPTON_STOP_ROUTES,
  BRAMPTON_STREET_ROUTES,
  BURLINGTON_HUB_ROUTES,
  BURLINGTON_ROUTE_NAMES,
  BURLINGTON_STOP_ROUTES,
  BURLINGTON_STREET_ROUTES,
  DRT_HUB_ROUTES,
  DRT_ROUTE_NAMES,
  DRT_STOP_ROUTES,
  DRT_STREET_ROUTES,
  GO_BUS_ROUTE_NAMES,
  GO_BUS_STOP_ROUTES,
  HSR_HUB_ROUTES,
  HSR_ROUTE_NAMES,
  HSR_STOP_ROUTES,
  HSR_STREET_ROUTES,
  MIWAY_HUB_ROUTES,
  MIWAY_ROUTE_NAMES,
  MIWAY_STOP_ROUTES,
  MIWAY_STREET_ROUTES,
  OAKVILLE_HUB_ROUTES,
  OAKVILLE_ROUTE_NAMES,
  OAKVILLE_STOP_ROUTES,
  OAKVILLE_STREET_ROUTES,
  YRT_HUB_ROUTES,
  YRT_ROUTE_NAMES,
  YRT_STOP_CODE_ROUTES,
  YRT_STOP_ROUTES,
  YRT_STREET_ROUTES,
} from './regionalBusData.ts';
import {
  extractPrimaryStreet,
  normalizeTtcStopText,
} from './ttcRouteLookup.ts';

const CONNECTOR_SPLIT_RE =
  /\s+(?:AT|OPP|NEAR|NORTH OF|SOUTH OF|EAST OF|WEST OF)\s+/;
const STREET_SUFFIX_RE =
  /\s+(?:ST|AVE|RD|BLVD|DR|CRES|CRT|PL|PKWY|TERR|GDNS|SQ|WAY|LANE|TRAIL|GATE|CIR|CIRCLE|LINE)(?:\s+([NEWS]))?$/;
const SYNTHETIC_FALLBACK_STOP_RE = /^Stop #\d+\s*\(.+\)$/i;

function buildStemMap(
  streetMap: Readonly<Record<string, string>>,
): Readonly<Record<string, readonly string[]>> {
  const buckets = new Map<string, Set<string>>();
  for (const [street, packed] of Object.entries(streetMap)) {
    const codes = packed.split('|').filter(Boolean);
    if (codes.length === 0) continue;
    const m = STREET_SUFFIX_RE.exec(street);
    if (!m) continue;
    const base = street.slice(0, m.index).trim();
    if (!base || base.length < 3) continue;
    const keys = m[1] ? [`${base} ${m[1]}`] : [base];
    for (const k of keys) {
      let set = buckets.get(k);
      if (!set) {
        set = new Set<string>();
        buckets.set(k, set);
      }
      for (const c of codes) {
        set.add(c);
      }
    }
  }
  const out: Record<string, string[]> = {};
  for (const [k, set] of buckets.entries()) {
    if (set.size > 0 && set.size <= 3) {
      out[k] = Array.from(set);
    }
  }
  return out;
}

interface RegionalAgencyTables {
  routeNames: Readonly<Record<string, string>>;
  streetRoutes: Readonly<Record<string, string>>;
  streetStemRoutes: Readonly<Record<string, readonly string[]>>;
  stopRoutes: Readonly<Record<string, string>>;
  hubRoutes: Readonly<Record<string, string>>;
  stopCodeRoutes?: Readonly<Record<string, string>>;
  hubAliases?: (norm: string) => string[];
  defaultNamePrefix?: string;
}

const AGENCY_TABLES: Readonly<Record<string, RegionalAgencyTables>> = {
  miway: {
    routeNames: MIWAY_ROUTE_NAMES,
    streetRoutes: MIWAY_STREET_ROUTES,
    streetStemRoutes: buildStemMap(MIWAY_STREET_ROUTES),
    stopRoutes: MIWAY_STOP_ROUTES,
    hubRoutes: MIWAY_HUB_ROUTES,
    hubAliases: (norm) => [
      norm.replace(/\bCITY CENTRE\b/, 'CITY CENTRE TRANSIT TERMINAL'),
    ],
  },
  yrt: {
    routeNames: YRT_ROUTE_NAMES,
    streetRoutes: YRT_STREET_ROUTES,
    streetStemRoutes: buildStemMap(YRT_STREET_ROUTES),
    stopRoutes: YRT_STOP_ROUTES,
    hubRoutes: YRT_HUB_ROUTES,
    stopCodeRoutes: YRT_STOP_CODE_ROUTES,
  },
  brampton: {
    routeNames: BRAMPTON_ROUTE_NAMES,
    streetRoutes: BRAMPTON_STREET_ROUTES,
    streetStemRoutes: buildStemMap(BRAMPTON_STREET_ROUTES),
    stopRoutes: BRAMPTON_STOP_ROUTES,
    hubRoutes: BRAMPTON_HUB_ROUTES,
  },
  drt: {
    routeNames: DRT_ROUTE_NAMES,
    streetRoutes: DRT_STREET_ROUTES,
    streetStemRoutes: buildStemMap(DRT_STREET_ROUTES),
    stopRoutes: DRT_STOP_ROUTES,
    hubRoutes: DRT_HUB_ROUTES,
    defaultNamePrefix: 'Route',
  },
  oakville: {
    routeNames: OAKVILLE_ROUTE_NAMES,
    streetRoutes: OAKVILLE_STREET_ROUTES,
    streetStemRoutes: buildStemMap(OAKVILLE_STREET_ROUTES),
    stopRoutes: OAKVILLE_STOP_ROUTES,
    hubRoutes: OAKVILLE_HUB_ROUTES,
  },
  burlington: {
    routeNames: BURLINGTON_ROUTE_NAMES,
    streetRoutes: BURLINGTON_STREET_ROUTES,
    streetStemRoutes: buildStemMap(BURLINGTON_STREET_ROUTES),
    stopRoutes: BURLINGTON_STOP_ROUTES,
    hubRoutes: BURLINGTON_HUB_ROUTES,
  },
  hsr: {
    routeNames: HSR_ROUTE_NAMES,
    streetRoutes: HSR_STREET_ROUTES,
    streetStemRoutes: buildStemMap(HSR_STREET_ROUTES),
    stopRoutes: HSR_STOP_ROUTES,
    hubRoutes: HSR_HUB_ROUTES,
  },
};

function detectRegionalAgencyKey(agency: string): string | null {
  const lower = agency.trim().toLowerCase();
  if (/miway|mississauga/i.test(lower)) return 'miway';
  if (/york|\byrt\b|\bviva\b/i.test(lower)) return 'yrt';
  if (/brampton/i.test(lower)) return 'brampton';
  if (/durham|\bdrt\b/i.test(lower)) return 'drt';
  if (/oakville/i.test(lower)) return 'oakville';
  if (/burlington/i.test(lower)) return 'burlington';
  if (/hamilton|\bhsr\b/i.test(lower)) return 'hsr';
  return null;
}

function parsePipeCodes(value: string | undefined): string[] {
  return value ? value.split('|').filter(Boolean) : [];
}

function formatVivaLine(color: string): string {
  const c = color.trim().toLowerCase();
  return `Viva ${c[0].toUpperCase()}${c.slice(1)}`;
}

function formatAgencyRouteLabel(
  code: string,
  tables: RegionalAgencyTables,
): string {
  const clean = code.trim().toUpperCase();
  const vivaMatch = /^VIVA\s+(BLUE|ORANGE|PURPLE|YELLOW|PINK|GREEN|SILVER)$/i.exec(
    clean,
  );
  if (vivaMatch) {
    return formatVivaLine(vivaMatch[1]);
  }
  const directName = tables.routeNames[clean];
  if (directName) return `${clean} ${directName}`;
  const branchMatch = /^(\d{1,3})([A-Z])$/.exec(clean);
  if (branchMatch) {
    const baseName = tables.routeNames[branchMatch[1]];
    if (baseName) return `${clean} ${baseName}`;
  }
  if (tables.defaultNamePrefix && /^\d+[A-Z]?$/.test(clean)) {
    return `${tables.defaultNamePrefix} ${clean}`;
  }
  return clean;
}

function formatGoBusRouteLabel(code: string): string {
  const clean = code.trim().toUpperCase();
  const name = GO_BUS_ROUTE_NAMES[clean];
  return name ? `${clean} ${name}` : `GO Bus ${clean}`;
}

export function expandBareRegionalRouteCode(
  raw: string,
  agency: string,
): string {
  const clean = raw.trim();
  if (!clean) return clean;

  const agencyLower = agency.trim().toLowerCase();
  const stripped = clean
    .replace(/^(?:route|bus|rte)\s*#?\s*/i, '')
    .trim();

  if (
    agencyLower.includes('go transit') ||
    /^go(?:\s+(?:rail|bus))?$/.test(agencyLower)
  ) {
    const goMatch = /^0*(\d{1,3})([A-Z]?)$/i.exec(stripped);
    if (goMatch) {
      return formatGoBusRouteLabel(
        `${Number(goMatch[1])}${goMatch[2].toUpperCase()}`,
      );
    }
    return clean;
  }

  const agencyKey = detectRegionalAgencyKey(agency);
  if (!agencyKey) return clean;
  const tables = AGENCY_TABLES[agencyKey];

  if (agencyKey === 'yrt') {
    const vivaOnly =
      /^(?:viva\s+)?(blue|orange|purple|yellow|pink|green|silver)(?:\s+[a-z0-9])?$/i.exec(
        stripped,
      );
    if (vivaOnly) {
      return formatVivaLine(vivaOnly[1]);
    }
  }

  const codeMatch = /^0*(\d{1,3})([A-Z]?)$/i.exec(stripped);
  if (codeMatch) {
    const num = Number(codeMatch[1]);
    if (num > 0) {
      const code = `${num}${codeMatch[2].toUpperCase()}`;
      return formatAgencyRouteLabel(code, tables);
    }
  }

  return clean;
}

function lookupAgencySegment(
  segment: string,
  tables: RegionalAgencyTables,
): { routes: string[]; allowDefaultFallback: boolean } {
  const trimmed = segment.trim();
  if (!trimmed) return { routes: [], allowDefaultFallback: false };

  // 1. Direct YRT stop-code match (ignore synthetic fallback strings like Stop #12345 (YRT))
  if (tables.stopCodeRoutes && !SYNTHETIC_FALLBACK_STOP_RE.test(trimmed)) {
    const stopCodeMatch = /\bSTOP\s*#?\s*(\d{3,5})\b/i.exec(trimmed);
    if (stopCodeMatch) {
      const codeRoutes = parsePipeCodes(tables.stopCodeRoutes[stopCodeMatch[1]]);
      if (codeRoutes.length > 0) {
        return {
          routes: codeRoutes.map((c) => formatAgencyRouteLabel(c, tables)),
          allowDefaultFallback: true,
        };
      }
    }
  }

  const norm = normalizeTtcStopText(trimmed);
  if (!norm) return { routes: [], allowDefaultFallback: false };

  // 2. Direct exact stop override
  const directStop = parsePipeCodes(tables.stopRoutes[norm]);
  if (directStop.length > 0) {
    return {
      routes: directStop.map((c) => formatAgencyRouteLabel(c, tables)),
      allowDefaultFallback: true,
    };
  }

  // 3. Primary street, stripped-suffix & stem lookup
  const primary = extractPrimaryStreet(norm);
  const baseCandidates = primary
    ? [primary, primary.replace(/\s+[NEWS]$/, '').trim()]
    : [norm, norm.replace(/^\d+[A-Z]?\s+/, '').trim()];

  const candidatesToTry: string[] = [];
  const seenCand = new Set<string>();
  const addCand = (val: string) => {
    if (val && !seenCand.has(val)) {
      seenCand.add(val);
      candidatesToTry.push(val);
    }
  };
  for (const cand of baseCandidates) {
    addCand(cand);
    const stripped = cand.replace(STREET_SUFFIX_RE, '').trim();
    if (stripped && stripped.length >= 3 && stripped !== cand) {
      addCand(stripped);
    }
  }

  for (const key of candidatesToTry) {
    const directStreet = parsePipeCodes(tables.streetRoutes[key]);
    if (directStreet.length > 0) {
      return {
        routes: directStreet.map((c) => formatAgencyRouteLabel(c, tables)),
        allowDefaultFallback: true,
      };
    }
    const stemRoutes = tables.streetStemRoutes[key];
    if (stemRoutes && stemRoutes.length > 0) {
      return {
        routes: stemRoutes.map((c) => formatAgencyRouteLabel(c, tables)),
        allowDefaultFallback: true,
      };
    }
  }

  // 4. Swapped exact stop override (when primary street has no match)
  const conn = CONNECTOR_SPLIT_RE.exec(norm);
  if (conn) {
    const a = norm.slice(0, conn.index).trim();
    const b = norm.slice(conn.index + conn[0].length).trim();
    if (a && b) {
      const swapped = parsePipeCodes(tables.stopRoutes[`${b} AT ${a}`]);
      if (swapped.length > 0) {
        return {
          routes: swapped.map((c) => formatAgencyRouteLabel(c, tables)),
          allowDefaultFallback: true,
        };
      }
    }
  }

  // 5. Multi-route hubs/terminals (disambiguate against higher-confidence routes)
  const hubCandidates = [
    norm,
    ...(tables.hubAliases ? tables.hubAliases(norm) : []),
  ];
  for (const key of hubCandidates) {
    const hub = parsePipeCodes(tables.hubRoutes[key]);
    if (hub.length > 0) {
      return {
        routes: hub.map((c) => formatAgencyRouteLabel(c, tables)),
        allowDefaultFallback: false,
      };
    }
  }

  return { routes: [], allowDefaultFallback: false };
}

function getGoStopKeyCandidates(segment: string): string[] {
  const norm = normalizeTtcStopText(segment);
  if (!norm) return [];
  const keys = new Set<string>([norm]);
  const squareShort = norm.replace(/\bSQUARE\b/g, 'SQ');
  keys.add(squareShort);

  const suffixesToStrip = [
    /\s+BUS\s+TERMINAL$/,
    /\s+TRANSIT\s+TERMINAL$/,
    /\s+TERMINAL$/,
    /\s+GO\s+BUS$/,
    /\s+GO\s+STATION$/,
    /\s+STATION$/,
    /\s+GO$/,
  ];
  for (const base of [norm, squareShort]) {
    let cur = base;
    for (const re of suffixesToStrip) {
      const next = cur.replace(re, '').trim();
      if (next && next !== cur) {
        keys.add(next);
        keys.add(`${next} GO`);
        keys.add(`${next} BUS TERMINAL`);
        cur = next;
      }
    }
  }
  return Array.from(keys);
}

function lookupGoBusSegment(segment: string): string[] {
  for (const key of getGoStopKeyCandidates(segment)) {
    const codes = parsePipeCodes(GO_BUS_STOP_ROUTES[key]);
    if (codes.length > 0) {
      return codes;
    }
  }
  return [];
}

export function getRegionalBusRouteCandidates(
  agency: string,
  stopLabel: string,
): { routes: string[]; allowDefaultFallback: boolean } {
  const agencyLower = agency.trim().toLowerCase();
  const segments = stopLabel
    .split('→')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) {
    return { routes: [], allowDefaultFallback: false };
  }

  // 1. GO Bus
  if (
    agencyLower.includes('go transit') ||
    /^go(?:\s+(?:rail|bus))?$/.test(agencyLower)
  ) {
    const perSeg = segments
      .map((seg) => lookupGoBusSegment(seg))
      .filter((arr) => arr.length > 0);
    if (perSeg.length === 0) {
      return { routes: [], allowDefaultFallback: false };
    }
    if (perSeg.length > 1) {
      const intersection = perSeg[0].filter((c) =>
        perSeg.slice(1).every((other) => other.includes(c)),
      );
      if (intersection.length > 0) {
        return {
          routes: intersection.map(formatGoBusRouteLabel),
          allowDefaultFallback: intersection.length <= 2,
        };
      }
    }
    return {
      routes: perSeg[0].map(formatGoBusRouteLabel),
      allowDefaultFallback: perSeg[0].length === 1,
    };
  }

  // 2. GTA / Hamilton municipal bus agencies (MiWay, YRT/Viva, Brampton, DRT, Oakville, Burlington, HSR)
  const agencyKey = detectRegionalAgencyKey(agency);
  if (!agencyKey) {
    return { routes: [], allowDefaultFallback: false };
  }

  if (agencyKey === 'yrt') {
    for (const seg of segments) {
      const vivaMatch =
        /\bViva\s+(Blue|Orange|Purple|Yellow|Pink|Green|Silver)\b/i.exec(seg);
      if (vivaMatch) {
        return {
          routes: [formatVivaLine(vivaMatch[1])],
          allowDefaultFallback: true,
        };
      }
    }
  }

  const tables = AGENCY_TABLES[agencyKey];
  const perSeg = segments
    .map((seg) => lookupAgencySegment(seg, tables))
    .filter((r) => r.routes.length > 0);
  if (perSeg.length === 0) {
    return { routes: [], allowDefaultFallback: false };
  }
  if (perSeg.length > 1) {
    const intersection = perSeg[0].routes.filter((r) =>
      perSeg.slice(1).every((other) => other.routes.includes(r)),
    );
    if (intersection.length > 0) {
      return {
        routes: intersection,
        allowDefaultFallback:
          intersection.length <= 2 || perSeg[0].allowDefaultFallback,
      };
    }
  }
  return perSeg[0];
}
