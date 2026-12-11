import {
  classifyEventZones,
  classifyStopZone,
  is905SuburbZone,
  isDowntownZone,
  isGtaZone,
  isOuterTorontoZone,
  ZONE_DISPLAY_NAMES,
  type GtaZoneId,
} from './geoClassification.ts';
import {
  formatCalendarDayKey,
  formatCalendarMonthKey,
  formatEasternTime,
  formatMinutesOfDay,
  getEasternDateParts,
} from './lib/easternTime.ts';
import {
  expandBareRegionalRouteCode,
  getRegionalBusRouteCandidates,
} from './regionalBusLookup.ts';
import { TTC_ROUTE_NAMES } from './ttcRouteData.ts';
import {
  expandBareTtcRouteCode,
  getTtcRouteCandidates,
  isKnownTtcStreetcarOnlyStop,
  isTtcAgency,
} from './ttcRouteLookup.ts';
import type { PrestoEvent } from './types.ts';

export type WrappedPeriod = 'last-12m' | 'all' | `year:${number}`;

export type TransitModeId =
  | 'subway'
  | 'bus'
  | 'streetcar'
  | 'go-train'
  | 'up-express'
  | 'other';

export interface WrappedPeriodOption {
  id: WrappedPeriod;
  label: string;
  tripCount: number;
}

export interface RankedStatItem {
  label: string;
  sublabel?: string;
  count: number;
  spentCents: number;
  sharePct: number;
  isFallback?: boolean;
}

export interface ModeBreakdownItem {
  id: TransitModeId;
  label: string;
  taps: number;
  spentCents: number;
  sharePct: number;
}

export interface MonthBucket {
  key: string;
  label: string;
  trips: number;
  taps: number;
  spentCents: number;
}

export interface WeekdayBucket {
  dayIndex: number;
  label: string;
  trips: number;
}

export const TTC_SERVICE_HOURS = [
  6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1,
] as const;

export interface HourlyTapBucket {
  hour: number;
  label: string;
  range: string;
  taps: number;
  sharePct: number;
}

export interface TimeOfDayBucket {
  id: 'early-day' | 'mid-day' | 'evening' | 'late';
  label: string;
  range: string;
  taps: number;
  sharePct: number;
}

export interface CommuterPersona {
  title: string;
  summary: string;
}

export interface WrappedSummary {
  period: WrappedPeriod;
  periodLabel: string;
  dateRangeLabel: string | null;
  totalTrips: number;
  totalTaps: number;
  activeDays: number;
  totalSpentCents: number;
  avgTripCents: number;
  avgTapCents: number;
  totalLoadedCents: number;
  loadCount: number;
  freeTransferCount: number;
  freeTransferPct: number;
  estimatedTransferSavingsCents: number;
  uniqueStopsCount: number;
  persona: CommuterPersona;
  secondaryPersona: CommuterPersona;
  modeBreakdown: ModeBreakdownItem[];
  topSubwayStations: RankedStatItem[];
  mostRiddenSubwayLine: RankedStatItem | null;
  topBusRoutes: RankedStatItem[];
  topBusStops: RankedStatItem[];
  topStreetcarRoutes: RankedStatItem[];
  topStreetcarStops: RankedStatItem[];
  topTrips: RankedStatItem[];
  topAgencies: RankedStatItem[];
  topRoutes: RankedStatItem[];
  monthlyBreakdown: MonthBucket[];
  busiestMonth: MonthBucket | null;
  leastPopularMonth: MonthBucket | null;
  weekdayBreakdown: WeekdayBucket[];
  busiestWeekday: WeekdayBucket | null;
  hourlyBreakdown: HourlyTapBucket[];
  overnightTaps: number;
  timeOfDayBuckets: TimeOfDayBucket[];
  avgTimeOfDayLabel: string | null;
  peakHourLabel: string | null;
  peakHourTrips: number;
  longestStreak: { days: number; startDate: string; endDate: string } | null;
  busiestDay: { date: string; trips: number; taps: number; spentCents: number } | null;
  mostExpensiveTrip: {
    label: string;
    agency: string;
    spentCents: number;
    date: string;
  } | null;
  earliestTap: { timeLabel: string; date: string; label: string } | null;
  latestTap: { timeLabel: string; date: string; label: string } | null;
}

interface GroupedTrip {
  cardId: string;
  agency: string;
  route: string | null;
  label: string;
  onStop: string | null;
  offStop: string | null;
  isSpecificLabel: boolean;
  startTs: number;
  startDate: Date;
  dayKey: string;
  monthKey: string;
  spentCents: number;
  taps: number;
}

const TTC_ADULT_FARE_BENCHMARK_CENTS = 330;
const THREE_HOURS_MS = 3 * 3_600_000;
const ONE_DAY_MS = 86_400_000;

const GENERIC_STOP_LABELS = new Set([
  'presto',
  'presto load',
  'presto system',
  'usage',
  'load',
  'fare payment',
  'transit usage',
  'card load',
  'transfer',
  'free transfer',
  'tap on',
  'tap off',
  'tap',
  'unknown',
  'n/a',
  'none',
]);

const LINE_1 = 'Line 1 Yonge-University';
const LINE_2 = 'Line 2 Bloor-Danforth';
const LINE_4 = 'Line 4 Sheppard';

const TTC_SUBWAY_STATION_LINES: Record<string, string[]> = {
  // Line 1 Yonge-University
  FINCH: [LINE_1],
  'NORTH YORK CENTRE': [LINE_1],
  'NORTH YORK CTR': [LINE_1],
  'SHEPPARD-YONGE': [LINE_1, LINE_4],
  'SHEPPARD YONGE': [LINE_1, LINE_4],
  'YONGE SHEPPARD': [LINE_1, LINE_4],
  'YORK MILLS': [LINE_1],
  LAWRENCE: [LINE_1],
  EGLINTON: [LINE_1],
  DAVISVILLE: [LINE_1],
  'ST CLAIR': [LINE_1],
  SUMMERHILL: [LINE_1],
  ROSEDALE: [LINE_1],
  'BLOOR-YONGE': [LINE_1, LINE_2],
  'BLOOR YONGE': [LINE_1, LINE_2],
  'YONGE BLOOR': [LINE_1, LINE_2],
  BLOOR: [LINE_1, LINE_2],
  YONGE: [LINE_1, LINE_2],
  WELLESLEY: [LINE_1],
  COLLEGE: [LINE_1],
  TMU: [LINE_1],
  DUNDAS: [LINE_1],
  QUEEN: [LINE_1],
  KING: [LINE_1],
  UNION: [LINE_1],
  'ST ANDREW': [LINE_1],
  OSGOODE: [LINE_1],
  'ST PATRICK': [LINE_1],
  'QUEENS PARK': [LINE_1],
  MUSEUM: [LINE_1],
  'ST GEORGE': [LINE_1, LINE_2],
  SPADINA: [LINE_1, LINE_2],
  DUPONT: [LINE_1],
  'ST CLAIR WEST': [LINE_1],
  'ST CLAIR W': [LINE_1],
  CEDARVALE: [LINE_1],
  'EGLINTON WEST': [LINE_1],
  'EGLINTON W': [LINE_1],
  GLENCAIRN: [LINE_1],
  'LAWRENCE WEST': [LINE_1],
  'LAWRENCE W': [LINE_1],
  YORKDALE: [LINE_1],
  WILSON: [LINE_1],
  'SHEPPARD WEST': [LINE_1],
  'SHEPPARD W': [LINE_1],
  DOWNSVIEW: [LINE_1],
  'DOWNSVIEW PARK': [LINE_1],
  'FINCH WEST': [LINE_1],
  'FINCH W': [LINE_1],
  'YORK UNIVERSITY': [LINE_1],
  'PIONEER VILLAGE': [LINE_1],
  'HIGHWAY 407': [LINE_1],
  'HWY 407': [LINE_1],
  VMC: [LINE_1],
  'VAUGHAN METROPOLITAN CENTRE': [LINE_1],
  'VAUGHAN METROPOLITAN CTR': [LINE_1],
  'VAUGHAN METRO CENTRE': [LINE_1],
  'VAUGHAN METROPOLITAN CENTER': [LINE_1],
  'NORTH YORK CENTER': [LINE_1],
  // Line 2 Bloor-Danforth
  KIPLING: [LINE_2],
  ISLINGTON: [LINE_2],
  'ROYAL YORK': [LINE_2],
  'OLD MILL': [LINE_2],
  JANE: [LINE_2],
  RUNNYMEDE: [LINE_2],
  'HIGH PARK': [LINE_2],
  KEELE: [LINE_2],
  'DUNDAS WEST': [LINE_2],
  'DUNDAS W': [LINE_2],
  LANSDOWNE: [LINE_2],
  DUFFERIN: [LINE_2],
  OSSINGTON: [LINE_2],
  CHRISTIE: [LINE_2],
  BATHURST: [LINE_2],
  BAY: [LINE_2],
  SHERBOURNE: [LINE_2],
  'CASTLE FRANK': [LINE_2],
  BROADVIEW: [LINE_2],
  CHESTER: [LINE_2],
  PAPE: [LINE_2],
  DONLANDS: [LINE_2],
  GREENWOOD: [LINE_2],
  COXWELL: [LINE_2],
  WOODBINE: [LINE_2],
  'MAIN STREET': [LINE_2],
  'MAIN ST': [LINE_2],
  'VICTORIA PARK': [LINE_2],
  WARDEN: [LINE_2],
  KENNEDY: [LINE_2],
  // Line 4 Sheppard
  SHEPPARD: [LINE_1, LINE_4],
  BAYVIEW: [LINE_4],
  BESSARION: [LINE_4],
  LESLIE: [LINE_4],
  'DON MILLS': [LINE_4],
};

function normalizeSubwayStationKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/['’`.]/g, '')
    .replace(
      /\s+[-–—]\s+(?:NORTH|SOUTH|EAST|WEST|MAIN|AUTOMATIC|AUTO|SECONDARY|CONCOURSE|TTC|SUBWAY|ENTRANCE|EXIT|GATE|PLATFORM|COLLECTOR|YONGE|BLOOR|UNIVERSITY|SPADINA|DANFORTH).*$/i,
      '',
    )
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\bSAINT\b/g, 'ST')
    .replace(/\b(?:SUBWAY|STATION|STN|ENTRANCE)\b/g, '')
    .replace(/[-–—/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isGenericStopText(
  value: string | null | undefined,
  agency: string,
): boolean {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return true;
  if (/^\d+$/.test(trimmed)) return true;
  const lower = trimmed.toLowerCase();
  if (lower === agency.trim().toLowerCase()) return true;
  return GENERIC_STOP_LABELS.has(lower);
}

const LEADING_ROUTE_PREFIX_RE =
  /^\d{1,3}[A-Z]?(?:\s+[A-Z0-9.'&/]+)+\s+-\s+(.+)$/i;

function stripLeadingRoutePrefix(text: string): string {
  const clean = text.trim();
  const match = LEADING_ROUTE_PREFIX_RE.exec(clean);
  return match && match[1].trim() ? match[1].trim() : clean;
}

const RAW_ROUTE_KEY_RE =
  /(?:^|\.)(?:routename|routedescription|routedesc|routeshortname|routelongname|routelabel|routetitle|routenumber|routecode|routeno|routenbr|linename|serviceroute|transitroute|busroute|triproute|devicetopology\.route(?:name|number)?)$/i;
const LEADING_AGENCY_DASH_RE =
  /^(?:toronto transit(?:\s+commission)?|ttc|miway|mississauga transit|yrt\/?viva|yrt|york region transit|viva|go(?:\s+transit|\s+bus|\s+rail)?|brampton(?:\s+transit)?|durham region transit|drt|hsr|hamilton street railway|oakville transit|burlington transit|oc transpo)\s*[-–—:|]\s*/i;
const LEADING_AGENCY_SPACE_BEFORE_ROUTE_RE =
  /^(?:toronto transit(?:\s+commission)?|ttc|miway|mississauga transit|yrt\/?viva|yrt|york region transit|brampton(?:\s+transit)?|durham region transit|drt|hsr|hamilton street railway|oakville transit|burlington transit|oc transpo)\s+(?=\d{1,3}[A-Z]?\b)/i;
const LEADING_DASH_ROUTE_RE =
  /^(\d{1,3}[A-Z]?(?:\s+[A-Z0-9.'&/]+)+)\s+[-–—]\s+.+$/i;
const CODE_DASH_NAME_RE =
  /^(\d{1,3}[A-Z]?)\s*[-–—]\s+([A-Z][A-Z0-9\s.'’&/-]+)$/i;
const EXPLICIT_ROUTE_OR_BUS_PREFIX_RE = /\b(?:route|bus|rte)\s*#?\s*(\d{1,3}[A-Z]?)\b/i;
const EXPLICIT_STREETCAR_NAME_RE =
  /^((?:501|502|503|504|505|506|507|508|509|510|511|512|514|301|303|304|305|306|310|312)[A-Z]?\s+(?:Queen|King|Carlton|Dundas|Spadina|Bathurst|St\.?\s*Clair|Harbourfront|Kingston(?:\s+Rd)?|College|Lake\s*Shore|Long\s+Branch|Downtowner|Cherry))\b/i;
const REGIONAL_BRT_LINE_RE =
  /\b(Viva\s+(?:Blue|Orange|Purple|Yellow|Pink|Green|Silver)|Z[üu]m\s+\d{1,3}[A-Z]?(?:\s+[A-Za-z]+)?)\b/i;
const STANDALONE_ROUTE_RE =
  /^(\d{1,3})([A-Z])?\s+([A-Za-z][A-Za-z0-9\s.'’/-]{1,40})$/;
const STOP_CONNECTOR_NOISE_RE =
  /(?:@|→|\b(?:at|opp\.?|opposite|near|north\s+of|south\s+of|east\s+of|west\s+of)\b|stop\s*#)/i;
const ADDRESS_SUFFIX_RE =
  /\b(?:ST|STREET|AVE|AVENUE|RD|ROAD|BLVD|BOULEVARD|DR|DRIVE|CRT|COURT|CT|PL|PLACE|WAY|CRES|CRESCENT|CIR|CIRCLE|TRL|TRAIL|PKWY|PKY|PARKWAY|LN|LANE|TERR|TERRACE|SQ|SQUARE|GATE|GDNS|GARDENS|MEWS|VW|VIEW|HTS|HEIGHTS|GDN)(?:\s+[NSEW])?$/i;
const ROUTE_KEYWORD_RE =
  /\b(?:EXPRESS|LOCAL|SHUTTLE|RAPID|BRT|LINE|ROUTE|REPLACEMENT|BUS|NIGHT|ROCKET|BRANCH|LOOP)\b/i;
const NON_ROUTE_FACILITY_RE =
  /\b(?:STATION|TERMINAL|GO|PLAZA|MALL|CENTRE|CENTER|HOSPITAL|CAMPUS|COLLEGE|UNIVERSITY|BUILDING|TOWER|UNIT|SUITE)\b/i;

function normalizeExtractedRoute(raw: string, agency: string): string {
  const clean = raw.trim();
  return isTtcAgency(agency)
    ? expandBareTtcRouteCode(clean)
    : expandBareRegionalRouteCode(clean, agency);
}

function extractRouteLabelFromText(
  text: string | null | undefined,
  agency: string,
): string | null {
  const clean = (text ?? '').trim();
  if (!clean) return null;

  const brtMatchClean = REGIONAL_BRT_LINE_RE.exec(clean);
  if (brtMatchClean) {
    return brtMatchClean[1].trim();
  }

  let candidate = clean.replace(LEADING_AGENCY_DASH_RE, '').trim();
  candidate = candidate.replace(LEADING_AGENCY_SPACE_BEFORE_ROUTE_RE, '').trim();
  if (!candidate) candidate = clean;

  const codeDashMatch = CODE_DASH_NAME_RE.exec(candidate);
  if (codeDashMatch) {
    const code = codeDashMatch[1].toUpperCase();
    const baseNum = code.replace(/[A-Z]+$/, '');
    const rhs = codeDashMatch[2].trim();
    if (isTtcAgency(agency) && baseNum in TTC_ROUTE_NAMES) {
      return expandBareTtcRouteCode(code);
    }
    if (
      STOP_CONNECTOR_NOISE_RE.test(rhs) ||
      /\b(?:station|terminal|loop)\b/i.test(rhs) ||
      ADDRESS_SUFFIX_RE.test(rhs.toUpperCase().replace(/\./g, ''))
    ) {
      if (!isTtcAgency(agency)) {
        const expanded = expandBareRegionalRouteCode(code, agency);
        if (expanded !== code.replace(/^0+/, '') && expanded !== code) {
          return expanded;
        }
      }
      return `Route ${code}`;
    }
    return `${code} ${rhs}`;
  }

  const dashMatch = LEADING_DASH_ROUTE_RE.exec(candidate);
  if (dashMatch) {
    return normalizeExtractedRoute(dashMatch[1], agency);
  }

  const routeBusMatch = EXPLICIT_ROUTE_OR_BUS_PREFIX_RE.exec(candidate);
  if (routeBusMatch) {
    const code = routeBusMatch[1].toUpperCase();
    if (isTtcAgency(agency)) return expandBareTtcRouteCode(code);
    const expanded = expandBareRegionalRouteCode(code, agency);
    if (
      expanded !== code.replace(/^0+/, '') &&
      expanded !== code &&
      !/^\d+[A-Z]?$/.test(expanded)
    ) {
      return expanded;
    }
    return `Route ${code}`;
  }

  const scNameMatch = EXPLICIT_STREETCAR_NAME_RE.exec(candidate);
  if (scNameMatch) {
    return scNameMatch[1].trim();
  }

  const brtMatch = REGIONAL_BRT_LINE_RE.exec(candidate);
  if (brtMatch) {
    return brtMatch[1].trim();
  }

  if (!STOP_CONNECTOR_NOISE_RE.test(candidate) && !candidate.includes('&')) {
    const standalone = STANDALONE_ROUTE_RE.exec(candidate);
    if (standalone) {
      const baseNum = standalone[1];
      const fullCode = `${baseNum}${(standalone[2] ?? '').toUpperCase()}`;
      const rest = standalone[3].trim();
      const restNorm = rest
        .toUpperCase()
        .replace(/\./g, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (isTtcAgency(agency)) {
        const knownName = TTC_ROUTE_NAMES[baseNum]?.toUpperCase();
        if (knownName) {
          const matchesKnown =
            restNorm === knownName ||
            (restNorm.startsWith(`${knownName} `) &&
              (!ADDRESS_SUFFIX_RE.test(restNorm) ||
                ROUTE_KEYWORD_RE.test(restNorm))) ||
            (knownName.startsWith(`${restNorm} `) &&
              !ADDRESS_SUFFIX_RE.test(restNorm));
          if (matchesKnown) {
            return expandBareTtcRouteCode(fullCode);
          }
        }
      } else {
        const hasKeyword = ROUTE_KEYWORD_RE.test(restNorm);
        const hasAddrSuffix = ADDRESS_SUFFIX_RE.test(restNorm);
        if (
          (!hasAddrSuffix || hasKeyword) &&
          !NON_ROUTE_FACILITY_RE.test(restNorm) &&
          restNorm.split(/\s+/).length <= 4
        ) {
          const expanded = expandBareRegionalRouteCode(fullCode, agency);
          const expandedNorm = expanded
            .toUpperCase()
            .replace(/\s+/g, ' ')
            .trim();
          const codePrefix = fullCode.replace(/^0+/, '').toUpperCase();
          if (
            expandedNorm !== codePrefix &&
            expandedNorm === `${codePrefix} ${restNorm}`
          ) {
            return expanded;
          }
          return `${fullCode} ${rest}`;
        }
      }
    }
  }

  return null;
}

function extractRouteLabel(ev: PrestoEvent): string | null {
  const direct = (ev.route ?? '').trim();
  if (direct && direct !== '0') {
    return normalizeExtractedRoute(direct, ev.agency);
  }

  if (ev.rawDetails) {
    for (const [k, v] of Object.entries(ev.rawDetails)) {
      if (!RAW_ROUTE_KEY_RE.test(k)) continue;
      const val = v.trim();
      if (val && val !== '0') {
        return normalizeExtractedRoute(val, ev.agency);
      }
    }
  }

  return (
    extractRouteLabelFromText(ev.location, ev.agency) ??
    extractRouteLabelFromText(ev.tapOnLocation, ev.agency)
  );
}

function omitRedundantSublabel(
  label: string,
  agency: string,
): string | undefined {
  const cleanAgency = agency.trim();
  if (!cleanAgency) return undefined;
  const lowerLabel = label.trim().toLowerCase();
  const lowerAgency = cleanAgency.toLowerCase();
  if (lowerLabel === lowerAgency || lowerLabel.endsWith(`(${lowerAgency})`)) {
    return undefined;
  }
  return cleanAgency;
}

function buildUnresolvedTransitFallback(
  ev: PrestoEvent,
  mode: 'bus' | 'streetcar',
  stopLabel: string | null,
): { label: string; sublabel?: string } {
  if (stopLabel && stopLabel.trim()) {
    const label = stopLabel.trim();
    return {
      label,
      sublabel: omitRedundantSublabel(label, ev.agency),
    };
  }

  const rawLoc = ev.location.trim();
  if (rawLoc && !isGenericStopText(rawLoc, ev.agency) && !/^\d+$/.test(rawLoc)) {
    return {
      label: rawLoc,
      sublabel: omitRedundantSublabel(rawLoc, ev.agency),
    };
  }

  const cleanAgency = ev.agency.trim();
  const lowerAgency = cleanAgency.toLowerCase();
  if (
    cleanAgency &&
    lowerAgency !== 'presto' &&
    lowerAgency !== 'presto system'
  ) {
    if (isTtcAgency(cleanAgency)) {
      return {
        label: mode === 'streetcar' ? 'TTC Streetcar' : 'TTC Bus',
      };
    }
    if (
      lowerAgency.includes('go transit') ||
      /^go(?:\s+(?:rail|bus))?$/.test(lowerAgency)
    ) {
      return { label: 'GO Bus' };
    }
    return { label: cleanAgency };
  }

  return { label: mode === 'streetcar' ? 'Streetcar' : 'Bus' };
}

function extractStopLabel(ev: PrestoEvent): string | null {
  const rawOn =
    ev.tapOnLocation && !isGenericStopText(ev.tapOnLocation, ev.agency)
      ? stripLeadingRoutePrefix(ev.tapOnLocation)
      : null;
  const on = rawOn && !isGenericStopText(rawOn, ev.agency) ? rawOn : null;
  const rawOff =
    ev.tapOffLocation && !isGenericStopText(ev.tapOffLocation, ev.agency)
      ? stripLeadingRoutePrefix(ev.tapOffLocation)
      : null;
  const off = rawOff && !isGenericStopText(rawOff, ev.agency) ? rawOff : null;

  if (on && off) return `${on} → ${off}`;
  if (on) return on;
  if (off) return off;

  if (!isGenericStopText(ev.location, ev.agency)) {
    const stripped = stripLeadingRoutePrefix(ev.location);
    if (stripped && !isGenericStopText(stripped, ev.agency)) {
      return stripped;
    }
    return ev.location.trim();
  }

  const rawLocId =
    ev.rawDetails?.['deviceInfo.deviceTopology.locationId']?.trim() || '';
  if (/^\d+$/.test(rawLocId) && Number(rawLocId) > 0) {
    return `Stop #${rawLocId} (${ev.agency})`;
  }
  return null;
}

function getTapDisplayInfo(ev: PrestoEvent): {
  label: string;
  onStop: string | null;
  offStop: string | null;
  isSpecific: boolean;
} {
  const on =
    ev.tapOnLocation && !isGenericStopText(ev.tapOnLocation, ev.agency)
      ? ev.tapOnLocation.trim()
      : null;
  const off =
    ev.tapOffLocation && !isGenericStopText(ev.tapOffLocation, ev.agency)
      ? ev.tapOffLocation.trim()
      : null;

  if (on && off) {
    return { label: `${on} → ${off}`, onStop: on, offStop: off, isSpecific: true };
  }
  if (on) {
    return { label: on, onStop: on, offStop: null, isSpecific: true };
  }
  if (off) {
    return { label: off, onStop: null, offStop: off, isSpecific: true };
  }
  if (!isGenericStopText(ev.location, ev.agency)) {
    const clean = ev.location.trim();
    return { label: clean, onStop: null, offStop: null, isSpecific: true };
  }

  const rawLocId =
    ev.rawDetails?.['deviceInfo.deviceTopology.locationId']?.trim() || '';
  if (/^\d+$/.test(rawLocId) && Number(rawLocId) > 0) {
    return {
      label: `Stop #${rawLocId} (${ev.agency})`,
      onStop: null,
      offStop: null,
      isSpecific: true,
    };
  }

  return {
    label: `${ev.agency} Ride`,
    onStop: null,
    offStop: null,
    isSpecific: false,
  };
}

function getRawModeHint(ev: PrestoEvent): string {
  if (!ev.rawDetails) return '';
  const hints: string[] = [];
  for (const [k, v] of Object.entries(ev.rawDetails)) {
    if (
      /(?:^|\.)(?:mode|transitmode|modeid|vehiclemode|transportmode|modename|modedescription|servicemode|serviceType|devicetype|routetype|routetypename|transitmodename|vehicletype|vehiclecategory|devicecategory|modeoftransport)$/i.test(
        k,
      )
    ) {
      const trimmed = v.trim();
      if (trimmed) hints.push(trimmed);
    }
  }
  return hints.join(' ');
}

function getRawNumericModeId(ev: PrestoEvent): number | null {
  if (!ev.rawDetails) return null;
  for (const [k, v] of Object.entries(ev.rawDetails)) {
    if (
      /(?:^|\.)(?:transitmode|modeid|vehiclemode|transportmode|servicemode|devicetopology\.mode|mode)$/i.test(
        k,
      )
    ) {
      const trimmed = v.trim();
      if (/^[1-5]$/.test(trimmed)) {
        return Number(trimmed);
      }
    }
  }
  return null;
}

function getRawVehicleId(ev: PrestoEvent): number | null {
  if (!ev.rawDetails) return null;
  for (const [k, v] of Object.entries(ev.rawDetails)) {
    if (/(?:^|\.)(?:vehicleid|vehiclenumber)$/i.test(k)) {
      const trimmed = v.trim();
      if (/^\d+$/.test(trimmed)) {
        const parsed = Number(trimmed);
        if (parsed > 0) return parsed;
      }
    }
  }
  return null;
}

function isTtcStreetcarVehicle(id: number | null): boolean {
  return (
    id !== null &&
    ((id >= 4400 && id <= 4699) || (id >= 4000 && id <= 4251))
  );
}

function isTtcBusVehicle(id: number | null): boolean {
  return (
    id !== null &&
    ((id >= 1000 && id <= 1999) ||
      (id >= 3000 && id <= 3999) ||
      (id >= 6000 && id <= 9999))
  );
}

const TTC_STREETCAR_NUMBER_PART =
  '(?:501|502|503|504|505|506|507|508|509|510|511|512|514|301|303|304|305|306|310|312)';
const TTC_STREETCAR_CORRIDOR_RE =
  /\b(?:queen|king|carlton|dundas|spadina|bathurst|st\.?\s*clair|harbourfront|kingston|college|lake\s*shore|cherry|long\s*branch|downtowner|roncesvalles)\b/i;
const TTC_STREETCAR_ROUTE_RE = new RegExp(
  `^${TTC_STREETCAR_NUMBER_PART}[A-Z]?(?:\\b|$)`,
  'i',
);
const TTC_STREETCAR_LOCATION_PREFIX_RE = new RegExp(
  `^${TTC_STREETCAR_NUMBER_PART}[A-Z]?\\s+(?:${TTC_STREETCAR_CORRIDOR_RE.source}|-\\s)`,
  'i',
);
const TTC_STREETCAR_LOOP_RE =
  /\b(?:queens?\s+quay|harbourfront|russell\s+carhouse|roncesvalles\s+carhouse|leslie\s+barns|streetcar\s+(?:platform|loop|bay|stop)|(?:exhibition|distillery|neville\s+park|bingham|high\s+park|humber|long\s+branch|fleet|wolseley|earlscourt|gunns|dufferin\s+gate|sunnyside|union\s+station|spadina\s+st(?:atio)?n|st\.?\s*clair\s+(?:west\s+)?st(?:atio)?n|broadview\s+st(?:atio)?n|bathurst\s+st(?:atio)?n|dundas\s+west\s+st(?:atio)?n)\s+loop)\b/i;
const TTC_STREETCAR_ON_STREET_RE =
  /^(?:king\s+st\.?\s+(?:e|w|east|west)|queen\s+st\.?\s+(?:e|w|east|west)|spadina\s+ave\.?|queens?\s+quay(?:\s+(?:e|w|east|west))?|carlton\s+st\.?|college\s+st\.?|fleet\s+st\.?|roncesvalles\s+ave\.?|howard\s+park\s+ave\.?)\s+(?:at|@)\s+/i;
const GO_BUS_LOCATION_RE =
  /\bbus\b|busloop|\bterminal\b|airportterminal|\btransitway\b|\bbrt\b|\bpark\s*(?:&|and)\s*ride\b|\bpnr\b|gostationpark\b|\bcarpool\b|\buniversity\b|\buniv\b|\buni\b|\bcollege\b|\btown\s+centre\b|twn\s+cntre|richmond\s+hill\s+centre|\bmall\b|\bplaza\b|square\s+one|vaughan\s+mills|shopper'?s\s+world|smart\s+centre|yorkdale|york\s+mills|\bfinch\b|scarborough\s+centre|\b(?:highway|hwy|dur\s+hw)\.?\s*\d+\b|\busbt\b|\bbt\b|(?:^|\s)ttc\s*-|\bzone\s*\d+\b|\bmcmaster\b|\bu\s+of\s+t\b|pearson\s+airport|wonderland|erin\s+mills|yonge\s+sheppard|winston\s+churchill|mel\s+lastman|\bymca\b|\band\b|\s+a(?=\s|$)/i;
const NON_SUBWAY_TTC_STATION_RE =
  /\b(?:renforth|dixie|tahoe|etobicoke\s+creek|spectrum|orbitor|cawthra|tomken|central\s+parkway|city\s+centre|erin\s+mills|winston\s+churchill)\b/i;
const SYNTHETIC_FALLBACK_STOP_RE = /^Stop #\d+\s*\(.+\)$/i;

export function classifyTransitMode(ev: PrestoEvent): TransitModeId {
  const agencyLower = ev.agency.toLowerCase();
  const routeLabel = extractRouteLabel(ev) || '';
  const stopLabel = extractStopLabel(ev) || '';
  const locText = [ev.route, ev.location, ev.tapOnLocation, ev.tapOffLocation]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(' ');
  const rawMode = getRawModeHint(ev);
  const rawNumericMode = getRawNumericModeId(ev);
  const vehicleId = getRawVehicleId(ev);
  const isSyntheticStop = SYNTHETIC_FALLBACK_STOP_RE.test(stopLabel);

  // 1. UP Express
  if (
    agencyLower === 'up' ||
    agencyLower.includes('up express') ||
    agencyLower.includes('union pearson') ||
    agencyLower === 'upx' ||
    /\b(?:up\s+express|union\s+pearson|upx)\b/i.test(locText) ||
    /\bup\s+(?:union|bloor|weston|pearson|mount\s+dennis)\b/i.test(locText)
  ) {
    return 'up-express';
  }

  // 2. GO Transit (Train vs Bus)
  if (
    agencyLower.includes('go transit') ||
    /^go(?:\s+(?:rail|bus))?$/.test(agencyLower)
  ) {
    const explicitRail =
      /\brail\b|\btrain\b/i.test(`${locText} ${rawMode}`) ||
      rawNumericMode === 5;
    const isBus =
      /\bbus\b/i.test(rawMode) ||
      (!explicitRail &&
        (rawNumericMode === 2 ||
          /^\d{1,3}[A-Z]?\b/i.test(routeLabel) ||
          (vehicleId !== null && vehicleId > 0) ||
          GO_BUS_LOCATION_RE.test(locText) ||
          (!isSyntheticStop && /@|\bat\b|stop\s*#/i.test(stopLabel))));
    return isBus ? 'bus' : 'go-train';
  }

  // 3. Regional bus agencies (checked before TTC streetcar numbers like Brampton Züm 501/505/511)
  if (
    /york|yrt|\bviva\b|miway|mississauga|brampton|durham|\bdrt\b|hamilton|\bhsr\b|oakville|burlington|oc transpo|\bsto\b|grand river|\bgrt\b/i.test(
      agencyLower,
    )
  ) {
    if (
      agencyLower.includes('oc transpo') &&
      (/\bo-?train\b|\bline\s*[124]\b|\bconfederation\b|\btrillium\b|\bsubway\b|\bmetro\b/i.test(
        `${locText} ${rawMode}`,
      ) ||
        rawNumericMode === 1 ||
        rawNumericMode === 3 ||
        rawNumericMode === 5)
    ) {
      return 'subway';
    }
    return 'bus';
  }

  const isTtc =
    agencyLower.includes('toronto transit') || agencyLower === 'ttc';
  const hasExplicitBusText = /\bbus\b|\bshuttle\b|wheel-trans/i.test(
    `${rawMode} ${routeLabel} ${locText}`,
  );
  const trimmedLocation = ev.location.trim();
  const matchesTtcStreetcarRoute =
    Boolean(routeLabel) && TTC_STREETCAR_ROUTE_RE.test(routeLabel);
  const matchesTtcStreetcarLocationPrefix =
    !routeLabel && TTC_STREETCAR_LOCATION_PREFIX_RE.test(trimmedLocation);
  const knownTtcStreetcar = isTtc && isTtcStreetcarVehicle(vehicleId);
  const knownTtcBus = isTtc && isTtcBusVehicle(vehicleId);
  const stopCandidates = stopLabel
    .split('→')
    .map((s) => normalizeSubwayStationKey(s));
  const matchesKnownStation = stopCandidates.some(
    (key) => Boolean(key) && key in TTC_SUBWAY_STATION_LINES,
  );

  // 4. Streetcar
  if (
    /\bstreetcar\b|\btram\b|\blrv\b/i.test(rawMode) ||
    (!hasExplicitBusText &&
      (rawNumericMode === 3 || rawNumericMode === 4)) ||
    (!hasExplicitBusText && knownTtcStreetcar) ||
    (!hasExplicitBusText && /\bstreetcar\b|\btram\b/i.test(locText)) ||
    (!hasExplicitBusText &&
      !knownTtcBus &&
      (matchesTtcStreetcarRoute || matchesTtcStreetcarLocationPrefix) &&
      (isTtc || TTC_STREETCAR_CORRIDOR_RE.test(`${routeLabel} ${ev.location}`))) ||
    (!hasExplicitBusText &&
      !knownTtcBus &&
      isTtc &&
      !routeLabel &&
      !isSyntheticStop &&
      (TTC_STREETCAR_LOOP_RE.test(stopLabel) ||
        TTC_STREETCAR_ON_STREET_RE.test(stopLabel) ||
        (!matchesKnownStation && isKnownTtcStreetcarOnlyStop(stopLabel))))
  ) {
    return 'streetcar';
  }

  // 5. Explicit bus route or facility clues before subway station-name check
  const hasExplicitBusFacility =
    /\bbus\b|\bterminal\b|\bbus\s+bay\b|\bbay\s+\d+[a-z]?\b|\bbus\s+platform\b/i.test(
      stopLabel,
    );
  if (
    /^\d{1,3}[A-Z]?\b/i.test(routeLabel) ||
    hasExplicitBusText ||
    hasExplicitBusFacility ||
    rawNumericMode === 2 ||
    knownTtcBus
  ) {
    return 'bus';
  }

  // 6. Subway
  if (
    rawNumericMode === 1 ||
    /\b(?:line\s*[12456]|subway|metro|yonge[\s-]*university|bloor[\s-]*danforth|sheppard\s+line)\b/i.test(
      `${routeLabel} ${locText} ${rawMode}`,
    ) ||
    /\bfare\s*gate\b/i.test(rawMode) ||
    matchesKnownStation ||
    (isTtc &&
      /\bstation\b/i.test(stopLabel) &&
      !NON_SUBWAY_TTC_STATION_RE.test(stopLabel) &&
      !/\bbus\b|\bterminal\b|\bgo\b|\bloop\b|\btransitway\b|\bbay\s+\d+[a-z]?\b/i.test(
        stopLabel,
      ))
  ) {
    return 'subway';
  }

  // 7. Remaining bus surface-stop clues (never match synthetic Stop #<id> fallbacks)
  if (
    !isSyntheticStop &&
    (/stop\s*#|express|\bat\b|@|\//i.test(stopLabel) ||
      (isTtc && stopLabel.length > 0))
  ) {
    return 'bus';
  }

  return 'other';
}

function inferSubwayLines(ev: PrestoEvent): string[] {
  const routeText = `${ev.route ?? ''} ${ev.location}`;
  const numMatch = /\bline\s*([12456])\b/i.exec(routeText);
  if (numMatch) {
    const n = numMatch[1];
    if (n === '1') return [LINE_1];
    if (n === '2') return [LINE_2];
    if (n === '4') return [LINE_4];
    if (n === '5') return ['Line 5 Eglinton'];
    if (n === '6') return ['Line 6 Finch West'];
  }
  if (/yonge[\s-]*university/i.test(routeText)) return [LINE_1];
  if (/bloor[\s-]*danforth/i.test(routeText)) return [LINE_2];
  if (/sheppard\s+line/i.test(routeText)) return [LINE_4];

  const stopLabel = extractStopLabel(ev);
  if (stopLabel) {
    for (const part of stopLabel.split('→')) {
      const key = normalizeSubwayStationKey(part);
      if (key in TTC_SUBWAY_STATION_LINES) {
        return TTC_SUBWAY_STATION_LINES[key];
      }
    }
  }
  return [];
}

function parseLineNumberFromLineName(lineName: string): number | null {
  const match = /\bLine\s*([12456])\b/i.exec(lineName);
  return match ? Number(match[1]) : null;
}

export function getSubwayLineNumbersForStation(label: string): number[] {
  const lineNumbers = new Set<number>();

  const explicitLine = /\bLine\s*([12456])\b/i.exec(label);
  if (explicitLine) {
    lineNumbers.add(Number(explicitLine[1]));
  }

  for (const part of label.split('→')) {
    const key = normalizeSubwayStationKey(part);
    const lines = key ? TTC_SUBWAY_STATION_LINES[key] : undefined;
    if (lines) {
      for (const lineName of lines) {
        const num = parseLineNumberFromLineName(lineName);
        if (num !== null) {
          lineNumbers.add(num);
        }
      }
    }
  }

  return Array.from(lineNumbers).sort((a, b) => a - b);
}

function toLocalDayKey(date: Date): string {
  return getEasternDateParts(date).dayKey;
}

function toLocalMonthKey(date: Date): string {
  return getEasternDateParts(date).monthKey;
}

function parseDayKeyToUtcMs(dayKey: string): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function formatDateFromDayKey(dayKey: string): string {
  return formatCalendarDayKey(dayKey);
}

function formatMonthLabel(monthKey: string, singleYear: boolean): string {
  return formatCalendarMonthKey(monthKey, singleYear);
}

function formatTapTime(date: Date): string {
  return formatEasternTime(date);
}

function formatHourShortLabel(hour: number): string {
  const wrapped = ((hour % 24) + 24) % 24;
  const h12 = wrapped % 12 === 0 ? 12 : wrapped % 12;
  return `${h12} ${wrapped < 12 ? 'AM' : 'PM'}`;
}

function formatHourRangeLabel(hour: number): string {
  return `${formatHourShortLabel(hour)}–${formatHourShortLabel(hour + 1)}`;
}

function computeAverageTimeOfDayLabel(dates: Date[]): string | null {
  if (dates.length === 0) return null;

  let sinSum = 0;
  let cosSum = 0;
  let wrappedSum = 0;

  for (const d of dates) {
    const { hour: h, minute: m } = getEasternDateParts(d);
    const mins = h * 60 + m;
    const theta = (mins / 1440) * 2 * Math.PI;
    sinSum += Math.sin(theta);
    cosSum += Math.cos(theta);
    wrappedSum += (h < 4 ? h + 24 : h) * 60 + m;
  }

  const resultant = Math.hypot(sinSum, cosSum) / dates.length;
  let avgMins: number;
  if (resultant >= 0.05) {
    let angle = Math.atan2(sinSum, cosSum);
    if (angle < 0) angle += 2 * Math.PI;
    avgMins = Math.round((angle / (2 * Math.PI)) * 1440) % 1440;
  } else {
    avgMins = Math.round(wrappedSum / dates.length) % 1440;
  }

  return formatMinutesOfDay(avgMins);
}

function matchesPeriod(
  ev: PrestoEvent,
  period: WrappedPeriod,
  nowMs: number,
): boolean {
  const ts = Date.parse(ev.time);
  if (!Number.isFinite(ts)) return false;

  if (period === 'all') return true;
  if (period === 'last-12m') {
    const startMs = nowMs - 365 * ONE_DAY_MS;
    return ts >= startMs && ts <= nowMs;
  }
  if (period.startsWith('year:')) {
    const targetYear = Number(period.slice(5));
    return getEasternDateParts(new Date(ts)).year === targetYear;
  }
  return true;
}

function formatPeriodLabel(period: WrappedPeriod): string {
  if (period === 'last-12m') return 'Past 12 Months';
  if (period === 'all') return 'All Time';
  return `${period.slice(5)} Year in Review`;
}

const PASS_TYPE_PATTERN = /(?:^|[\s_-])pass(?:es)?(?:$|[\s_-])/i;

function isZeroFareTransfer(ev: PrestoEvent): boolean {
  return (
    ev.category === 'ride' &&
    ev.amountCents === 0 &&
    ev.tapPhase !== 'tap-off' &&
    !PASS_TYPE_PATTERN.test(ev.type || '')
  );
}

function groupIntoTrips(usagesAsc: PrestoEvent[]): {
  trips: GroupedTrip[];
  transfers: PrestoEvent[];
  freeTransferCount: number;
  transferSpentCents: number;
} {
  const trips: GroupedTrip[] = [];
  const transfers: PrestoEvent[] = [];
  let freeTransferCount = 0;
  let transferSpentCents = 0;

  const unpairedTapOn = new Map<string, number>();

  for (const ev of usagesAsc) {
    const ts = Date.parse(ev.time);
    if (!Number.isFinite(ts)) continue;
    const date = new Date(ts);
    const info = getTapDisplayInfo(ev);

    if (ev.category === 'transfer' || isZeroFareTransfer(ev)) {
      transfers.push(ev);
      const amt = ev.amountCents ?? 0;
      if (amt <= 0) {
        freeTransferCount += 1;
      } else {
        transferSpentCents += amt;
      }
      continue;
    }

    const pairKey = `${ev.cardId}|${ev.agency}`;
    if (ev.tapPhase === 'tap-off') {
      const prevIdx = unpairedTapOn.get(pairKey);
      if (prevIdx !== undefined) {
        const prevTrip = trips[prevIdx];
        if (ts - prevTrip.startTs <= THREE_HOURS_MS) {
          unpairedTapOn.delete(pairKey);
          const offCents = ev.amountCents ?? 0;
          prevTrip.spentCents = Math.max(0, prevTrip.spentCents + offCents);
          prevTrip.taps += 1;
          prevTrip.route = prevTrip.route || extractRouteLabel(ev);

          const onName =
            prevTrip.onStop || (prevTrip.isSpecificLabel ? prevTrip.label : null);
          const offName = info.offStop || (info.isSpecific ? info.label : null);
          if (onName && offName) {
            prevTrip.label = `${onName} → ${offName}`;
            prevTrip.onStop = onName;
            prevTrip.offStop = offName;
            prevTrip.isSpecificLabel = true;
          } else if (offName && !prevTrip.isSpecificLabel) {
            prevTrip.label = offName;
            prevTrip.offStop = offName;
            prevTrip.isSpecificLabel = true;
          }
          continue;
        }
      }
    }

    const tripIndex = trips.length;
    trips.push({
      cardId: ev.cardId,
      agency: ev.agency,
      route: extractRouteLabel(ev),
      label: info.label,
      onStop: info.onStop,
      offStop: info.offStop,
      isSpecificLabel: info.isSpecific,
      startTs: ts,
      startDate: date,
      dayKey: toLocalDayKey(date),
      monthKey: toLocalMonthKey(date),
      spentCents: Math.max(0, ev.amountCents ?? 0),
      taps: 1,
    });

    if (ev.tapPhase === 'tap-on') {
      unpairedTapOn.set(pairKey, tripIndex);
    }
  }

  return { trips, transfers, freeTransferCount, transferSpentCents };
}

export function getAvailableWrappedPeriods(
  events: PrestoEvent[],
  now: Date = new Date(),
): WrappedPeriodOption[] {
  const nowMs = now.getTime();
  const usageEvents = events.filter(
    (e) =>
      (e.category === 'ride' || e.category === 'transfer') &&
      Number.isFinite(Date.parse(e.time)),
  );

  const countForPeriod = (period: WrappedPeriod): number => {
    const filtered = usageEvents
      .filter((e) => matchesPeriod(e, period, nowMs))
      .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
    return groupIntoTrips(filtered).trips.length;
  };

  const years = Array.from(
    new Set(
      usageEvents.map(
        (e) => getEasternDateParts(new Date(Date.parse(e.time))).year,
      ),
    ),
  ).sort((a, b) => b - a);

  const options: WrappedPeriodOption[] = [
    {
      id: 'last-12m',
      label: 'Past 12 Months',
      tripCount: countForPeriod('last-12m'),
    },
  ];

  for (const year of years) {
    const id: WrappedPeriod = `year:${year}`;
    options.push({
      id,
      label: String(year),
      tripCount: countForPeriod(id),
    });
  }

  options.push({
    id: 'all',
    label: 'All Time',
    tripCount: countForPeriod('all'),
  });

  return options;
}

export function getDefaultWrappedPeriod(
  events: PrestoEvent[],
  now: Date = new Date(),
): WrappedPeriod {
  const nowMs = now.getTime();
  const usageEvents = events.filter(
    (e) =>
      (e.category === 'ride' || e.category === 'transfer') &&
      Number.isFinite(Date.parse(e.time)),
  );

  const nowParts = getEasternDateParts(now);
  const thisYear = nowParts.year;
  const lastYear = thisYear - 1;

  const hasThisYear = usageEvents.some((e) =>
    matchesPeriod(e, `year:${thisYear}`, nowMs),
  );
  if (nowParts.month >= 11 && hasThisYear) {
    return `year:${thisYear}`;
  }

  const hasLastYear = usageEvents.some((e) =>
    matchesPeriod(e, `year:${lastYear}`, nowMs),
  );
  if (hasLastYear) {
    return `year:${lastYear}`;
  }

  const hasLast12m = usageEvents.some((e) =>
    matchesPeriod(e, 'last-12m', nowMs),
  );
  if (hasLast12m) {
    return 'last-12m';
  }

  return 'all';
}

function pickTopDayZone(counts: Map<GtaZoneId, number>): {
  zone: GtaZoneId;
  days: number;
} | null {
  let best: { zone: GtaZoneId; days: number } | null = null;
  for (const [zone, days] of counts.entries()) {
    if (!best || days > best.days) {
      best = { zone, days };
    }
  }
  return best;
}

function buildPrimaryPersona(params: {
  totalTrips: number;
  totalTaps: number;
  activeDays: number;
  topAgencies: RankedStatItem[];
  totalRouteRides: number;
  distinctRoutes: number;
  top2RouteShare: number;
  ottawaTrips: number;
  locatedGtaTrips: number;
  withinDowntownTrips: number;
  outsideDowntownTrips: number;
  gtaZoneTripCounts: Map<GtaZoneId, number>;
  locatedWeekdays: number;
  suburbCommuteDays: number;
  suburbZoneCounts: Map<GtaZoneId, number>;
  reverseCommuteDays: number;
  reverseDestCounts: Map<GtaZoneId, number>;
  crossTownCommuteDays: number;
  crossTownCorridorCounts: Map<string, number>;
  totalWeekdayTaps: number;
  campusHubStats: Map<string, { days: number; weekdayTaps: number }>;
}): CommuterPersona {
  const {
    totalTrips,
    totalTaps,
    activeDays,
    topAgencies,
    totalRouteRides,
    distinctRoutes,
    top2RouteShare,
    ottawaTrips,
    locatedGtaTrips,
    withinDowntownTrips,
    outsideDowntownTrips,
    gtaZoneTripCounts,
    locatedWeekdays,
    suburbCommuteDays,
    suburbZoneCounts,
    reverseCommuteDays,
    reverseDestCounts,
    crossTownCommuteDays,
    crossTownCorridorCounts,
    totalWeekdayTaps,
    campusHubStats,
  } = params;

  if (totalTaps === 0) {
    return {
      title: 'Ready to Ride',
      summary: 'No transit taps recorded in this window yet.',
    };
  }

  const isGtaRider = ottawaTrips <= locatedGtaTrips;

  if (
    isGtaRider &&
    suburbCommuteDays >= 4 &&
    ((locatedWeekdays > 0 && suburbCommuteDays / locatedWeekdays >= 0.35) ||
      suburbCommuteDays >= 10)
  ) {
    const topSuburb = pickTopDayZone(suburbZoneCounts)?.zone ?? 'mississauga';
    return {
      title: 'Suburb Commuter',
      summary: `Regular weekday trips between ${ZONE_DISPLAY_NAMES[topSuburb]} and downtown Toronto.`,
    };
  }

  if (
    isGtaRider &&
    reverseCommuteDays >= 4 &&
    ((locatedWeekdays > 0 && reverseCommuteDays / locatedWeekdays >= 0.35) ||
      reverseCommuteDays >= 10)
  ) {
    const topDest = pickTopDayZone(reverseDestCounts)?.zone ?? 'north-york';
    return {
      title: 'Reverse Commuter',
      summary: `Mornings starting in downtown Toronto and evenings heading back from ${ZONE_DISPLAY_NAMES[topDest]}.`,
    };
  }

  let topCampus: { name: string; days: number; weekdayTaps: number } | null = null;
  for (const [name, stat] of campusHubStats.entries()) {
    if (
      !topCampus ||
      stat.days > topCampus.days ||
      (stat.days === topCampus.days && stat.weekdayTaps > topCampus.weekdayTaps)
    ) {
      topCampus = { name, days: stat.days, weekdayTaps: stat.weekdayTaps };
    }
  }
  if (
    topCampus &&
    topCampus.days >= 5 &&
    totalWeekdayTaps > 0 &&
    topCampus.weekdayTaps / totalWeekdayTaps >= 0.35
  ) {
    const pct = Math.round((topCampus.weekdayTaps / totalWeekdayTaps) * 100);
    return {
      title: 'Campus Commuter',
      summary: `${pct}% of your weekday rides centered around ${topCampus.name}.`,
    };
  }

  if (
    isGtaRider &&
    crossTownCommuteDays >= 4 &&
    ((locatedWeekdays > 0 && crossTownCommuteDays / locatedWeekdays >= 0.35) ||
      crossTownCommuteDays >= 10)
  ) {
    let bestCorridor = 'outer neighbourhoods and downtown Toronto';
    let bestCorridorDays = -1;
    for (const [label, days] of crossTownCorridorCounts.entries()) {
      if (days > bestCorridorDays) {
        bestCorridorDays = days;
        bestCorridor = label;
      }
    }
    return {
      title: 'Cross-Town Commuter',
      summary: `Regular weekday trips between ${bestCorridor}.`,
    };
  }

  if (
    isGtaRider &&
    locatedGtaTrips >= 5 &&
    totalTrips > 0 &&
    locatedGtaTrips / totalTrips >= 0.5
  ) {
    const downtownShare = withinDowntownTrips / locatedGtaTrips;
    if (downtownShare > 0.8) {
      return {
        title: 'Crodie',
        summary: `${Math.round(downtownShare * 100)}% of your rides stayed inside downtown Toronto.`,
      };
    }
    const outsideShare = outsideDowntownTrips / locatedGtaTrips;
    if (outsideShare > 0.8) {
      return {
        title: 'Gerber',
        summary: `${Math.round(outsideShare * 100)}% of your rides stayed outside downtown Toronto.`,
      };
    }
  }

  if (totalRouteRides >= 15 && distinctRoutes >= 10 && top2RouteShare < 0.5) {
    return {
      title: 'Transit Nomad',
      summary: `You got around on ${distinctRoutes} different routes across the network.`,
    };
  }

  if (
    totalRouteRides >= 10 &&
    activeDays >= 5 &&
    (distinctRoutes <= 3 || top2RouteShare >= 0.8)
  ) {
    return {
      title: 'Plain Jane',
      summary: `Your top ${Math.min(2, distinctRoutes)} ${distinctRoutes === 1 ? 'route' : 'routes'} made up ${Math.round(top2RouteShare * 100)}% of your rides. Pure routine.`,
    };
  }

  if (topAgencies.length >= 3) {
    return {
      title: 'Regional Connector',
      summary: `You rode across ${topAgencies.length} different transit systems (${topAgencies
        .slice(0, 3)
        .map((a) => a.label)
        .join(', ')}).`,
    };
  }

  if (isGtaRider && gtaZoneTripCounts.size >= 2) {
    const sortedZones = [...gtaZoneTripCounts.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    );
    if (sortedZones.length >= 3 && sortedZones[2][1] >= 2) {
      return {
        title: 'City Hopper',
        summary: `Your rides spanned ${ZONE_DISPLAY_NAMES[sortedZones[0][0]]}, ${ZONE_DISPLAY_NAMES[sortedZones[1][0]]}, and ${ZONE_DISPLAY_NAMES[sortedZones[2][0]]}.`,
      };
    }
    return {
      title: 'City Hopper',
      summary: `Your rides bridged ${ZONE_DISPLAY_NAMES[sortedZones[0][0]]} and ${ZONE_DISPLAY_NAMES[sortedZones[1][0]]}.`,
    };
  }

  if (isGtaRider && gtaZoneTripCounts.size === 1) {
    const onlyZone = [...gtaZoneTripCounts.keys()][0];
    return {
      title: 'City Hopper',
      summary: `Most of your rides stayed around ${ZONE_DISPLAY_NAMES[onlyZone]}.`,
    };
  }

  return {
    title: 'City Hopper',
    summary: `Steady everyday riding anchored by ${topAgencies[0]?.label || 'PRESTO transit'}.`,
  };
}

function buildSecondaryPersona(params: {
  totalTrips: number;
  totalTaps: number;
  topAgencies: RankedStatItem[];
  modeTotals: Record<TransitModeId, { taps: number; spentCents: number }>;
  freeTransferCount: number;
  nightTaps: number;
  weekendTrips: number;
  earlyMorningTaps: number;
}): CommuterPersona {
  const {
    totalTrips,
    totalTaps,
    topAgencies,
    modeTotals,
    freeTransferCount,
    nightTaps,
    weekendTrips,
    earlyMorningTaps,
  } = params;

  if (totalTaps === 0) {
    return {
      title: 'Ready to Ride',
      summary: 'No transit taps recorded in this window yet.',
    };
  }

  const railTaps = modeTotals['go-train'].taps + modeTotals['up-express'].taps;
  const classifiedModeTaps =
    modeTotals.subway.taps +
    modeTotals.bus.taps +
    modeTotals.streetcar.taps +
    railTaps;

  const modeFamilies = [
    {
      taps: modeTotals.subway.taps,
      dominantTitle: 'Subway Surfer',
      regularTitle: 'Subway Regular',
      noun: 'the subway',
      short: 'subway',
    },
    {
      taps: modeTotals.streetcar.taps,
      dominantTitle: 'Streetcar Savant',
      regularTitle: 'Streetcar Regular',
      noun: 'streetcars',
      short: 'streetcar',
    },
    {
      taps: modeTotals.bus.taps,
      dominantTitle: 'Bus Buddy',
      regularTitle: 'Bus Regular',
      noun: 'buses',
      short: 'bus',
    },
    {
      taps: railTaps,
      dominantTitle: 'Train Tripper',
      regularTitle: 'Rail Regular',
      noun: 'GO and UP Express',
      short: 'GO and UP Express',
    },
  ].sort((a, b) => b.taps - a.taps);

  if (classifiedModeTaps >= 5) {
    const top = modeFamilies[0];
    const second = modeFamilies[1];
    const topShare = top.taps / classifiedModeTaps;
    const topPct = Math.round(topShare * 100);

    if (topShare > 0.8) {
      return {
        title: top.dominantTitle,
        summary: `${topPct}% of your transit rides were on ${top.noun}.`,
      };
    }

    if (topShare >= 0.5) {
      if (second && second.taps > 0) {
        const secondPct = Math.round((second.taps / classifiedModeTaps) * 100);
        return {
          title: top.regularTitle,
          summary: `${topPct}% of your rides were on ${top.noun}, with ${secondPct}% on ${second.noun}.`,
        };
      }
      return {
        title: top.regularTitle,
        summary: `${topPct}% of your transit rides were on ${top.noun}.`,
      };
    }

    const mixParts = modeFamilies
      .filter((m) => m.taps > 0)
      .slice(0, 3)
      .map((m) => `${Math.round((m.taps / classifiedModeTaps) * 100)}% ${m.short}`);
    const mixSummary =
      mixParts.length >= 3
        ? `${mixParts.slice(0, -1).join(', ')}, and ${mixParts[mixParts.length - 1]}`
        : mixParts.join(' and ');
    return {
      title: 'Mode Hopper',
      summary: `You mixed it up across ${mixSummary}.`,
    };
  }

  if (nightTaps / totalTaps >= 0.25) {
    return {
      title: 'Night Owl Rider',
      summary: `${Math.round((nightTaps / totalTaps) * 100)}% of your taps happened after 9 PM or before 5 AM.`,
    };
  }

  if (totalTrips > 0 && weekendTrips / totalTrips >= 0.4) {
    return {
      title: 'Weekend Explorer',
      summary: `${Math.round((weekendTrips / totalTrips) * 100)}% of your rides happened on Saturdays and Sundays.`,
    };
  }

  if (earlyMorningTaps / totalTaps >= 0.35) {
    return {
      title: 'Early Bird Commuter',
      summary: `${Math.round((earlyMorningTaps / totalTaps) * 100)}% of your taps happened between 5 AM and 9 AM.`,
    };
  }

  if (freeTransferCount / totalTaps >= 0.2) {
    return {
      title: 'Transfer Tactician',
      summary: `Free transfers made up ${Math.round((freeTransferCount / totalTaps) * 100)}% of your taps.`,
    };
  }

  if (classifiedModeTaps > 0) {
    const top = modeFamilies[0];
    const topPct = Math.round((top.taps / classifiedModeTaps) * 100);
    return {
      title: top.regularTitle,
      summary: `${topPct}% of your transit rides were on ${top.noun}.`,
    };
  }

  return {
    title: 'Everyday Rider',
    summary: `Steady everyday riding anchored by ${topAgencies[0]?.label || 'PRESTO transit'}.`,
  };
}

function buildRankedItems(
  items: Array<{
    key: string;
    label: string;
    sublabel?: string;
    spentCents: number;
    isFallback?: boolean;
  }>,
  denominator: number,
  limit?: number,
): RankedStatItem[] {
  const map = new Map<
    string,
    {
      label: string;
      sublabel?: string;
      count: number;
      spentCents: number;
      isFallback?: boolean;
    }
  >();
  for (const item of items) {
    const existing = map.get(item.key);
    if (existing) {
      existing.count += 1;
      existing.spentCents += item.spentCents;
    } else {
      map.set(item.key, {
        label: item.label,
        ...(item.sublabel ? { sublabel: item.sublabel } : {}),
        ...(item.isFallback ? { isFallback: true } : {}),
        count: 1,
        spentCents: item.spentCents,
      });
    }
  }
  const sorted = Array.from(map.values())
    .sort((a, b) => b.count - a.count || b.spentCents - a.spentCents)
    .map((entry) => ({
      ...entry,
      sharePct:
        denominator > 0 ? Math.round((entry.count / denominator) * 100) : 0,
    }));
  return limit !== undefined ? sorted.slice(0, limit) : sorted;
}

export function computeWrappedSummary(
  events: PrestoEvent[],
  period: WrappedPeriod,
  now: Date = new Date(),
): WrappedSummary {
  const nowMs = now.getTime();
  const periodEvents = events.filter((ev) => matchesPeriod(ev, period, nowMs));

  const loads = periodEvents.filter((e) => e.category === 'load');
  const totalLoadedCents = loads.reduce(
    (sum, e) => sum + Math.max(0, e.amountCents ?? 0),
    0,
  );
  const loadCount = loads.length;

  const usagesAsc = periodEvents
    .filter((e) => e.category === 'ride' || e.category === 'transfer')
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));

  const totalTaps = usagesAsc.length;
  const { trips, transfers, freeTransferCount, transferSpentCents } =
    groupIntoTrips(usagesAsc);

  const totalTrips = trips.length;
  const totalSpentCents =
    trips.reduce((sum, t) => sum + t.spentCents, 0) + transferSpentCents;
  const avgTripCents =
    totalTrips > 0 ? Math.round(totalSpentCents / totalTrips) : 0;
  const avgTapCents =
    totalTaps > 0 ? Math.round(totalSpentCents / totalTaps) : 0;
  const freeTransferPct =
    totalTaps > 0 ? Math.round((freeTransferCount / totalTaps) * 1000) / 10 : 0;
  const estimatedTransferSavingsCents =
    freeTransferCount * TTC_ADULT_FARE_BENCHMARK_CENTS;

  const dateRangeLabel =
    usagesAsc.length > 0
      ? `${formatDateFromDayKey(
          toLocalDayKey(new Date(Date.parse(usagesAsc[0].time))),
        )} – ${formatDateFromDayKey(
          toLocalDayKey(
            new Date(Date.parse(usagesAsc[usagesAsc.length - 1].time)),
          ),
        )}`
      : null;

  // Mode breakdown & per-mode taps across ALL usages (rides + transfers)
  const modeTotals: Record<TransitModeId, { taps: number; spentCents: number }> = {
    subway: { taps: 0, spentCents: 0 },
    bus: { taps: 0, spentCents: 0 },
    streetcar: { taps: 0, spentCents: 0 },
    'go-train': { taps: 0, spentCents: 0 },
    'up-express': { taps: 0, spentCents: 0 },
    other: { taps: 0, spentCents: 0 },
  };

  const subwayStopItems: Array<{
    key: string;
    label: string;
    sublabel?: string;
    spentCents: number;
  }> = [];
  const busRouteItems: Array<{
    key: string;
    label: string;
    sublabel?: string;
    spentCents: number;
    isFallback?: boolean;
  }> = [];
  const busStopItems: Array<{
    key: string;
    label: string;
    sublabel?: string;
    spentCents: number;
  }> = [];
  const streetcarRouteItems: Array<{
    key: string;
    label: string;
    sublabel?: string;
    spentCents: number;
    isFallback?: boolean;
  }> = [];
  const streetcarStopItems: Array<{
    key: string;
    label: string;
    sublabel?: string;
    spentCents: number;
  }> = [];
  const subwayLineWeights = new Map<
    string,
    { weight: number; spentCents: number }
  >();
  let totalSubwayLineWeight = 0;

  const stopSet = new Set<string>();
  const hcOverall = new Map<string, number>();
  const hcByDay = new Map<string, Map<string, number>>();
  const allRouteCounts = new Map<string, number>();
  const campusHubSets = new Map<
    string,
    { days: Set<string>; weekdayTaps: number }
  >();
  const weekdayGeo = new Map<
    string,
    {
      amFirstZone: GtaZoneId | null;
      pmFirstZone: GtaZoneId | null;
      pairedTrips: Array<{ onZone: GtaZoneId; offZone: GtaZoneId; hour: number }>;
    }
  >();
  let totalWeekdayTaps = 0;

  const ensureWeekdayRec = (dayKey: string) => {
    let rec = weekdayGeo.get(dayKey);
    if (!rec) {
      rec = { amFirstZone: null, pmFirstZone: null, pairedTrips: [] };
      weekdayGeo.set(dayKey, rec);
    }
    return rec;
  };

  const pendingAmbiguousRoutes: Array<{
    mode: 'bus' | 'streetcar';
    agency: string;
    spentCents: number;
    dayKey: string;
    routes: string[];
    allowDefaultFallback: boolean;
    fallbackLabel: string;
    fallbackSublabel?: string;
  }> = [];

  const recordHighConfidenceRoute = (
    mode: 'bus' | 'streetcar',
    agency: string,
    dayKey: string,
    routeName: string,
  ) => {
    const bucket = `${mode}\u0000${agency}\u0000${routeName.toLowerCase()}`;
    hcOverall.set(bucket, (hcOverall.get(bucket) ?? 0) + 1);
    if (dayKey) {
      let dayMap = hcByDay.get(dayKey);
      if (!dayMap) {
        dayMap = new Map<string, number>();
        hcByDay.set(dayKey, dayMap);
      }
      dayMap.set(bucket, (dayMap.get(bucket) ?? 0) + 1);
    }
  };

  const pushResolvedRoute = (
    mode: 'bus' | 'streetcar',
    agency: string,
    routeName: string,
    spentCents: number,
    options?: { isFallback?: boolean; sublabel?: string },
  ) => {
    const isFallback = Boolean(options?.isFallback);
    if (!isFallback) {
      const unifiedKey = `${mode}\u0000${agency}\u0000${routeName.toLowerCase()}`;
      allRouteCounts.set(unifiedKey, (allRouteCounts.get(unifiedKey) ?? 0) + 1);
    }

    if (mode === 'bus') {
      busRouteItems.push({
        key: isFallback
          ? `fallback\u0000${routeName.toLowerCase()}\u0000${options?.sublabel ?? ''}`
          : `${routeName.toLowerCase()}\u0000${agency}`,
        label: routeName,
        sublabel: isFallback ? options?.sublabel : agency,
        spentCents,
        ...(isFallback ? { isFallback: true } : {}),
      });
    } else {
      streetcarRouteItems.push({
        key: isFallback
          ? `fallback\u0000${routeName.toLowerCase()}\u0000${options?.sublabel ?? ''}`
          : routeName.toLowerCase(),
        label: routeName,
        sublabel: isFallback ? options?.sublabel : agency,
        spentCents,
        ...(isFallback ? { isFallback: true } : {}),
      });
    }
  };

  for (const ev of usagesAsc) {
    const mode = classifyTransitMode(ev);
    const spent = Math.max(0, ev.amountCents ?? 0);
    modeTotals[mode].taps += 1;
    modeTotals[mode].spentCents += spent;

    const ts = Date.parse(ev.time);
    const eastern = Number.isFinite(ts) ? getEasternDateParts(new Date(ts)) : null;
    const dayKey = eastern?.dayKey ?? '';
    const stopLabel = extractStopLabel(ev);
    const routeLabel = extractRouteLabel(ev);
    const info = getTapDisplayInfo(ev);
    let tapResolvedRoute: string | null = routeLabel;

    if (info.onStop) stopSet.add(info.onStop.toLowerCase());
    if (info.offStop) stopSet.add(info.offStop.toLowerCase());
    if (!info.onStop && !info.offStop && stopLabel) {
      stopSet.add(stopLabel.toLowerCase());
    }

    if (mode === 'subway') {
      if (stopLabel) {
        subwayStopItems.push({
          key: stopLabel.toLowerCase(),
          label: stopLabel,
          sublabel: ev.agency,
          spentCents: spent,
        });
      }
      const lines = inferSubwayLines(ev);
      if (lines.length > 0) {
        const w = 1 / lines.length;
        const spentShare = spent / lines.length;
        totalSubwayLineWeight += 1;
        for (const line of lines) {
          const prev = subwayLineWeights.get(line) || {
            weight: 0,
            spentCents: 0,
          };
          prev.weight += w;
          prev.spentCents += spentShare;
          subwayLineWeights.set(line, prev);
          const subKey = `subway\u0000${line}`;
          allRouteCounts.set(subKey, (allRouteCounts.get(subKey) ?? 0) + w);
        }
      }
    } else if (mode === 'bus' || mode === 'streetcar') {
      if (routeLabel) {
        pushResolvedRoute(mode, ev.agency, routeLabel, spent);
        recordHighConfidenceRoute(mode, ev.agency, dayKey, routeLabel);
      } else {
        const fallback = buildUnresolvedTransitFallback(ev, mode, stopLabel);
        if (isTtcAgency(ev.agency) && stopLabel) {
          const isNightHour = eastern ? eastern.hour < 6 : undefined;
          const candidates = getTtcRouteCandidates(stopLabel, mode, {
            isNightHour,
          });
          if (candidates.routes.length === 1) {
            tapResolvedRoute = candidates.routes[0];
            pushResolvedRoute(mode, ev.agency, candidates.routes[0], spent);
            recordHighConfidenceRoute(
              mode,
              ev.agency,
              dayKey,
              candidates.routes[0],
            );
          } else if (candidates.routes.length > 1) {
            pendingAmbiguousRoutes.push({
              mode,
              agency: ev.agency,
              spentCents: spent,
              dayKey,
              routes: candidates.routes,
              allowDefaultFallback: candidates.allowDefaultFallback,
              fallbackLabel: fallback.label,
              fallbackSublabel: fallback.sublabel,
            });
          } else {
            pushResolvedRoute(mode, ev.agency, fallback.label, spent, {
              isFallback: true,
              sublabel: fallback.sublabel,
            });
          }
        } else if (mode === 'bus' && !isTtcAgency(ev.agency) && stopLabel) {
          const candidates = getRegionalBusRouteCandidates(ev.agency, stopLabel);
          if (candidates.routes.length === 1) {
            tapResolvedRoute = candidates.routes[0];
            pushResolvedRoute(mode, ev.agency, candidates.routes[0], spent);
            recordHighConfidenceRoute(
              mode,
              ev.agency,
              dayKey,
              candidates.routes[0],
            );
          } else if (candidates.routes.length > 1) {
            pendingAmbiguousRoutes.push({
              mode,
              agency: ev.agency,
              spentCents: spent,
              dayKey,
              routes: candidates.routes,
              allowDefaultFallback: candidates.allowDefaultFallback,
              fallbackLabel: fallback.label,
              fallbackSublabel: fallback.sublabel,
            });
          } else {
            pushResolvedRoute(mode, ev.agency, fallback.label, spent, {
              isFallback: true,
              sublabel: fallback.sublabel,
            });
          }
        } else {
          pushResolvedRoute(mode, ev.agency, fallback.label, spent, {
            isFallback: true,
            sublabel: fallback.sublabel,
          });
        }
      }

      if (stopLabel) {
        if (mode === 'bus') {
          busStopItems.push({
            key: `${stopLabel.toLowerCase()}\u0000${ev.agency}`,
            label: stopLabel,
            sublabel: ev.agency,
            spentCents: spent,
          });
        } else {
          streetcarStopItems.push({
            key: stopLabel.toLowerCase(),
            label: stopLabel,
            sublabel: ev.agency,
            spentCents: spent,
          });
        }
      }
    } else if (mode === 'go-train' || mode === 'up-express') {
      const railLabel = routeLabel || (mode === 'up-express' ? 'UP Express' : null);
      if (railLabel) {
        const railKey = `rail\u0000${ev.agency}\u0000${railLabel.toLowerCase()}`;
        allRouteCounts.set(railKey, (allRouteCounts.get(railKey) ?? 0) + 1);
      }
    }

    if (eastern && eastern.dayIndex >= 1 && eastern.dayIndex <= 5) {
      totalWeekdayTaps += 1;
      const evZones = classifyEventZones(ev, tapResolvedRoute);
      if (evZones.campusHub) {
        let hubEntry = campusHubSets.get(evZones.campusHub);
        if (!hubEntry) {
          hubEntry = { days: new Set<string>(), weekdayTaps: 0 };
          campusHubSets.set(evZones.campusHub, hubEntry);
        }
        hubEntry.days.add(dayKey);
        hubEntry.weekdayTaps += 1;
      }
      if (evZones.primaryZone && isGtaZone(evZones.primaryZone)) {
        const wdRec = ensureWeekdayRec(dayKey);
        if (
          ev.tapPhase !== 'tap-off' &&
          eastern.hour >= 5 &&
          eastern.hour < 12 &&
          !wdRec.amFirstZone
        ) {
          wdRec.amFirstZone = evZones.primaryZone;
        } else if (
          ev.tapPhase !== 'tap-off' &&
          eastern.hour >= 14 &&
          eastern.hour < 22 &&
          !wdRec.pmFirstZone
        ) {
          wdRec.pmFirstZone = evZones.primaryZone;
        }
      }
    }
  }

  for (const pending of pendingAmbiguousRoutes) {
    let bestRoute: string | null = null;
    let bestDayScore = -1;
    let bestOverallScore = -1;

    for (const candidate of pending.routes) {
      const bucket = `${pending.mode}\u0000${pending.agency}\u0000${candidate.toLowerCase()}`;
      const dayScore = pending.dayKey
        ? (hcByDay.get(pending.dayKey)?.get(bucket) ?? 0)
        : 0;
      const overallScore = hcOverall.get(bucket) ?? 0;

      if (
        dayScore > bestDayScore ||
        (dayScore === bestDayScore && overallScore > bestOverallScore)
      ) {
        bestDayScore = dayScore;
        bestOverallScore = overallScore;
        bestRoute = candidate;
      }
    }

    const chosen =
      bestDayScore > 0 || bestOverallScore > 0
        ? bestRoute
        : pending.allowDefaultFallback
          ? pending.routes[0]
          : null;

    if (chosen) {
      pushResolvedRoute(
        pending.mode,
        pending.agency,
        chosen,
        pending.spentCents,
      );
    } else {
      pushResolvedRoute(
        pending.mode,
        pending.agency,
        pending.fallbackLabel,
        pending.spentCents,
        {
          isFallback: true,
          sublabel: pending.fallbackSublabel,
        },
      );
    }
  }

  let totalRouteRides = 0;
  let distinctRoutes = 0;
  const routeCountValues: number[] = [];
  for (const cnt of allRouteCounts.values()) {
    totalRouteRides += cnt;
    if (cnt >= 0.999) {
      distinctRoutes += 1;
    }
    routeCountValues.push(cnt);
  }
  routeCountValues.sort((a, b) => b - a);
  const top2RouteShare =
    totalRouteRides > 0
      ? ((routeCountValues[0] ?? 0) + (routeCountValues[1] ?? 0)) /
        totalRouteRides
      : 0;

  const uniqueStopsCount = stopSet.size;

  const coreModeMeta: Array<{ id: TransitModeId; label: string }> = [
    { id: 'subway', label: 'Subway' },
    { id: 'bus', label: 'Bus' },
    { id: 'streetcar', label: 'Streetcar' },
    { id: 'go-train', label: 'GO Train' },
    { id: 'up-express', label: 'UP Express' },
  ];

  const modeBreakdown: ModeBreakdownItem[] = coreModeMeta.map((m) => ({
    id: m.id,
    label: m.label,
    taps: modeTotals[m.id].taps,
    spentCents: modeTotals[m.id].spentCents,
    sharePct:
      totalTaps > 0 ? Math.round((modeTotals[m.id].taps / totalTaps) * 100) : 0,
  }));

  if (modeTotals.other.taps > 0) {
    modeBreakdown.push({
      id: 'other',
      label: 'Other',
      taps: modeTotals.other.taps,
      spentCents: modeTotals.other.spentCents,
      sharePct:
        totalTaps > 0
          ? Math.round((modeTotals.other.taps / totalTaps) * 100)
          : 0,
    });
  }

  modeBreakdown.sort((a, b) => b.taps - a.taps);

  const topSubwayStations = buildRankedItems(
    subwayStopItems,
    Math.max(1, modeTotals.subway.taps),
    5,
  );
  const topBusRoutes = buildRankedItems(
    busRouteItems,
    Math.max(1, modeTotals.bus.taps),
    5,
  );
  const topBusStops = buildRankedItems(
    busStopItems,
    Math.max(1, modeTotals.bus.taps),
    5,
  );
  const topStreetcarRoutes = buildRankedItems(
    streetcarRouteItems,
    Math.max(1, modeTotals.streetcar.taps),
    5,
  );
  const topStreetcarStops = buildRankedItems(
    streetcarStopItems,
    Math.max(1, modeTotals.streetcar.taps),
    5,
  );

  let mostRiddenSubwayLine: RankedStatItem | null = null;
  if (subwayLineWeights.size > 0) {
    const sortedLines = Array.from(subwayLineWeights.entries()).sort(
      ([, a], [, b]) => b.weight - a.weight || b.spentCents - a.spentCents,
    );
    const [topLineLabel, topLineStats] = sortedLines[0];
    mostRiddenSubwayLine = {
      label: topLineLabel,
      sublabel: 'Toronto Transit Commission',
      count: Math.max(1, Math.round(topLineStats.weight)),
      spentCents: Math.round(topLineStats.spentCents),
      sharePct:
        totalSubwayLineWeight > 0
          ? Math.round((topLineStats.weight / totalSubwayLineWeight) * 100)
          : 0,
    };
  }

  const topTrips = buildRankedItems(
    trips.map((t) => ({
      key: `${t.label}\u0000${t.agency}`,
      label: t.label,
      sublabel: t.agency,
      spentCents: t.spentCents,
    })),
    totalTrips,
    5,
  );

  const topAgencies = buildRankedItems(
    trips.map((t) => ({
      key: t.agency,
      label: t.agency,
      spentCents: t.spentCents,
    })),
    totalTrips,
  );

  const routeMap = new Map<
    string,
    { label: string; sublabel: string; count: number; spentCents: number }
  >();
  for (const t of trips) {
    if (!t.route) continue;
    const key = t.route;
    const existing = routeMap.get(key);
    if (existing) {
      existing.count += 1;
      existing.spentCents += t.spentCents;
    } else {
      routeMap.set(key, {
        label: t.route,
        sublabel: t.agency,
        count: 1,
        spentCents: t.spentCents,
      });
    }
  }
  const topRoutes: RankedStatItem[] = Array.from(routeMap.values())
    .sort((a, b) => b.count - a.count || b.spentCents - a.spentCents)
    .slice(0, 5)
    .map((entry) => ({
      label: entry.label,
      sublabel: entry.sublabel,
      count: entry.count,
      spentCents: entry.spentCents,
      sharePct:
        totalTrips > 0 ? Math.round((entry.count / totalTrips) * 100) : 0,
    }));

  // Monthly breakdown across all taps + trips
  const monthMap = new Map<
    string,
    { trips: number; taps: number; spentCents: number }
  >();
  for (const t of trips) {
    const prev = monthMap.get(t.monthKey) || {
      trips: 0,
      taps: 0,
      spentCents: 0,
    };
    prev.trips += 1;
    prev.taps += t.taps;
    prev.spentCents += t.spentCents;
    monthMap.set(t.monthKey, prev);
  }
  for (const tr of transfers) {
    const ts = Date.parse(tr.time);
    if (!Number.isFinite(ts)) continue;
    const mk = toLocalMonthKey(new Date(ts));
    const prev = monthMap.get(mk) || { trips: 0, taps: 0, spentCents: 0 };
    prev.taps += 1;
    prev.spentCents += Math.max(0, tr.amountCents ?? 0);
    monthMap.set(mk, prev);
  }
  const singleYear = period.startsWith('year:');
  const monthlyBreakdown: MonthBucket[] = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, stats]) => ({
      key,
      label: formatMonthLabel(key, singleYear),
      trips: stats.trips,
      taps: stats.taps,
      spentCents: stats.spentCents,
    }));

  const busiestMonth =
    monthlyBreakdown.length > 0
      ? monthlyBreakdown.reduce((best, cur) =>
          cur.taps > best.taps ||
          (cur.taps === best.taps && cur.spentCents > best.spentCents) ||
          (cur.taps === best.taps &&
            cur.spentCents === best.spentCents &&
            cur.key > best.key)
            ? cur
            : best,
        )
      : null;

  const leastPopularMonth =
    monthlyBreakdown.length >= 2
      ? monthlyBreakdown.reduce((lowest, cur) =>
          cur.taps < lowest.taps ||
          (cur.taps === lowest.taps && cur.spentCents < lowest.spentCents) ||
          (cur.taps === lowest.taps &&
            cur.spentCents === lowest.spentCents &&
            cur.key < lowest.key)
            ? cur
            : lowest,
        )
      : null;

  // Weekday breakdown (Mon..Sun order)
  const weekdayCounts = new Map<number, number>();
  let weekendTrips = 0;
  for (const t of trips) {
    const wd = getEasternDateParts(t.startDate).dayIndex;
    weekdayCounts.set(wd, (weekdayCounts.get(wd) ?? 0) + 1);
    if (wd === 0 || wd === 6) weekendTrips += 1;
  }
  const weekdayOrder: Array<{ dayIndex: number; label: string }> = [
    { dayIndex: 1, label: 'Mon' },
    { dayIndex: 2, label: 'Tue' },
    { dayIndex: 3, label: 'Wed' },
    { dayIndex: 4, label: 'Thu' },
    { dayIndex: 5, label: 'Fri' },
    { dayIndex: 6, label: 'Sat' },
    { dayIndex: 0, label: 'Sun' },
  ];
  const weekdayBreakdown: WeekdayBucket[] = weekdayOrder.map((d) => ({
    dayIndex: d.dayIndex,
    label: d.label,
    trips: weekdayCounts.get(d.dayIndex) ?? 0,
  }));
  const busiestWeekday =
    totalTrips > 0
      ? weekdayBreakdown.reduce((best, cur) =>
          cur.trips > best.trips ? cur : best,
        )
      : null;

  // Time-of-day across all taps (Early Day 5-11, Mid Day 11-4, Evening 4-9, Late 9-5)
  let earlyDayTaps = 0;
  let earlyMorningTaps = 0;
  let midDayTaps = 0;
  let eveningTaps = 0;
  let lateTaps = 0;
  const tapDates: Date[] = [];
  const hourCounts = new Map<number, number>();

  for (const ev of usagesAsc) {
    const ts = Date.parse(ev.time);
    if (!Number.isFinite(ts)) continue;
    const d = new Date(ts);
    tapDates.push(d);
    const hr = getEasternDateParts(d).hour;
    hourCounts.set(hr, (hourCounts.get(hr) ?? 0) + 1);

    if (hr >= 5 && hr < 11) {
      earlyDayTaps += 1;
      if (hr < 9) earlyMorningTaps += 1;
    } else if (hr >= 11 && hr < 16) {
      midDayTaps += 1;
    } else if (hr >= 16 && hr < 21) {
      eveningTaps += 1;
    } else {
      lateTaps += 1;
    }
  }

  const avgTimeOfDayLabel = computeAverageTimeOfDayLabel(tapDates);

  const timeOfDayBuckets: TimeOfDayBucket[] = [
    {
      id: 'early-day',
      label: 'Early Day',
      range: '5 AM–11 AM',
      taps: earlyDayTaps,
      sharePct:
        totalTaps > 0 ? Math.round((earlyDayTaps / totalTaps) * 100) : 0,
    },
    {
      id: 'mid-day',
      label: 'Mid Day',
      range: '11 AM–4 PM',
      taps: midDayTaps,
      sharePct: totalTaps > 0 ? Math.round((midDayTaps / totalTaps) * 100) : 0,
    },
    {
      id: 'evening',
      label: 'Evening',
      range: '4 PM–9 PM',
      taps: eveningTaps,
      sharePct: totalTaps > 0 ? Math.round((eveningTaps / totalTaps) * 100) : 0,
    },
    {
      id: 'late',
      label: 'Late',
      range: '9 PM–5 AM',
      taps: lateTaps,
      sharePct: totalTaps > 0 ? Math.round((lateTaps / totalTaps) * 100) : 0,
    },
  ];

  const hourlyBreakdown: HourlyTapBucket[] = TTC_SERVICE_HOURS.map((hour) => {
    const taps = hourCounts.get(hour) ?? 0;
    return {
      hour,
      label: formatHourShortLabel(hour),
      range: formatHourRangeLabel(hour),
      taps,
      sharePct: totalTaps > 0 ? Math.round((taps / totalTaps) * 100) : 0,
    };
  });
  const overnightTaps = [2, 3, 4, 5].reduce(
    (sum, hr) => sum + (hourCounts.get(hr) ?? 0),
    0,
  );

  let peakHour: number | null = null;
  let peakHourTrips = 0;
  for (const hr of [...TTC_SERVICE_HOURS, 2, 3, 4, 5]) {
    const count = hourCounts.get(hr) ?? 0;
    if (count > peakHourTrips) {
      peakHourTrips = count;
      peakHour = hr;
    }
  }
  const peakHourLabel =
    peakHour !== null ? formatHourRangeLabel(peakHour) : null;

  // Streaks & Active Days
  const sortedDayKeys = Array.from(
    new Set(
      usagesAsc
        .map((e) => Date.parse(e.time))
        .filter((ts) => Number.isFinite(ts))
        .map((ts) => toLocalDayKey(new Date(ts))),
    ),
  ).sort();
  const activeDays = sortedDayKeys.length;
  let longestStreak: { days: number; startDate: string; endDate: string } | null =
    null;

  if (sortedDayKeys.length > 0) {
    let runStart = sortedDayKeys[0];
    let runEnd = sortedDayKeys[0];
    let runLen = 1;
    let bestStart = runStart;
    let bestEnd = runEnd;
    let bestLen = 1;

    for (let i = 1; i < sortedDayKeys.length; i += 1) {
      const prevMs = parseDayKeyToUtcMs(sortedDayKeys[i - 1]);
      const curMs = parseDayKeyToUtcMs(sortedDayKeys[i]);
      if (curMs - prevMs === ONE_DAY_MS) {
        runLen += 1;
        runEnd = sortedDayKeys[i];
      } else {
        runStart = sortedDayKeys[i];
        runEnd = sortedDayKeys[i];
        runLen = 1;
      }
      if (runLen >= bestLen) {
        bestLen = runLen;
        bestStart = runStart;
        bestEnd = runEnd;
      }
    }

    longestStreak = {
      days: bestLen,
      startDate: formatDateFromDayKey(bestStart),
      endDate: formatDateFromDayKey(bestEnd),
    };
  }

  // Busiest single day
  const dayStatsMap = new Map<
    string,
    { trips: number; taps: number; spentCents: number }
  >();
  for (const t of trips) {
    const cur = dayStatsMap.get(t.dayKey) || {
      trips: 0,
      taps: 0,
      spentCents: 0,
    };
    cur.trips += 1;
    cur.taps += t.taps;
    cur.spentCents += t.spentCents;
    dayStatsMap.set(t.dayKey, cur);
  }
  for (const tr of transfers) {
    const ts = Date.parse(tr.time);
    if (!Number.isFinite(ts)) continue;
    const dk = toLocalDayKey(new Date(ts));
    const cur = dayStatsMap.get(dk) || { trips: 0, taps: 0, spentCents: 0 };
    cur.taps += 1;
    cur.spentCents += Math.max(0, tr.amountCents ?? 0);
    dayStatsMap.set(dk, cur);
  }

  let busiestDay: {
    date: string;
    trips: number;
    taps: number;
    spentCents: number;
  } | null = null;
  let bestDayKey = '';
  for (const [dk, stats] of dayStatsMap.entries()) {
    if (stats.taps === 0) continue;
    if (
      !busiestDay ||
      stats.taps > busiestDay.taps ||
      (stats.taps === busiestDay.taps && stats.trips > busiestDay.trips) ||
      (stats.taps === busiestDay.taps &&
        stats.trips === busiestDay.trips &&
        stats.spentCents > busiestDay.spentCents) ||
      (stats.taps === busiestDay.taps &&
        stats.trips === busiestDay.trips &&
        stats.spentCents === busiestDay.spentCents &&
        dk > bestDayKey)
    ) {
      bestDayKey = dk;
      busiestDay = {
        date: formatDateFromDayKey(dk),
        trips: stats.trips,
        taps: stats.taps,
        spentCents: stats.spentCents,
      };
    }
  }

  // Most expensive trip
  let mostExpensiveTrip: {
    label: string;
    agency: string;
    spentCents: number;
    date: string;
  } | null = null;
  for (const t of trips) {
    if (t.spentCents <= 0) continue;
    if (!mostExpensiveTrip || t.spentCents >= mostExpensiveTrip.spentCents) {
      mostExpensiveTrip = {
        label: t.label,
        agency: t.agency,
        spentCents: t.spentCents,
        date: formatDateFromDayKey(t.dayKey),
      };
    }
  }

  // Earliest & Latest tap
  let earliestTap: { timeLabel: string; date: string; label: string } | null =
    null;
  let latestTap: { timeLabel: string; date: string; label: string } | null =
    null;

  if (usagesAsc.length > 0) {
    const parsedTaps = usagesAsc.flatMap((ev) => {
      const ts = Date.parse(ev.time);
      if (!Number.isFinite(ts)) return [];
      const date = new Date(ts);
      const { hour: h, minute: m } = getEasternDateParts(date);
      const mins = h * 60 + m;
      const wrappedMins = (h < 4 ? h + 24 : h) * 60 + m;
      return [{ ev, date, h, mins, wrappedMins, info: getTapDisplayInfo(ev) }];
    });

    const daytimePool = parsedTaps.filter((x) => x.h >= 4);
    const earliestPool = daytimePool.length > 0 ? daytimePool : parsedTaps;
    if (earliestPool.length > 0) {
      const bestEarly = earliestPool.reduce((best, cur) =>
        cur.mins < best.mins ? cur : best,
      );
      earliestTap = {
        timeLabel: formatTapTime(bestEarly.date),
        date: formatDateFromDayKey(toLocalDayKey(bestEarly.date)),
        label: bestEarly.info.label,
      };
    }

    if (parsedTaps.length > 0) {
      const bestLate = parsedTaps.reduce((best, cur) =>
        cur.wrappedMins > best.wrappedMins ? cur : best,
      );
      latestTap = {
        timeLabel: formatTapTime(bestLate.date),
        date: formatDateFromDayKey(toLocalDayKey(bestLate.date)),
        label: bestLate.info.label,
      };
    }
  }

  let ottawaTrips = 0;
  let locatedGtaTrips = 0;
  let withinDowntownTrips = 0;
  let outsideDowntownTrips = 0;
  const gtaZoneTripCounts = new Map<GtaZoneId, number>();

  for (const t of trips) {
    let onZone: GtaZoneId | null = null;
    let offZone: GtaZoneId | null = null;

    if (t.onStop || t.offStop) {
      onZone = t.onStop
        ? classifyStopZone({
            agency: t.agency,
            stopText: t.onStop,
            routeLabel: t.route,
          })
        : null;
      offZone = t.offStop
        ? classifyStopZone({
            agency: t.agency,
            stopText: t.offStop,
            routeLabel: t.route,
          })
        : null;
    } else if (t.label.includes('→')) {
      const [rawOn, rawOff] = t.label.split('→').map((s) => s.trim());
      onZone = rawOn
        ? classifyStopZone({
            agency: t.agency,
            stopText: rawOn,
            routeLabel: t.route,
          })
        : null;
      offZone = rawOff
        ? classifyStopZone({
            agency: t.agency,
            stopText: rawOff,
            routeLabel: t.route,
          })
        : null;
    } else {
      onZone = classifyStopZone({
        agency: t.agency,
        stopText: t.isSpecificLabel ? t.label : null,
        routeLabel: t.route,
      });
    }

    const ends = [onZone, offZone].filter((z): z is GtaZoneId => z !== null);
    if (ends.length > 0) {
      if (ends.every((z) => z === 'ottawa')) {
        ottawaTrips += 1;
      } else if (ends.every(isGtaZone)) {
        locatedGtaTrips += 1;
        for (const z of new Set(ends)) {
          gtaZoneTripCounts.set(z, (gtaZoneTripCounts.get(z) ?? 0) + 1);
        }
        if (ends.every(isDowntownZone)) {
          withinDowntownTrips += 1;
        } else if (ends.every((z) => !isDowntownZone(z))) {
          outsideDowntownTrips += 1;
        }
      }
    }

    const startParts = getEasternDateParts(t.startDate);
    if (
      startParts.dayIndex >= 1 &&
      startParts.dayIndex <= 5 &&
      onZone &&
      offZone &&
      onZone !== offZone &&
      isGtaZone(onZone) &&
      isGtaZone(offZone)
    ) {
      const wdRec = ensureWeekdayRec(t.dayKey);
      wdRec.pairedTrips.push({ onZone, offZone, hour: startParts.hour });
    }
  }

  const isEastCorridor = (z: GtaZoneId) =>
    z === 'east-end' || z === 'scarborough';
  const isWestCorridor = (z: GtaZoneId) =>
    z === 'west-end' || z === 'etobicoke';

  const locatedWeekdays = weekdayGeo.size;
  let suburbCommuteDays = 0;
  const suburbZoneCounts = new Map<GtaZoneId, number>();
  let reverseCommuteDays = 0;
  const reverseDestCounts = new Map<GtaZoneId, number>();
  let crossTownCommuteDays = 0;
  const crossTownCorridorCounts = new Map<string, number>();

  for (const rec of weekdayGeo.values()) {
    const dayFlows: Array<[GtaZoneId, GtaZoneId]> = [];
    if (rec.amFirstZone && rec.pmFirstZone) {
      dayFlows.push([rec.amFirstZone, rec.pmFirstZone]);
    }
    for (const p of rec.pairedTrips) {
      // Morning trip: [home=on, work=off]; afternoon/evening return: [home=off, work=on]
      if (p.hour < 13) {
        dayFlows.push([p.onZone, p.offZone]);
      } else {
        dayFlows.push([p.offZone, p.onZone]);
      }
    }

    let matchedSuburb: GtaZoneId | null = null;
    let matchedReverse: GtaZoneId | null = null;
    let matchedCorridor: string | null = null;

    for (const [home, work] of dayFlows) {
      if (!matchedSuburb && is905SuburbZone(home) && work === 'downtown') {
        matchedSuburb = home;
      }
      if (
        !matchedReverse &&
        home === 'downtown' &&
        (is905SuburbZone(work) || isOuterTorontoZone(work))
      ) {
        matchedReverse = work;
      }
      if (!matchedCorridor) {
        if (isOuterTorontoZone(home) && work === 'downtown') {
          matchedCorridor = `${ZONE_DISPLAY_NAMES[home]} and downtown Toronto`;
        } else if (isWestCorridor(home) && isEastCorridor(work)) {
          matchedCorridor = `${ZONE_DISPLAY_NAMES[home]} and ${ZONE_DISPLAY_NAMES[work]}`;
        } else if (isEastCorridor(home) && isWestCorridor(work)) {
          matchedCorridor = `${ZONE_DISPLAY_NAMES[work]} and ${ZONE_DISPLAY_NAMES[home]}`;
        }
      }
    }

    if (matchedSuburb) {
      suburbCommuteDays += 1;
      suburbZoneCounts.set(
        matchedSuburb,
        (suburbZoneCounts.get(matchedSuburb) ?? 0) + 1,
      );
    }
    if (matchedReverse) {
      reverseCommuteDays += 1;
      reverseDestCounts.set(
        matchedReverse,
        (reverseDestCounts.get(matchedReverse) ?? 0) + 1,
      );
    }
    if (matchedCorridor) {
      crossTownCommuteDays += 1;
      crossTownCorridorCounts.set(
        matchedCorridor,
        (crossTownCorridorCounts.get(matchedCorridor) ?? 0) + 1,
      );
    }
  }

  const campusHubStats = new Map<
    string,
    { days: number; weekdayTaps: number }
  >();
  for (const [hub, stat] of campusHubSets.entries()) {
    campusHubStats.set(hub, {
      days: stat.days.size,
      weekdayTaps: stat.weekdayTaps,
    });
  }

  const primaryParams = {
    totalTrips,
    totalTaps,
    activeDays,
    topAgencies,
    totalRouteRides,
    distinctRoutes,
    top2RouteShare,
    ottawaTrips,
    locatedGtaTrips,
    withinDowntownTrips,
    outsideDowntownTrips,
    gtaZoneTripCounts,
    locatedWeekdays,
    suburbCommuteDays,
    suburbZoneCounts,
    reverseCommuteDays,
    reverseDestCounts,
    crossTownCommuteDays,
    crossTownCorridorCounts,
    totalWeekdayTaps,
    campusHubStats,
  };

  const persona = buildPrimaryPersona(primaryParams);
  const secondaryPersona = buildSecondaryPersona({
    totalTrips,
    totalTaps,
    topAgencies,
    modeTotals,
    freeTransferCount,
    nightTaps: lateTaps,
    weekendTrips,
    earlyMorningTaps,
  });

  return {
    period,
    periodLabel: formatPeriodLabel(period),
    dateRangeLabel,
    totalTrips,
    totalTaps,
    activeDays,
    totalSpentCents,
    avgTripCents,
    avgTapCents,
    totalLoadedCents,
    loadCount,
    freeTransferCount,
    freeTransferPct,
    estimatedTransferSavingsCents,
    uniqueStopsCount,
    persona,
    secondaryPersona,
    modeBreakdown,
    topSubwayStations,
    mostRiddenSubwayLine,
    topBusRoutes,
    topBusStops,
    topStreetcarRoutes,
    topStreetcarStops,
    topTrips,
    topAgencies,
    topRoutes,
    monthlyBreakdown,
    busiestMonth,
    leastPopularMonth,
    weekdayBreakdown,
    busiestWeekday,
    hourlyBreakdown,
    overnightTaps,
    timeOfDayBuckets,
    avgTimeOfDayLabel,
    peakHourLabel,
    peakHourTrips,
    longestStreak,
    busiestDay,
    mostExpensiveTrip,
    earliestTap,
    latestTap,
  };
}
