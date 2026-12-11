import {
  TTC_BUS_STATION_ROUTES,
  TTC_BUS_STOP_ROUTES,
  TTC_BUS_STREET_ROUTES,
  TTC_ROUTE_NAMES,
  TTC_STREETCAR_ONLY_STOPS,
  TTC_STREETCAR_STOP_ROUTES,
} from './ttcRouteData.ts';

const CONNECTOR_SPLIT_RE =
  /\s+(?:AT|OPP|NEAR|NORTH OF|SOUTH OF|EAST OF|WEST OF)\s+/;

const TTC_STREETCAR_ONLY_STOPS_SET = new Set(TTC_STREETCAR_ONLY_STOPS);

const PERMANENT_STREETCAR_LOOPS: Readonly<Record<string, readonly string[]>> = {
  'DISTILLERY LOOP': ['504'],
  'DUFFERIN GATE LOOP': ['504'],
  'NEVILLE PARK LOOP': ['501'],
  'BINGHAM LOOP': ['503'],
  'HIGH PARK LOOP': ['506'],
  'LONG BRANCH LOOP': ['507'],
  'KIPLING LOOP': ['507'],
  'QUEENS QUAY LOOP': ['510'],
  'SPADINA STATION LOOP': ['510'],
  'SPADINA STATION': ['510'],
  'BATHURST STATION LOOP': ['511'],
  'BATHURST STATION': ['511'],
  'WOLSELEY LOOP': ['511'],
  'GUNNS LOOP': ['512'],
  'EARLSCOURT LOOP': ['512'],
  'ST CLAIR STATION LOOP': ['512'],
  'ST CLAIR WEST STATION LOOP': ['512'],
  'ST CLAIR W STATION LOOP': ['512'],
  'ST CLAIR STATION': ['512'],
  'ST CLAIR WEST STATION': ['512'],
  'ST CLAIR W STATION': ['512'],
  'UNION STATION LOOP': ['510', '509'],
  'UNION STATION': ['510', '509'],
  'EXHIBITION LOOP': ['511', '509'],
  'BROADVIEW STATION LOOP': ['504', '505'],
  'BROADVIEW STATION': ['504', '505'],
  'DUNDAS WEST STATION LOOP': ['504', '505'],
  'DUNDAS W STATION LOOP': ['504', '505'],
  'DUNDAS WEST STATION': ['504', '505'],
  'DUNDAS W STATION': ['504', '505'],
  'HUMBER LOOP': ['501', '507'],
  'MAIN STREET STATION': ['506'],
  'MAIN ST STATION': ['506'],
};

const PERMANENT_STREETCAR_CORRIDORS: Readonly<
  Record<string, readonly string[]>
> = {
  'KING ST W': ['504'],
  'KING ST E': ['504'],
  'KING ST': ['504'],
  'CHERRY ST': ['504'],
  'SUMACH ST': ['504'],
  'RONCESVALLES AVE': ['504'],
  'QUEEN ST W': ['501'],
  'QUEEN ST E': ['501'],
  'QUEEN ST': ['501'],
  'THE QUEENSWAY': ['501'],
  'ADELAIDE ST W': ['501'],
  'RICHMOND ST W': ['501'],
  'YORK ST': ['501'],
  'CHURCH ST': ['501'],
  'KINGSTON RD': ['503'],
  'BINGHAM AVE': ['503'],
  'DUNDAS ST W': ['505'],
  'DUNDAS ST E': ['505'],
  'DUNDAS ST': ['505'],
  'CARLTON ST': ['506'],
  'COLLEGE ST': ['506'],
  'GERRARD ST E': ['506'],
  'HOWARD PARK AVE': ['506'],
  'PARLIAMENT ST': ['506'],
  'MAIN ST': ['506'],
  'SPADINA AVE': ['510'],
  'BATHURST ST': ['511'],
  'ST CLAIR AVE W': ['512'],
  'ST CLAIR AVE E': ['512'],
  'ST CLAIR AVE': ['512'],
  'BROADVIEW AVE': ['504', '505'],
  'FLEET ST': ['509', '511'],
  'MANITOBA DR': ['509', '511'],
  HARBOURFRONT: ['509'],
};

const STATION_BAY_HINT_RE =
  /\b(?:STATION|STN|BUS\s+BAY|BUS\s+TERMINAL|BUS\s+PLATFORM|TERMINAL|BAY\s+\d+)\b/i;

export function isTtcAgency(agency: string): boolean {
  const lower = agency.trim().toLowerCase();
  return lower.includes('toronto transit') || lower === 'ttc';
}

export function normalizeTtcStopText(raw: string): string {
  // Keep in sync with normalize_stop_text in scripts/generate-regional-bus-data.py and scripts/generate-ttc-route-data.py.
  let s = raw.trim().toUpperCase();
  // Strip directional parentheticals and quadrant/stop tokens before splitting connectors
  s = s.replace(
    /\(\s*(?:NORTH|SOUTH|EAST|WEST|NB|SB|EB|WB)\s*(?:STOP|SIDE|BOUND)?\s*\)/g,
    ' ',
  );
  s = s.replace(/\bN\s*\/\s*OF\b/g, 'NORTH OF');
  s = s.replace(/\bS\s*\/\s*OF\b/g, 'SOUTH OF');
  s = s.replace(/\bE\s*\/\s*OF\b/g, 'EAST OF');
  s = s.replace(/\bW\s*\/\s*OF\b/g, 'WEST OF');
  s = s.replace(/\b[NEWS]\/[NEWS]\b/g, ' ');
  s = s.replace(/\bSTOP\s*#?\s*\d+\b/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();

  // Convert "STREET A - STREET B" into "STREET A AT STREET B" when no connector is present
  const hasConnector = /[@&/+]|\b(?:AT|OPP|OPPOSITE|NEAR)\b/.test(s);
  if (!hasConnector) {
    const dashPair = /^(.+?)\s+[-–—]\s+(.+)$/.exec(s);
    if (dashPair) {
      const rhs = dashPair[2].trim();
      const isFacilityRhs =
        /\b(?:STATION|STN|ENTRANCE|EXIT|CONCOURSE|PLATFORM|TERMINAL|BAY|LOOP)\b/.test(
          rhs,
        );
      const isStreetRhs =
        /\b(?:ST|STREET|AVE|AV|AVENUE|RD|ROAD|BLVD|BOULEVARD|DR|DRIVE|CRES|CRESCENT|CRT|COURT|PL|PLACE|PKWY|PKY|PARKWAY|TERR|TERRACE|GDNS|GARDENS|SQ|SQUARE|WAY|LANE|TRAIL|GATE|CIR|CIRCLE|LINE)(?:\s+(?:N|S|E|W|NORTH|SOUTH|EAST|WEST))?\.?$/.test(
          rhs,
        );
      if (isStreetRhs && !isFacilityRhs) {
        s = `${dashPair[1].trim()} AT ${rhs}`;
      }
    }
  }

  // Strip trailing " - <Station/Landmark>" suffixes
  s = s.replace(/\s+[-–—]\s+.*$/, '');
  // Normalize Queen's and apostrophes before punctuation stripping
  s = s.replace(/\bQUEEN['’]S\b/g, 'QUEENS');
  s = s.replace(/['’]/g, '');
  // Strip side/direction/bay/platform noise
  s = s.replace(/\b(?:NORTH|SOUTH|EAST|WEST)\s+SIDE\b/g, ' ');
  s = s.replace(/\b(?:NEAR|FAR)\s+SIDE\b/g, ' ');
  s = s.replace(
    /\b(?:NORTHBOUND|SOUTHBOUND|EASTBOUND|WESTBOUND|NB|SB|EB|WB)\b/g,
    ' ',
  );
  s = s.replace(/\bBAY\s+\d+[A-Z]?\b/g, ' ');
  s = s.replace(/\bPLATFORM\s*\d*[A-Z]?\b/g, ' ');
  // Normalize compass directions first, then connector phrasing and street types
  s = s.replace(/\bWEST\b/g, 'W');
  s = s.replace(/\bEAST\b/g, 'E');
  s = s.replace(/\bNORTH\b/g, 'N');
  s = s.replace(/\bSOUTH\b/g, 'S');
  // Normalize connectors between street names
  s = s.replace(/\s*[@&/+]\s*/g, ' AT ');
  s = s.replace(/([A-Z])\s+AND\s+(?=[A-Z])/g, '$1 AT ');
  s = s.replace(/\bN\s+OF\b/g, 'NORTH OF');
  s = s.replace(/\bS\s+OF\b/g, 'SOUTH OF');
  s = s.replace(/\bE\s+OF\b/g, 'EAST OF');
  s = s.replace(/\bW\s+OF\b/g, 'WEST OF');
  s = s.replace(/\bOPPOSITE\b/g, 'OPP');
  s = s.replace(/\bHWY\b/g, 'HIGHWAY');
  // Normalize street type abbreviations
  s = s.replace(/\bSTREET\b/g, 'ST');
  s = s.replace(/\b(?:AVENUE|AV)\b/g, 'AVE');
  s = s.replace(/\bBOULEVARD\b/g, 'BLVD');
  s = s.replace(/\bROAD\b/g, 'RD');
  s = s.replace(/\bDRIVE\b/g, 'DR');
  s = s.replace(/\bCRESCENT\b/g, 'CRES');
  s = s.replace(/\bCOURT\b/g, 'CRT');
  s = s.replace(/\bPLACE\b/g, 'PL');
  s = s.replace(/\b(?:PARKWAY|PKY)\b/g, 'PKWY');
  s = s.replace(/\bTERRACE\b/g, 'TERR');
  s = s.replace(/\bGARDENS\b/g, 'GDNS');
  s = s.replace(/\bSQUARE\b/g, 'SQ');
  s = s.replace(/\bSAINT\b/g, 'ST');
  // Strip remaining punctuation and collapse whitespace
  s = s.replace(/[^A-Z0-9\s]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

export function extractPrimaryStreet(normalized: string): string | null {
  const match = CONNECTOR_SPLIT_RE.exec(normalized);
  if (!match) return null;
  const head = normalized.slice(0, match.index).trim();
  return head || null;
}

export function normalizeStationKey(rawStation: string): string {
  let s = rawStation.trim().toUpperCase();
  s = s.replace(/\bQUEEN['’]S\b/g, 'QUEENS');
  s = s.replace(/['’`.]/g, '');
  s = s.replace(/\bSAINT\b/g, 'ST');
  s = s.replace(/\b(?:STATION|STN)\s*[-–—]\s*.*$/, ' ');
  s = s.replace(
    /\s+[-–—]\s+.*\b(?:ENTRANCE|EXIT|CONCOURSE|PLATFORM|MEZZANINE|LOBBY|GATE|LEVEL|SIDE|TERMINAL|BAY)\b.*$/,
    ' ',
  );
  s = s.replace(/\bBUS\s+BAY\b/g, ' ');
  s = s.replace(/\bBAY\s+\d+[A-Z]?\b/g, ' ');
  s = s.replace(
    /\b(?:SUBWAY|STATION|STN|BUS|TERMINAL|PLATFORM|LOOP|ENTRANCE|SIDE)\b/g,
    ' ',
  );
  s = s.replace(/[-–—/]/g, ' ');
  s = s.replace(/[^A-Z0-9\s]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

export function formatTtcRouteLabel(code: string): string {
  const clean = code.trim().toUpperCase();
  if (!clean) return clean;
  const direct = TTC_ROUTE_NAMES[clean];
  if (direct) return `${clean} ${direct}`;
  const branchMatch = /^(\d{1,3})([A-Z])$/.exec(clean);
  if (branchMatch) {
    const baseName = TTC_ROUTE_NAMES[branchMatch[1]];
    if (baseName) {
      return `${clean} ${baseName}`;
    }
  }
  return clean;
}

export function expandBareTtcRouteCode(raw: string): string {
  const clean = raw.trim();
  if (!clean) return clean;
  const m = /^(\d{1,3})([A-Z])?$/i.exec(clean);
  if (!m) return clean;
  const baseCode = m[1];
  if (!(baseCode in TTC_ROUTE_NAMES)) return clean;
  return formatTtcRouteLabel(clean.toUpperCase());
}

export function isKnownTtcStreetcarOnlyStop(stopLabel: string): boolean {
  const trimmed = stopLabel.trim();
  if (!trimmed) return false;
  const segments = trimmed
    .split('→')
    .map((s) => s.trim())
    .filter(Boolean);
  return segments.some((seg) =>
    TTC_STREETCAR_ONLY_STOPS_SET.has(normalizeTtcStopText(seg)),
  );
}

function normalizeLoopLookupKey(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\bQUEEN['’]S\b/g, 'QUEENS')
    .replace(/['’`.]/g, '')
    .replace(/\bSTN\b/g, 'STATION')
    .replace(/\bSAINT\b/g, 'ST')
    .replace(/\bWEST\b/g, 'W')
    .replace(/\bEAST\b/g, 'E')
    .replace(/\bSTREET\b/g, 'ST')
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRouteCodes(value: string | undefined): string[] {
  return value ? value.split('|').filter(Boolean) : [];
}

function getSingleSegmentStreetcarCodes(segment: string): string[] {
  const norm = normalizeTtcStopText(segment);
  const normWithStnExpanded = norm.replace(/\bSTN\b/g, 'STATION');
  const fullLoopKey = normalizeLoopLookupKey(segment);
  const fullLoopWithStation = fullLoopKey.replace(/\bW STATION\b/g, 'WEST STATION');

  // 1. Permanent dedicated loops & station hubs (immune to GTFS detours)
  for (const key of [
    fullLoopKey,
    fullLoopWithStation,
    norm,
    normWithStnExpanded,
    normWithStnExpanded.replace(/\bW STATION\b/g, 'WEST STATION'),
  ]) {
    const loopCodes = PERMANENT_STREETCAR_LOOPS[key];
    if (loopCodes && loopCodes.length > 0) {
      return [...loopCodes];
    }
  }

  const primary = extractPrimaryStreet(norm);
  if (primary) {
    const loopPrimary = PERMANENT_STREETCAR_LOOPS[primary];
    if (loopPrimary && loopPrimary.length > 0) {
      return [...loopPrimary];
    }
  }

  // 2. Permanent streetcar primary-street corridors (plus GTFS check for Queen/Lake Shore)
  if (primary) {
    if (
      primary === 'LAKE SHORE BLVD W' ||
      primary === 'LAKE SHORE BLVD' ||
      primary === 'QUEENS QUAY W' ||
      primary === 'QUEENS QUAY E' ||
      primary === 'QUEENS QUAY'
    ) {
      const stopSpecific = parseRouteCodes(TTC_STREETCAR_STOP_ROUTES[norm]);
      if (stopSpecific.length > 0) {
        return stopSpecific;
      }
      return [primary.startsWith('LAKE SHORE') ? '507' : '509'];
    }

    const corridorCodes = PERMANENT_STREETCAR_CORRIDORS[primary];
    if (corridorCodes && corridorCodes.length > 0) {
      return [...corridorCodes];
    }
  } else {
    const exactCorridor = PERMANENT_STREETCAR_CORRIDORS[norm];
    if (exactCorridor && exactCorridor.length > 0) {
      return [...exactCorridor];
    }
  }

  // 3. Fallback to GTFS streetcar stop table (e.g. Bay St, Coxwell Ave, Leslie St, Eastern Ave)
  const gtfsStopCodes = parseRouteCodes(TTC_STREETCAR_STOP_ROUTES[norm]);
  if (gtfsStopCodes.length > 0) {
    return gtfsStopCodes;
  }

  return [];
}

const STREET_TYPE_SUFFIX_RE =
  /\s+(?:ST|AVE|RD|BLVD|DR|CRES|CRT|PL|PKWY|TERR|GDNS|SQ|WAY|LANE|TRAIL|GATE|CIR|LINE)(?:\s+([NEWS]))?$/;

const TTC_BUS_STREET_STEM_ROUTES: Readonly<Record<string, readonly string[]>> =
  (() => {
    const dirStems = new Map<string, Set<string>>();
    const bareStems = new Map<string, Set<string>>();
    for (const [street, packed] of Object.entries(TTC_BUS_STREET_ROUTES)) {
      const codes = parseRouteCodes(packed);
      if (codes.length === 0) continue;
      const m = STREET_TYPE_SUFFIX_RE.exec(street);
      if (!m) continue;
      const base = street.slice(0, m.index).trim();
      if (!base || base.length < 3) continue;
      if (m[1]) {
        const dirKey = `${base} ${m[1]}`;
        let set = dirStems.get(dirKey);
        if (!set) {
          set = new Set<string>();
          dirStems.set(dirKey, set);
        }
        for (const c of codes) set.add(c);
      } else {
        let set = bareStems.get(base);
        if (!set) {
          set = new Set<string>();
          bareStems.set(base, set);
        }
        for (const c of codes) set.add(c);
      }
    }
    const out: Record<string, string[]> = {};
    for (const [k, set] of bareStems.entries()) {
      if (set.size > 0 && set.size <= 3) {
        out[k] = Array.from(set);
      }
    }
    for (const [k, set] of dirStems.entries()) {
      if (set.size > 0 && set.size <= 3) {
        out[k] = Array.from(set);
      }
    }
    return out;
  })();

function lookupBusStreetCodes(streetKey: string): string[] {
  const direct = parseRouteCodes(TTC_BUS_STREET_ROUTES[streetKey]);
  if (direct.length > 0) return direct;

  const bare = streetKey.replace(/\s+[NEWS]$/, '').trim();
  if (bare !== streetKey) {
    const bareCodes = parseRouteCodes(TTC_BUS_STREET_ROUTES[bare]);
    if (bareCodes.length > 0) return bareCodes;
  }

  const stem = TTC_BUS_STREET_STEM_ROUTES[streetKey];
  if (stem && stem.length > 0) return [...stem];

  if (bare !== streetKey) {
    const bareStem = TTC_BUS_STREET_STEM_ROUTES[bare];
    if (bareStem && bareStem.length > 0) return [...bareStem];
  }

  return [];
}

function isNightOnlyCodes(codes: readonly string[]): boolean {
  return codes.length > 0 && codes.every((c) => /^3\d{2}$/.test(c));
}

function getSingleSegmentBusCandidates(
  segment: string,
  options?: { isNightHour?: boolean },
): {
  routes: string[];
  allowDefaultFallback: boolean;
} {
  const norm = normalizeTtcStopText(segment);
  if (!norm) {
    return { routes: [], allowDefaultFallback: false };
  }
  const primary = extractPrimaryStreet(norm);
  const connMatch = CONNECTOR_SPLIT_RE.exec(norm);
  const partA = connMatch ? norm.slice(0, connMatch.index).trim() : null;
  const partB = connMatch
    ? norm.slice(connMatch.index + connMatch[0].length).trim()
    : null;
  const swappedKey = partA && partB ? `${partB} AT ${partA}` : null;

  // 1. Subway station bus bays / terminals without street intersection
  if (primary === null && STATION_BAY_HINT_RE.test(segment)) {
    const stationKey = normalizeStationKey(segment);
    const stationCodes = parseRouteCodes(TTC_BUS_STATION_ROUTES[stationKey]);
    if (stationCodes.length > 0) {
      return {
        routes: stationCodes.map(formatTtcRouteLabel),
        allowDefaultFallback: stationCodes.length === 1,
      };
    }
    // Fall through so non-subway terminals/stations still check exact stop & street maps
  }

  const resolveCrossStreetFallbackIfNightOnly = (
    codes: string[],
  ): string[] => {
    if (options?.isNightHour === false && isNightOnlyCodes(codes)) {
      if (swappedKey) {
        const swappedCodes = parseRouteCodes(TTC_BUS_STOP_ROUTES[swappedKey]);
        const daySwapped = swappedCodes.filter((c) => !/^3\d{2}$/.test(c));
        if (daySwapped.length > 0) return daySwapped;
      }
      if (partB) {
        const crossCodes = lookupBusStreetCodes(partB).filter(
          (c) => !/^3\d{2}$/.test(c),
        );
        if (crossCodes.length > 0) return crossCodes;
      }
    }
    return codes;
  };

  // 2. Exact GTFS intersection / stop override
  const exactStopCodes = parseRouteCodes(TTC_BUS_STOP_ROUTES[norm]);
  if (exactStopCodes.length > 0) {
    const resolved = resolveCrossStreetFallbackIfNightOnly(exactStopCodes);
    return {
      routes: resolved.map(formatTtcRouteLabel),
      allowDefaultFallback: true,
    };
  }

  // 3. Replacement / shuttle bus along a known streetcar-only stop (before street-wide bus fallback)
  if (TTC_STREETCAR_ONLY_STOPS_SET.has(norm)) {
    const streetcarCodes = getSingleSegmentStreetcarCodes(segment);
    if (streetcarCodes.length > 0) {
      return {
        routes: streetcarCodes.map(formatTtcRouteLabel),
        allowDefaultFallback: true,
      };
    }
  }

  // 4. Primary street, stem, standalone street, or street-address corridor lookup
  if (primary) {
    const streetCodes = lookupBusStreetCodes(primary);
    if (streetCodes.length > 0) {
      const resolved = resolveCrossStreetFallbackIfNightOnly(streetCodes);
      return {
        routes: resolved.map(formatTtcRouteLabel),
        allowDefaultFallback: true,
      };
    }
  } else {
    const standaloneCandidates = [
      norm,
      norm.replace(/^\d+[A-Z]?\s+/, '').trim(),
    ];
    for (const key of standaloneCandidates) {
      if (!key) continue;
      const streetCodes = lookupBusStreetCodes(key);
      if (streetCodes.length > 0) {
        return {
          routes: streetCodes.map(formatTtcRouteLabel),
          allowDefaultFallback: true,
        };
      }
    }
  }

  // 5. Swapped exact GTFS intersection ("B AT A") fallback when primary street did not resolve
  if (swappedKey) {
    const swappedStopCodes = parseRouteCodes(TTC_BUS_STOP_ROUTES[swappedKey]);
    if (swappedStopCodes.length > 0) {
      const daySwapped =
        options?.isNightHour === false && isNightOnlyCodes(swappedStopCodes)
          ? swappedStopCodes.filter((c) => !/^3\d{2}$/.test(c))
          : swappedStopCodes;
      if (daySwapped.length > 0) {
        return {
          routes: daySwapped.map(formatTtcRouteLabel),
          allowDefaultFallback: true,
        };
      }
    }
  }

  // 5. Fallback for any remaining streetcar-corridor stops (e.g. unindexed loops/shuttle buses)
  const streetcarFallbackCodes = getSingleSegmentStreetcarCodes(segment);
  if (streetcarFallbackCodes.length > 0) {
    return {
      routes: streetcarFallbackCodes.map(formatTtcRouteLabel),
      allowDefaultFallback: true,
    };
  }

  return { routes: [], allowDefaultFallback: false };
}

export function getTtcRouteCandidates(
  stopLabel: string,
  mode: 'bus' | 'streetcar',
  options?: { isNightHour?: boolean },
): { routes: string[]; allowDefaultFallback: boolean } {
  const segments = stopLabel
    .split('→')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) {
    return { routes: [], allowDefaultFallback: false };
  }

  if (mode === 'streetcar') {
    const perSegment = segments
      .map((seg) => getSingleSegmentStreetcarCodes(seg))
      .filter((arr) => arr.length > 0);
    if (perSegment.length === 0) {
      return { routes: [], allowDefaultFallback: false };
    }
    let chosenCodes = perSegment[0];
    if (perSegment.length > 1) {
      const intersection = chosenCodes.filter((c) =>
        perSegment.slice(1).every((other) => other.includes(c)),
      );
      if (intersection.length > 0) {
        chosenCodes = intersection;
      }
    }
    return {
      routes: chosenCodes.map(formatTtcRouteLabel),
      allowDefaultFallback: true,
    };
  }

  const perSegment = segments
    .map((seg) => getSingleSegmentBusCandidates(seg, options))
    .filter((res) => res.routes.length > 0);
  if (perSegment.length === 0) {
    return { routes: [], allowDefaultFallback: false };
  }
  if (perSegment.length > 1) {
    const intersection = perSegment[0].routes.filter((r) =>
      perSegment.slice(1).every((other) => other.routes.includes(r)),
    );
    if (intersection.length > 0) {
      return {
        routes: intersection,
        allowDefaultFallback:
          perSegment[0].allowDefaultFallback || intersection.length === 1,
      };
    }
  }
  return perSegment[0];
}
