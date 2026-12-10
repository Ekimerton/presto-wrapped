import {
  TTC_ROUTE_ZONES,
  TTC_STOP_ZONE_OVERRIDES,
  TTC_STREET_ZONES,
} from './ttcRouteData.ts';
import {
  extractPrimaryStreet,
  isTtcAgency,
  normalizeStationKey,
  normalizeTtcStopText,
} from './ttcRouteLookup.ts';
import type { PrestoEvent } from './types.ts';

export type GtaZoneId =
  | 'downtown'
  | 'midtown'
  | 'west-end'
  | 'east-end'
  | 'etobicoke'
  | 'north-york'
  | 'scarborough'
  | 'mississauga'
  | 'brampton'
  | 'york-region'
  | 'durham'
  | 'halton'
  | 'hamilton'
  | 'ottawa';

const TTC_ZONE_CODE_MAP: Readonly<Record<string, GtaZoneId>> = {
  d: 'downtown',
  m: 'midtown',
  w: 'west-end',
  e: 'east-end',
  k: 'etobicoke',
  n: 'north-york',
  s: 'scarborough',
  y: 'york-region',
  i: 'mississauga',
};

export const ZONE_DISPLAY_NAMES: Readonly<Record<GtaZoneId, string>> = {
  downtown: 'downtown Toronto',
  midtown: 'Midtown',
  'west-end': 'the West End',
  'east-end': 'the East End',
  etobicoke: 'Etobicoke',
  'north-york': 'North York',
  scarborough: 'Scarborough',
  mississauga: 'Mississauga',
  brampton: 'Brampton',
  'york-region': 'York Region',
  durham: 'Durham',
  halton: 'Halton',
  hamilton: 'Hamilton',
  ottawa: 'Ottawa',
};

export function isDowntownZone(zone: GtaZoneId): boolean {
  return zone === 'downtown';
}

export function is905SuburbZone(zone: GtaZoneId): boolean {
  return (
    zone === 'mississauga' ||
    zone === 'brampton' ||
    zone === 'york-region' ||
    zone === 'durham' ||
    zone === 'halton' ||
    zone === 'hamilton'
  );
}

export function isOuterTorontoZone(zone: GtaZoneId): boolean {
  return (
    zone === 'etobicoke' ||
    zone === 'north-york' ||
    zone === 'scarborough' ||
    zone === 'west-end' ||
    zone === 'east-end' ||
    zone === 'midtown'
  );
}

export function isGtaZone(zone: GtaZoneId): boolean {
  return zone !== 'ottawa';
}

export const TTC_SUBWAY_STATION_ZONES: Readonly<Record<string, GtaZoneId>> = {
  // North York
  FINCH: 'north-york',
  'NORTH YORK CENTRE': 'north-york',
  'NORTH YORK CTR': 'north-york',
  'NORTH YORK CENTER': 'north-york',
  'SHEPPARD YONGE': 'north-york',
  'YONGE SHEPPARD': 'north-york',
  SHEPPARD: 'north-york',
  'YORK MILLS': 'north-york',
  LAWRENCE: 'north-york',
  'LAWRENCE WEST': 'north-york',
  'LAWRENCE W': 'north-york',
  YORKDALE: 'north-york',
  WILSON: 'north-york',
  'SHEPPARD WEST': 'north-york',
  'SHEPPARD W': 'north-york',
  DOWNSVIEW: 'north-york',
  'DOWNSVIEW PARK': 'north-york',
  'FINCH WEST': 'north-york',
  'FINCH W': 'north-york',
  'YORK UNIVERSITY': 'north-york',
  'PIONEER VILLAGE': 'north-york',
  BAYVIEW: 'north-york',
  BESSARION: 'north-york',
  LESLIE: 'north-york',
  'DON MILLS': 'north-york',
  // York Region
  'HIGHWAY 407': 'york-region',
  'HWY 407': 'york-region',
  VMC: 'york-region',
  'VAUGHAN METROPOLITAN CENTRE': 'york-region',
  'VAUGHAN METROPOLITAN CTR': 'york-region',
  'VAUGHAN METRO CENTRE': 'york-region',
  'VAUGHAN METROPOLITAN CENTER': 'york-region',
  // Midtown
  EGLINTON: 'midtown',
  DAVISVILLE: 'midtown',
  'ST CLAIR': 'midtown',
  SUMMERHILL: 'midtown',
  ROSEDALE: 'midtown',
  'ST CLAIR WEST': 'midtown',
  'ST CLAIR W': 'midtown',
  CEDARVALE: 'midtown',
  'EGLINTON WEST': 'midtown',
  'EGLINTON W': 'midtown',
  GLENCAIRN: 'midtown',
  // Downtown Core
  'BLOOR YONGE': 'downtown',
  'YONGE BLOOR': 'downtown',
  BLOOR: 'downtown',
  YONGE: 'downtown',
  WELLESLEY: 'downtown',
  COLLEGE: 'downtown',
  TMU: 'downtown',
  DUNDAS: 'downtown',
  QUEEN: 'downtown',
  KING: 'downtown',
  UNION: 'downtown',
  'ST ANDREW': 'downtown',
  OSGOODE: 'downtown',
  'ST PATRICK': 'downtown',
  'QUEENS PARK': 'downtown',
  MUSEUM: 'downtown',
  'ST GEORGE': 'downtown',
  SPADINA: 'downtown',
  DUPONT: 'downtown',
  BATHURST: 'downtown',
  CHRISTIE: 'downtown',
  OSSINGTON: 'downtown',
  BAY: 'downtown',
  SHERBOURNE: 'downtown',
  'CASTLE FRANK': 'downtown',
  // West End
  LANSDOWNE: 'west-end',
  DUFFERIN: 'west-end',
  'DUNDAS WEST': 'west-end',
  'DUNDAS W': 'west-end',
  KEELE: 'west-end',
  'HIGH PARK': 'west-end',
  RUNNYMEDE: 'west-end',
  JANE: 'west-end',
  'OLD MILL': 'west-end',
  // Etobicoke
  'ROYAL YORK': 'etobicoke',
  ISLINGTON: 'etobicoke',
  KIPLING: 'etobicoke',
  // East End
  BROADVIEW: 'east-end',
  CHESTER: 'east-end',
  PAPE: 'east-end',
  DONLANDS: 'east-end',
  GREENWOOD: 'east-end',
  COXWELL: 'east-end',
  WOODBINE: 'east-end',
  'MAIN STREET': 'east-end',
  'MAIN ST': 'east-end',
  // Scarborough
  'VICTORIA PARK': 'scarborough',
  WARDEN: 'scarborough',
  KENNEDY: 'scarborough',
};

const KNOWN_TTC_LOOP_ZONES: Readonly<Record<string, GtaZoneId>> = {
  'DISTILLERY LOOP': 'downtown',
  'DUFFERIN GATE LOOP': 'downtown',
  'EXHIBITION LOOP': 'downtown',
  'QUEENS QUAY LOOP': 'downtown',
  'HARBOURFRONT LOOP': 'downtown',
  'UNION STATION LOOP': 'downtown',
  'SPADINA STATION LOOP': 'downtown',
  'BATHURST STATION LOOP': 'downtown',
  'WOLSELEY LOOP': 'downtown',
  'ST CLAIR STATION LOOP': 'midtown',
  'ST CLAIR WEST STATION LOOP': 'midtown',
  'ST CLAIR W STATION LOOP': 'midtown',
  'BROADVIEW STATION LOOP': 'east-end',
  'NEVILLE PARK LOOP': 'east-end',
  'BINGHAM LOOP': 'east-end',
  'HIGH PARK LOOP': 'west-end',
  'DUNDAS WEST STATION LOOP': 'west-end',
  'DUNDAS W STATION LOOP': 'west-end',
  'GUNNS LOOP': 'west-end',
  'EARLSCOURT LOOP': 'west-end',
  'HUMBER LOOP': 'etobicoke',
  'LONG BRANCH LOOP': 'etobicoke',
  'KIPLING LOOP': 'etobicoke',
};

export const GO_STATION_PATTERNS: ReadonlyArray<[RegExp, GtaZoneId]> = [
  // Specific outer suburbs before shared words (e.g. Unionville before Union, Eglinton GO before Midtown)
  [/\bunionville\b/i, 'york-region'],
  [/\bu\s*of\s*t\s*scarborough\b|\butsc\b/i, 'scarborough'],
  [/\beglinton\s+go\b/i, 'scarborough'],
  [/\bcentennial\s+go\b/i, 'york-region'],
  // Downtown
  [/\bunion\b/i, 'downtown'],
  [/\bexhibition\b/i, 'downtown'],
  // Mississauga
  [
    /\b(?:port\s+credit|clarkson|cooksville|erindale|streetsville|meadowvale|lisgar|dixie|malton|square\s+one|erin\s+mills|winston\s+churchill|renforth|pearson|mississauga)\b/i,
    'mississauga',
  ],
  // Brampton
  [
    /\b(?:bramalea|brampton|mount\s+pleasant|shopper'?s\s+world|sheridan)\b/i,
    'brampton',
  ],
  // York Region
  [
    /\b(?:langstaff|richmond\s+hill|gormley|bloomington|rutherford|maple|king\s+city|aurora|newmarket|east\s+gwillimbury|bradford|markham|mount\s+joy|stouffville|old\s+elm|vaughan|vmc|highway\s*407|hwy\s*407|wonderland)\b/i,
    'york-region',
  ],
  // Durham
  [/\b(?:pickering|ajax|whitby|oshawa|durham)\b/i, 'durham'],
  // Halton
  [
    /\b(?:oakville|bronte|appleby|burlington|aldershot|milton|georgetown|acton)\b/i,
    'halton',
  ],
  // Hamilton
  [/\b(?:west\s+harbour|hamilton|mcmaster|confederation)\b/i, 'hamilton'],
  // Etobicoke
  [/\b(?:mimico|long\s+branch|etobicoke\s+north|kipling)\b/i, 'etobicoke'],
  // Scarborough
  [
    /\b(?:scarborough|guildwood|rouge\s+hill|kennedy|agincourt|milliken)\b/i,
    'scarborough',
  ],
  // North York
  [
    /\b(?:oriole|old\s+cummer|downsview\s+park|yorkdale|york\s+mills|finch|yonge\s+sheppard)\b/i,
    'north-york',
  ],
  // West End / East End
  [/\b(?:bloor|weston|mount\s+dennis)\b/i, 'west-end'],
  [/\bdanforth\b/i, 'east-end'],
];

const LEADING_ROUTE_PREFIX_RE =
  /^\d{1,3}[A-Z]?(?:\s+[A-Z0-9.'&/]+)+\s+-\s+(.+)$/i;
const INTERSECTION_HINT_RE =
  /\b(?:at|opp|opposite|near|north\s+of|south\s+of|east\s+of|west\s+of)\b|@|\//i;
const GENERIC_OR_SYNTHETIC_STOP_RE =
  /^(?:Stop #\d+(?:\s*\(.+\))?|Unknown|N\/A|None|PRESTO(?:\s+Load|\s+System)?|Usage|Load|Fare Payment|Transit Usage|Card Load|Transfer|Free Transfer|Tap(?:\s+On|\s+Off)?)$/i;

function decodeTtcZoneCode(code: string | undefined): GtaZoneId | null {
  if (!code) return null;
  return TTC_ZONE_CODE_MAP[code] ?? null;
}

function cleanStopForGeo(raw: string): string {
  const trimmed = raw.trim();
  const match = LEADING_ROUTE_PREFIX_RE.exec(trimmed);
  return match && match[1].trim() ? match[1].trim() : trimmed;
}

export function detectCampusHub(stopText: string): string | null {
  const clean = cleanStopForGeo(stopText);
  if (!clean) return null;

  const stKey = !INTERSECTION_HINT_RE.test(clean)
    ? normalizeStationKey(clean)
    : '';
  if (stKey === 'ST GEORGE' || stKey === 'QUEENS PARK') {
    return 'U of T';
  }
  if (
    /\b(?:st\.?\s*george\s+(?:st(?:atio)?n|subway|st\b)|queen'?s\s*park|harbord\s+st|hoskin\s+ave|u\s+of\s+t\s+st\.?\s*george)\b/i.test(
      clean,
    )
  ) {
    return 'U of T';
  }
  if (
    stKey === 'YORK UNIVERSITY' ||
    stKey === 'PIONEER VILLAGE' ||
    /\b(?:york\s+univ(?:ersity)?|pioneer\s+village|ian\s+macdonald|the\s+pond\s+rd)\b/i.test(
      clean,
    )
  ) {
    return 'York University';
  }
  if (
    stKey === 'TMU' ||
    /\btmu\b|\btoronto\s+metropolitan\b/i.test(clean)
  ) {
    return 'TMU';
  }
  if (/\bhumber\s+college\b/i.test(clean)) {
    return 'Humber College';
  }
  if (
    /\b(?:utsc|u\s+of\s+t\s+scarborough|military\s+trail\s+at\s+ellesmere)\b/i.test(
      clean,
    )
  ) {
    return 'UTSC';
  }
  if (/\b(?:utm|u\s+of\s+t\s+mississauga|erindale\s+campus)\b/i.test(clean)) {
    return 'UTM';
  }
  if (/\bseneca(?:\s+(?:college|polytechnic|newnham|york))?\b/i.test(clean)) {
    return 'Seneca';
  }
  if (/\bmcmaster\b/i.test(clean)) {
    return 'McMaster';
  }
  if (/\bsheridan\s+college\b/i.test(clean)) {
    return 'Sheridan College';
  }
  if (/\bcentennial\s+college\b/i.test(clean)) {
    return 'Centennial College';
  }

  return null;
}

export function classifyStopZone(params: {
  agency: string;
  stopText?: string | null;
  routeLabel?: string | null;
}): GtaZoneId | null {
  const { agency, stopText, routeLabel } = params;
  const agencyLower = agency.trim().toLowerCase();

  // 1. Regional 905 & Ottawa agencies map directly to their jurisdiction
  if (/miway|mississauga/i.test(agencyLower)) return 'mississauga';
  if (/brampton/i.test(agencyLower)) return 'brampton';
  if (/york\s*region|\byrt\b|viva/i.test(agencyLower)) return 'york-region';
  if (/durham|\bdrt\b/i.test(agencyLower)) return 'durham';
  if (/oakville|burlington/i.test(agencyLower)) return 'halton';
  if (/hamilton|\bhsr\b/i.test(agencyLower)) return 'hamilton';
  if (/oc\s*transpo|\bsto\b/i.test(agencyLower)) return 'ottawa';

  const cleanStop = stopText ? cleanStopForGeo(stopText) : '';
  const isUsableStop =
    cleanStop.length > 0 &&
    cleanStop.toLowerCase() !== agencyLower &&
    !GENERIC_OR_SYNTHETIC_STOP_RE.test(cleanStop);

  // 2. UP Express
  if (
    agencyLower === 'up' ||
    agencyLower === 'upx' ||
    agencyLower.includes('up express') ||
    agencyLower.includes('union pearson')
  ) {
    if (isUsableStop) {
      if (/\bunion\b/i.test(cleanStop)) return 'downtown';
      if (/\b(?:bloor|weston|mount\s+dennis)\b/i.test(cleanStop)) {
        return 'west-end';
      }
      if (/\b(?:pearson|terminal\s*[13]|airport)\b/i.test(cleanStop)) {
        return 'mississauga';
      }
    }
    return null;
  }

  // 3. GO Transit (Rail + Bus)
  if (
    agencyLower.includes('go transit') ||
    /^go(?:\s+(?:rail|bus))?$/.test(agencyLower)
  ) {
    if (isUsableStop) {
      for (const [pattern, zone] of GO_STATION_PATTERNS) {
        if (pattern.test(cleanStop)) {
          return zone;
        }
      }
    }
    return null;
  }

  // 4. TTC stops, stations, loops, and route fallback
  if (isTtcAgency(agency)) {
    if (isUsableStop) {
      const hasIntersection = INTERSECTION_HINT_RE.test(cleanStop);
      const stationKey = normalizeStationKey(cleanStop);

      if (!hasIntersection && stationKey && stationKey in TTC_SUBWAY_STATION_ZONES) {
        return TTC_SUBWAY_STATION_ZONES[stationKey];
      }

      const norm = normalizeTtcStopText(cleanStop);
      const normUpper = cleanStop
        .trim()
        .toUpperCase()
        .replace(/['’`.]/g, '')
        .replace(/\bSTN\b/g, 'STATION')
        .replace(/\s+/g, ' ')
        .trim();

      if (norm in KNOWN_TTC_LOOP_ZONES) {
        return KNOWN_TTC_LOOP_ZONES[norm];
      }
      if (normUpper in KNOWN_TTC_LOOP_ZONES) {
        return KNOWN_TTC_LOOP_ZONES[normUpper];
      }

      const directOverride = decodeTtcZoneCode(TTC_STOP_ZONE_OVERRIDES[norm]);
      if (directOverride) return directOverride;

      // Also check swapped "CROSS AT PRIMARY" when a PRESTO log reverses street order
      const connectorMatch =
        /\s+(?:AT|OPP|NEAR|NORTH OF|SOUTH OF|EAST OF|WEST OF)\s+/.exec(norm);
      if (connectorMatch) {
        const partA = norm.slice(0, connectorMatch.index).trim();
        const partB = norm.slice(connectorMatch.index + connectorMatch[0].length).trim();
        if (partA && partB) {
          const swapped = `${partB} AT ${partA}`;
          const swappedZone = decodeTtcZoneCode(TTC_STOP_ZONE_OVERRIDES[swapped]);
          if (swappedZone) return swappedZone;
        }
      }

      const primary = extractPrimaryStreet(norm);
      if (primary) {
        const streetZone = decodeTtcZoneCode(TTC_STREET_ZONES[primary]);
        if (streetZone) return streetZone;
      }

      if (stationKey && stationKey in TTC_SUBWAY_STATION_ZONES) {
        return TTC_SUBWAY_STATION_ZONES[stationKey];
      }
    }

    if (routeLabel) {
      const codeMatch = /^(\d{1,3})([A-Z])?\b/i.exec(routeLabel.trim());
      if (codeMatch) {
        const fullCode = `${codeMatch[1]}${(codeMatch[2] ?? '').toUpperCase()}`;
        const zone =
          decodeTtcZoneCode(TTC_ROUTE_ZONES[fullCode]) ??
          decodeTtcZoneCode(TTC_ROUTE_ZONES[codeMatch[1]]);
        if (zone) return zone;
      }
    }
  }

  return null;
}

export function classifyEventZones(
  ev: PrestoEvent,
  resolvedRoute?: string | null,
): {
  onZone: GtaZoneId | null;
  offZone: GtaZoneId | null;
  primaryZone: GtaZoneId | null;
  campusHub: string | null;
} {
  const effectiveRoute = resolvedRoute ?? ev.route ?? null;
  const locParts = ev.location
    .split('→')
    .map((p) => p.trim())
    .filter(Boolean);
  const onStop =
    ev.tapOnLocation?.trim() ||
    (locParts.length >= 2 ? locParts[0] : ev.tapPhase === 'tap-off' ? null : ev.location.trim());
  const offStop =
    ev.tapOffLocation?.trim() ||
    (locParts.length >= 2 ? locParts[1] : ev.tapPhase === 'tap-off' ? ev.location.trim() : null);

  const onZone = classifyStopZone({
    agency: ev.agency,
    stopText: onStop,
    routeLabel: effectiveRoute,
  });
  const offZone = offStop
    ? classifyStopZone({
        agency: ev.agency,
        stopText: offStop,
        routeLabel: effectiveRoute,
      })
    : null;

  const campusHub =
    (onStop ? detectCampusHub(onStop) : null) ??
    (offStop ? detectCampusHub(offStop) : null) ??
    detectCampusHub(ev.location);

  return {
    onZone,
    offZone,
    primaryZone: onZone ?? offZone,
    campusHub,
  };
}
