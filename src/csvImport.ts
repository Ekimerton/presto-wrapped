import { easternWallClockToIso } from './lib/easternTime.ts';
import { maskCardNumber, mergeDatasets } from './storage.ts';
import type {
  EventCategory,
  PrestoCard,
  PrestoEvent,
  SyncResponse,
  TapPhase,
} from './types.ts';

export class CsvImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CsvImportError';
  }
}

export const MAX_CSV_FILE_BYTES = 20 * 1024 * 1024;

export interface ParsedCsvResult {
  dataset: SyncResponse;
  fileCount: number;
  skippedRows: number;
}

type ColumnRole =
  | 'date'
  | 'timeOnly'
  | 'agency'
  | 'location'
  | 'tapOn'
  | 'tapOff'
  | 'type'
  | 'serviceClass'
  | 'route'
  | 'discount'
  | 'amount'
  | 'balance'
  | 'cardNumber'
  | 'category';

type ColumnMap = Partial<Record<ColumnRole, number>>;

interface HeaderMatch {
  headerRowIndex: number;
  columns: ColumnMap;
  isFrench: boolean;
}

const PASS_TYPE_PATTERN = /(?:^|[\s_-])pass(?:es)?(?:$|[\s_-])/i;

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  janv: 1,
  janvier: 1,
  feb: 2,
  february: 2,
  fev: 2,
  fevr: 2,
  fevrier: 2,
  mar: 3,
  march: 3,
  mars: 3,
  apr: 4,
  april: 4,
  avr: 4,
  avril: 4,
  may: 5,
  mai: 5,
  jun: 6,
  june: 6,
  juin: 6,
  jul: 7,
  july: 7,
  juil: 7,
  juillet: 7,
  aug: 8,
  august: 8,
  aou: 8,
  aout: 8,
  sep: 9,
  sept: 9,
  september: 9,
  septembre: 9,
  oct: 10,
  october: 10,
  octobre: 10,
  nov: 11,
  november: 11,
  novembre: 11,
  dec: 12,
  december: 12,
  decembre: 12,
};

const DATE_ALIASES = new Set([
  'date',
  'date time',
  'datetime',
  'timestamp',
  'transaction date',
  'transaction date time',
  'date et heure',
  'date de transaction',
]);

const TIME_ONLY_ALIASES = new Set([
  'time',
  'transaction time',
  'heure',
]);

const ROLE_ALIASES: Array<[Exclude<ColumnRole, 'date' | 'timeOnly'>, readonly string[]]> = [
  [
    'agency',
    [
      'transit agency',
      'agency',
      'service provider',
      'operator',
      'provider',
      'agence',
      'agence de transport',
      'societe de transport',
    ],
  ],
  [
    'location',
    [
      'location',
      'stop',
      'station',
      'stop station',
      'location stop',
      'emplacement',
      'lieu',
      'arret',
    ],
  ],
  [
    'tapOn',
    [
      'tap on',
      'tap on location',
      'origin',
      'from',
      'boarding',
      'boarding location',
      'entry',
      'entry location',
    ],
  ],
  [
    'tapOff',
    [
      'tap off',
      'tap off location',
      'destination',
      'to',
      'alighting',
      'exit',
      'exit location',
    ],
  ],
  [
    'type',
    [
      'type',
      'transaction type',
      'action',
      'description',
      'event type',
      'activity',
      'type de transaction',
    ],
  ],
  [
    'serviceClass',
    [
      'service class',
      'fare type',
      'product',
      'product type',
      'class',
      'categorie de service',
      'classe de service',
    ],
  ],
  ['route', ['route', 'line', 'bus route', 'route line', 'ligne', 'circuit']],
  ['discount', ['discount', 'discounts', 'rabais', 'remise']],
  [
    'amount',
    [
      'amount',
      'amount cad',
      'fare',
      'fare amount',
      'price',
      'cost',
      'transaction amount',
      'montant',
      'tarif',
    ],
  ],
  [
    'balance',
    [
      'balance',
      'balance cad',
      'card balance',
      'remaining balance',
      'ending balance',
      'solde',
    ],
  ],
  [
    'cardNumber',
    [
      'card',
      'card number',
      'presto card',
      'presto card number',
      'numero de carte',
    ],
  ],
  ['category', ['category']],
];

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function normalizeHeaderToken(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function parseCsvRows(rawText: string, delimiter: ',' | ';' | '\t'): string[][] {
  const text = stripBom(rawText);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
      if (text[i + 1] === '\n') {
        i += 1;
      }
    } else if (ch === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows;
}

function matchHeaderRow(rows: string[][]): HeaderMatch | null {
  let scannedNonEmpty = 0;

  for (let rowIdx = 0; rowIdx < rows.length && scannedNonEmpty < 35; rowIdx += 1) {
    const row = rows[rowIdx];
    if (row.every((cell) => cell.trim() === '')) continue;
    scannedNonEmpty += 1;

    const normalized = row.map(normalizeHeaderToken);
    const columns: ColumnMap = {};

    const hasExplicitDateCol = normalized.some((tok) => DATE_ALIASES.has(tok));
    let isFrench = false;

    for (let colIdx = 0; colIdx < normalized.length; colIdx += 1) {
      const tok = normalized[colIdx];
      if (!tok) continue;

      if (
        tok === 'agence' ||
        tok === 'agence de transport' ||
        tok === 'societe de transport' ||
        tok === 'emplacement' ||
        tok === 'lieu' ||
        tok === 'arret' ||
        tok === 'montant' ||
        tok === 'solde' ||
        tok === 'date et heure' ||
        tok === 'date de transaction' ||
        tok === 'type de transaction' ||
        tok === 'categorie de service' ||
        tok === 'classe de service' ||
        tok === 'numero de carte' ||
        tok === 'heure'
      ) {
        isFrench = true;
      }

      if (DATE_ALIASES.has(tok)) {
        if (columns.date === undefined) {
          columns.date = colIdx;
          continue;
        }
      }

      if (TIME_ONLY_ALIASES.has(tok)) {
        if (hasExplicitDateCol) {
          if (columns.timeOnly === undefined) {
            columns.timeOnly = colIdx;
          }
          continue;
        }
        if (columns.date === undefined) {
          columns.date = colIdx;
          continue;
        }
      }

      let assignedRole = false;
      for (const [role, aliases] of ROLE_ALIASES) {
        if (aliases.includes(tok)) {
          if (columns[role] === undefined) {
            columns[role] = colIdx;
          }
          assignedRole = true;
          break;
        }
      }
      if (assignedRole) continue;

      // Fuzzy match fallback for decorated PRESTO headers (e.g. "Transaction Date (EST)")
      if (
        columns.date === undefined &&
        /^(?:transaction\s+)?date(?:\s+(?:time|et\s+heure|est|edt|et|local))?$/.test(tok)
      ) {
        columns.date = colIdx;
      } else if (columns.amount === undefined && /\b(?:amount|montant)\b/.test(tok)) {
        columns.amount = colIdx;
      } else if (columns.balance === undefined && /\b(?:balance|solde)\b/.test(tok)) {
        columns.balance = colIdx;
      }
    }

    const hasSignal =
      columns.agency !== undefined ||
      columns.location !== undefined ||
      columns.type !== undefined ||
      columns.amount !== undefined;

    if (columns.date !== undefined && hasSignal) {
      return {
        headerRowIndex: rowIdx,
        columns,
        isFrench,
      };
    }
  }

  return null;
}

function detectDelimiterAndParse(csvText: string): {
  rows: string[][];
  header: HeaderMatch;
} {
  const candidates: Array<',' | ';' | '\t'> = [',', ';', '\t'];
  let bestRows: string[][] = [];
  let bestHeader: HeaderMatch | null = null;
  let bestScore = -1;

  for (const delimiter of candidates) {
    const rows = parseCsvRows(csvText, delimiter);
    const header = matchHeaderRow(rows);
    if (!header) continue;

    const mappedCount = Object.keys(header.columns).length;
    const bonus = delimiter === ',' ? 0.5 : 0;
    const score = mappedCount + bonus;
    if (score > bestScore) {
      bestScore = score;
      bestRows = rows;
      bestHeader = header;
    }
  }

  if (!bestHeader) {
    throw new CsvImportError(
      'Could not find PRESTO CSV columns (expected Date plus Transit Agency, Location, Type, or Amount). Export Transaction History or Transit Usage Report from prestocard.ca.',
    );
  }

  return { rows: bestRows, header: bestHeader };
}

function extractPreambleCardNumber(
  rows: string[][],
  headerRowIndex: number,
): string | null {
  for (let i = 0; i < headerRowIndex; i += 1) {
    const row = rows[i];
    const joined = row.join(' ').trim();
    if (!joined) continue;

    const mentionsCard = /\b(?:card|carte|presto)\b/i.test(joined);
    const digitRunMatches = joined.match(/\b\d[\d\s-]{13,22}\d\b/g) ?? [];
    for (const candidate of digitRunMatches) {
      const compact = candidate.replace(/[\s-]+/g, '');
      if (compact.length >= 15 && compact.length <= 19) {
        if (mentionsCard || compact.startsWith('3124') || compact.length === 17) {
          return formatCardDisplayNumber(compact);
        }
      }
    }
  }
  return null;
}

function formatCardDisplayNumber(raw: string): string {
  const compact = raw.replace(/[\s-]+/g, '');
  if (/^\d{17}$/.test(compact)) {
    return `${compact.slice(0, 6)} ${compact.slice(6, 10)} ${compact.slice(10, 14)} ${compact.slice(14, 17)}`;
  }
  return raw.trim();
}

function inferSlashDateOrder(
  rows: string[][],
  header: HeaderMatch,
): 'MDY' | 'DMY' {
  const dateIdx = header.columns.date!;
  let sawFirstOver12 = false;
  let sawSecondOver12 = false;

  for (let i = header.headerRowIndex + 1; i < rows.length; i += 1) {
    const raw = (rows[i][dateIdx] ?? '').trim();
    if (!raw) continue;
    const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})(?:\b|[T\s,])/.exec(raw);
    if (!m) continue;
    const first = Number(m[1]);
    const second = Number(m[2]);
    if (first > 12) sawFirstOver12 = true;
    if (second > 12) sawSecondOver12 = true;
    if (sawFirstOver12 && !sawSecondOver12) return 'DMY';
    if (sawSecondOver12 && !sawFirstOver12) return 'MDY';
  }

  if (sawFirstOver12) return 'DMY';
  if (sawSecondOver12) return 'MDY';
  return header.isFrench ? 'DMY' : 'MDY';
}

function expandYear(rawYear: number): number {
  if (rawYear >= 100) return rawYear;
  return rawYear >= 70 ? 1900 + rawYear : 2000 + rawYear;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

interface ParsedClock {
  hour: number;
  minute: number;
  second: number;
}

function parseClockTime(rawClock: string): ParsedClock | null {
  let clean = rawClock
    .trim()
    .replace(/\((?:EST|EDT|ET)\)\s*$/i, '')
    .replace(/\b(?:EST|EDT|ET)\s*$/i, '')
    .trim();
  if (!clean) return null;

  clean = clean
    .replace(/\b([ap])\.?\s*m\.?\b/gi, (_, ap: string) =>
      ap.toUpperCase() === 'P' ? 'PM' : 'AM',
    )
    .replace(/(\d{1,2})\s*h\s*(\d{2})(?:\s*m(?:in)?\s*(\d{2})s?)?/i, '$1:$2:$3')
    .replace(/:$/, '')
    .trim();

  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?$/i.exec(clean);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] ? Number(match[3]) : 0;
  const meridiem = match[4]?.toUpperCase();

  if (minute > 59 || second > 59) return null;

  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === 'AM') {
      if (hour === 12) hour = 0;
    } else if (hour !== 12) {
      hour += 12;
    }
  } else if (hour > 23) {
    return null;
  }

  return { hour, minute, second };
}

function parseDateTimeToIso(
  rawDate: string,
  rawTimeOnly: string,
  slashOrder: 'MDY' | 'DMY',
): string | null {
  const datePart = rawDate.trim();
  const timePart = rawTimeOnly.trim();
  if (!datePart) return null;

  const combined = timePart ? `${datePart} ${timePart}` : datePart;

  // 1. Explicit ISO 8601 with timezone offset or Z
  if (
    /^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(
      combined,
    )
  ) {
    const parsed = new Date(combined.replace(' ', 'T'));
    if (Number.isFinite(parsed.getTime())) {
      return parsed.toISOString();
    }
  }

  // Strip trailing timezone labels like EST/EDT/ET before wall-clock parsing
  const cleaned = combined
    .replace(/\((?:EST|EDT|ET)\)\s*$/i, '')
    .replace(/\s+(?:EST|EDT|ET)\s*$/i, '')
    .trim();

  // 2. ISO-like YYYY-MM-DD or YYYY/MM/DD (+ optional time)
  const ymdMatch = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[T\s,]+(.*))?$/.exec(
    cleaned,
  );
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    if (!isValidCalendarDate(year, month, day)) return null;
    const clock = ymdMatch[4] ? parseClockTime(ymdMatch[4]) : { hour: 12, minute: 0, second: 0 };
    if (ymdMatch[4] && !clock) return null;
    return easternWallClockToIso(
      year,
      month,
      day,
      clock!.hour,
      clock!.minute,
      clock!.second,
    );
  }

  // 3. Numeric slash/dash dates MM/DD/YYYY or DD/MM/YYYY (+ optional time)
  const numericMatch =
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})(?:[\s,]+(.*))?$/.exec(cleaned);
  if (numericMatch) {
    const a = Number(numericMatch[1]);
    const b = Number(numericMatch[2]);
    const year = expandYear(Number(numericMatch[3]));
    const month = slashOrder === 'DMY' ? b : a;
    const day = slashOrder === 'DMY' ? a : b;
    if (!isValidCalendarDate(year, month, day)) return null;
    const clock = numericMatch[4]
      ? parseClockTime(numericMatch[4])
      : { hour: 12, minute: 0, second: 0 };
    if (numericMatch[4] && !clock) return null;
    return easternWallClockToIso(
      year,
      month,
      day,
      clock!.hour,
      clock!.minute,
      clock!.second,
    );
  }

  // 4. Named months (English / French): "Dec 5, 2026 8:15 AM" or "05-Dec-2026 08:15" or "5 déc. 2026 08:15"
  const normNamed = cleaned
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const monthFirstMatch =
    /^([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2,4})(?:[\s,]+(.*))?$/.exec(
      normNamed,
    );
  if (monthFirstMatch) {
    const month = MONTH_NAME_MAP[monthFirstMatch[1].toLowerCase()];
    const day = Number(monthFirstMatch[2]);
    const year = expandYear(Number(monthFirstMatch[3]));
    if (!month || !isValidCalendarDate(year, month, day)) return null;
    const clock = monthFirstMatch[4]
      ? parseClockTime(monthFirstMatch[4])
      : { hour: 12, minute: 0, second: 0 };
    if (monthFirstMatch[4] && !clock) return null;
    return easternWallClockToIso(
      year,
      month,
      day,
      clock!.hour,
      clock!.minute,
      clock!.second,
    );
  }

  const dayFirstMatch =
    /^(\d{1,2})[\s/-]+([A-Za-z]+)\.?[\s/-]+(\d{2,4})(?:[\s,]+(.*))?$/.exec(
      normNamed,
    );
  if (dayFirstMatch) {
    const day = Number(dayFirstMatch[1]);
    const month = MONTH_NAME_MAP[dayFirstMatch[2].toLowerCase()];
    const year = expandYear(Number(dayFirstMatch[3]));
    if (!month || !isValidCalendarDate(year, month, day)) return null;
    const clock = dayFirstMatch[4]
      ? parseClockTime(dayFirstMatch[4])
      : { hour: 12, minute: 0, second: 0 };
    if (dayFirstMatch[4] && !clock) return null;
    return easternWallClockToIso(
      year,
      month,
      day,
      clock!.hour,
      clock!.minute,
      clock!.second,
    );
  }

  return null;
}

export function parseSignedMoneyToCents(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^(?:-|---|—|n\/?a)$/i.test(trimmed)) return null;

  let working = trimmed;
  let isNegative = false;

  if (/^\(.*\)$/.test(working)) {
    isNegative = true;
    working = working.slice(1, -1).trim();
  }
  if (working.includes('-')) {
    isNegative = true;
  }

  working = working
    .replace(/\bCAD\b/gi, '')
    .replace(/C?\$/g, '')
    .replace(/[+\-\s\u00A0]/g, '')
    .trim();

  if (!working) return null;

  // Handle French decimal comma (e.g. "3,30") vs thousands separators ("1,245.05")
  if (working.includes(',') && !working.includes('.')) {
    if (/^\d+,\d{1,2}$/.test(working)) {
      working = working.replace(',', '.');
    } else {
      working = working.replace(/,/g, '');
    }
  } else {
    working = working.replace(/,/g, '');
  }

  if (!/^\d+(?:\.\d+)?$/.test(working)) return null;
  const num = Number(working);
  if (!Number.isFinite(num)) return null;

  const absCents = Math.round(num * 100);
  if (absCents === 0) return 0;
  return isNegative ? -absCents : absCents;
}

export function normalizeCsvAgency(rawAgency: string): string {
  const clean = rawAgency.trim();
  if (!clean) return 'PRESTO';
  const lower = clean
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');

  if (lower.includes('toronto transit') || lower === 'ttc' || /\bttc\b/.test(lower)) {
    return 'Toronto Transit Commission';
  }
  if (
    lower.includes('go transit') ||
    /^go(?:\s+(?:rail|train|bus))?$/.test(lower)
  ) {
    return 'GO Transit';
  }
  if (
    lower.includes('up express') ||
    lower.includes('union pearson') ||
    lower === 'up'
  ) {
    return 'UP Express';
  }
  if (
    lower.includes('york region') ||
    lower === 'yrt' ||
    lower.includes('yrt/viva') ||
    lower === 'viva'
  ) {
    return 'York Region Transit';
  }
  if (lower.includes('miway') || lower.includes('mississauga')) {
    return 'MiWay';
  }
  if (lower.includes('brampton') || lower.includes('zum')) {
    return 'Brampton Transit';
  }
  if (lower.includes('durham') || lower === 'drt') {
    return 'Durham Region Transit';
  }
  if (
    lower.includes('hamilton') ||
    lower === 'hsr' ||
    lower.includes('hsr transit')
  ) {
    return 'Hamilton Street Railway';
  }
  if (lower.includes('oakville')) {
    return 'Oakville Transit';
  }
  if (lower.includes('burlington')) {
    return 'Burlington Transit';
  }
  if (lower.includes('oc transpo') || lower === 'octranspo') {
    return 'OC Transpo';
  }
  if (lower === 'sto' || lower.includes('outaouais')) {
    return 'STO';
  }
  if (lower.includes('presto')) {
    return 'PRESTO';
  }
  return clean;
}

function classifyCsvCategory(
  explicitCategory: string,
  typeLabel: string,
  serviceClassLabel: string,
  agency: string,
): { category: EventCategory; discriminator: string } {
  const cleanExplicit = explicitCategory.trim().toLowerCase();
  if (
    cleanExplicit === 'ride' ||
    cleanExplicit === 'transfer' ||
    cleanExplicit === 'load' ||
    cleanExplicit === 'other'
  ) {
    return {
      category: cleanExplicit,
      discriminator:
        cleanExplicit === 'load'
          ? 'Load'
          : cleanExplicit === 'other'
            ? 'Admin'
            : 'Usage',
    };
  }

  const combined = `${typeLabel} ${serviceClassLabel}`.trim().toLowerCase();

  if (
    /\b(?:refund|remboursement|issuance|activation|block(?:ed)?|setting|inspection|fee|overdraft|balance transfer|voucher|cancel(?:lation)?|retrait|adjust(?:ment)?)\b/.test(
      combined,
    )
  ) {
    return { category: 'other', discriminator: 'Admin' };
  }

  if (
    /\b(?:autoload|autorenew|load amount|load transit pass|load fixed ride|add funds|rechargement|pass purchase)\b/.test(
      combined,
    ) ||
    (/\b(?:load|purchase)\b/.test(combined) &&
      !/\b(?:fare|payment|tap|trip|pass payment|period pass|open payment)\b/.test(
        combined,
      ))
  ) {
    return { category: 'load', discriminator: 'Load' };
  }

  if (/\b(?:transfer|correspondance)\b/.test(combined)) {
    return { category: 'transfer', discriminator: 'Usage' };
  }

  if (
    /\b(?:fare|tap\s*on|tap\s*off|transit pass payment|period pass|fixed ride|open payment|trip|ride|paiement|passage|go train|go bus|subway|bus|streetcar)\b/.test(
      combined,
    ) ||
    (agency !== 'PRESTO' && agency !== 'PRESTO System' && agency !== 'Retailer')
  ) {
    return { category: 'ride', discriminator: 'Usage' };
  }

  return { category: 'other', discriminator: 'Admin' };
}

function extractRouteHintFromLocation(location: string): string | null {
  const trimmed = location.trim();
  if (!trimmed) return null;
  if (/^\d{1,3}[A-Z]?\s+[A-Z0-9][A-Z0-9\s./'&-]{2,}\s+-\s+.+/i.test(trimmed)) {
    const dashIdx = trimmed.indexOf(' - ');
    return dashIdx > 0 ? trimmed.slice(0, dashIdx).trim() : null;
  }
  const routePrefixMatch =
    /^(?:Route|Rte|Line|Bus)\s+#?(\d{1,3}[A-Z]?(?:\s+[A-Za-z][A-Za-z\s]{1,30})?)\s*[-–—:]\s+/i.exec(
      trimmed,
    );
  if (routePrefixMatch) {
    return routePrefixMatch[1].trim();
  }
  return null;
}

interface RawParsedCsvRow {
  rowIndex: number;
  timeIso: string;
  agency: string;
  rawLocation: string;
  rawTapOn: string;
  rawTapOff: string;
  rawType: string;
  rawServiceClass: string;
  rawRoute: string;
  rawDiscount: string;
  rawAmountCents: number | null;
  rawBalanceCents: number | null;
  rawCardNumber: string;
  category: EventCategory;
  discriminator: string;
  tapPhase: TapPhase | null;
  tapOnLocation: string | null;
  tapOffLocation: string | null;
  finalLocation: string;
  route: string | null;
}

export function parsePrestoCsvText(
  csvText: string,
  options?: { fileName?: string; importedAt?: string },
): ParsedCsvResult {
  if (!csvText || !csvText.trim()) {
    throw new CsvImportError('The selected CSV file is empty.');
  }

  const { rows, header } = detectDelimiterAndParse(csvText);
  const slashOrder = inferSlashDateOrder(rows, header);
  const preambleCard = extractPreambleCardNumber(rows, header.headerRowIndex);

  const parsedRows: RawParsedCsvRow[] = [];
  let skippedRows = 0;
  let negativeRideCount = 0;
  let positiveRideCount = 0;

  const cols = header.columns;
  const getCell = (row: string[], idx: number | undefined): string =>
    idx !== undefined && idx >= 0 && idx < row.length ? row[idx].trim() : '';

  for (let rowIdx = header.headerRowIndex + 1; rowIdx < rows.length; rowIdx += 1) {
    const row = rows[rowIdx];
    if (row.every((cell) => cell === '')) {
      continue;
    }

    const rawDate = getCell(row, cols.date);
    const rawTimeOnly = getCell(row, cols.timeOnly);
    const firstNonEmpty = row.find((c) => c.length > 0) ?? '';
    if (
      /^(?:total|subtotal|summary|sous-total)\b/i.test(rawDate) ||
      /^(?:total|subtotal|summary|sous-total)\b/i.test(firstNonEmpty)
    ) {
      skippedRows += 1;
      continue;
    }

    const timeIso = parseDateTimeToIso(rawDate, rawTimeOnly, slashOrder);
    if (!timeIso) {
      skippedRows += 1;
      continue;
    }

    const rawAgency = getCell(row, cols.agency);
    const agency = normalizeCsvAgency(rawAgency);
    const rawLocation = getCell(row, cols.location);
    const rawTapOn = getCell(row, cols.tapOn);
    const rawTapOff = getCell(row, cols.tapOff);
    const rawType = getCell(row, cols.type) || 'Fare Payment';
    const rawServiceClass = getCell(row, cols.serviceClass);
    const rawRoute = getCell(row, cols.route);
    const rawDiscount = getCell(row, cols.discount);
    const rawExplicitCat = getCell(row, cols.category);
    const rawAmountCents = parseSignedMoneyToCents(getCell(row, cols.amount));
    const rawBalanceCents = parseSignedMoneyToCents(getCell(row, cols.balance));
    const rawCardNumber = getCell(row, cols.cardNumber);

    const { category, discriminator } = classifyCsvCategory(
      rawExplicitCat,
      rawType,
      rawServiceClass,
      agency,
    );

    if ((category === 'ride' || category === 'transfer') && rawAmountCents !== null && rawAmountCents !== 0) {
      if (rawAmountCents < 0) negativeRideCount += 1;
      else positiveRideCount += 1;
    }

    let tapPhase: TapPhase | null = null;
    let tapOnLocation: string | null = rawTapOn || null;
    let tapOffLocation: string | null = rawTapOff || null;
    let finalLocation = rawLocation || agency || 'PRESTO';

    if (tapOnLocation && tapOffLocation) {
      tapPhase = 'trip';
      finalLocation = `${tapOnLocation} → ${tapOffLocation}`;
    } else if (rawLocation) {
      const arrowParts = rawLocation
        .split(/\s*(?:→|->)\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (arrowParts.length === 2) {
        tapPhase = 'trip';
        tapOnLocation = tapOnLocation || arrowParts[0];
        tapOffLocation = tapOffLocation || arrowParts[1];
        finalLocation = `${tapOnLocation} → ${tapOffLocation}`;
      }
    }

    if (tapPhase === null) {
      const combinedTapText = `${rawType} ${rawServiceClass}`;
      if (/\b(?:tap[\s_-]*off|exit|alighting|sortie)\b/i.test(combinedTapText)) {
        tapPhase = 'tap-off';
        if (!tapOffLocation && rawLocation && rawLocation !== agency) {
          tapOffLocation = rawLocation;
        }
      } else if (category === 'ride' || category === 'transfer') {
        tapPhase = 'tap-on';
        if (!tapOnLocation && rawLocation && rawLocation !== agency) {
          tapOnLocation = rawLocation;
        }
      }
    }

    const inferredRoute =
      rawRoute || extractRouteHintFromLocation(rawLocation) || null;

    parsedRows.push({
      rowIndex: rowIdx,
      timeIso,
      agency,
      rawLocation,
      rawTapOn,
      rawTapOff,
      rawType,
      rawServiceClass,
      rawRoute,
      rawDiscount,
      rawAmountCents,
      rawBalanceCents,
      rawCardNumber,
      category,
      discriminator,
      tapPhase,
      tapOnLocation,
      tapOffLocation,
      finalLocation,
      route: inferredRoute,
    });
  }

  if (parsedRows.length === 0) {
    throw new CsvImportError(
      'No valid PRESTO transactions were found in that CSV file.',
    );
  }

  const usesNegativeFares = negativeRideCount > positiveRideCount;
  const fallbackDisplayCard = preambleCard || 'Imported CSV';
  const cardsById = new Map<string, PrestoCard>();
  const events: PrestoEvent[] = [];

  for (let i = 0; i < parsedRows.length; i += 1) {
    const row = parsedRows[i];
    const displayCard = row.rawCardNumber
      ? formatCardDisplayNumber(row.rawCardNumber)
      : fallbackDisplayCard;
    const compactDigits = displayCard.replace(/\D+/g, '');
    const cardId =
      compactDigits.length >= 6 ? `csv:${compactDigits}` : 'csv:imported';
    const cardNumber =
      compactDigits.length >= 10
        ? maskCardNumber(displayCard)
        : displayCard;

    if (!cardsById.has(cardId)) {
      cardsById.set(cardId, {
        dpan: cardId,
        fpan: cardId,
        visibleCardNumber: cardNumber,
        nickname: options?.fileName ? options.fileName.replace(/\.csv$/i, '') : null,
        status: 'ACTIVE',
        mediaType: 'CSV_IMPORT',
        balanceCents: null,
      });
    }

    let amountCents: number | null = null;
    if (row.rawAmountCents !== null) {
      if (row.category === 'ride' || row.category === 'transfer') {
        if (row.tapPhase === 'tap-off') {
          amountCents = usesNegativeFares
            ? row.rawAmountCents === 0
              ? 0
              : -row.rawAmountCents
            : row.rawAmountCents;
        } else {
          amountCents = Math.abs(row.rawAmountCents);
        }
      } else {
        amountCents = Math.abs(row.rawAmountCents);
      }
    }

    let category = row.category;
    if (
      category === 'ride' &&
      amountCents === 0 &&
      row.tapPhase !== 'tap-off' &&
      !PASS_TYPE_PATTERN.test(row.rawType) &&
      !PASS_TYPE_PATTERN.test(row.rawServiceClass)
    ) {
      category = 'transfer';
    }

    const rawDetails: Record<string, string> = {};
    if (row.rawServiceClass) rawDetails.serviceClass = row.rawServiceClass;
    if (row.rawDiscount) rawDetails.discount = row.rawDiscount;

    events.push({
      id: `csv-${row.rowIndex}-${i}`,
      cardId,
      cardNumber,
      time: row.timeIso,
      discriminator: row.discriminator,
      type: row.rawType,
      category,
      agency: row.agency,
      location: row.finalLocation,
      ...(row.tapOnLocation ? { tapOnLocation: row.tapOnLocation } : {}),
      ...(row.tapOffLocation ? { tapOffLocation: row.tapOffLocation } : {}),
      ...(row.tapPhase ? { tapPhase: row.tapPhase } : {}),
      ...(row.route ? { route: row.route } : {}),
      ...(Object.keys(rawDetails).length > 0 ? { rawDetails } : {}),
      amountCents,
      balanceCents: row.rawBalanceCents,
    });
  }

  events.sort((a, b) => b.time.localeCompare(a.time));

  const cards = Array.from(cardsById.values()).map((card) => {
    const latestWithBalance = events.find(
      (ev) => ev.cardId === card.dpan && ev.balanceCents !== null,
    );
    return {
      ...card,
      balanceCents: latestWithBalance?.balanceCents ?? null,
    };
  });

  return {
    dataset: {
      cards,
      events,
      syncedAt: options?.importedAt ?? new Date().toISOString(),
      meta: {
        pagesFetched: 1,
        hasMore: false,
      },
    },
    fileCount: 1,
    skippedRows,
  };
}

export async function parsePrestoCsvFiles(
  files: FileList | readonly File[],
): Promise<ParsedCsvResult> {
  const fileArray = Array.from(files);
  if (fileArray.length === 0) {
    throw new CsvImportError('Please select a PRESTO CSV file.');
  }

  let totalSkipped = 0;
  let merged: ReturnType<typeof mergeDatasets> | null = null;
  const importedAt = new Date().toISOString();

  for (const file of fileArray) {
    if (file.size > MAX_CSV_FILE_BYTES) {
      throw new CsvImportError(
        `"${file.name}" is too large (max 20 MB per CSV file).`,
      );
    }
    const text = await file.text();
    const parsed = parsePrestoCsvText(text, {
      fileName: file.name,
      importedAt,
    });
    totalSkipped += parsed.skippedRows;
    merged = mergeDatasets(merged, parsed.dataset, false);
  }

  return {
    dataset: {
      cards: merged?.cards ?? [],
      events: merged?.events ?? [],
      syncedAt: merged?.syncedAt ?? importedAt,
      meta: {
        pagesFetched: fileArray.length,
        hasMore: false,
      },
    },
    fileCount: fileArray.length,
    skippedRows: totalSkipped,
  };
}
