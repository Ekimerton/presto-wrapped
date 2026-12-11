import {
  GO_BUS_ROUTE_NAMES,
  GO_BUS_STOP_ROUTES,
  MIWAY_HUB_ROUTES,
  MIWAY_ROUTE_NAMES,
  MIWAY_STOP_ROUTES,
  MIWAY_STREET_ROUTES,
} from './regionalBusData.ts';
import {
  extractPrimaryStreet,
  normalizeTtcStopText,
} from './ttcRouteLookup.ts';

const YRT_STREET_ROUTES: Readonly<Record<string, readonly string[]>> = {
  'HIGHWAY 7': ['1 HIGHWAY 7'],
  'HWY 7': ['1 HIGHWAY 7'],
  'YONGE ST': ['98 YONGE', '99 YONGE'],
  'BATHURST ST': ['88 BATHURST'],
  'BAYVIEW AVE': ['91 BAYVIEW'],
  'LESLIE ST': ['90 LESLIE'],
  'JANE ST': ['20 JANE'],
  'DUFFERIN ST': ['105 DUFFERIN'],
  'KEELE ST': ['107 KEELE'],
  'WOODBINE AVE': ['24 WOODBINE'],
  'ESNA PARK DR': ['24 WOODBINE'],
  'KENNEDY RD': ['8 KENNEDY'],
  'WARDEN AVE': ['68 WARDEN'],
  'MCCOWAN RD': ['129 MCCOWAN NORTH'],
  'MARKHAM RD': ['102 MARKHAM RD'],
  'MAJOR MACKENZIE DR': ['4 MAJOR MACKENZIE'],
  'MAJOR MACKENZIE DR E': ['4 MAJOR MACKENZIE'],
  'MAJOR MACKENZIE DR W': ['4 MAJOR MACKENZIE'],
  'RUTHERFORD RD': ['85 RUTHERFORD'],
  'CARRVILLE RD': ['85 RUTHERFORD'],
  '16TH AVE': ['16 16TH AVE'],
  'CLARK AVE': ['5 CLARK'],
  'CLARK AVE W': ['5 CLARK'],
  'CLARK AVE E': ['5 CLARK'],
  'CENTRE ST': ['3 THORNHILL'],
  'STEELES AVE': ['77 HIGHWAY 7'],
  'STEELES AVE E': ['77 HIGHWAY 7'],
  'STEELES AVE W': ['77 HIGHWAY 7'],
  'DAVIS DR': ['50 QUEENSWAY'],
  'MULOCK DR': ['55 DAVIS'],
  'GREEN LANE': ['52 HOLLAND LANDING'],
  'WELLINGTON ST': ['33 WELLINGTON'],
  'WELLINGTON ST E': ['33 WELLINGTON'],
  'WELLINGTON ST W': ['33 WELLINGTON'],
  'STOUFFVILLE RD': ['9 9TH LINE'],
};

const BRAMPTON_STREET_ROUTES: Readonly<Record<string, readonly string[]>> = {
  'QUEEN ST': ['501 ZÜM QUEEN', '1 QUEEN'],
  'QUEEN ST E': ['501 ZÜM QUEEN', '1 QUEEN'],
  'QUEEN ST W': ['501 ZÜM QUEEN', '1 QUEEN'],
  'MAIN ST': ['502 ZÜM MAIN', '2 MAIN'],
  'MAIN ST N': ['502 ZÜM MAIN', '2 MAIN'],
  'MAIN ST S': ['502 ZÜM MAIN', '2 MAIN'],
  'HURONTARIO ST': ['502 ZÜM MAIN', '2 MAIN'],
  'BOVAIRD DR': ['505 ZÜM BOVAIRD', '5 BOVAIRD'],
  'BOVAIRD DR E': ['505 ZÜM BOVAIRD', '5 BOVAIRD'],
  'BOVAIRD DR W': ['505 ZÜM BOVAIRD', '5 BOVAIRD'],
  'STEELES AVE': ['511 ZÜM STEELES', '11 STEELES'],
  'STEELES AVE E': ['511 ZÜM STEELES', '11 STEELES'],
  'STEELES AVE W': ['511 ZÜM STEELES', '11 STEELES'],
  'MCLAUGHLIN RD': ['3 MCLAUGHLIN'],
  'CHINGUACOUSY RD': ['4 CHINGUACOUSY'],
  'KENNEDY RD': ['7 KENNEDY'],
  'TORBRAM RD': ['14 TORBRAM'],
  'BRAMALEA RD': ['15 BRAMALEA'],
  'DIXIE RD': ['18 DIXIE'],
  'SANDALWOOD PKWY': ['23 SANDALWOOD'],
  'SANDALWOOD PKWY E': ['23 SANDALWOOD'],
  'SANDALWOOD PKWY W': ['23 SANDALWOOD'],
  'AIRPORT RD': ['30 AIRPORT RD'],
  'WILLIAMS PKWY': ['29 WILLIAMS'],
  'VODDEN ST': ['9 VODDEN'],
  'VODDEN ST E': ['9 VODDEN'],
  'VODDEN ST W': ['9 VODDEN'],
  'CLARK BLVD': ['12 GRENOBLE'],
  'RAY LAWSON BLVD': ['54 COUNTY COURT'],
  'CREDITVIEW RD': ['60 MISSISSAUGA ROAD'],
  'MISSISSAUGA RD': ['60 MISSISSAUGA ROAD'],
};

const CONNECTOR_SPLIT_RE =
  /\s+(?:AT|OPP|NEAR|NORTH OF|SOUTH OF|EAST OF|WEST OF)\s+/;
const STREET_SUFFIX_RE =
  /\s+(?:ST|AVE|RD|BLVD|DR|CRES|CRT|PL|PKWY|TERR|GDNS|SQ|WAY|LANE|TRAIL|GATE|CIR|LINE)(?:\s+([NEWS]))?$/;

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

const MIWAY_STREET_STEM_ROUTES = buildStemMap(MIWAY_STREET_ROUTES);

function parsePipeCodes(value: string | undefined): string[] {
  return value ? value.split('|').filter(Boolean) : [];
}

function formatMiwayRouteLabel(code: string): string {
  const clean = code.trim().toUpperCase();
  const name = MIWAY_ROUTE_NAMES[clean];
  return name ? `${clean} ${name}` : clean;
}

function formatGoBusRouteLabel(code: string): string {
  const clean = code.trim().toUpperCase();
  const name = GO_BUS_ROUTE_NAMES[clean];
  return name ? `${clean} ${name}` : `GO Bus ${clean}`;
}

function lookupStreetMap(
  streetMap: Readonly<Record<string, readonly string[]>>,
  key: string,
): readonly string[] | null {
  if (key in streetMap) return streetMap[key];
  const bare = key.replace(/\s+[NEWS]$/, '').trim();
  if (bare !== key && bare in streetMap) return streetMap[bare];
  return null;
}

function lookupMiwaySegment(segment: string): {
  routes: string[];
  allowDefaultFallback: boolean;
} {
  const norm = normalizeTtcStopText(segment);
  if (!norm) return { routes: [], allowDefaultFallback: false };

  // 1. Direct exact stop override
  const directStop = parsePipeCodes(MIWAY_STOP_ROUTES[norm]);
  if (directStop.length > 0) {
    return {
      routes: directStop.map(formatMiwayRouteLabel),
      allowDefaultFallback: true,
    };
  }

  // 2. Primary street & stem lookup (before swapped cross-street override)
  const primary = extractPrimaryStreet(norm);
  const candidatesToTry = primary
    ? [primary, primary.replace(/\s+[NEWS]$/, '').trim()]
    : [norm, norm.replace(/^\d+[A-Z]?\s+/, '').trim()];

  for (const key of candidatesToTry) {
    if (!key) continue;
    const directStreet = parsePipeCodes(MIWAY_STREET_ROUTES[key]);
    if (directStreet.length > 0) {
      return {
        routes: directStreet.map(formatMiwayRouteLabel),
        allowDefaultFallback: true,
      };
    }
    const stemRoutes = MIWAY_STREET_STEM_ROUTES[key];
    if (stemRoutes && stemRoutes.length > 0) {
      return {
        routes: stemRoutes.map(formatMiwayRouteLabel),
        allowDefaultFallback: true,
      };
    }
  }

  // 3. Swapped exact stop override (when primary street has no match)
  const conn = CONNECTOR_SPLIT_RE.exec(norm);
  if (conn) {
    const a = norm.slice(0, conn.index).trim();
    const b = norm.slice(conn.index + conn[0].length).trim();
    if (a && b) {
      const swapped = parsePipeCodes(MIWAY_STOP_ROUTES[`${b} AT ${a}`]);
      if (swapped.length > 0) {
        return {
          routes: swapped.map(formatMiwayRouteLabel),
          allowDefaultFallback: true,
        };
      }
    }
  }

  // 3. Multi-route hubs/terminals (disambiguate only against high-confidence routes)
  const hubCandidates = [
    norm,
    norm.replace(/\bCITY CENTRE\b/, 'CITY CENTRE TRANSIT TERMINAL'),
  ];
  for (const key of hubCandidates) {
    const hub = parsePipeCodes(MIWAY_HUB_ROUTES[key]);
    if (hub.length > 0) {
      return {
        routes: hub.map(formatMiwayRouteLabel),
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

function lookupCuratedStreetRoutes(
  segment: string,
  streetMap: Readonly<Record<string, readonly string[]>>,
): string[] {
  const norm = normalizeTtcStopText(segment);
  if (!norm) return [];
  const primary = extractPrimaryStreet(norm);
  const candidates = primary
    ? [primary]
    : [norm, norm.replace(/^\d+[A-Z]?\s+/, '').trim()];

  for (const cand of candidates) {
    if (!cand) continue;
    const hit = lookupStreetMap(streetMap, cand);
    if (hit && hit.length > 0) {
      return [...hit];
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

  // 1. MiWay
  if (/miway|mississauga/i.test(agencyLower)) {
    const perSeg = segments
      .map((seg) => lookupMiwaySegment(seg))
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

  // 2. GO Bus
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

  // 3. York Region Transit / Viva
  if (/york|\byrt\b|\bviva\b/i.test(agencyLower)) {
    for (const seg of segments) {
      const vivaMatch = /\bViva\s+(Blue|Orange|Purple|Yellow|Pink|Green|Silver)\b/i.exec(
        seg,
      );
      if (vivaMatch) {
        const lineName = `Viva ${vivaMatch[1][0].toUpperCase()}${vivaMatch[1].slice(1).toLowerCase()}`;
        return { routes: [lineName], allowDefaultFallback: true };
      }
    }
    const perSeg = segments
      .map((seg) => lookupCuratedStreetRoutes(seg, YRT_STREET_ROUTES))
      .filter((arr) => arr.length > 0);
    if (perSeg.length === 0) {
      return { routes: [], allowDefaultFallback: false };
    }
    if (perSeg.length > 1) {
      const intersection = perSeg[0].filter((r) =>
        perSeg.slice(1).every((other) => other.includes(r)),
      );
      if (intersection.length > 0) {
        return { routes: intersection, allowDefaultFallback: true };
      }
    }
    return {
      routes: perSeg[0],
      allowDefaultFallback: perSeg[0].length <= 2,
    };
  }

  // 4. Brampton Transit
  if (/brampton/i.test(agencyLower)) {
    const perSeg = segments
      .map((seg) => lookupCuratedStreetRoutes(seg, BRAMPTON_STREET_ROUTES))
      .filter((arr) => arr.length > 0);
    if (perSeg.length === 0) {
      return { routes: [], allowDefaultFallback: false };
    }
    if (perSeg.length > 1) {
      const intersection = perSeg[0].filter((r) =>
        perSeg.slice(1).every((other) => other.includes(r)),
      );
      if (intersection.length > 0) {
        return { routes: intersection, allowDefaultFallback: true };
      }
    }
    return {
      routes: perSeg[0],
      allowDefaultFallback: perSeg[0].length <= 2,
    };
  }

  return { routes: [], allowDefaultFallback: false };
}
