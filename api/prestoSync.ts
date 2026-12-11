import type {
  EventCategory,
  PrestoCard,
  PrestoEvent,
  SyncProgressEvent,
  SyncResponse,
  TapPhase,
} from '../src/types.ts';
import {
  ALLOWED_CATALOG_PROVIDER_IDS,
  clearSharedStopCatalogMemoryForTests,
  DOMAIN_CATALOG_KEY,
  getAgencyCatalogKey,
  getCatalogBucketCacheAgeMs,
  isValidCatalogStopId,
  L1_REFRESH_COOLDOWN_MS,
  loadSharedStopCatalogMaps,
  persistSharedStopCatalogUpdates,
  sanitizeCatalogStopLabel,
  type StopCatalogStore,
} from './prestoStopCatalog.ts';

export type { StopCatalogStore };

const B2C_BASE = 'https://prestocardprodb2c.b2clogin.com/b2cprestocard.net';
const POLICY = 'B2C_1A_MOBILE_SIGNINUP';
const CLIENT_ID = '50884dae-ae77-4a34-b823-78a994245f8d';
const REDIRECT_URI =
  'msauth://com.metrolinx.presto.android.consumerapp/uM0KHYczyyjCulP7q1d83n4icUM%3D';
const SCOPE = [
  'openid',
  'https://b2cprestocard.net/PFM/api/security',
  'https://b2cprestocard.net/PFM/api/sales',
  'https://b2cprestocard.net/PFM/api/Product',
  'https://b2cprestocard.net/PFM/api/media',
  'https://b2cprestocard.net/PFM/api/info',
  'https://b2cprestocard.net/PFM/api/customer',
  'https://b2cprestocard.net/PFM/api/account',
  'https://b2cprestocard.net/PFM/api/nfc',
  'https://b2cprestocard.net/PFM/api/PNS',
].join(' ');
const CWS_POLICY = 'b2c_1a_registered_user_signin_cws_v1';
const CWS_CLIENT_ID = 'dbf68e4d-63b9-48a2-8609-6a00fdf21a4f';
const CWS_REDIRECT_URI = 'https://prestocard.ca/en/signingin';
const CWS_SCOPE = 'openid profile';

const APIM_KEY = '4464e49440d644d2962d6796ec93571a';
const MEDIA_GET_URL = 'https://atscustomerciam.prestoprod.net/v3/media/get';
const MEDIA_EVENTS_V3_URL = 'https://atscustomerciam.prestoprod.net/v3/media/getEvents';
const MEDIA_TRANSACTIONS_V3_URL =
  'https://atscustomerciam.prestoprod.net/v3/media/getTransactions';
const MEDIA_USAGES_V3_URL = 'https://atscustomerciam.prestoprod.net/v3/media/getUsages';
const MEDIA_USAGES_BY_ID_V3_URL =
  'https://atscustomerciam.prestoprod.net/v3/media/getUsagesById';
const MEDIA_EVENTS_V4_URL = 'https://atscustomerciam.prestoprod.net/v4/media/getEvents';
const MEDIA_TRANSACTIONS_V4_URL =
  'https://atscustomerciam.prestoprod.net/v4/media/getTransactions';
const MEDIA_USAGES_V4_URL = 'https://atscustomerciam.prestoprod.net/v4/media/getUsages';
const MEDIA_USAGES_BY_ID_V4_URL =
  'https://atscustomerciam.prestoprod.net/v4/media/getUsagesById';
const API_PROD_EVENTS_V4_URL =
  'https://api-prod.prestoprod.net/atscustomer-ciam/v4/media/getEvents';
const API_PROD_TRANSACTIONS_V4_URL =
  'https://api-prod.prestoprod.net/atscustomer-ciam/v4/media/getTransactions';
const API_PROD_USAGES_V4_URL =
  'https://api-prod.prestoprod.net/atscustomer-ciam/v4/media/getUsages';
const API_PROD_USAGES_BY_ID_V4_URL =
  'https://api-prod.prestoprod.net/atscustomer-ciam/v4/media/getUsagesById';
const DOMAIN_QUERY_PUBLIC_URL =
  'https://api-prod.prestoprod.net/atsnewcustomer/v3/domain/queryDomainValues';
const DOMAIN_VALUES_V3_URL =
  'https://atscustomerciam.prestoprod.net/v3/domain/getDomainValues';
const DOMAIN_QUERY_AUTH_V3_URL =
  'https://atscustomerciam.prestoprod.net/v3/domain/queryDomainValues';
const DOMAIN_QUERY_AUTH_V4_URL =
  'https://api-prod.prestoprod.net/atscustomer-ciam/v4/domain/queryDomainValues';
const DOMAIN_VALUES_AUTH_V4_URL =
  'https://api-prod.prestoprod.net/atscustomer-ciam/v4/domain/getDomainValues';

const PAGE_SIZE = 50;
const TX_PAGE_SIZE = 100;
const DEFAULT_MAX_EVENTS = 3000;
const MAX_EVENTS_PER_CARD = 5000;
const MAX_PAGES_PER_CARD = 200;
const SYNC_TIME_BUDGET_MS = 120_000;

const stopLookupCache = new Map<string, Map<number, string>>();

export function clearStopLookupCacheForTests(): void {
  stopLookupCache.clear();
  clearSharedStopCatalogMemoryForTests();
}

const SERVICE_PROVIDER_NAMES: Record<number, string> = {
  0: 'PRESTO System',
  1: 'GO Transit',
  2: 'Durham Region Transit',
  3: 'Brampton Transit',
  4: 'Burlington Transit',
  5: 'Hamilton Street Railway',
  6: 'MiWay',
  7: 'Oakville Transit',
  10: 'York Region Transit',
  11: 'Toronto Transit Commission',
  12: 'OC Transpo',
  13: 'STO',
  14: 'UP Express',
  15: 'Retailer',
};

const PRESTO_TRANSACTION_TYPES = [
  1, 2, 3, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 25, 26, 27,
  28, 30, 31,
] as const;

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

const AGENCY_NAME_TO_PROVIDER_ID: Record<string, number> = Object.fromEntries(
  Object.entries(SERVICE_PROVIDER_NAMES).map(([id, name]) => [
    name.toLowerCase(),
    Number(id),
  ]),
);

const SECURITY_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
  'Referrer-Policy': 'no-referrer',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

function optionsResponse(): Response {
  return new Response(null, {
    status: 204,
    headers: SECURITY_HEADERS,
  });
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifierBytes = new Uint8Array(32);
  crypto.getRandomValues(verifierBytes);
  const verifier = toBase64Url(verifierBytes);
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  );
  const challenge = toBase64Url(new Uint8Array(digest));
  return { verifier, challenge };
}

function getSetCookies(headers: Headers): string[] {
  const headerWithGetSetCookie = headers as Headers & {
    getSetCookie?: () => string[];
  };
  if (typeof headerWithGetSetCookie.getSetCookie === 'function') {
    const list = headerWithGetSetCookie.getSetCookie();
    if (list.length > 0) return list;
  }
  const combined = headers.get('set-cookie');
  if (!combined) return [];
  // Fallback split on comma only when followed by a cookie-name= pattern
  return combined.split(/,(?=\s*[^;=,\s]+=)/);
}

function mergeCookies(jar: Map<string, string>, response: Response): string {
  for (const raw of getSetCookies(response.headers)) {
    const semiIdx = raw.indexOf(';');
    const pair = semiIdx === -1 ? raw : raw.slice(0, semiIdx);
    const attrs = semiIdx === -1 ? '' : raw.slice(semiIdx + 1);
    const eqIdx = pair.indexOf('=');
    if (eqIdx > 0) {
      const name = pair.slice(0, eqIdx).trim();
      const value = pair.slice(eqIdx + 1).trim();
      const isCleared =
        value.length === 0 ||
        /(?:^|;\s*)max-age\s*=\s*0(?:\s*;|$)/i.test(attrs) ||
        /(?:^|;\s*)expires\s*=[^;]*\b1970\b/i.test(attrs);
      if (isCleared) {
        jar.delete(name);
      } else {
        jar.set(name, value);
      }
    }
  }
  return Array.from(jar.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
}

export function extractB2CSettings(html: string): {
  transId?: string;
  csrf?: string;
  hosts?: { policy?: string };
  api?: string;
  remoteResource?: string;
  pageMode?: number;
} | null {
  const marker = /var\s+SETTINGS\s*=\s*/.exec(html);
  if (!marker) return null;
  const start = html.indexOf('{', marker.index + marker[0].length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < html.length; i += 1) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        const jsonSlice = html.slice(start, i + 1);
        try {
          return JSON.parse(jsonSlice) as {
            transId?: string;
            csrf?: string;
            hosts?: { policy?: string };
            api?: string;
            remoteResource?: string;
            pageMode?: number;
          };
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  const parts = token.split('.');
  if (parts.length < 2) {
    throw new Error('Malformed access token');
  }
  const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const decoded = new TextDecoder().decode(bytes);
  return JSON.parse(decoded) as Record<string, unknown>;
}

interface MediaInputRef {
  dpan: string;
  mediaType: string;
}

function extractMediaInputs(claims: Record<string, unknown>): MediaInputRef[] {
  const raw = claims.medias;
  if (!raw) return [];

  const items: unknown[] = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? [raw]
      : [];

  const byDpan = new Map<string, MediaInputRef>();

  const addEntry = (entry: Record<string, unknown>) => {
    const id = firstId(entry, ['mediaId', 'dpan', 'mediaInstanceId']);
    if (!id) return;
    const mType = firstString(entry, ['mediaType']) || 'CRDNC';
    if (!byDpan.has(id)) {
      byDpan.set(id, { dpan: id, mediaType: mType });
    }
  };

  for (const item of items) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed) as unknown;
          const list = Array.isArray(parsed) ? parsed : [parsed];
          for (const entry of list) {
            if (entry && typeof entry === 'object') {
              addEntry(entry as Record<string, unknown>);
            }
          }
          continue;
        } catch {
          // Fall through if not valid JSON
        }
      }
      if (!byDpan.has(trimmed)) {
        byDpan.set(trimmed, { dpan: trimmed, mediaType: 'CRDNC' });
      }
    } else if (item && typeof item === 'object') {
      addEntry(item as Record<string, unknown>);
    }
  }
  return Array.from(byDpan.values());
}

function firstId(obj: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
  }
  return '';
}

function apiHeaders(
  accessToken: string,
  mediaType = 'CRDNC',
  includeAccept = false,
  channelType = 'SELF_MOBILE_APP',
): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    DeviceID: crypto.randomUUID().replace(/-/g, ''),
    'Ocp-Apim-Subscription-Key': APIM_KEY,
    ClientId: 'PrestoMobileAppResourceOwnerClient',
    MediaType: mediaType,
    'Ocp-Apim-Trace': 'false',
    ChannelType: channelType,
    'Content-Type': 'application/json',
  };
  if (includeAccept) {
    headers.Accept = 'application/json';
  }
  return headers;
}

function cwsApiHeaders(token: string): Record<string, string> {
  return {
    'Ocp-Apim-Subscription-Key': APIM_KEY,
    Authorization: `Bearer ${token}`,
    ChannelType: 'SELF_CUSTOMER_WEBSITE',
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Origin: 'https://www.prestocard.ca',
    Referer: 'https://www.prestocard.ca/',
  };
}

function parseCentsValue(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const rounded = Math.round(value);
    return rounded === 0 ? 0 : rounded;
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[$,\s]/g, '');
    if (!cleaned) return null;
    const num = Number(cleaned);
    if (!Number.isFinite(num)) return null;
    if (value.includes('$') || value.includes('.')) {
      const rounded = Math.round(num * 100);
      return rounded === 0 ? 0 : rounded;
    }
    const rounded = Math.round(num);
    return rounded === 0 ? 0 : rounded;
  }
  return null;
}

function firstString(obj: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return '';
}

function firstCents(obj: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    if (key in obj && obj[key] !== null && obj[key] !== undefined) {
      const parsed = parseCentsValue(obj[key]);
      if (parsed !== null) return parsed;
    }
  }
  return null;
}

const PASS_TYPE_PATTERN = /(?:^|[\s_-])pass(?:es)?(?:$|[\s_-])/i;
const TAP_OFF_HINT_PATTERN = /tap[\s_-]*off|\bexit\b|alight|check[\s_-]*out/i;

function classifyEventCategory(
  discriminator: string,
  type: string,
  amountCents: number | null,
  isTapOff = false,
): EventCategory {
  const disc = discriminator.toLowerCase();
  const kind = type.toLowerCase();

  if (kind.includes('transfer')) {
    return 'transfer';
  }
  if (
    disc === 'load' ||
    kind.includes('load') ||
    kind.includes('reload') ||
    kind.includes('fund') ||
    kind.includes('topup') ||
    kind.includes('top-up')
  ) {
    return 'load';
  }
  if (
    disc === 'usage' ||
    kind.includes('fare') ||
    kind.includes('tap') ||
    kind.includes('ride') ||
    kind.includes('trip') ||
    kind.includes('pass')
  ) {
    if (amountCents === 0 && !isTapOff && !PASS_TYPE_PATTERN.test(kind)) {
      return 'transfer';
    }
    return 'ride';
  }
  return 'other';
}

interface NormalizedCardRecord {
  card: PrestoCard;
  rawDpan: string;
  rawFpan: string;
  rawMediaInstanceId: string;
  rawMediaType: string;
  versionNbr: string;
  infoKeys: string[];
}

function normalizeCard(rawEntry: unknown): NormalizedCardRecord | null {
  if (!rawEntry || typeof rawEntry !== 'object') return null;
  const entry = rawEntry as Record<string, unknown>;
  const info =
    entry.mediaInfo && typeof entry.mediaInfo === 'object'
      ? (entry.mediaInfo as Record<string, unknown>)
      : entry;
  const accountInfo =
    entry.accountInfo && typeof entry.accountInfo === 'object'
      ? (entry.accountInfo as Record<string, unknown>)
      : {};

  const rawDpan = firstId(info, ['dpan', 'mediaId']);
  const rawMediaInstanceId = firstId(info, ['mediaInstanceId']);
  const dpan = rawDpan || rawMediaInstanceId;
  if (!dpan) return null;

  const rawFpan = firstId(info, ['fpan']);
  const visibleCardNumber =
    firstId(info, ['visibleCardNumber', 'cardNumber']) || rawFpan || dpan;
  const versionNbr = firstId(info, ['versionNbr']) || '0';
  const nickname =
    firstString(accountInfo, ['customName', 'nickname']) ||
    firstString(info, ['customName', 'cardName', 'nickname', 'name']) ||
    null;
  const status = firstString(info, ['mediaStatus', 'status']) || 'ACTIVE';
  const rawMediaType = firstString(info, ['mediaType']) || 'CRDNC';
  const balanceCents = firstCents(info, [
    'epurseBalance',
    'ePurseBalance',
    'balanceCents',
    'currentBalance',
    'balance',
  ]);

  return {
    card: {
      dpan,
      fpan: rawFpan,
      visibleCardNumber,
      nickname,
      status,
      mediaType: rawMediaType,
      balanceCents,
    },
    rawDpan,
    rawFpan,
    rawMediaInstanceId,
    rawMediaType,
    versionNbr,
    infoKeys: Object.keys(info),
  };
}

function extractSanitizedUpstreamReason(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';

  let message = '';
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      message = firstString(parsed, [
        'reason',
        'message',
        'errorMessage',
        'error_description',
        'error',
        'detail',
        'title',
      ]);
      if (!message && Array.isArray(parsed.errors) && parsed.errors.length > 0) {
        const firstErr = parsed.errors[0];
        if (typeof firstErr === 'string') {
          message = firstErr;
        } else if (firstErr && typeof firstErr === 'object') {
          message = firstString(firstErr as Record<string, unknown>, [
            'message',
            'reason',
            'detail',
            'code',
          ]);
        }
      }
    }
  } catch {
    message = trimmed;
  }

  const sanitized = message
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\b\d{12,}\b/g, '••••')
    .replace(/\s+/g, ' ')
    .trim();

  return sanitized.slice(0, 180);
}

interface FlattenedField {
  path: string;
  key: string;
  value: string;
}

const SENSITIVE_EXACT_KEYS = new Set([
  'dpan',
  'fpan',
  'pan',
  'cardnumber',
  'visiblecardnumber',
  'accountid',
  'customerid',
  'email',
  'password',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'authorization',
]);

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (SENSITIVE_EXACT_KEYS.has(lower)) return true;
  return (
    lower.includes('password') ||
    lower.includes('token') ||
    lower.includes('cardnumber')
  );
}

function sanitizeFieldValue(val: string): string {
  return val
    .replace(/Bearer\s+\S+/gi, '[redacted]')
    .replace(/\b\d{12,}\b/g, '••••')
    .trim();
}

function collectPrimitiveFields(
  obj: Record<string, unknown>,
  maxDepth = 5,
): FlattenedField[] {
  const fields: FlattenedField[] = [];

  const visit = (value: unknown, path: string, key: string, depth: number) => {
    if (value === null || value === undefined || depth > maxDepth) return;
    if (key && isSensitiveKey(key)) return;

    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      const str = sanitizeFieldValue(String(value));
      if (str.length > 0 && path) {
        fields.push({ path, key, value: str });
      }
      return;
    }

    if (Array.isArray(value)) {
      if (depth >= maxDepth) return;
      const limit = Math.min(value.length, 6);
      for (let i = 0; i < limit; i += 1) {
        const elem = value[i];
        if (elem && typeof elem === 'object' && !Array.isArray(elem)) {
          visit(elem, `${path}[${i}]`, key, depth + 1);
        }
      }
      return;
    }

    if (typeof value === 'object') {
      if (depth >= maxDepth) return;
      for (const [childKey, childVal] of Object.entries(
        value as Record<string, unknown>,
      )) {
        if (isSensitiveKey(childKey)) continue;
        const nextPath = path ? `${path}.${childKey}` : childKey;
        visit(childVal, nextPath, childKey, depth + 1);
      }
    }
  };

  visit(obj, '', '', 0);
  return fields;
}

const GENERIC_LOCATION_LABELS = new Set([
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

function isGenericLocationLabel(val: string, agency: string): boolean {
  const trimmed = val.trim();
  if (!trimmed) return true;
  if (/^\d+$/.test(trimmed)) return true;
  if (/^Stop #\d+(?:\s*\(.+\))?$/i.test(trimmed)) return true;
  const lower = trimmed.toLowerCase();
  if (lower === agency.trim().toLowerCase()) return true;
  return GENERIC_LOCATION_LABELS.has(lower);
}

function firstFromFields(
  fields: FlattenedField[],
  candidates: string[],
): string {
  for (const candidate of candidates) {
    const lowerCandidate = candidate.toLowerCase();
    const isPathPattern = lowerCandidate.includes('.');
    for (const f of fields) {
      const normalizedPath = f.path.replace(/\[\d+\]/g, '').toLowerCase();
      if (isPathPattern) {
        if (
          normalizedPath === lowerCandidate ||
          normalizedPath.endsWith(`.${lowerCandidate}`)
        ) {
          return f.value;
        }
      } else if (f.key.toLowerCase() === lowerCandidate) {
        return f.value;
      }
    }
  }
  return '';
}

function firstValidLocation(
  fields: FlattenedField[],
  candidates: string[],
  agency: string,
): string {
  for (const candidate of candidates) {
    const lowerCandidate = candidate.toLowerCase();
    const isPathPattern = lowerCandidate.includes('.');
    for (const f of fields) {
      const normalizedPath = f.path.replace(/\[\d+\]/g, '').toLowerCase();
      const matched = isPathPattern
        ? normalizedPath === lowerCandidate ||
          normalizedPath.endsWith(`.${lowerCandidate}`)
        : f.key.toLowerCase() === lowerCandidate;
      if (matched && !isGenericLocationLabel(f.value, agency)) {
        return f.value;
      }
    }
  }
  return '';
}

function firstNumericId(
  fields: FlattenedField[],
  candidates: string[],
): number | null {
  for (const candidate of candidates) {
    const lowerCandidate = candidate.toLowerCase();
    const isPathPattern = lowerCandidate.includes('.');
    for (const f of fields) {
      const normalizedPath = f.path.replace(/\[\d+\]/g, '').toLowerCase();
      const matched = isPathPattern
        ? normalizedPath === lowerCandidate ||
          normalizedPath.endsWith(`.${lowerCandidate}`)
        : f.key.toLowerCase() === lowerCandidate;
      if (matched && /^\d+$/.test(f.value.trim())) {
        const parsed = Number(f.value.trim());
        if (Number.isInteger(parsed) && parsed > 0) {
          return parsed;
        }
      }
    }
  }
  return null;
}

function looksLikeTimestampOrBool(val: string): boolean {
  const trimmed = val.trim();
  return (
    /^\d{4}-\d{2}-\d{2}/.test(trimmed) ||
    /^(true|false)$/i.test(trimmed) ||
    /^\d+(\.\d+)?$/.test(trimmed)
  );
}

function firstRegexLocation(
  fields: FlattenedField[],
  pattern: RegExp,
  excludePattern: RegExp,
  agency: string,
): string {
  for (const f of fields) {
    const normalizedPath = f.path.replace(/\[\d+\]/g, '');
    if (
      pattern.test(normalizedPath) &&
      !excludePattern.test(normalizedPath) &&
      !looksLikeTimestampOrBool(f.value) &&
      !isGenericLocationLabel(f.value, agency)
    ) {
      return f.value;
    }
  }
  return '';
}

function firstFromNumericAgency(fields: FlattenedField[]): string {
  const rawId = firstFromFields(fields, [
    'serviceProviderId',
    'transitAgencyId',
    'agencyId',
    'operatorId',
    'serviceProvider.id',
    'serviceProvider.value',
    'transitAgency.id',
  ]);
  if (!rawId) return '';
  const num = Number(rawId);
  if (Number.isInteger(num) && num in SERVICE_PROVIDER_NAMES) {
    return SERVICE_PROVIDER_NAMES[num];
  }
  return '';
}

interface NormalizedEventBundle {
  event: PrestoEvent;
  serviceProviderId: number | null;
  usageId: string | null;
  tapOnStopId: number | null;
  tapOffStopId: number | null;
  singleStopId: number | null;
}

function normalizeEventWithHints(
  rawEvent: unknown,
  card: PrestoCard,
  index: number,
): NormalizedEventBundle | null {
  if (!rawEvent || typeof rawEvent !== 'object') return null;
  const ev = rawEvent as Record<string, unknown>;
  const fields = collectPrimitiveFields(ev, 5);

  const timeKeys = [
    'tapTime',
    'transactionTime',
    'eventTime',
    'postedDateTime',
    'postingTime',
    'postedDate',
    'transactionDate',
    'activityDateTime',
    'activityDate',
    'activityTime',
    'usageTime',
    'entryTime',
    'tapOnTime',
    'exitTime',
    'tapOffTime',
    'boardingTime',
    'orderDateTime',
    'orderDate',
    'createdDateTime',
    'createdTime',
    'dateTime',
    'timestamp',
    'date',
    'time',
  ];

  const time =
    firstString(ev, timeKeys) ||
    firstFromFields(fields, [
      'tapOn.time',
      'tapOn.tapTime',
      'origin.time',
      'usage.tapTime',
      ...timeKeys,
    ]);
  if (!time) return null;

  const discriminator =
    firstString(ev, ['discriminator', 'category']) ||
    firstFromFields(fields, ['discriminator', 'category']) ||
    'Usage';
  const rawTypeValue =
    firstString(ev, ['transactionType']) ||
    (typeof ev.transactionType === 'number' &&
    Number.isInteger(ev.transactionType) &&
    ev.transactionType in TRANSACTION_TYPE_NAMES
      ? TRANSACTION_TYPE_NAMES[ev.transactionType]
      : '') ||
    firstString(ev, ['actionType', 'eventType', 'tapType', 'type']) ||
    firstFromFields(fields, [
      'transactionType',
      'actionType',
      'eventType',
      'tapType',
      'type',
    ]);
  const mappedNumericType = /^\d+$/.test(rawTypeValue)
    ? TRANSACTION_TYPE_NAMES[Number(rawTypeValue)]
    : undefined;
  const type =
    mappedNumericType ||
    rawTypeValue ||
    (discriminator === 'Load' ? 'Card Load' : 'Fare Payment');

  const amountCents = firstCents(ev, [
    'deductedFare',
    'tripPrice',
    'loadAmount',
    'transactionAmount',
    'amountCents',
    'fareAmount',
    'amount',
    'epurseAmount',
    'netAmount',
  ]);
  const balanceCents = firstCents(ev, [
    'newEpurseBalance',
    'epurseBalance',
    'ePurseBalance',
    'newBalance',
    'balanceAfter',
    'closingBalance',
    'balance',
  ]);

  const directionHints = [
    type,
    firstFromFields(fields, [
      'direction',
      'entryExitIndicator',
      'tapDirection',
      'tapType',
      'actionType',
      'eventType',
    ]),
  ]
    .filter(Boolean)
    .join(' ');
  const isTapOffHint = TAP_OFF_HINT_PATTERN.test(directionHints);

  let category = classifyEventCategory(
    discriminator,
    type,
    amountCents,
    isTapOffHint,
  );
  const agency =
    firstString(ev, [
      'serviceProviderName',
      'transitAgencyName',
      'agencyName',
      'serviceProvider',
      'operatorName',
      'agency',
    ]) ||
    firstFromFields(fields, [
      'serviceProviderName',
      'transitAgencyName',
      'agencyName',
      'operatorName',
      'serviceProvider.name',
      'serviceProvider.enLabel',
      'transitAgency.name',
      'transitAgency.enLabel',
      'agency.name',
    ]) ||
    firstFromNumericAgency(fields) ||
    (category === 'load' ? 'PRESTO System' : 'PRESTO');

  const tapOnCandidates = [
    'tapOnLocation',
    'tapOnLocationName',
    'tapOnStopName',
    'tapOnStop',
    'tapOnStation',
    'tapOnStationName',
    'tapOnDeviceLocation',
    'tapOnPoint',
    'tapOnPointName',
    'tapInLocation',
    'tapInLocationName',
    'tapInStop',
    'tapInStopName',
    'originLocation',
    'originLocationName',
    'originStopName',
    'originStop',
    'originStation',
    'originStationName',
    'originName',
    'boardingLocation',
    'boardingLocationName',
    'boardingStopName',
    'entryLocation',
    'entryLocationName',
    'entryStopName',
    'entryStation',
    'entryStationName',
    'startLocation',
    'startLocationName',
    'startStopName',
    'startStation',
    'fromLocation',
    'fromLocationName',
    'fromStop',
    'fromStation',
    'stopAName',
    'locationAName',
    'stopA',
    'locationA',
    'origin.name',
    'origin.enLabel',
    'origin.locationName',
    'origin.stopName',
    'origin.description',
    'tapOn.name',
    'tapOn.locationName',
    'tapOn.stopName',
    'tapOn.description',
    'tapOn.enLabel',
    'entry.name',
    'entry.locationName',
    'entry.stopName',
    'entry.description',
    'boarding.name',
    'boarding.locationName',
    'boarding.stopName',
    'boarding.description',
    'startStop.name',
    'entryStop.name',
    'boardingStop.name',
    'tapOnLocation.name',
    'tapOnLocation.description',
    'tapOnLocation.enLabel',
  ];

  const tapOffCandidates = [
    'tapOffLocation',
    'tapOffLocationName',
    'tapOffStopName',
    'tapOffStop',
    'tapOffStation',
    'tapOffStationName',
    'tapOffDeviceLocation',
    'tapOffPoint',
    'tapOffPointName',
    'tapOutLocation',
    'tapOutLocationName',
    'tapOutStop',
    'tapOutStopName',
    'destinationLocation',
    'destinationLocationName',
    'destinationStopName',
    'destinationStop',
    'destinationStation',
    'destinationStationName',
    'destinationName',
    'alightingLocation',
    'alightingLocationName',
    'alightingStopName',
    'exitLocation',
    'exitLocationName',
    'exitStopName',
    'exitStation',
    'exitStationName',
    'endLocation',
    'endLocationName',
    'endStopName',
    'endStation',
    'toLocation',
    'toLocationName',
    'toStop',
    'toStation',
    'stopBName',
    'locationBName',
    'stopB',
    'locationB',
    'destination.name',
    'destination.enLabel',
    'destination.locationName',
    'destination.stopName',
    'destination.description',
    'tapOff.name',
    'tapOff.locationName',
    'tapOff.stopName',
    'tapOff.description',
    'tapOff.enLabel',
    'exit.name',
    'exit.locationName',
    'exit.stopName',
    'exit.description',
    'alighting.name',
    'alighting.locationName',
    'alighting.stopName',
    'alighting.description',
    'endStop.name',
    'exitStop.name',
    'alightingStop.name',
    'tapOffLocation.name',
    'tapOffLocation.description',
    'tapOffLocation.enLabel',
  ];

  let tapOnExtracted = firstValidLocation(fields, tapOnCandidates, agency);
  let tapOffExtracted = firstValidLocation(fields, tapOffCandidates, agency);

  if (!tapOnExtracted && !tapOffExtracted) {
    const legStops = new Map<number, string>();
    for (const f of fields) {
      const m =
        /^(?:taps|legs|segments|usages|tripDetails|events)\[(\d+)\]\.(?:locationName|stopName|stationName|location|stop|name|enLabel|description)$/i.exec(
          f.path,
        );
      if (m && !isGenericLocationLabel(f.value, agency)) {
        const legIdx = Number(m[1]);
        if (!legStops.has(legIdx)) {
          legStops.set(legIdx, f.value);
        }
      }
    }
    if (legStops.size >= 2) {
      const indices = Array.from(legStops.keys()).sort((a, b) => a - b);
      const firstVal = legStops.get(indices[0]) || '';
      const lastVal = legStops.get(indices[indices.length - 1]) || '';
      if (firstVal && lastVal && firstVal !== lastVal) {
        tapOnExtracted = firstVal;
        tapOffExtracted = lastVal;
      }
    }
  }

  if (!tapOnExtracted) {
    tapOnExtracted = firstRegexLocation(
      fields,
      /(tap.?on|tap.?in|origin|board|entry|start|from).*(loc|stop|station|name|desc|label|point|site|terminal)/i,
      /(time|date|code|id)$/i,
      agency,
    );
  }
  if (!tapOffExtracted) {
    tapOffExtracted = firstRegexLocation(
      fields,
      /(tap.?off|tap.?out|dest|alight|exit|end|\bto\b).*(loc|stop|station|name|desc|label|point|site|terminal)/i,
      /(time|date|code|id)$/i,
      agency,
    );
  }

  const nonEndpointFields = fields.filter((f) => {
    const p = f.path.replace(/\[\d+\]/g, '').toLowerCase();
    return (
      !p.startsWith('origin.') &&
      !p.startsWith('destination.') &&
      !p.startsWith('tapon.') &&
      !p.startsWith('tapoff.') &&
      !p.startsWith('taponlocation.') &&
      !p.startsWith('tapofflocation.') &&
      !p.startsWith('entry.') &&
      !p.startsWith('exit.') &&
      !p.startsWith('boarding.') &&
      !p.startsWith('alighting.') &&
      !p.startsWith('startstop.') &&
      !p.startsWith('endstop.')
    );
  });

  const singleTopCandidate = firstString(ev, [
    'locationName',
    'locationDescription',
    'locationDesc',
    'stopName',
    'stopDescription',
    'stopDesc',
    'stationName',
    'stationDescription',
    'station',
    'tapLocation',
    'tapLocationName',
    'deviceLocation',
    'deviceLocationName',
    'deviceName',
    'stopPointName',
    'transitLocation',
    'transitLocationName',
    'transitStop',
    'transitStopName',
    'transitStation',
    'locationTitle',
    'fareLocation',
    'readerLocation',
    'terminalLocation',
    'terminalName',
    'busStop',
    'busStopName',
    'gateName',
    'location',
    'stop',
    'siteName',
    'placeName',
  ]);
  const singleLocation =
    (!isGenericLocationLabel(singleTopCandidate, agency)
      ? singleTopCandidate
      : '') ||
    firstValidLocation(
      nonEndpointFields,
      [
        'locationName',
        'locationDescription',
        'locationDesc',
        'locationText',
        'locationDisplayName',
        'locationDescEn',
        'stopName',
        'stopDescription',
        'stopDesc',
        'stopDescEn',
        'stopLocation',
        'stopLocationName',
        'stopDisplayName',
        'stationName',
        'stationDescription',
        'stationDesc',
        'station',
        'tapLocation',
        'tapLocationName',
        'deviceLocation',
        'deviceLocationName',
        'deviceName',
        'stopPointName',
        'transitLocation',
        'transitLocationName',
        'transitLocationDescription',
        'transitStop',
        'transitStopName',
        'transitStation',
        'locationTitle',
        'fareLocation',
        'readerLocation',
        'terminalLocation',
        'terminalName',
        'busStop',
        'busStopName',
        'gateName',
        'location.name',
        'location.enLabel',
        'location.label',
        'location.description',
        'location.locationName',
        'location.stopName',
        'stop.name',
        'stop.enLabel',
        'stop.label',
        'stop.description',
        'station.name',
        'station.description',
        'device.locationName',
        'device.name',
        'device.location',
        'deviceInfo.locationName',
        'deviceInfo.deviceTopology.locationName',
        'deviceTopology.locationName',
        'location',
        'stop',
        'siteName',
        'placeName',
      ],
      agency,
    ) ||
    firstRegexLocation(
      nonEndpointFields,
      /(loc|stop|station|terminal|gate|plaza|site).*(name|desc|label|title|text|en)?$/i,
      /(id$|code$|time|date|country|province|postal|serviceprovider|agency|nbr$|number$)/i,
      agency,
    );

  const routeFields = fields.filter(
    (f) => f.value.trim() !== '' && f.value.trim() !== '0',
  );
  const route =
    firstFromFields(routeFields, [
      'routeName',
      'routeDescription',
      'routeDesc',
      'routeShortName',
      'routeLongName',
      'routeLabel',
      'routeTitle',
      'routeNumber',
      'routeCode',
      'routeNo',
      'routeNbr',
      'serviceRoute',
      'transitRoute',
      'busRoute',
      'tripRoute',
      'lineName',
      'lineDescription',
      'line',
      'route.name',
      'route.routeName',
      'route.description',
      'route.enLabel',
      'route.label',
      'route.code',
      'route.number',
      'deviceInfo.routeName',
      'deviceInfo.routeNumber',
      'deviceInfo.deviceTopology.routeName',
      'deviceInfo.deviceTopology.routeNumber',
      'deviceInfo.deviceTopology.route',
      'deviceTopology.routeName',
      'deviceTopology.routeNumber',
      'deviceTopology.route',
      'line.name',
      'line.enLabel',
      'route',
    ]) ||
    (() => {
      for (const f of routeFields) {
        const normalizedPath = f.path.replace(/\[\d+\]/g, '').toLowerCase();
        if (
          /(?:^|\.)(?:(?:bus|trip|service|transit|rail|subway)?(?:route|line))(?:name|desc|description|label|title|shortname|longname|short|long|number|num|nbr|no|code)$/i.test(
            normalizedPath,
          ) &&
          !looksLikeTimestampOrBool(f.value)
        ) {
          return f.value;
        }
      }
      return '';
    })() ||
    null;

  let tapOnLocation: string | null = tapOnExtracted || null;
  let tapOffLocation: string | null = tapOffExtracted || null;
  let tapPhase: TapPhase | null = null;

  const realSingleLocation = !isGenericLocationLabel(singleLocation, agency)
    ? singleLocation
    : '';

  if (tapOnLocation && tapOffLocation) {
    tapPhase = 'trip';
  } else if (isTapOffHint) {
    tapPhase = 'tap-off';
    if (!tapOffLocation && realSingleLocation) {
      tapOffLocation = realSingleLocation;
    }
  } else if (
    category === 'ride' ||
    category === 'transfer' ||
    /tap[\s_-]*on|\bentry\b|board/i.test(directionHints)
  ) {
    tapPhase = 'tap-on';
    if (!tapOnLocation && realSingleLocation) {
      tapOnLocation = realSingleLocation;
    }
  }

  if (
    tapPhase === 'trip' &&
    category === 'ride' &&
    amountCents === 0 &&
    !PASS_TYPE_PATTERN.test(type)
  ) {
    category = 'transfer';
  }

  const location =
    tapOnLocation && tapOffLocation
      ? `${tapOnLocation} → ${tapOffLocation}`
      : singleLocation ||
        tapOnLocation ||
        tapOffLocation ||
        (category === 'load' ? 'PRESTO Load' : agency);

  const PRIORITY_RAW_DETAIL_RE =
    /(?:^|\.)(?:locationid|stopid|stationid|vehicleid|vehiclenumber|serviceproviderid|mode|transitmode|modeid|vehiclemode|transportmode|modename|modedescription|servicemode|routetype|routetypename|vehicletype|devicetype|routeid|routename|routenumber|routeno|routecode|routeshortname|routelongname|routedescription|linename|locationname|stopname|stationname|transactiontype|taptype|direction|entryexitindicator|devicetopology\.[^.]+)$/i;

  const rawDetails: Record<string, string> = {};
  for (const field of fields) {
    if (Object.keys(rawDetails).length >= 40) break;
    if (PRIORITY_RAW_DETAIL_RE.test(field.path) && !(field.path in rawDetails)) {
      rawDetails[field.path] = field.value;
    }
  }
  for (const field of fields) {
    if (Object.keys(rawDetails).length >= 40) break;
    if (!(field.path in rawDetails)) {
      rawDetails[field.path] = field.value;
    }
  }

  const usageId =
    firstFromFields(fields, [
      'usageId',
      'uuid',
      'tripId',
      'eventId',
      'transactionId',
      'usage.id',
      'id',
    ]) || null;

  const tapOnStopId = firstNumericId(fields, [
    'tapOnStopId',
    'tapOnLocationId',
    'originStopId',
    'originLocationId',
    'entryStopId',
    'entryLocationId',
    'boardingStopId',
    'stopA',
    'locationA',
    'origin.id',
    'tapOn.id',
  ]);

  const tapOffStopId = firstNumericId(fields, [
    'tapOffStopId',
    'tapOffLocationId',
    'destinationStopId',
    'destinationLocationId',
    'exitStopId',
    'exitLocationId',
    'alightingStopId',
    'stopB',
    'locationB',
    'destination.id',
    'tapOff.id',
  ]);

  const singleStopId = firstNumericId(nonEndpointFields, [
    'locationId',
    'stopId',
    'stationId',
    'stopPointId',
    'location.id',
    'stop.id',
  ]);

  const serviceProviderId =
    firstNumericId(fields, [
      'serviceProviderId',
      'transitAgencyId',
      'agencyId',
      'operatorId',
      'serviceProvider.id',
      'serviceProvider.value',
      'transitAgency.id',
    ]) ??
    AGENCY_NAME_TO_PROVIDER_ID[agency.toLowerCase()] ??
    null;

  const id = [
    card.dpan,
    time,
    discriminator,
    type,
    amountCents ?? '',
    balanceCents ?? '',
    index,
  ].join('|');

  return {
    event: {
      id,
      cardId: card.dpan,
      cardNumber: card.visibleCardNumber || card.dpan,
      time,
      discriminator,
      type,
      category,
      agency,
      location,
      tapOnLocation,
      tapOffLocation,
      tapPhase,
      route,
      ...(Object.keys(rawDetails).length > 0 ? { rawDetails } : {}),
      amountCents,
      balanceCents,
    },
    serviceProviderId,
    usageId,
    tapOnStopId,
    tapOffStopId,
    singleStopId,
  };
}

export function handleHealthRequest(request: Request): Response {
  if (request.method === 'OPTIONS') {
    return optionsResponse();
  }
  if (request.method !== 'GET') {
    return jsonResponse(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed. Use GET.' },
      405,
      { Allow: 'GET, OPTIONS' },
    );
  }
  return jsonResponse({
    ok: true,
    mode: 'stateless',
    storage: 'none',
    provider: 'presto-b2c-v3',
  });
}

interface SyncCoreResult {
  status: number;
  body: unknown;
  extraHeaders?: Record<string, string>;
}

export interface SyncRequestOptions {
  stopCatalog?: StopCatalogStore;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export async function handleSyncRequest(
  request: Request,
  fetchImpl: typeof fetch = fetch,
  options?: SyncRequestOptions,
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return optionsResponse();
  }
  if (request.method !== 'POST') {
    return jsonResponse(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed. Use POST.' },
      405,
      { Allow: 'POST, OPTIONS' },
    );
  }

  let body: {
    email?: unknown;
    password?: unknown;
    limit?: unknown;
    stream?: unknown;
  };
  try {
    body = (await request.json()) as {
      email?: unknown;
      password?: unknown;
      limit?: unknown;
      stream?: unknown;
    };
  } catch {
    return jsonResponse(
      { code: 'INVALID_JSON', error: 'Request body must be valid JSON.' },
      400,
    );
  }

  const email = typeof body?.email === 'string' ? body.email.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!email || !password) {
    return jsonResponse(
      {
        code: 'MISSING_CREDENTIALS',
        error: 'Both email and password are required.',
      },
      400,
    );
  }

  const rawLimit =
    typeof body?.limit === 'number' && Number.isFinite(body.limit)
      ? Math.floor(body.limit)
      : DEFAULT_MAX_EVENTS;
  const maxEventsPerCard = Math.min(
    MAX_EVENTS_PER_CARD,
    Math.max(1, rawLimit),
  );
  const pageSize = Math.min(PAGE_SIZE, maxEventsPerCard);
  const wantStream = body?.stream === true;

  if (!wantStream) {
    const result = await runSyncCore({
      email,
      password,
      maxEventsPerCard,
      pageSize,
      fetchImpl,
      stopCatalog: options?.stopCatalog,
      waitUntil: options?.waitUntil,
    });
    return jsonResponse(result.body, result.status, result.extraHeaders);
  }

  const encoder = new TextEncoder();
  let cancelled = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendLine = (lineObj: unknown) => {
        if (cancelled) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(lineObj)}\n`));
        } catch {
          cancelled = true;
        }
      };

      try {
        sendLine({
          type: 'progress',
          stage: 'auth',
          message: 'Signing in to PRESTO…',
        });

        const result = await runSyncCore({
          email,
          password,
          maxEventsPerCard,
          pageSize,
          fetchImpl,
          stopCatalog: options?.stopCatalog,
          waitUntil: options?.waitUntil,
          onProgress: (ev) => {
            sendLine({ type: 'progress', ...ev });
          },
        });

        if (result.status >= 200 && result.status < 300) {
          sendLine({ type: 'result', data: result.body });
        } else {
          const errPayload =
            result.body && typeof result.body === 'object'
              ? (result.body as Record<string, unknown>)
              : { code: 'SYNC_FAILED', error: 'Sync failed.' };
          sendLine({
            type: 'error',
            status: result.status,
            ...errPayload,
          });
        }
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Unexpected sync error.';
        sendLine({
          type: 'error',
          status: 500,
          code: 'SYNC_ERROR',
          error:
            sanitizeFieldValue(message).slice(0, 180) ||
            'Unexpected sync error.',
        });
      } finally {
        if (!cancelled) {
          try {
            controller.close();
          } catch {
            // Ignore close errors if stream was already closed/cancelled
          }
        }
      }
    },
    cancel() {
      cancelled = true;
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      ...SECURITY_HEADERS,
    },
  });
}

async function runSyncCore(params: {
  email: string;
  password: string;
  maxEventsPerCard: number;
  pageSize: number;
  fetchImpl: typeof fetch;
  onProgress?: (ev: SyncProgressEvent) => void;
  stopCatalog?: StopCatalogStore;
  waitUntil?: (promise: Promise<unknown>) => void;
}): Promise<SyncCoreResult> {
  const {
    email,
    password,
    maxEventsPerCard,
    pageSize,
    fetchImpl,
    onProgress,
    stopCatalog,
    waitUntil,
  } = params;
  const syncStartedAt = Date.now();
  const discoveredBySp = new Map<number, Map<number, string>>();
  const discoveredDomain = new Map<number, string>();
  const authoritativeOverrideSpIds = new Set<number>();
  let authoritativeDomainOverride = false;

  const recordSharedStop = (
    spId: number | null,
    agency: string,
    stopId: number | null,
    rawLabel: string | null | undefined,
    source: 'domain' | 'exact-match' | 'event',
  ) => {
    if (stopId === null || !isValidCatalogStopId(stopId) || !rawLabel) return;
    const resolvedSpId =
      spId ?? AGENCY_NAME_TO_PROVIDER_ID[agency.trim().toLowerCase()] ?? null;
    if (resolvedSpId !== null) {
      if (!ALLOWED_CATALOG_PROVIDER_IDS.has(resolvedSpId)) return;
      const effectiveAgency =
        agency || SERVICE_PROVIDER_NAMES[resolvedSpId] || '';
      const clean = sanitizeCatalogStopLabel(
        rawLabel,
        effectiveAgency,
        isGenericLocationLabel,
      );
      if (!clean) return;
      let spMap = discoveredBySp.get(resolvedSpId);
      if (!spMap) {
        spMap = new Map<number, string>();
        discoveredBySp.set(resolvedSpId, spMap);
      }
      if (source === 'domain') {
        authoritativeOverrideSpIds.add(resolvedSpId);
        spMap.set(stopId, clean);
      } else if (!spMap.has(stopId)) {
        spMap.set(stopId, clean);
      }
      return;
    }

    if (source === 'domain') {
      const clean = sanitizeCatalogStopLabel(
        rawLabel,
        agency,
        isGenericLocationLabel,
      );
      if (!clean) return;
      authoritativeDomainOverride = true;
      discoveredDomain.set(stopId, clean);
    }
  };

  const captureBundleOwnStops = (b: NormalizedEventBundle) => {
    const ev = b.event;
    if (ev.category !== 'ride' && ev.category !== 'transfer') return;
    if (b.tapOnStopId !== null && ev.tapOnLocation) {
      recordSharedStop(
        b.serviceProviderId,
        ev.agency,
        b.tapOnStopId,
        ev.tapOnLocation,
        'event',
      );
    }
    if (b.tapOffStopId !== null && ev.tapOffLocation) {
      recordSharedStop(
        b.serviceProviderId,
        ev.agency,
        b.tapOffStopId,
        ev.tapOffLocation,
        'event',
      );
    }
    if (b.singleStopId !== null) {
      const singleLabel =
        ev.tapPhase === 'tap-off'
          ? ev.tapOffLocation
          : ev.tapOnLocation ||
            ev.tapOffLocation ||
            (!isGenericLocationLabel(ev.location, ev.agency)
              ? ev.location
              : null);
      if (singleLabel) {
        recordSharedStop(
          b.serviceProviderId,
          ev.agency,
          b.singleStopId,
          singleLabel,
          'event',
        );
      }
    }
  };

  const { verifier, challenge } = await createPkcePair();
  const cookies = new Map<string, string>();
  const state = crypto.randomUUID().replace(/-/g, '');

  // Step 1: Initialize B2C authorization session (no offline_access -> no refresh token)
  const authorizeParams = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: SCOPE,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });

  let authorizeRes: Response;
  try {
    authorizeRes = await fetchImpl(
      `${B2C_BASE}/${POLICY}/oauth2/v2.0/authorize?${authorizeParams.toString()}`,
      {
        method: 'GET',
        headers: { 'User-Agent': 'Mozilla/5.0' },
      },
    );
  } catch {
    return {
      status: 502,
      body: {
        code: 'UPSTREAM_UNREACHABLE',
        error: 'Could not connect to PRESTO authentication service.',
      },
    };
  }

  if (!authorizeRes.ok) {
    return {
      status: 502,
      body: {
        code: 'PRESTO_AUTH_UNAVAILABLE',
        error: `PRESTO sign-in returned HTTP ${authorizeRes.status}.`,
      },
    };
  }

  let cookieHeader = mergeCookies(cookies, authorizeRes);
  const authorizeHtml = await authorizeRes.text();
  const settings = extractB2CSettings(authorizeHtml);
  const tx = settings?.transId;
  const pagePolicy = settings?.hosts?.policy || POLICY;
  const csrf = settings?.csrf;

  if (!tx || !csrf) {
    return {
      status: 502,
      body: {
        code: 'B2C_PARSE_ERROR',
        error:
          'Unexpected response from PRESTO sign-in page (missing CSRF or transaction ID).',
      },
    };
  }

  // Step 2: Submit credentials to B2C SelfAsserted endpoint (never auto-retry)
  const selfAssertedUrl =
    `${B2C_BASE}/${encodeURIComponent(pagePolicy)}/SelfAsserted` +
    `?tx=${encodeURIComponent(tx)}&p=${encodeURIComponent(pagePolicy)}`;

  const selfAssertedRes = await fetchImpl(selfAssertedUrl, {
    method: 'POST',
    headers: {
      Accept: 'application/json, text/javascript, */*; q=0.01',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-CSRF-TOKEN': csrf,
      'X-Requested-With': 'XMLHttpRequest',
      'User-Agent': 'Mozilla/5.0',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    },
    body: new URLSearchParams({
      request_type: 'RESPONSE',
      signInName: email,
      password,
    }).toString(),
  });

  cookieHeader = mergeCookies(cookies, selfAssertedRes);

  let selfResult: { status?: string; message?: string } = {};
  try {
    selfResult = (await selfAssertedRes.json()) as {
      status?: string;
      message?: string;
    };
  } catch {
    return {
      status: 502,
      body: {
        code: 'PRESTO_AUTH_ERROR',
        error: 'PRESTO sign-in returned an unreadable response.',
      },
    };
  }

  if (!selfAssertedRes.ok || selfResult.status !== '200') {
    return {
      status: 401,
      body: {
        code: 'INVALID_CREDENTIALS',
        error:
          typeof selfResult.message === 'string' && selfResult.message.trim()
            ? selfResult.message.trim()
            : 'Invalid PRESTO email or password.',
      },
    };
  }

  // Step 3: Confirm login & capture authorization code (follow intermediate B2C redirects up to 4 hops)
  let currentUrl =
    `${B2C_BASE}/${encodeURIComponent(pagePolicy)}/api/CombinedSigninAndSignup/confirmed` +
    `?rememberMe=false&csrf_token=${encodeURIComponent(csrf)}` +
    `&tx=${encodeURIComponent(tx)}&p=${encodeURIComponent(pagePolicy)}`;

  let confirmedRes!: Response;
  let location = '';
  let authCode: string | null = null;
  let redirectError = '';

  for (let hop = 0; hop < 4; hop += 1) {
    confirmedRes = await fetchImpl(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
    });
    cookieHeader = mergeCookies(cookies, confirmedRes);
    location = confirmedRes.headers.get('location') || '';
    if (!location) break;

    let parsed: URL | null = null;
    try {
      parsed = new URL(location, currentUrl);
    } catch {
      parsed = null;
    }

    if (parsed) {
      const codeParam = parsed.searchParams.get('code');
      if (codeParam) {
        authCode = codeParam;
        break;
      }
      const errParam =
        parsed.searchParams.get('error_description') ||
        parsed.searchParams.get('error');
      if (errParam) {
        redirectError = sanitizeFieldValue(errParam)
          .replace(/\b[^\s@]+@[^\s@]+\.[^\s@]+\b/g, '[redacted]')
          .slice(0, 120);
        break;
      }
      if (
        (confirmedRes.status === 301 ||
          confirmedRes.status === 302 ||
          confirmedRes.status === 303 ||
          confirmedRes.status === 307 ||
          confirmedRes.status === 308) &&
        parsed.origin.toLowerCase() === 'https://prestocardprodb2c.b2clogin.com'
      ) {
        currentUrl = parsed.toString();
        continue;
      }
    }
    break;
  }

  if (!authCode) {
    if (redirectError) {
      return {
        status: 422,
        body: {
          code: 'PRESTO_AUTH_STEP_REQUIRED',
          error: `PRESTO sign-in did not complete (${redirectError}).`,
        },
      };
    }

    const confirmedBody = (await confirmedRes.text().catch(() => '')).slice(
      0,
      65536,
    );
    const nextSettings = extractB2CSettings(confirmedBody);
    const step =
      typeof nextSettings?.api === 'string' ? nextSettings.api.trim() : '';
    let pagePath = '';
    if (
      typeof nextSettings?.remoteResource === 'string' &&
      nextSettings.remoteResource.trim()
    ) {
      try {
        pagePath = new URL(nextSettings.remoteResource).pathname;
      } catch {
        pagePath = '';
      }
    }

    const titleRaw =
      confirmedBody
        .match(/<title[^>]*>([\s\S]{1,120}?)<\/title>/i)?.[1]
        ?.replace(/\s+/g, ' ')
        .trim() || '';
    const title = sanitizeFieldValue(titleRaw)
      .replace(/\b[^\s@]+@[^\s@]+\.[^\s@]+\b/g, '[redacted]')
      .slice(0, 80);

    const b2cCode = confirmedBody.match(/\bAADB2C\d+\b/)?.[0] || '';

    let locSummary = '';
    if (location) {
      try {
        const u = new URL(location, currentUrl);
        locSummary = `${u.protocol}//${u.host}${u.pathname}`;
      } catch {
        locSummary = '';
      }
    }

    const detailParts = [`HTTP ${confirmedRes.status}`];
    if (step) detailParts.push(`step=${step}`);
    if (pagePath) detailParts.push(`page=${pagePath}`);
    if (title) detailParts.push(`title=${title}`);
    if (b2cCode) detailParts.push(`code=${b2cCode}`);
    if (locSummary) detailParts.push(`redirect=${locSummary}`);
    const detail = detailParts.join(', ');

    const combinedSignal = [
      step,
      pagePath,
      title,
      b2cCode,
      confirmedBody.slice(0, 8000),
    ].join(' ');

    if (/captcha|arkose|recaptcha|hcaptcha|turnstile/i.test(combinedSignal)) {
      return {
        status: 422,
        body: {
          code: 'CAPTCHA_REQUIRED',
          error: `PRESTO sign-in presented a CAPTCHA or bot check (${detail}).`,
        },
      };
    }

    if (
      /phonefactor|multifactor|\bmfa\b|two[\s-]?factor|2fa|verification\s+code|verify\s+your|one[\s-]?time|\botp\b|authenticator|\btotp\b|sms|email[\s_-]*verif/i.test(
        combinedSignal,
      )
    ) {
      return {
        status: 422,
        body: {
          code: 'MFA_REQUIRED',
          error: `PRESTO requested a Multi-Factor Authentication / verification step (${detail}), which single-step sync cannot complete automatically yet.`,
        },
      };
    }

    return {
      status: 422,
      body: {
        code: 'PRESTO_AUTH_STEP_REQUIRED',
        error: `PRESTO sign-in paused on an extra step instead of completing (${detail}).`,
      },
    };
  }

  // Step 4: Exchange authorization code for short-lived access token
  const tokenRes = await fetchImpl(
    `${B2C_BASE}/${POLICY}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: CLIENT_ID,
        code: authCode,
        code_verifier: verifier,
        redirect_uri: REDIRECT_URI,
        scope: SCOPE,
      }).toString(),
    },
  );

  if (!tokenRes.ok) {
    return {
      status: 502,
      body: {
        code: 'TOKEN_EXCHANGE_FAILED',
        error: `PRESTO token exchange failed with HTTP ${tokenRes.status}.`,
      },
    };
  }

  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  const accessToken = tokenJson?.access_token;
  if (!accessToken) {
    return {
      status: 502,
      body: {
        code: 'TOKEN_MISSING',
        error: 'PRESTO did not return an access token.',
      },
    };
  }

  // Step 5: Decode card media IDs from JWT claims and fetch card metadata
  let mediaInputs: MediaInputRef[] = [];
  try {
    const claims = decodeJwtPayload(accessToken);
    mediaInputs = extractMediaInputs(claims);
  } catch {
    return {
      status: 502,
      body: {
        code: 'TOKEN_DECODE_ERROR',
        error: 'Failed to inspect PRESTO session claims.',
      },
    };
  }

  const syncedAt = new Date().toISOString();
  if (mediaInputs.length === 0) {
    const emptyPayload: SyncResponse = {
      cards: [],
      events: [],
      syncedAt,
      meta: { pagesFetched: 0, hasMore: false },
    };
    return { status: 200, body: emptyPayload };
  }

  const mediaRes = await fetchImpl(MEDIA_GET_URL, {
    method: 'POST',
    headers: apiHeaders(accessToken),
    body: JSON.stringify({
      language: 'EN_CA',
      mediaInputs,
    }),
  });

  if (!mediaRes.ok) {
    return {
      status: 502,
      body: {
        code: 'MEDIA_FETCH_FAILED',
        error: `Could not fetch PRESTO cards (HTTP ${mediaRes.status}).`,
      },
    };
  }

  const mediaJson = (await mediaRes.json()) as { mediaList?: unknown[] };
  const cardRecords = (
    Array.isArray(mediaJson?.mediaList) ? mediaJson.mediaList : []
  )
    .map(normalizeCard)
    .filter((rec): rec is NormalizedCardRecord => rec !== null);
  const cards = cardRecords.map((rec) => rec.card);

  if (cardRecords.length === 0) {
    const noCardsPayload: SyncResponse = {
      cards: [],
      events: [],
      syncedAt,
      meta: { pagesFetched: 0, hasMore: false },
    };
    return { status: 200, body: noCardsPayload };
  }

  onProgress?.({
    stage: 'cards',
    message: `Found ${cardRecords.length} ${cardRecords.length === 1 ? 'card' : 'cards'} — loading trip history…`,
    eventsLoaded: 0,
    pagesFetched: 0,
  });

  const cardEventCounts = new Map<string, number>();
  const cardPageCounts = new Map<string, number>();
  const getTotals = () => ({
    eventsLoaded: Array.from(cardEventCounts.values()).reduce((s, n) => s + n, 0),
    pagesFetched: Array.from(cardPageCounts.values()).reduce((s, n) => s + n, 0),
  });
  const emitProgress = (
    stage: SyncProgressEvent['stage'],
    messageForTotals: (totals: { eventsLoaded: number; pagesFetched: number }) => string,
  ) => {
    const totals = getTotals();
    onProgress?.({
      stage,
      message: messageForTotals(totals),
      eventsLoaded: totals.eventsLoaded,
      pagesFetched: totals.pagesFetched,
    });
  };

  let cwsTokenPromise: Promise<{
    token: string | null;
    diagnostic: string;
  }> | null = null;

  const acquireCwsWebToken = (): Promise<{
    token: string | null;
    diagnostic: string;
  }> => {
    if (cwsTokenPromise) return cwsTokenPromise;
    cwsTokenPromise = (async () => {
      try {
        const { verifier: cwsVerifier, challenge: cwsChallenge } =
          await createPkcePair();
        const cwsCookies = new Map<string, string>();
        const cwsState = crypto.randomUUID().replace(/-/g, '');
        const cwsNonce = crypto.randomUUID().replace(/-/g, '');
        const cwsAuthParams = new URLSearchParams({
          client_id: CWS_CLIENT_ID,
          redirect_uri: CWS_REDIRECT_URI,
          response_type: 'code',
          response_mode: 'query',
          prompt: 'login',
          scope: CWS_SCOPE,
          nonce: cwsNonce,
          state: cwsState,
          code_challenge: cwsChallenge,
          code_challenge_method: 'S256',
        });

        const cwsAuthorizeRes = await fetchImpl(
          `${B2C_BASE}/${CWS_POLICY}/oauth2/v2.0/authorize?${cwsAuthParams.toString()}`,
          {
            method: 'GET',
            headers: { 'User-Agent': 'Mozilla/5.0' },
          },
        );
        if (!cwsAuthorizeRes.ok) {
          return {
            token: null,
            diagnostic: `cws-auth: authorize HTTP ${cwsAuthorizeRes.status}`,
          };
        }

        let cwsCookieHeader = mergeCookies(cwsCookies, cwsAuthorizeRes);
        const cwsHtml = await cwsAuthorizeRes.text();
        const cwsSettings = extractB2CSettings(cwsHtml);
        const cwsTx = cwsSettings?.transId;
        const cwsPagePolicy = cwsSettings?.hosts?.policy || CWS_POLICY;
        const cwsCsrf = cwsSettings?.csrf;
        if (!cwsTx || !cwsCsrf) {
          return {
            token: null,
            diagnostic: 'cws-auth: missing SETTINGS tokens',
          };
        }

        const cwsSelfUrl =
          `${B2C_BASE}/${encodeURIComponent(cwsPagePolicy)}/SelfAsserted` +
          `?tx=${encodeURIComponent(cwsTx)}&p=${encodeURIComponent(cwsPagePolicy)}`;
        const cwsSelfRes = await fetchImpl(cwsSelfUrl, {
          method: 'POST',
          headers: {
            Accept: 'application/json, text/javascript, */*; q=0.01',
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-CSRF-TOKEN': cwsCsrf,
            'X-Requested-With': 'XMLHttpRequest',
            'User-Agent': 'Mozilla/5.0',
            ...(cwsCookieHeader ? { Cookie: cwsCookieHeader } : {}),
          },
          body: new URLSearchParams({
            request_type: 'RESPONSE',
            signInName: email,
            password,
          }).toString(),
        });
        cwsCookieHeader = mergeCookies(cwsCookies, cwsSelfRes);

        let cwsSelfJson: { status?: string } = {};
        try {
          cwsSelfJson = (await cwsSelfRes.json()) as { status?: string };
        } catch {
          return {
            token: null,
            diagnostic: `cws-auth: unreadable SelfAsserted HTTP ${cwsSelfRes.status}`,
          };
        }
        if (!cwsSelfRes.ok || cwsSelfJson.status !== '200') {
          return {
            token: null,
            diagnostic: `cws-auth: SelfAsserted status ${cwsSelfJson.status || cwsSelfRes.status}`,
          };
        }

        let cwsConfirmUrl =
          `${B2C_BASE}/${encodeURIComponent(cwsPagePolicy)}/api/CombinedSigninAndSignup/confirmed` +
          `?rememberMe=false&csrf_token=${encodeURIComponent(cwsCsrf)}` +
          `&tx=${encodeURIComponent(cwsTx)}&p=${encodeURIComponent(cwsPagePolicy)}`;

        let cwsConfirmedRes!: Response;
        let cwsLocation = '';
        let cwsAuthCode: string | null = null;
        let cwsRedirectErr = '';

        for (let hop = 0; hop < 4; hop += 1) {
          cwsConfirmedRes = await fetchImpl(cwsConfirmUrl, {
            method: 'GET',
            redirect: 'manual',
            headers: {
              'User-Agent': 'Mozilla/5.0',
              ...(cwsCookieHeader ? { Cookie: cwsCookieHeader } : {}),
            },
          });
          cwsCookieHeader = mergeCookies(cwsCookies, cwsConfirmedRes);
          cwsLocation = cwsConfirmedRes.headers.get('location') || '';
          if (!cwsLocation) break;

          let parsed: URL | null = null;
          try {
            parsed = new URL(cwsLocation, cwsConfirmUrl);
          } catch {
            parsed = null;
          }
          if (parsed) {
            const hashParams = new URLSearchParams(
              parsed.hash.replace(/^#/, ''),
            );
            const codeParam =
              parsed.searchParams.get('code') || hashParams.get('code');
            if (codeParam) {
              cwsAuthCode = codeParam;
              break;
            }
            const errParam =
              parsed.searchParams.get('error_description') ||
              parsed.searchParams.get('error') ||
              hashParams.get('error_description') ||
              hashParams.get('error');
            if (errParam) {
              cwsRedirectErr = sanitizeFieldValue(errParam)
                .replace(/\b[^\s@]+@[^\s@]+\.[^\s@]+\b/g, '[redacted]')
                .slice(0, 80);
              break;
            }
            if (
              (cwsConfirmedRes.status === 301 ||
                cwsConfirmedRes.status === 302 ||
                cwsConfirmedRes.status === 303 ||
                cwsConfirmedRes.status === 307 ||
                cwsConfirmedRes.status === 308) &&
              parsed.origin.toLowerCase() ===
                'https://prestocardprodb2c.b2clogin.com'
            ) {
              cwsConfirmUrl = parsed.toString();
              continue;
            }
          }
          break;
        }

        if (!cwsAuthCode) {
          if (cwsRedirectErr) {
            return {
              token: null,
              diagnostic: `cws-auth: ${cwsRedirectErr}`,
            };
          }
          const cwsBody = (await cwsConfirmedRes.text().catch(() => '')).slice(
            0,
            8000,
          );
          if (/captcha|arkose|recaptcha|hcaptcha|turnstile/i.test(cwsBody)) {
            return { token: null, diagnostic: 'cws-auth: captcha-required' };
          }
          if (
            /phonefactor|multifactor|\bmfa\b|two[\s-]?factor|2fa|verification\s+code|verify\s+your|one[\s-]?time|\botp\b|authenticator|\btotp\b|sms|email[\s_-]*verif/i.test(
              cwsBody,
            )
          ) {
            return { token: null, diagnostic: 'cws-auth: mfa-required' };
          }
          return {
            token: null,
            diagnostic: `cws-auth: no-code HTTP ${cwsConfirmedRes.status}`,
          };
        }

        const cwsTokenRes = await fetchImpl(
          `${B2C_BASE}/${CWS_POLICY}/oauth2/v2.0/token`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              Accept: 'application/json',
            },
            body: new URLSearchParams({
              grant_type: 'authorization_code',
              client_id: CWS_CLIENT_ID,
              code: cwsAuthCode,
              code_verifier: cwsVerifier,
              redirect_uri: CWS_REDIRECT_URI,
              scope: CWS_SCOPE,
            }).toString(),
          },
        );
        if (!cwsTokenRes.ok) {
          return {
            token: null,
            diagnostic: `cws-auth: token HTTP ${cwsTokenRes.status}`,
          };
        }
        const cwsTokenJson = (await cwsTokenRes.json()) as {
          access_token?: string;
          id_token?: string;
        };
        const cwsToken = cwsTokenJson.access_token || cwsTokenJson.id_token;
        if (!cwsToken) {
          return { token: null, diagnostic: 'cws-auth: token missing' };
        }
        return { token: cwsToken, diagnostic: 'cws-auth: 200' };
      } catch {
        return { token: null, diagnostic: 'cws-auth: error' };
      }
    })();
    return cwsTokenPromise;
  };

  // Step 6: Fetch full history per card with pagination, v4 backfill, usage enrichment, and stop lookup
  const startTime = '1900-01-22T15:38:33.79Z';
  const endTime = '2040-01-01T00:00:00Z';

  const extractEventsEnvelope = (
    evJson: unknown,
  ): { rawEvents: unknown[]; continuationToken: string | null } => {
    if (Array.isArray(evJson)) {
      return { rawEvents: evJson, continuationToken: null };
    }
    if (evJson && typeof evJson === 'object') {
      const rec = evJson as Record<string, unknown>;
      const nestedData =
        rec.data && typeof rec.data === 'object' && !Array.isArray(rec.data)
          ? (rec.data as Record<string, unknown>)
          : null;

      const token =
        firstString(rec, [
          'continuationToken',
          'nextPageToken',
          'pagingToken',
          'nextToken',
        ]) ||
        (nestedData
          ? firstString(nestedData, [
              'continuationToken',
              'nextPageToken',
              'pagingToken',
              'nextToken',
            ])
          : '') ||
        null;

      const arrayKeys = [
        'events',
        'eventList',
        'transactions',
        'transactionList',
        'mediaTransactions',
        'transactionHistory',
        'usages',
        'usageList',
        'usageDetails',
        'activities',
        'history',
        'trips',
        'records',
        'results',
        'items',
      ];
      for (const container of nestedData ? [rec, nestedData] : [rec]) {
        for (const key of arrayKeys) {
          if (Array.isArray(container[key])) {
            return {
              rawEvents: container[key] as unknown[],
              continuationToken: token,
            };
          }
        }
      }
      if (Array.isArray(rec.data)) {
        return {
          rawEvents: rec.data as unknown[],
          continuationToken: token,
        };
      }
      return { rawEvents: [], continuationToken: token };
    }
    return { rawEvents: [], continuationToken: null };
  };

  type EndpointSuccess = {
    ok: true;
    statusCode: number;
    bundles: NormalizedEventBundle[];
    rawCount: number;
    sampleKeys: string[];
    continuationToken: string | null;
    oldestTimeMs: number | null;
  };
  type EndpointResult =
    | EndpointSuccess
    | { ok: false; statusCode?: number; summary: string };

  const postEventsEndpoint = async (
    strategyName: string,
    url: string,
    mediaTypeHeader: string,
    payload: Record<string, unknown>,
    card: PrestoCard,
    channelType = 'SELF_MOBILE_APP',
    customHeaders?: Record<string, string>,
  ): Promise<EndpointResult> => {
    let evRes: Response;
    try {
      evRes = await fetchImpl(url, {
        method: 'POST',
        headers:
          customHeaders ??
          apiHeaders(accessToken, mediaTypeHeader, false, channelType),
        body: JSON.stringify(payload),
      });
    } catch {
      return { ok: false, summary: `${strategyName}: Network error` };
    }

    const rawText = await evRes.text();
    if (!evRes.ok) {
      const reason = extractSanitizedUpstreamReason(rawText);
      return {
        ok: false,
        statusCode: evRes.status,
        summary: `${strategyName}: HTTP ${evRes.status}${reason ? ` ${reason}` : ''}`,
      };
    }

    if (!rawText.trim()) {
      return {
        ok: true,
        statusCode: evRes.status,
        bundles: [],
        rawCount: 0,
        sampleKeys: [],
        continuationToken: null,
        oldestTimeMs: null,
      };
    }

    let evJson: unknown;
    try {
      evJson = JSON.parse(rawText) as unknown;
    } catch {
      return {
        ok: false,
        statusCode: evRes.status,
        summary: `${strategyName}: HTTP ${evRes.status} Invalid JSON`,
      };
    }

    const { rawEvents, continuationToken } = extractEventsEnvelope(evJson);
    const firstRaw = rawEvents[0];
    const sampleKeys =
      firstRaw && typeof firstRaw === 'object' && !Array.isArray(firstRaw)
        ? Object.keys(firstRaw as Record<string, unknown>)
            .filter((k) => !isSensitiveKey(k))
            .slice(0, 12)
        : [];
    const bundles = rawEvents
      .map((raw, idx) => normalizeEventWithHints(raw, card, idx))
      .filter((b): b is NormalizedEventBundle => b !== null);

    let oldestTimeMs: number | null = null;
    for (const b of bundles) {
      const ts = Date.parse(b.event.time);
      if (Number.isFinite(ts) && (oldestTimeMs === null || ts < oldestTimeMs)) {
        oldestTimeMs = ts;
      }
    }

    return {
      ok: true,
      statusCode: evRes.status,
      bundles,
      rawCount: rawEvents.length,
      sampleKeys,
      continuationToken,
      oldestTimeMs,
    };
  };

  const cardEventKey = (ev: PrestoEvent): string =>
    [
      ev.time,
      ev.discriminator,
      ev.type,
      ev.amountCents ?? '',
      ev.balanceCents ?? '',
      ev.agency,
      ev.location,
    ].join('|');

  const mergeBundleFields = (
    base: NormalizedEventBundle,
    incoming: NormalizedEventBundle,
  ): NormalizedEventBundle => {
    const ev = base.event;
    const match = incoming.event;

    const mergedAgency =
      ev.agency === 'PRESTO' && match.agency !== 'PRESTO'
        ? match.agency
        : ev.agency;
    const mergedTapOn = ev.tapOnLocation || match.tapOnLocation || null;
    const mergedTapOff = ev.tapOffLocation || match.tapOffLocation || null;
    const mergedTapPhase: TapPhase | null =
      mergedTapOn && mergedTapOff
        ? 'trip'
        : match.tapPhase || ev.tapPhase || null;
    const mergedRoute = ev.route || match.route || null;

    const matchHasLocation =
      Boolean(match.tapOnLocation) ||
      Boolean(match.tapOffLocation) ||
      !isGenericLocationLabel(match.location, mergedAgency);
    const evMissingLocation = isGenericLocationLabel(ev.location, mergedAgency);
    const mergedLocation =
      mergedTapOn && mergedTapOff
        ? `${mergedTapOn} → ${mergedTapOff}`
        : evMissingLocation && matchHasLocation
          ? match.location
          : evMissingLocation && mergedAgency !== ev.agency
            ? mergedAgency
            : ev.location;

    let mergedRawDetails: Record<string, string> | undefined;
    if (match.rawDetails || ev.rawDetails) {
      const merged: Record<string, string> = { ...(ev.rawDetails ?? {}) };
      if (match.rawDetails) {
        for (const [k, v] of Object.entries(match.rawDetails)) {
          const prevVal = merged[k];
          const isIdKey =
            /(?:^|\.)(?:locationid|stopid|vehicleid|vehiclenumber)$/i.test(k);
          if (
            isIdKey &&
            prevVal &&
            prevVal.trim() !== '' &&
            prevVal.trim() !== '0' &&
            (v.trim() === '' || v.trim() === '0')
          ) {
            continue;
          }
          merged[k] = v;
        }
      }
      mergedRawDetails = merged;
    }

    return {
      event: {
        ...ev,
        agency: mergedAgency,
        location: mergedLocation,
        tapOnLocation: mergedTapOn,
        tapOffLocation: mergedTapOff,
        tapPhase: mergedTapPhase,
        route: mergedRoute,
        ...(mergedRawDetails ? { rawDetails: mergedRawDetails } : {}),
      },
      serviceProviderId: base.serviceProviderId ?? incoming.serviceProviderId,
      usageId: base.usageId || incoming.usageId,
      tapOnStopId: base.tapOnStopId ?? incoming.tapOnStopId,
      tapOffStopId: base.tapOffStopId ?? incoming.tapOffStopId,
      singleStopId: base.singleStopId ?? incoming.singleStopId,
    };
  };

  const parseDomainStopMap = (data: unknown): Map<number, string> => {
    const map = new Map<number, string>();
    if (!data || typeof data !== 'object') return map;
    const rec = data as Record<string, unknown>;
    const nestedData =
      rec.data && typeof rec.data === 'object' && !Array.isArray(rec.data)
        ? (rec.data as Record<string, unknown>)
        : null;
    const rawList = Array.isArray(rec.domainValues)
      ? rec.domainValues
      : Array.isArray(nestedData?.domainValues)
        ? nestedData.domainValues
        : Array.isArray(rec.values)
          ? rec.values
          : [];

    const entries: Array<{
      domainValueId: number | null;
      value: number | null;
      label: string;
    }> = [];

    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      const label = firstString(row, [
        'enLabel',
        'label',
        'name',
        'description',
      ]);
      if (!label) continue;
      const domainValueId =
        typeof row.domainValueId === 'number' && Number.isFinite(row.domainValueId)
          ? row.domainValueId
          : null;
      const numVal = Number(row.value);
      const value = Number.isInteger(numVal) && numVal > 0 ? numVal : null;
      entries.push({ domainValueId, value, label });
    }

    // Pass 1: domainValueId, Pass 2: value overrides on collision
    for (const entry of entries) {
      if (entry.domainValueId !== null) {
        map.set(entry.domainValueId, entry.label);
      }
    }
    for (const entry of entries) {
      if (entry.value !== null) {
        map.set(entry.value, entry.label);
      }
    }
    return map;
  };

  const loadPublicStopMap = async (
    queryKey: 'STOPS_1' | 'STOPS_14' | 'SALES_STOPS_1' | 'SALES_STOPS_14',
  ): Promise<Map<number, string>> => {
    const cached = stopLookupCache.get(queryKey);
    if (cached && cached.size > 0) return cached;
    try {
      const res = await fetchImpl(DOMAIN_QUERY_PUBLIC_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Ocp-Apim-Subscription-Key': APIM_KEY,
        },
        body: JSON.stringify({ queryKey }),
      });
      if (!res.ok) return new Map();
      const data = (await res.json()) as unknown;
      const map = parseDomainStopMap(data);
      if (map.size > 0) {
        stopLookupCache.set(queryKey, map);
        const targetSpId = queryKey.endsWith('_14') ? 14 : 1;
        for (const [k, v] of map.entries()) {
          recordSharedStop(targetSpId, '', k, v, 'domain');
        }
      }
      return map;
    } catch {
      return new Map();
    }
  };

  const loadAuthStopQueryMap = async (
    spId: number,
    mediaTypeHeader: string,
  ): Promise<{ map: Map<number, string>; diagnostics: string[] }> => {
    const queryKey = `STOPS_${spId}`;
    const cacheKey = `AUTH_${queryKey}`;
    const cached = stopLookupCache.get(cacheKey);
    if (cached && cached.size > 0) {
      return {
        map: cached,
        diagnostics: [`auth-q:${queryKey}: cached (${cached.size} stops)`],
      };
    }

    const diags: string[] = [];
    for (const [label, url] of [
      [`auth-q-v3:${queryKey}`, DOMAIN_QUERY_AUTH_V3_URL],
      [`auth-q-v4:${queryKey}`, DOMAIN_QUERY_AUTH_V4_URL],
    ] as const) {
      try {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: apiHeaders(accessToken, mediaTypeHeader),
          body: JSON.stringify({ queryKey }),
        });
        if (!res.ok) {
          const txt = await res.text().catch(() => '');
          const reason = extractSanitizedUpstreamReason(txt);
          diags.push(
            `${label}: HTTP ${res.status}${reason ? ` ${reason}` : ''}`,
          );
          continue;
        }
        const data = (await res.json()) as unknown;
        const map = parseDomainStopMap(data);
        diags.push(`${label}: ${res.status} (${map.size} stops)`);
        if (map.size > 0) {
          stopLookupCache.set(cacheKey, map);
          for (const [k, v] of map.entries()) {
            recordSharedStop(spId, '', k, v, 'domain');
          }
          return { map, diagnostics: diags };
        }
      } catch {
        diags.push(`${label}: error`);
      }
    }
    return { map: new Map(), diagnostics: diags };
  };

  const fetchAuthDomainValuesById = async (
    label: string,
    url: string,
    domainId: number,
    domainValueIds: number[],
    mediaTypeHeader: string,
    channelType = 'SELF_MOBILE_APP',
  ): Promise<{ map: Map<number, string>; diagnostic: string }> => {
    if (domainValueIds.length === 0) {
      return { map: new Map(), diagnostic: `${label}: skipped` };
    }
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: apiHeaders(accessToken, mediaTypeHeader, false, channelType),
        body: JSON.stringify({
          channelType,
          domainId,
          domainValueIds: domainValueIds.slice(0, 50),
          continuationToken: null,
        }),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        const reason = extractSanitizedUpstreamReason(txt);
        return {
          map: new Map(),
          diagnostic: `${label}: HTTP ${res.status}${reason ? ` ${reason}` : ''}`,
        };
      }
      const data = (await res.json()) as unknown;
      const map = parseDomainStopMap(data);
      return {
        map,
        diagnostic: `${label}: ${res.status} (${map.size} stops)`,
      };
    } catch {
      return { map: new Map(), diagnostic: `${label}: error` };
    }
  };

  const fetchEventsForCard = async (
    record: NormalizedCardRecord,
  ): Promise<{
    events: PrestoEvent[];
    pagesFetched: number;
    hasMore: boolean;
    locationDiagnostics: string[];
  }> => {
    const {
      card,
      rawDpan,
      rawFpan,
      rawMediaInstanceId,
      rawMediaType,
      versionNbr,
    } = record;
    const attempts: string[] = [];
    let winning: {
      url: string;
      includeActionItemType: boolean;
      mediaInput: Record<string, string>;
      mediaTypeHeader: string;
      firstPage: EndpointSuccess;
    } | null = null;

    // Strategy 1 (v3-exact): Match proven B44ken/presto v3 payload on Page 1
    const fallbackFpan =
      rawFpan || card.visibleCardNumber.replace(/\s+/g, '') || card.dpan;
    const v3ExactInput: Record<string, string> = {
      dpan: rawDpan || card.dpan,
      fpan: fallbackFpan,
      versionNbr: '0',
      mediaType: 'CRDNC',
    };
    const s1 = await postEventsEndpoint(
      'v3-exact',
      MEDIA_EVENTS_V3_URL,
      'CRDNC',
      {
        mediaInput: v3ExactInput,
        recordsReturned: String(pageSize),
        endTime,
        startTime,
        actionItemType: [],
      },
      card,
    );
    if (s1.ok) {
      winning = {
        url: MEDIA_EVENTS_V3_URL,
        includeActionItemType: true,
        mediaInput: v3ExactInput,
        mediaTypeHeader: 'CRDNC',
        firstPage: s1,
      };
    } else {
      attempts.push(s1.summary);
    }

    const instanceInput: Record<string, string> = {
      ...(rawMediaInstanceId ? { mediaInstanceId: rawMediaInstanceId } : {}),
      dpan: rawDpan || card.dpan,
      ...(rawFpan ? { fpan: rawFpan } : {}),
      versionNbr,
      mediaType: rawMediaType || 'CRDNC',
    };

    // Strategy 2 (v3-instance): Run only when card metadata differs from v3-exact
    if (
      !winning &&
      (rawMediaInstanceId !== '' ||
        rawMediaType !== 'CRDNC' ||
        versionNbr !== '0')
    ) {
      const s2 = await postEventsEndpoint(
        'v3-instance',
        MEDIA_EVENTS_V3_URL,
        rawMediaType || 'CRDNC',
        {
          mediaInput: instanceInput,
          recordsReturned: String(pageSize),
          startTime,
          endTime,
          actionItemType: [],
        },
        card,
      );
      if (s2.ok) {
        winning = {
          url: MEDIA_EVENTS_V3_URL,
          includeActionItemType: true,
          mediaInput: instanceInput,
          mediaTypeHeader: rawMediaType || 'CRDNC',
          firstPage: s2,
        };
      } else {
        attempts.push(s2.summary);
      }
    }

    // Strategy 3 (v4-events)
    if (!winning) {
      const s3 = await postEventsEndpoint(
        'v4-events',
        MEDIA_EVENTS_V4_URL,
        rawMediaType || 'CRDNC',
        {
          mediaInput: instanceInput,
          recordsReturned: String(pageSize),
          startTime,
          endTime,
          actionItemType: [],
        },
        card,
      );
      if (s3.ok) {
        winning = {
          url: MEDIA_EVENTS_V4_URL,
          includeActionItemType: true,
          mediaInput: instanceInput,
          mediaTypeHeader: rawMediaType || 'CRDNC',
          firstPage: s3,
        };
      } else {
        attempts.push(s3.summary);
      }
    }

    // Strategy 4 (v4-transactions)
    if (!winning) {
      const s4 = await postEventsEndpoint(
        'v4-transactions',
        MEDIA_TRANSACTIONS_V4_URL,
        rawMediaType || 'CRDNC',
        {
          mediaInput: instanceInput,
          recordsReturned: String(pageSize),
          startTime,
          endTime,
        },
        card,
      );
      if (s4.ok) {
        winning = {
          url: MEDIA_TRANSACTIONS_V4_URL,
          includeActionItemType: false,
          mediaInput: instanceInput,
          mediaTypeHeader: rawMediaType || 'CRDNC',
          firstPage: s4,
        };
      } else {
        attempts.push(s4.summary);
      }
    }

    if (!winning) {
      const schemaHint =
        `card schema: type=${rawMediaType} status=${card.status} ` +
        `hasDpan=${Boolean(rawDpan)} hasFpan=${Boolean(rawFpan)} ` +
        `hasInstanceId=${Boolean(rawMediaInstanceId)} ` +
        `keys=[${record.infoKeys.slice(0, 12).join(',')}]`;
      throw new Error(`${attempts.join('; ')} | ${schemaHint}`);
    }

    // Paginate full history (supports continuationToken and backwards endTime cursor)
    const collectedMap = new Map<string, NormalizedEventBundle>();
    let pagesFetched = 1;
    let hasMore = false;
    let totalRawFetched = winning.firstPage.rawCount;
    let minTimeMs: number | null = winning.firstPage.oldestTimeMs;
    const cardKey = card.dpan;

    const syncCardCounters = () => {
      cardEventCounts.set(cardKey, collectedMap.size);
      cardPageCounts.set(cardKey, pagesFetched);
    };

    const ingestBundles = (bundles: NormalizedEventBundle[]): number => {
      let added = 0;
      for (const b of bundles) {
        const key = cardEventKey(b.event);
        if (collectedMap.has(key)) {
          collectedMap.set(key, mergeBundleFields(collectedMap.get(key)!, b));
        } else {
          if (collectedMap.size >= maxEventsPerCard) break;
          collectedMap.set(key, b);
          added += 1;
        }
        const ts = Date.parse(b.event.time);
        if (Number.isFinite(ts) && (minTimeMs === null || ts < minTimeMs)) {
          minTimeMs = ts;
        }
      }
      return added;
    };

    const paginateEndpoint = async (
      endpointUrl: string,
      mediaTypeHeader: string,
      mediaInput: Record<string, string>,
      includeActionItemType: boolean,
      initialPage: EndpointSuccess,
      ingestInitial: boolean,
    ) => {
      if (ingestInitial) {
        ingestBundles(initialPage.bundles);
        syncCardCounters();
        emitProgress(
          'pages',
          ({ eventsLoaded, pagesFetched: tp }) =>
            `Loaded ${eventsLoaded} events (page ${tp})…`,
        );
      }

      let nextToken = initialPage.continuationToken;
      let lastRawCount = initialPage.rawCount;
      const seenTokens = new Set<string>();
      let reachedNaturalEnd = false;
      let cursorStepMs = 1;

      while (
        pagesFetched < MAX_PAGES_PER_CARD &&
        collectedMap.size < maxEventsPerCard &&
        Date.now() - syncStartedAt < SYNC_TIME_BUDGET_MS
      ) {
        if (nextToken && !seenTokens.has(nextToken)) {
          seenTokens.add(nextToken);
          pagesFetched += 1;
          const pageRes = await postEventsEndpoint(
            'paginate-token',
            endpointUrl,
            mediaTypeHeader,
            {
              mediaInput,
              recordsReturned: String(pageSize),
              startTime,
              endTime,
              continuationToken: nextToken,
              ...(includeActionItemType ? { actionItemType: [] } : {}),
            },
            card,
          );
          if (!pageRes.ok || pageRes.rawCount === 0) {
            syncCardCounters();
            reachedNaturalEnd = true;
            break;
          }
          totalRawFetched += pageRes.rawCount;
          const added = ingestBundles(pageRes.bundles);
          lastRawCount = pageRes.rawCount;
          nextToken = pageRes.continuationToken;
          syncCardCounters();
          emitProgress(
            'pages',
            ({ eventsLoaded, pagesFetched: tp }) =>
              `Loaded ${eventsLoaded} events (page ${tp})…`,
          );
          if (added === 0) {
            reachedNaturalEnd = true;
            break;
          }
        } else if (
          lastRawCount >= Math.min(20, pageSize) &&
          minTimeMs !== null
        ) {
          const prevMinMs = minTimeMs;
          pagesFetched += 1;
          const cursorEnd = new Date(prevMinMs - cursorStepMs).toISOString();
          const pageRes = await postEventsEndpoint(
            'paginate-cursor',
            endpointUrl,
            mediaTypeHeader,
            {
              mediaInput,
              recordsReturned: String(pageSize),
              startTime,
              endTime: cursorEnd,
              ...(includeActionItemType ? { actionItemType: [] } : {}),
            },
            card,
          );
          if (!pageRes.ok) {
            syncCardCounters();
            reachedNaturalEnd = true;
            break;
          }
          totalRawFetched += pageRes.rawCount;
          let added = ingestBundles(pageRes.bundles);
          lastRawCount = pageRes.rawCount;
          nextToken = pageRes.continuationToken;
          syncCardCounters();

          if (
            added === 0 &&
            pageRes.rawCount > 0 &&
            cursorStepMs === 1 &&
            pagesFetched < MAX_PAGES_PER_CARD &&
            collectedMap.size < maxEventsPerCard &&
            Date.now() - syncStartedAt < SYNC_TIME_BUDGET_MS
          ) {
            // Upstream may truncate endTime to whole seconds and repeat the boundary event
            pagesFetched += 1;
            const retryEnd = new Date(prevMinMs - 1000).toISOString();
            const retryRes = await postEventsEndpoint(
              'paginate-cursor-sec',
              endpointUrl,
              mediaTypeHeader,
              {
                mediaInput,
                recordsReturned: String(pageSize),
                startTime,
                endTime: retryEnd,
                ...(includeActionItemType ? { actionItemType: [] } : {}),
              },
              card,
            );
            if (!retryRes.ok || retryRes.rawCount === 0) {
              syncCardCounters();
              reachedNaturalEnd = true;
              break;
            }
            totalRawFetched += retryRes.rawCount;
            added = ingestBundles(retryRes.bundles);
            lastRawCount = retryRes.rawCount;
            nextToken = retryRes.continuationToken;
            syncCardCounters();
            if (added > 0) {
              cursorStepMs = 1000;
              emitProgress(
                'pages',
                ({ eventsLoaded, pagesFetched: tp }) =>
                  `Loaded ${eventsLoaded} events (page ${tp})…`,
              );
            } else {
              reachedNaturalEnd = true;
              break;
            }
          } else if (added === 0 || pageRes.rawCount === 0) {
            if (added > 0) {
              emitProgress(
                'pages',
                ({ eventsLoaded, pagesFetched: tp }) =>
                  `Loaded ${eventsLoaded} events (page ${tp})…`,
              );
            }
            reachedNaturalEnd = true;
            break;
          } else {
            emitProgress(
              'pages',
              ({ eventsLoaded, pagesFetched: tp }) =>
                `Loaded ${eventsLoaded} events (page ${tp})…`,
            );
          }
        } else {
          reachedNaturalEnd = true;
          break;
        }
      }

      if (
        !reachedNaturalEnd &&
        (lastRawCount >= Math.min(20, pageSize) || Boolean(nextToken))
      ) {
        hasMore = true;
      }
    };

    await paginateEndpoint(
      winning.url,
      winning.mediaTypeHeader,
      winning.mediaInput,
      winning.includeActionItemType,
      winning.firstPage,
      true,
    );

    // Non-fatal v4/media/getEvents historical backfill beyond v3's 3-month window
    const shouldProbeV4Backfill =
      winning.url === MEDIA_EVENTS_V3_URL &&
      !hasMore &&
      collectedMap.size < maxEventsPerCard &&
      pagesFetched < MAX_PAGES_PER_CARD &&
      Date.now() - syncStartedAt < SYNC_TIME_BUDGET_MS - 3000 &&
      (pagesFetched > 1 ||
        totalRawFetched >= 20 ||
        (minTimeMs !== null && syncStartedAt - minTimeMs >= 60 * 86_400_000));

    if (shouldProbeV4Backfill) {
      emitProgress(
        'backfill',
        ({ eventsLoaded }) =>
          `Checking older history (${eventsLoaded} events so far)…`,
      );
      const backfillEndTime =
        minTimeMs !== null ? new Date(minTimeMs - 1000).toISOString() : endTime;
      for (const v4Url of [MEDIA_EVENTS_V4_URL, API_PROD_EVENTS_V4_URL]) {
        if (
          pagesFetched >= MAX_PAGES_PER_CARD ||
          collectedMap.size >= maxEventsPerCard ||
          Date.now() - syncStartedAt >= SYNC_TIME_BUDGET_MS - 1500
        ) {
          break;
        }
        pagesFetched += 1;
        const v4Res = await postEventsEndpoint(
          'v4-backfill',
          v4Url,
          rawMediaType || 'CRDNC',
          {
            mediaInput: instanceInput,
            recordsReturned: String(pageSize),
            startTime,
            endTime: backfillEndTime,
            actionItemType: [],
          },
          card,
        );
        if (v4Res.ok) {
          totalRawFetched += v4Res.rawCount;
          const added = ingestBundles(v4Res.bundles);
          syncCardCounters();
          if (added > 0) {
            emitProgress(
              'pages',
              ({ eventsLoaded, pagesFetched: tp }) =>
                `Loaded ${eventsLoaded} events (page ${tp})…`,
            );
            await paginateEndpoint(
              v4Url,
              rawMediaType || 'CRDNC',
              instanceInput,
              true,
              v4Res,
              false,
            );
          }
          break;
        }
        syncCardCounters();
      }
    }

    let cardBundles = Array.from(collectedMap.values());
    const diagnostics: string[] = [];

    const applyStopMapsToCardBundles = (maps: {
      goStops?: Map<number, string>;
      upStops?: Map<number, string>;
      spStops?: Map<number, Map<number, string>>;
      domainStops?: Map<number, string>;
    }) => {
      const { goStops, upStops, spStops, domainStops } = maps;
      cardBundles = cardBundles.map((b) => {
        const ev = b.event;
        const spId =
          b.serviceProviderId ??
          AGENCY_NAME_TO_PROVIDER_ID[ev.agency.trim().toLowerCase()] ??
          null;
        const spMap = spId !== null ? spStops?.get(spId) : undefined;
        const spGoMap = spStops?.get(1);
        const spUpMap = spStops?.get(14);

        const resolveId = (stopId: number | null): string | null => {
          if (stopId === null) return null;
          if (ev.agency === 'UP Express') {
            return (
              upStops?.get(stopId) ??
              spUpMap?.get(stopId) ??
              spMap?.get(stopId) ??
              domainStops?.get(stopId) ??
              goStops?.get(stopId) ??
              spGoMap?.get(stopId) ??
              null
            );
          }
          if (ev.agency === 'GO Transit') {
            return (
              goStops?.get(stopId) ??
              spGoMap?.get(stopId) ??
              spMap?.get(stopId) ??
              domainStops?.get(stopId) ??
              upStops?.get(stopId) ??
              spUpMap?.get(stopId) ??
              null
            );
          }
          if (spId !== null) {
            return spMap?.get(stopId) ?? domainStops?.get(stopId) ?? null;
          }
          return (
            domainStops?.get(stopId) ??
            goStops?.get(stopId) ??
            spGoMap?.get(stopId) ??
            upStops?.get(stopId) ??
            spUpMap?.get(stopId) ??
            null
          );
        };

        let tapOn = ev.tapOnLocation || resolveId(b.tapOnStopId);
        let tapOff = ev.tapOffLocation || resolveId(b.tapOffStopId);
        if (!tapOn && !tapOff && b.singleStopId !== null) {
          const singleResolved = resolveId(b.singleStopId);
          if (singleResolved) {
            if (ev.tapPhase === 'tap-off') {
              tapOff = singleResolved;
            } else {
              tapOn = singleResolved;
            }
          }
        }

        const tapPhase: TapPhase | null =
          tapOn && tapOff
            ? 'trip'
            : ev.tapPhase || (tapOff ? 'tap-off' : tapOn ? 'tap-on' : null);
        const locationText =
          tapOn && tapOff
            ? `${tapOn} → ${tapOff}`
            : !isGenericLocationLabel(ev.location, ev.agency)
              ? ev.location
              : tapOn || tapOff || ev.location;

        return {
          ...b,
          event: {
            ...ev,
            location: locationText,
            tapOnLocation: tapOn,
            tapOffLocation: tapOff,
            tapPhase,
          },
        };
      });
    };

    // Capture Source 4 (same-event raw stopId + label) from initial getEvents payloads
    for (const b of cardBundles) {
      captureBundleOwnStops(b);
    }

    // Step 0: Resolve missing numeric stop IDs from the shared global stop catalog before enrichment
    const collectCatalogSpIds = (): Set<number> => {
      const spIds = new Set<number>();
      for (const b of cardBundles) {
        const ev = b.event;
        const missingStopId =
          (!ev.tapOnLocation && b.tapOnStopId !== null) ||
          (!ev.tapOffLocation && b.tapOffStopId !== null) ||
          (!ev.tapOnLocation && !ev.tapOffLocation && b.singleStopId !== null);
        if (!missingStopId) continue;

        const spId =
          b.serviceProviderId ??
          AGENCY_NAME_TO_PROVIDER_ID[ev.agency.trim().toLowerCase()] ??
          null;
        if (spId !== null && ALLOWED_CATALOG_PROVIDER_IDS.has(spId)) {
          spIds.add(spId);
        }
        if (ev.agency === 'GO Transit' || ev.agency === 'PRESTO') {
          spIds.add(1);
        }
        if (ev.agency === 'UP Express' || ev.agency === 'PRESTO') {
          spIds.add(14);
        }
      }
      return spIds;
    };

    const initialCatalogSpIds = collectCatalogSpIds();
    if (initialCatalogSpIds.size > 0) {
      const sharedCatalog = await loadSharedStopCatalogMaps(
        stopCatalog,
        Array.from(initialCatalogSpIds),
        { includeDomain: true },
      );

      // Overlay any already-warm in-memory domain maps from stopLookupCache without network calls
      const combinedSpStops = new Map<number, Map<number, string>>();
      for (const [spId, map] of sharedCatalog.bySp.entries()) {
        combinedSpStops.set(spId, new Map(map));
      }
      const mergeWarmCacheKey = (spId: number, cacheKey: string) => {
        const warm = stopLookupCache.get(cacheKey);
        if (!warm || warm.size === 0) return;
        let target = combinedSpStops.get(spId);
        if (!target) {
          target = new Map<number, string>();
          combinedSpStops.set(spId, target);
        }
        for (const [k, v] of warm.entries()) {
          if (!target.has(k)) target.set(k, v);
        }
      };
      mergeWarmCacheKey(1, 'SALES_STOPS_1');
      mergeWarmCacheKey(1, 'STOPS_1');
      mergeWarmCacheKey(14, 'SALES_STOPS_14');
      mergeWarmCacheKey(14, 'STOPS_14');
      for (const spId of initialCatalogSpIds) {
        mergeWarmCacheKey(spId, `AUTH_STOPS_${spId}`);
      }

      applyStopMapsToCardBundles({
        spStops: combinedSpStops,
        domainStops: sharedCatalog.domain,
      });

      if (stopCatalog) {
        const remainingSpIds = collectCatalogSpIds();
        if (remainingSpIds.size > 0) {
          const forceRefreshSpIds = new Set<number>();
          for (const spId of remainingSpIds) {
            const age = getCatalogBucketCacheAgeMs(getAgencyCatalogKey(spId));
            if (age !== null && age >= L1_REFRESH_COOLDOWN_MS) {
              forceRefreshSpIds.add(spId);
            }
          }
          const domainAge = getCatalogBucketCacheAgeMs(DOMAIN_CATALOG_KEY);
          if (
            forceRefreshSpIds.size > 0 ||
            (domainAge !== null && domainAge >= L1_REFRESH_COOLDOWN_MS)
          ) {
            const refreshed = await loadSharedStopCatalogMaps(
              stopCatalog,
              Array.from(remainingSpIds),
              {
                includeDomain: true,
                forceRefreshSpIds:
                  forceRefreshSpIds.size > 0
                    ? forceRefreshSpIds
                    : remainingSpIds,
              },
            );
            applyStopMapsToCardBundles({
              spStops: refreshed.bySp,
              domainStops: refreshed.domain,
            });
          }
        }
      }
    }

    // Multi-endpoint usage enrichment for missing Tap On / Tap Off locations
    const hasAnySeparateTapOff = cardBundles.some(
      (b) => b.event.tapPhase === 'tap-off',
    );
    const eventNeedsEnrichment = (b: NormalizedEventBundle): boolean => {
      const ev = b.event;
      if (ev.category !== 'ride' && ev.category !== 'transfer') return false;
      const missingBoth = !ev.tapOnLocation && !ev.tapOffLocation;
      const distanceAgencyMissingTapOff =
        (ev.agency === 'GO Transit' || ev.agency === 'UP Express') &&
        !ev.tapOffLocation &&
        !hasAnySeparateTapOff;
      return missingBoth || distanceAgencyMissingTapOff;
    };
    const countUnresolvedLocations = (): number =>
      cardBundles.filter(eventNeedsEnrichment).length;

    const mergeUsageList = (usages: NormalizedEventBundle[]) => {
      if (usages.length === 0) return;
      const eligibleUsages = usages.filter(
        (u) =>
          u.event.category === 'ride' || u.event.category === 'transfer',
      );
      if (eligibleUsages.length > 0) {
        for (const u of eligibleUsages) {
          captureBundleOwnStops(u);
        }

        const usedUsageIdx = new Set<number>();
        const BUCKET_MS = 300_000;

        const usageTimeMs = new Array<number>(eligibleUsages.length);
        const usageById = new Map<string, number[]>();
        const usageByExactTime = new Map<string, number[]>();
        const usageByTimeBucket = new Map<number, number[]>();

        for (let i = 0; i < eligibleUsages.length; i += 1) {
          const u = eligibleUsages[i];
          if (u.usageId) {
            const idList = usageById.get(u.usageId);
            if (idList) idList.push(i);
            else usageById.set(u.usageId, [i]);
          }
          const tStr = u.event.time;
          const exactList = usageByExactTime.get(tStr);
          if (exactList) exactList.push(i);
          else usageByExactTime.set(tStr, [i]);

          const ms = Date.parse(tStr);
          usageTimeMs[i] = ms;
          if (Number.isFinite(ms)) {
            const bucket = Math.floor(ms / BUCKET_MS);
            const bList = usageByTimeBucket.get(bucket);
            if (bList) bList.push(i);
            else usageByTimeBucket.set(bucket, [i]);
          }
        }

        const findUsageMatch = (
          bundle: NormalizedEventBundle,
        ): { match: NormalizedEventBundle; exact: boolean } | null => {
          const ev = bundle.event;
          if (bundle.usageId) {
            const idCandidates = usageById.get(bundle.usageId);
            if (idCandidates) {
              for (const idx of idCandidates) {
                if (!usedUsageIdx.has(idx)) {
                  usedUsageIdx.add(idx);
                  const candidate = eligibleUsages[idx];
                  const agencyConflict =
                    ev.agency !== 'PRESTO' &&
                    candidate.event.agency !== 'PRESTO' &&
                    ev.agency !== candidate.event.agency;
                  return { match: candidate, exact: !agencyConflict };
                }
              }
            }
          }
          const exactCandidates = usageByExactTime.get(ev.time);
          if (exactCandidates) {
            for (const idx of exactCandidates) {
              if (!usedUsageIdx.has(idx)) {
                usedUsageIdx.add(idx);
                const candidate = eligibleUsages[idx];
                const agencyConflict =
                  ev.agency !== 'PRESTO' &&
                  candidate.event.agency !== 'PRESTO' &&
                  ev.agency !== candidate.event.agency;
                return { match: candidate, exact: !agencyConflict };
              }
            }
          }
          const evTimeMs = Date.parse(ev.time);
          if (!Number.isFinite(evTimeMs)) return null;

          const centerBucket = Math.floor(evTimeMs / BUCKET_MS);
          let bestIdx = -1;
          let bestScore = Infinity;

          for (let b = centerBucket - 1; b <= centerBucket + 1; b += 1) {
            const bucketCandidates = usageByTimeBucket.get(b);
            if (!bucketCandidates) continue;
            for (const i of bucketCandidates) {
              if (usedUsageIdx.has(i)) continue;
              const uTimeMs = usageTimeMs[i];
              if (!Number.isFinite(uTimeMs)) continue;
              const diff = Math.abs(evTimeMs - uTimeMs);
              if (diff > 300_000) continue;
              const u = eligibleUsages[i].event;
              const sameRealAgency =
                ev.agency !== 'PRESTO' &&
                u.agency !== 'PRESTO' &&
                ev.agency === u.agency;
              const sameAmount =
                ev.amountCents !== null &&
                u.amountCents !== null &&
                Math.abs(ev.amountCents) === Math.abs(u.amountCents);
              if (diff > 60_000 && (!sameRealAgency || !sameAmount)) {
                continue;
              }
              let score = diff;
              if (
                ev.agency !== 'PRESTO' &&
                u.agency !== 'PRESTO' &&
                ev.agency !== u.agency
              ) {
                score += 30_000;
              }
              if (
                ev.amountCents !== null &&
                u.amountCents !== null &&
                Math.abs(ev.amountCents) !== Math.abs(u.amountCents)
              ) {
                score += 10_000;
              }
              if (
                (ev.tapPhase === 'tap-on' || ev.tapPhase === 'tap-off') &&
                (u.tapPhase === 'tap-on' || u.tapPhase === 'tap-off') &&
                ev.tapPhase !== u.tapPhase
              ) {
                score += 20_000;
              }
              if (
                ev.balanceCents !== null &&
                u.balanceCents !== null &&
                ev.balanceCents !== u.balanceCents
              ) {
                score += 5_000;
              }
              if (score < bestScore || (score === bestScore && i < bestIdx)) {
                bestScore = score;
                bestIdx = i;
              }
            }
          }
          if (bestIdx !== -1) {
            usedUsageIdx.add(bestIdx);
            const candidate = eligibleUsages[bestIdx];
            const candidateEv = candidate.event;
            const exact =
              usageTimeMs[bestIdx] === evTimeMs &&
              !(
                ev.agency !== 'PRESTO' &&
                candidateEv.agency !== 'PRESTO' &&
                ev.agency !== candidateEv.agency
              );
            return { match: candidate, exact };
          }
          return null;
        };

        cardBundles = cardBundles.map((bundle) => {
          if (
            bundle.event.category !== 'ride' &&
            bundle.event.category !== 'transfer'
          ) {
            return bundle;
          }
          const found = findUsageMatch(bundle);
          if (!found) return bundle;
          const merged = mergeBundleFields(bundle, found.match);
          if (found.exact) {
            const ev = bundle.event;
            const mergedEv = merged.event;
            if (!ev.tapOnLocation && mergedEv.tapOnLocation) {
              recordSharedStop(
                merged.serviceProviderId,
                mergedEv.agency,
                merged.tapOnStopId,
                mergedEv.tapOnLocation,
                'exact-match',
              );
            }
            if (!ev.tapOffLocation && mergedEv.tapOffLocation) {
              recordSharedStop(
                merged.serviceProviderId,
                mergedEv.agency,
                merged.tapOffStopId,
                mergedEv.tapOffLocation,
                'exact-match',
              );
            }
            if (
              !ev.tapOnLocation &&
              !ev.tapOffLocation &&
              merged.singleStopId !== null
            ) {
              const singleResolved =
                mergedEv.tapPhase === 'tap-off'
                  ? mergedEv.tapOffLocation
                  : mergedEv.tapOnLocation ||
                    mergedEv.tapOffLocation ||
                    (!isGenericLocationLabel(
                      mergedEv.location,
                      mergedEv.agency,
                    )
                      ? mergedEv.location
                      : null);
              recordSharedStop(
                merged.serviceProviderId,
                mergedEv.agency,
                merged.singleStopId,
                singleResolved,
                'exact-match',
              );
            }
          }
          return merged;
        });
      }

      // Harvest a per-card stopId -> resolved label map from enriched bundles
      // to backfill older taps sharing the same stopId outside timestamp windows.
      const getProviderBucket = (
        spId: number | null,
        agency: string,
      ): string => {
        const resolvedSpId =
          spId ?? AGENCY_NAME_TO_PROVIDER_ID[agency.trim().toLowerCase()];
        if (resolvedSpId !== undefined) return String(resolvedSpId);
        const agencyKey = agency.trim().toLowerCase();
        return agencyKey && agencyKey !== 'presto' ? agencyKey : 'any';
      };

      const stopLabelCounts = new Map<string, Map<string, number>>();
      const recordLearnedStop = (
        spId: number | null,
        stopId: number | null,
        rawLabel: string | null | undefined,
        agency: string,
      ) => {
        if (stopId === null || !rawLabel) return;
        const clean = rawLabel.trim();
        if (
          !clean ||
          clean.includes('→') ||
          isGenericLocationLabel(clean, agency)
        ) {
          return;
        }
        const spKey = `${getProviderBucket(spId, agency)}:${stopId}`;
        let counts = stopLabelCounts.get(spKey);
        if (!counts) {
          counts = new Map<string, number>();
          stopLabelCounts.set(spKey, counts);
        }
        counts.set(clean, (counts.get(clean) ?? 0) + 1);
      };

      for (const b of cardBundles) {
        const ev = b.event;
        if (ev.category !== 'ride' && ev.category !== 'transfer') continue;
        recordLearnedStop(
          b.serviceProviderId,
          b.tapOnStopId,
          ev.tapOnLocation,
          ev.agency,
        );
        recordLearnedStop(
          b.serviceProviderId,
          b.tapOffStopId,
          ev.tapOffLocation,
          ev.agency,
        );
        if (b.singleStopId !== null) {
          const singleLabel =
            ev.tapPhase === 'tap-off'
              ? ev.tapOffLocation
              : ev.tapOnLocation ||
                ev.tapOffLocation ||
                (!isGenericLocationLabel(ev.location, ev.agency)
                  ? ev.location
                  : null);
          recordLearnedStop(
            b.serviceProviderId,
            b.singleStopId,
            singleLabel,
            ev.agency,
          );
        }
      }

      if (stopLabelCounts.size > 0) {
        const learnedStops = new Map<string, string>();
        for (const [spKey, counts] of stopLabelCounts.entries()) {
          let bestLabel = '';
          let bestCount = 0;
          for (const [label, count] of counts.entries()) {
            if (count > bestCount) {
              bestCount = count;
              bestLabel = label;
            }
          }
          if (bestLabel) {
            learnedStops.set(spKey, bestLabel);
          }
        }

        const resolveLearned = (
          spId: number | null,
          agency: string,
          stopId: number | null,
        ): string | null => {
          if (stopId === null) return null;
          return (
            learnedStops.get(`${getProviderBucket(spId, agency)}:${stopId}`) ??
            null
          );
        };

        cardBundles = cardBundles.map((b) => {
          const ev = b.event;
          if (ev.category !== 'ride' && ev.category !== 'transfer') return b;
          const needsAnyStop =
            (!ev.tapOnLocation && b.tapOnStopId !== null) ||
            (!ev.tapOffLocation && b.tapOffStopId !== null) ||
            (!ev.tapOnLocation &&
              !ev.tapOffLocation &&
              b.singleStopId !== null);
          if (!needsAnyStop) return b;

          let tapOn =
            ev.tapOnLocation ||
            resolveLearned(b.serviceProviderId, ev.agency, b.tapOnStopId);
          let tapOff =
            ev.tapOffLocation ||
            resolveLearned(b.serviceProviderId, ev.agency, b.tapOffStopId);
          if (!tapOn && !tapOff && b.singleStopId !== null) {
            const singleResolved = resolveLearned(
              b.serviceProviderId,
              ev.agency,
              b.singleStopId,
            );
            if (singleResolved) {
              if (ev.tapPhase === 'tap-off') {
                tapOff = singleResolved;
              } else {
                tapOn = singleResolved;
              }
            }
          }
          if (tapOn === ev.tapOnLocation && tapOff === ev.tapOffLocation) {
            return b;
          }

          const tapPhase: TapPhase | null =
            tapOn && tapOff
              ? 'trip'
              : ev.tapPhase || (tapOff ? 'tap-off' : tapOn ? 'tap-on' : null);
          const locationText =
            tapOn && tapOff
              ? `${tapOn} → ${tapOff}`
              : !isGenericLocationLabel(ev.location, ev.agency)
                ? ev.location
                : tapOn || tapOff || ev.location;

          return {
            ...b,
            event: {
              ...ev,
              location: locationText,
              tapOnLocation: tapOn,
              tapOffLocation: tapOff,
              tapPhase,
            },
          };
        });
      }
    };

    let emittedEnrichProgress = false;
    const notifyEnriching = () => {
      if (emittedEnrichProgress) return;
      emittedEnrichProgress = true;
      emitProgress(
        'enrich',
        ({ eventsLoaded }) =>
          `Resolving station names for ${eventsLoaded} events…`,
      );
    };

    const needsEnrichment = cardBundles.filter(eventNeedsEnrichment);
    if (
      needsEnrichment.length > 0 &&
      Date.now() - syncStartedAt < SYNC_TIME_BUDGET_MS - 1500
    ) {
      notifyEnriching();
      let minNeedMs: number | null = null;
      let maxNeedMs: number | null = null;
      for (const b of needsEnrichment) {
        const ts = Date.parse(b.event.time);
        if (Number.isFinite(ts)) {
          if (minNeedMs === null || ts < minNeedMs) minNeedMs = ts;
          if (maxNeedMs === null || ts > maxNeedMs) maxNeedMs = ts;
        }
      }
      const enrichStart =
        minNeedMs !== null
          ? new Date(minNeedMs - 5 * 60_000).toISOString()
          : startTime;
      const enrichEnd =
        maxNeedMs !== null
          ? new Date(maxNeedMs + 5 * 60_000).toISOString()
          : endTime;

      const instanceDiffers =
        JSON.stringify(instanceInput) !== JSON.stringify(winning.mediaInput);

      const fetchUsagePages = async (
        usageUrl: string,
        label: string,
        opts: {
          includeActionItemType?: boolean;
          maxPages?: number;
          retryWithInstanceInput?: boolean;
          channelType?: string;
          pageSize?: number;
          transactionPayload?: boolean;
          customHeaders?: Record<string, string>;
        } = {},
      ): Promise<{
        bundles: NormalizedEventBundle[];
        diagnostic: string;
        firstStatusCode?: number;
      }> => {
        const collected: NormalizedEventBundle[] = [];
        const baseMaxPages = opts.maxPages ?? 4;
        let effectiveMaxPages = baseMaxPages;
        const includeActionItemType = opts.includeActionItemType ?? false;
        const channelType = opts.channelType ?? 'SELF_MOBILE_APP';
        const reqPageSize = opts.pageSize ?? PAGE_SIZE;

        const txStart =
          minNeedMs !== null
            ? enrichStart
            : new Date(Date.now() - 730 * 86_400_000).toISOString();
        const txEnd =
          maxNeedMs !== null
            ? enrichEnd
            : new Date(Date.now() + 86_400_000).toISOString();
        const txStartMs = Date.parse(txStart);

        let activeMediaInput: Record<string, string> = opts.transactionPayload
          ? {
              dpan: rawDpan || card.dpan,
              mediaType: rawMediaType || 'CRDNC',
            }
          : winning!.mediaInput;
        let activeMediaTypeHeader = winning!.mediaTypeHeader;
        let cursorEnd = opts.transactionPayload ? txEnd : enrichEnd;
        let nextTok: string | null = null;
        const seenToks = new Set<string>();

        let firstStatusCode: number | undefined;
        let lastStatus: number | undefined;
        let totalRaw = 0;
        let allSampleKeys: string[] = [];
        let failureSummary = '';

        for (let p = 0; p < effectiveMaxPages; p += 1) {
          if (Date.now() - syncStartedAt >= SYNC_TIME_BUDGET_MS - 1000) break;
          if (opts.transactionPayload && p > 0) {
            emitProgress(
              'enrich',
              () => `Resolving station names (page ${p + 1})…`,
            );
          }
          const payload: Record<string, unknown> = opts.transactionPayload
            ? {
                transactionType: [...PRESTO_TRANSACTION_TYPES],
                mediaInput: activeMediaInput,
                startTime: txStart,
                endTime: cursorEnd,
                recordsReturned: String(reqPageSize),
                sortDesc: true,
                language: 'EN_CA',
                ...(nextTok ? { continuationToken: nextTok } : {}),
              }
            : {
                mediaInput: activeMediaInput,
                recordsReturned: String(reqPageSize),
                startTime: enrichStart,
                endTime: cursorEnd,
                ...(nextTok ? { continuationToken: nextTok } : {}),
                ...(includeActionItemType ? { actionItemType: [] } : {}),
              };
          let res = await postEventsEndpoint(
            label,
            usageUrl,
            activeMediaTypeHeader,
            payload,
            card,
            channelType,
            opts.customHeaders,
          );
          if (
            p === 0 &&
            !res.ok &&
            opts.retryWithInstanceInput &&
            instanceDiffers &&
            (res.statusCode === 400 || res.statusCode === 500) &&
            Date.now() - syncStartedAt < SYNC_TIME_BUDGET_MS - 1500
          ) {
            activeMediaInput = instanceInput;
            activeMediaTypeHeader = rawMediaType || 'CRDNC';
            res = await postEventsEndpoint(
              label,
              usageUrl,
              activeMediaTypeHeader,
              {
                ...payload,
                mediaInput: activeMediaInput,
              },
              card,
              channelType,
              opts.customHeaders,
            );
          }

          if (
            p === 0 &&
            'statusCode' in res &&
            res.statusCode !== undefined
          ) {
            firstStatusCode = res.statusCode;
          }

          if (!res.ok) {
            if (p === 0) {
              failureSummary = res.summary;
            }
            break;
          }
          lastStatus = res.statusCode;
          totalRaw += res.rawCount;
          if (allSampleKeys.length === 0 && res.sampleKeys.length > 0) {
            allSampleKeys = res.sampleKeys;
          }
          if (res.bundles.length === 0) break;
          collected.push(...res.bundles);
          if (
            p === 0 &&
            res.bundles.some(
              (b) =>
                Boolean(b.event.tapOnLocation) ||
                Boolean(b.event.tapOffLocation) ||
                !isGenericLocationLabel(b.event.location, b.event.agency),
            )
          ) {
            const actualPageYield =
              res.rawCount > 0 ? Math.min(res.rawCount, reqPageSize) : reqPageSize;
            const expectedPerPage = Math.max(
              15,
              Math.floor(actualPageYield * 0.6),
            );
            effectiveMaxPages = Math.max(
              baseMaxPages,
              Math.min(
                80,
                Math.ceil(needsEnrichment.length / expectedPerPage) + 4,
              ),
            );
          }
          if (
            opts.transactionPayload &&
            res.oldestTimeMs !== null &&
            Number.isFinite(txStartMs) &&
            res.oldestTimeMs < txStartMs - 60_000
          ) {
            break;
          }
          if (res.continuationToken && !seenToks.has(res.continuationToken)) {
            seenToks.add(res.continuationToken);
            nextTok = res.continuationToken;
          } else if (
            res.rawCount >= 20 &&
            res.oldestTimeMs !== null &&
            res.oldestTimeMs - 1000 >
              Date.parse(opts.transactionPayload ? txStart : enrichStart)
          ) {
            nextTok = null;
            cursorEnd = new Date(res.oldestTimeMs - 1000).toISOString();
          } else {
            break;
          }
        }

        const keysInfo =
          allSampleKeys.length > 0 ? `, keys=[${allSampleKeys.join(',')}]` : '';
        const diagnostic =
          failureSummary ||
          `${label}: ${lastStatus ?? 200} (${totalRaw} items${keysInfo})`;
        return { bundles: collected, diagnostic, firstStatusCode };
      };

      const enrichmentCandidates: Array<{
        url: string;
        label: string;
        includeActionItemType?: boolean;
        maxPages?: number;
        retryWithInstanceInput?: boolean;
        channelType?: string;
        pageSize?: number;
        transactionPayload?: boolean;
        customHeaders?: Record<string, string>;
      }> = [
        { url: MEDIA_USAGES_V3_URL, label: 'v3-usages', maxPages: 4 },
        {
          url: MEDIA_USAGES_V4_URL,
          label: 'v4-usages',
          maxPages: 4,
          retryWithInstanceInput: true,
        },
        {
          url: API_PROD_USAGES_V4_URL,
          label: 'v4-usages-apim',
          maxPages: 4,
          retryWithInstanceInput: true,
        },
        {
          url: MEDIA_TRANSACTIONS_V4_URL,
          label: 'v4-tx',
          maxPages: 6,
          retryWithInstanceInput: true,
          channelType: 'SELF_CUSTOMER_WEBSITE',
          pageSize: TX_PAGE_SIZE,
          transactionPayload: true,
        },
        {
          url: API_PROD_TRANSACTIONS_V4_URL,
          label: 'v4-tx-apim',
          maxPages: 6,
          retryWithInstanceInput: true,
          pageSize: TX_PAGE_SIZE,
          transactionPayload: true,
          customHeaders: cwsApiHeaders(accessToken),
        },
        { url: MEDIA_TRANSACTIONS_V3_URL, label: 'v3-tx', maxPages: 4 },
      ];
      if (winning.url !== API_PROD_EVENTS_V4_URL) {
        enrichmentCandidates.push({
          url: API_PROD_EVENTS_V4_URL,
          label: 'v4-events-apim-recent',
          includeActionItemType: true,
          maxPages: 2,
          retryWithInstanceInput: true,
        });
      }
      if (winning.url !== MEDIA_EVENTS_V4_URL) {
        enrichmentCandidates.push({
          url: MEDIA_EVENTS_V4_URL,
          label: 'v4-events-recent',
          includeActionItemType: true,
          maxPages: 2,
          retryWithInstanceInput: true,
        });
      }

      for (const candidate of enrichmentCandidates) {
        if (countUnresolvedLocations() === 0) break;
        if (Date.now() - syncStartedAt >= SYNC_TIME_BUDGET_MS - 2000) break;
        try {
          const { bundles, diagnostic, firstStatusCode } =
            await fetchUsagePages(candidate.url, candidate.label, {
              includeActionItemType: candidate.includeActionItemType,
              maxPages: candidate.maxPages,
              retryWithInstanceInput: candidate.retryWithInstanceInput,
              channelType: candidate.channelType,
              pageSize: candidate.pageSize,
              transactionPayload: candidate.transactionPayload,
              customHeaders: candidate.customHeaders,
            });
          diagnostics.push(diagnostic);
          mergeUsageList(bundles);

          if (
            candidate.label === 'v4-tx-apim' &&
            (firstStatusCode === 401 || firstStatusCode === 403) &&
            countUnresolvedLocations() > 0 &&
            Date.now() - syncStartedAt < SYNC_TIME_BUDGET_MS - 3000
          ) {
            const cws = await acquireCwsWebToken();
            diagnostics.push(cws.diagnostic);
            if (cws.token) {
              const {
                bundles: cwsBundles,
                diagnostic: cwsDiag,
              } = await fetchUsagePages(
                API_PROD_TRANSACTIONS_V4_URL,
                'v4-tx-cws',
                {
                  transactionPayload: true,
                  pageSize: TX_PAGE_SIZE,
                  maxPages: 6,
                  customHeaders: cwsApiHeaders(cws.token),
                },
              );
              diagnostics.push(cwsDiag);
              mergeUsageList(cwsBundles);
            }
          }
        } catch {
          diagnostics.push(`${candidate.label}: error`);
        }
      }

      const stillMissingWithIds = cardBundles.filter(
        (b) => eventNeedsEnrichment(b) && Boolean(b.usageId),
      );
      if (
        stillMissingWithIds.length > 0 &&
        Date.now() - syncStartedAt < SYNC_TIME_BUDGET_MS - 1500
      ) {
        const usageIds = Array.from(
          new Set(
            stillMissingWithIds
              .map((b) => b.usageId)
              .filter((id): id is string => Boolean(id)),
          ),
        ).slice(0, 50);

        for (const [byIdLabel, byIdUrl] of [
          ['usages-by-id-v4', MEDIA_USAGES_BY_ID_V4_URL],
          ['usages-by-id-v4-apim', API_PROD_USAGES_BY_ID_V4_URL],
          ['usages-by-id-v3', MEDIA_USAGES_BY_ID_V3_URL],
        ] as const) {
          if (Date.now() - syncStartedAt >= SYNC_TIME_BUDGET_MS - 1500) break;
          try {
            const byIdRes = await postEventsEndpoint(
              byIdLabel,
              byIdUrl,
              winning.mediaTypeHeader,
              {
                mediaInput: winning.mediaInput,
                usageIds,
              },
              card,
            );
            if (byIdRes.ok) {
              const keysInfo =
                byIdRes.sampleKeys.length > 0
                  ? `, keys=[${byIdRes.sampleKeys.join(',')}]`
                  : '';
              diagnostics.push(
                `${byIdLabel}: ${byIdRes.statusCode} (${byIdRes.rawCount} items${keysInfo})`,
              );
              if (byIdRes.bundles.length > 0) {
                mergeUsageList(byIdRes.bundles);
                break;
              }
            } else {
              diagnostics.push(byIdRes.summary);
            }
          } catch {
            diagnostics.push(`${byIdLabel}: error`);
          }
        }
      }
    }

    // Lazy numeric stop-ID resolution when text stop names are absent
    const bundlesNeedingStopLookup = cardBundles.filter((b) => {
      const ev = b.event;
      return (
        (!ev.tapOnLocation && b.tapOnStopId !== null) ||
        (!ev.tapOffLocation && b.tapOffStopId !== null) ||
        (!ev.tapOnLocation && !ev.tapOffLocation && b.singleStopId !== null)
      );
    });

    if (
      bundlesNeedingStopLookup.length > 0 &&
      Date.now() - syncStartedAt < SYNC_TIME_BUDGET_MS - 1000
    ) {
      notifyEnriching();
      const needGo = bundlesNeedingStopLookup.some(
        (b) => b.event.agency === 'GO Transit' || b.event.agency === 'PRESTO',
      );
      const needUp = bundlesNeedingStopLookup.some(
        (b) => b.event.agency === 'UP Express' || b.event.agency === 'PRESTO',
      );

      const loadGoPublic = async (): Promise<Map<number, string>> => {
        const primary = await loadPublicStopMap('STOPS_1');
        if (primary.size > 0) return primary;
        return loadPublicStopMap('SALES_STOPS_1');
      };
      const loadUpPublic = async (): Promise<Map<number, string>> => {
        const primary = await loadPublicStopMap('STOPS_14');
        if (primary.size > 0) return primary;
        return loadPublicStopMap('SALES_STOPS_14');
      };

      const [goStops, upStops] = await Promise.all([
        needGo ? loadGoPublic() : Promise.resolve(new Map<number, string>()),
        needUp ? loadUpPublic() : Promise.resolve(new Map<number, string>()),
      ]);

      const authStopsBySp = new Map<number, Map<number, string>>();
      const authStopsAny = new Map<number, string>();
      const applyStepEMaps = () =>
        applyStopMapsToCardBundles({
          goStops,
          upStops,
          spStops: authStopsBySp,
          domainStops: authStopsAny,
        });

      applyStepEMaps();

      const collectUnresolvedBundlesAndIds = () => {
        const missingBundles: NormalizedEventBundle[] = [];
        const idSet = new Set<number>();
        for (const b of cardBundles) {
          let hasMissingId = false;
          if (!b.event.tapOnLocation && b.tapOnStopId !== null) {
            idSet.add(b.tapOnStopId);
            hasMissingId = true;
          }
          if (!b.event.tapOffLocation && b.tapOffStopId !== null) {
            idSet.add(b.tapOffStopId);
            hasMissingId = true;
          }
          if (
            !b.event.tapOnLocation &&
            !b.event.tapOffLocation &&
            b.singleStopId !== null
          ) {
            idSet.add(b.singleStopId);
            hasMissingId = true;
          }
          if (hasMissingId) {
            missingBundles.push(b);
          }
        }
        return { missingBundles, ids: Array.from(idSet) };
      };

      const { missingBundles, ids: initialUnresolvedIds } =
        collectUnresolvedBundlesAndIds();

      // Step E1: Authenticated per-agency queryDomainValues (STOPS_<spId>)
      if (
        initialUnresolvedIds.length > 0 &&
        Date.now() - syncStartedAt < SYNC_TIME_BUDGET_MS - 1500
      ) {
        const agencyIds = Array.from(
          new Set(
            missingBundles
              .map(
                (b) =>
                  b.serviceProviderId ??
                  AGENCY_NAME_TO_PROVIDER_ID[
                    b.event.agency.trim().toLowerCase()
                  ] ??
                  null,
              )
              .filter(
                (spId): spId is number =>
                  spId !== null && spId > 0 && spId !== 15,
              ),
          ),
        );
        let loadedAnySpStops = false;
        for (const spId of agencyIds) {
          if (Date.now() - syncStartedAt >= SYNC_TIME_BUDGET_MS - 1500) break;
          const { map, diagnostics: qDiags } = await loadAuthStopQueryMap(
            spId,
            winning.mediaTypeHeader,
          );
          diagnostics.push(...qDiags);
          if (map.size > 0) {
            let spMap = authStopsBySp.get(spId);
            if (!spMap) {
              spMap = new Map<number, string>();
              authStopsBySp.set(spId, spMap);
            }
            for (const [k, v] of map.entries()) {
              spMap.set(k, v);
            }
            loadedAnySpStops = true;
          }
        }
        if (loadedAnySpStops) {
          applyStepEMaps();
        }
      }

      // Step E2: Authenticated getDomainValues by ID (domainId 50 first, 201 fallback)
      const {
        missingBundles: stepE2MissingBundles,
        ids: stillUnresolvedIds,
      } = collectUnresolvedBundlesAndIds();
      if (
        stillUnresolvedIds.length > 0 &&
        Date.now() - syncStartedAt < SYNC_TIME_BUDGET_MS - 1500
      ) {
        const idToSpIds = new Map<number, Set<number>>();
        for (const b of stepE2MissingBundles) {
          const resolvedSp =
            b.serviceProviderId ??
            AGENCY_NAME_TO_PROVIDER_ID[b.event.agency.trim().toLowerCase()] ??
            null;
          if (
            resolvedSp === null ||
            !ALLOWED_CATALOG_PROVIDER_IDS.has(resolvedSp)
          ) {
            continue;
          }
          const addId = (id: number | null) => {
            if (id === null) return;
            let set = idToSpIds.get(id);
            if (!set) {
              set = new Set<number>();
              idToSpIds.set(id, set);
            }
            set.add(resolvedSp);
          };
          if (!b.event.tapOnLocation) addId(b.tapOnStopId);
          if (!b.event.tapOffLocation) addId(b.tapOffStopId);
          if (!b.event.tapOnLocation && !b.event.tapOffLocation) {
            addId(b.singleStopId);
          }
        }

        const authDomainAttempts: Array<{
          label: string;
          url: string;
          domainId: number;
          channelType: string;
        }> = [
          {
            label: 'auth-domain-v3:50',
            url: DOMAIN_VALUES_V3_URL,
            domainId: 50,
            channelType: 'SELF_MOBILE_APP',
          },
          {
            label: 'auth-domain-v4:50',
            url: DOMAIN_VALUES_AUTH_V4_URL,
            domainId: 50,
            channelType: 'SELF_MOBILE_APP',
          },
          {
            label: 'auth-domain-v4-web:50',
            url: DOMAIN_VALUES_AUTH_V4_URL,
            domainId: 50,
            channelType: 'SELF_CUSTOMER_WEBSITE',
          },
          {
            label: 'auth-domain-v3:201',
            url: DOMAIN_VALUES_V3_URL,
            domainId: 201,
            channelType: 'SELF_MOBILE_APP',
          },
        ];

        for (const attempt of authDomainAttempts) {
          if (Date.now() - syncStartedAt >= SYNC_TIME_BUDGET_MS - 1500) break;
          const pendingIds = stillUnresolvedIds.filter(
            (id) => !authStopsAny.has(id),
          );
          if (pendingIds.length === 0) break;

          const maxChunks = 20;
          for (
            let offset = 0;
            offset < pendingIds.length && offset < maxChunks * 50;
            offset += 50
          ) {
            if (Date.now() - syncStartedAt >= SYNC_TIME_BUDGET_MS - 1500) break;
            const batchIds = pendingIds.slice(offset, offset + 50);
            const { map, diagnostic } = await fetchAuthDomainValuesById(
              attempt.label,
              attempt.url,
              attempt.domainId,
              batchIds,
              winning.mediaTypeHeader,
              attempt.channelType,
            );
            diagnostics.push(diagnostic);
            if (map.size > 0) {
              for (const [k, v] of map.entries()) {
                authStopsAny.set(k, v);
                const spSet = idToSpIds.get(k);
                if (spSet && spSet.size === 1) {
                  const onlySp = Array.from(spSet)[0];
                  recordSharedStop(onlySp, '', k, v, 'domain');
                } else {
                  recordSharedStop(null, '', k, v, 'domain');
                }
              }
              applyStepEMaps();
            } else if (!/:\s*2\d\d\b/.test(diagnostic)) {
              break;
            }
          }
          if (stillUnresolvedIds.every((id) => authStopsAny.has(id))) {
            break;
          }
        }
      }
    }

    const hasUnresolvedLocations = cardBundles.some((b) => {
      const ev = b.event;
      if (ev.category !== 'ride' && ev.category !== 'transfer') return false;
      return (
        !ev.tapOnLocation &&
        !ev.tapOffLocation &&
        isGenericLocationLabel(ev.location, ev.agency)
      );
    });

    return {
      events: cardBundles.map((b) => b.event),
      pagesFetched,
      hasMore,
      locationDiagnostics: hasUnresolvedLocations
        ? Array.from(new Set(diagnostics))
        : [],
    };
  };

  const settled = await Promise.allSettled(
    cardRecords.map((record) => fetchEventsForCard(record)),
  );

  const succeededResults: Array<{
    events: PrestoEvent[];
    pagesFetched: number;
    hasMore: boolean;
    locationDiagnostics: string[];
  }> = [];
  const failureReasons: string[] = [];
  for (const result of settled) {
    if (result.status === 'fulfilled') {
      succeededResults.push(result.value);
    } else {
      const msg =
        result.reason instanceof Error
          ? result.reason.message
          : 'Upstream error';
      failureReasons.push(msg);
    }
  }

  if (succeededResults.length === 0 && failureReasons.length > 0) {
    return {
      status: 502,
      body: {
        code: 'EVENTS_FETCH_FAILED',
        error: `Could not retrieve card activity from PRESTO (${failureReasons[0]}).`,
      },
    };
  }

  const events = succeededResults
    .flatMap((r) => r.events)
    .sort((a, b) => b.time.localeCompare(a.time));
  const pagesFetched = succeededResults.reduce(
    (sum, r) => sum + r.pagesFetched,
    0,
  );
  const hasMore = succeededResults.some((r) => r.hasMore);
  const warnings: string[] = [];
  if (failureReasons.length > 0 && succeededResults.length > 0) {
    warnings.push(
      `Could not load history for ${failureReasons.length} ${failureReasons.length === 1 ? 'card' : 'cards'} on this account.`,
    );
  }
  const locationDiagnostics = Array.from(
    new Set(succeededResults.flatMap((r) => r.locationDiagnostics)),
  ).slice(0, 12);

  // Backfill card balance from the latest event with a balance if media/get didn't include it
  for (const card of cards) {
    if (card.balanceCents === null) {
      const latestWithBalance = events.find(
        (ev) => ev.cardId === card.dpan && ev.balanceCents !== null,
      );
      if (latestWithBalance) {
        card.balanceCents = latestWithBalance.balanceCents;
      }
    }
  }

  if (discoveredBySp.size > 0 || discoveredDomain.size > 0) {
    const persistPromise = persistSharedStopCatalogUpdates(stopCatalog, {
      bySp: discoveredBySp,
      domain: discoveredDomain,
      authoritativeDomainOverride,
      authoritativeOverrideSpIds,
    });
    if (waitUntil) {
      waitUntil(persistPromise);
    } else {
      await persistPromise;
    }
  }

  const payload: SyncResponse = {
    cards,
    events,
    syncedAt,
    meta: {
      pagesFetched,
      hasMore,
      ...(warnings.length > 0 ? { warnings } : {}),
      ...(locationDiagnostics.length > 0 ? { locationDiagnostics } : {}),
    },
  };
  return { status: 200, body: payload };
}
