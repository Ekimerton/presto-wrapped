import type { ApiErrorPayload, HealthResponse, SyncResponse } from './types.ts';

export const PROXY_URL_STORAGE_KEY = 'presto_wrapped_proxy_url_v1';

export class SyncClientError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code = 'SYNC_ERROR', status = 500) {
    super(message);
    this.name = 'SyncClientError';
    this.code = code;
    this.status = status;
  }
}

export function loadProxyUrl(): string {
  try {
    return window.localStorage.getItem(PROXY_URL_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveProxyUrl(url: string): string {
  const normalized = normalizeProxyBaseUrl(url);
  if (normalized) {
    window.localStorage.setItem(PROXY_URL_STORAGE_KEY, normalized);
  } else {
    window.localStorage.removeItem(PROXY_URL_STORAGE_KEY);
  }
  return normalized;
}

export function normalizeProxyBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new SyncClientError(
      'Custom proxy URL must start with https:// or http://',
      'INVALID_PROXY_URL',
      400,
    );
  }
  const parsed = new URL(trimmed);
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
}

function buildApiUrl(proxyBaseUrl: string | undefined, endpoint: string): string {
  const cleanBase = proxyBaseUrl ? normalizeProxyBaseUrl(proxyBaseUrl) : '';
  return cleanBase ? `${cleanBase}${endpoint}` : endpoint;
}

export async function syncPresto(params: {
  email: string;
  password: string;
  proxyBaseUrl?: string;
  limit?: number;
}): Promise<SyncResponse> {
  const url = buildApiUrl(params.proxyBaseUrl, '/api/sync');

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
      body: JSON.stringify({
        email: params.email.trim(),
        password: params.password,
        limit: params.limit ?? 500,
      }),
    });
  } catch {
    throw new SyncClientError(
      'Could not reach the sync proxy. Check your connection or custom proxy URL.',
      'NETWORK_ERROR',
      0,
    );
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const err = (payload ?? {}) as ApiErrorPayload;
    throw new SyncClientError(
      err.error || `Sync failed with HTTP ${response.status}`,
      err.code || 'SYNC_FAILED',
      response.status,
    );
  }

  return payload as SyncResponse;
}

export async function checkProxyHealth(
  proxyBaseUrl?: string,
): Promise<HealthResponse> {
  const url = buildApiUrl(proxyBaseUrl, '/api/health');

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
    });
  } catch {
    throw new SyncClientError(
      'Proxy endpoint unreachable.',
      'NETWORK_ERROR',
      0,
    );
  }

  if (!response.ok) {
    throw new SyncClientError(
      `Health check returned HTTP ${response.status}`,
      'HEALTH_FAILED',
      response.status,
    );
  }

  return (await response.json()) as HealthResponse;
}
