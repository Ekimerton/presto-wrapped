import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearStopLookupCacheForTests,
  handleHealthRequest,
  handleSyncRequest,
} from './prestoSync.ts';

beforeEach(() => {
  clearStopLookupCacheForTests();
});

function encodeBase64UrlJson(obj: unknown): string {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function makeFakeJwt(claims: Record<string, unknown>): string {
  return [
    encodeBase64UrlJson({ alg: 'RS256', typ: 'JWT' }),
    encodeBase64UrlJson(claims),
    'sig',
  ].join('.');
}

function makeSyncPostRequest(body: unknown): Request {
  return new Request('https://presto-wrapped.example/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('handleHealthRequest', () => {
  it('returns stateless health JSON with CORS and no-store headers', async () => {
    const res = handleHealthRequest(
      new Request('https://presto-wrapped.example/api/health', { method: 'GET' }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const data = (await res.json()) as Record<string, unknown>;
    expect(data).toEqual({
      ok: true,
      mode: 'stateless',
      storage: 'none',
      provider: 'presto-b2c-v3',
    });
  });

  it('handles OPTIONS preflight with 204', () => {
    const res = handleHealthRequest(
      new Request('https://presto-wrapped.example/api/health', { method: 'OPTIONS' }),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });
});

describe('handleSyncRequest', () => {
  it('handles OPTIONS preflight with 204 and CORS headers', async () => {
    const res = await handleSyncRequest(
      new Request('https://presto-wrapped.example/api/sync', { method: 'OPTIONS' }),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('POST');
  });

  it('returns 405 on GET to /api/sync', async () => {
    const res = await handleSyncRequest(
      new Request('https://presto-wrapped.example/api/sync', { method: 'GET' }),
    );
    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toContain('POST');
  });

  it('returns 400 on missing credentials or invalid JSON', async () => {
    const badJson = await handleSyncRequest(makeSyncPostRequest('{not-json'));
    expect(badJson.status).toBe(400);

    const missingPass = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: '' }),
    );
    expect(missingPass.status).toBe(400);

    const missingEmail = await handleSyncRequest(
      makeSyncPostRequest({ email: '   ', password: 'secret' }),
    );
    expect(missingEmail.status).toBe(400);
  });

  it('completes B2C PKCE flow without offline_access, returns normalized cards & events, and enforces no-store', async () => {
    const seenUrls: string[] = [];
    const seenScopes: string[] = [];
    const accessToken = makeFakeJwt({
      medias: [JSON.stringify({ mediaId: 'dpan-123' })],
      exp: Math.floor(Date.now() / 1000) + 3600,
    });

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      seenUrls.push(url);

      if (url.includes('/oauth2/v2.0/authorize')) {
        const parsed = new URL(url);
        seenScopes.push(parsed.searchParams.get('scope') || '');
        const html = `<html><script>var SETTINGS = {"transId":"StateProperties=tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf-token-1"};</script></html>`;
        return new Response(html, {
          status: 200,
          headers: [
            ['Content-Type', 'text/html'],
            ['Set-Cookie', 'x-ms-cpim-trans=abc; Path=/; HttpOnly'],
          ],
        });
      }

      if (url.includes('/SelfAsserted')) {
        expect(init?.method).toBe('POST');
        const headers = new Headers(init?.headers);
        expect(headers.get('X-CSRF-TOKEN')).toBe('csrf-token-1');
        expect(headers.get('Cookie')).toContain('x-ms-cpim-trans=abc');
        return new Response(JSON.stringify({ status: '200' }), {
          status: 200,
          headers: [['Content-Type', 'application/json']],
        });
      }

      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        expect(url).toContain('rememberMe=false');
        expect(init?.redirect).toBe('manual');
        return new Response(null, {
          status: 302,
          headers: {
            Location:
              'msauth://com.metrolinx.presto.android.consumerapp/uM0KHYczyyjCulP7q1d83n4icUM%3D?code=auth-code-99&state=s1',
          },
        });
      }

      if (url.includes('/oauth2/v2.0/token')) {
        const bodyParams = new URLSearchParams(String(init?.body || ''));
        seenScopes.push(bodyParams.get('scope') || '');
        expect(bodyParams.get('code')).toBe('auth-code-99');
        expect(bodyParams.get('code_verifier')).toBeTruthy();
        return new Response(
          JSON.stringify({
            access_token: accessToken,
            token_type: 'Bearer',
            expires_in: 3600,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-123',
                  fpan: '31240100001234004',
                  visibleCardNumber: '312401 0000 1234 004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.endsWith('/v3/media/getEvents')) {
        const evBody = JSON.parse(String(init?.body || '{}')) as {
          mediaInput: Record<string, unknown>;
          recordsReturned: string;
          startTime: string;
          endTime: string;
        };
        expect(evBody.recordsReturned).toBe('50');
        expect(evBody.startTime).toBe('1900-01-22T15:38:33.79Z');
        expect(evBody.endTime).toBe('2040-01-01T00:00:00Z');
        expect(evBody.mediaInput.fpan).toBe('31240100001234004');

        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-01T13:15:00Z',
                tripPrice: 330,
                newEpurseBalance: 2450,
                serviceProviderName: 'Toronto Transit Commission',
                locationName: 'UNION STATION',
                transactionType: 'Fare Payment',
              },
              {
                discriminator: 'Load',
                tapTime: '2026-11-30T09:00:00Z',
                loadAmount: 2000,
                newEpurseBalance: 2780,
                serviceProviderName: 'PRESTO System',
                locationName: 'PRESTO App',
                transactionType: 'Instant Load',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'rider@example.com',
        password: 'password123',
        limit: 200,
      }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe(
      'no-store, no-cache, must-revalidate, private',
    );
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');

    // Verify offline_access was never requested
    expect(seenScopes.length).toBe(2);
    for (const s of seenScopes) {
      expect(s).not.toContain('offline_access');
    }

    const data = (await res.json()) as {
      cards: Array<{ dpan: string; balanceCents: number | null }>;
      events: Array<{ category: string; amountCents: number; location: string }>;
      syncedAt: string;
    };

    expect(seenUrls).toHaveLength(6);
    expect(data.cards).toHaveLength(1);
    expect(data.cards[0].dpan).toBe('dpan-123');
    // Balance backfilled from latest event
    expect(data.cards[0].balanceCents).toBe(2450);

    expect(data.events).toHaveLength(2);
    expect(data.events[0].category).toBe('ride');
    expect(data.events[0].location).toBe('UNION STATION');
    expect(data.events[0].amountCents).toBe(330);
    expect(data.events[1].category).toBe('load');
    expect(data.events[1].amountCents).toBe(2000);
  });

  it('supplies fallback fpan on v3-exact, omits missing fpan on fallback, and handles 204 cleanly', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-nofpan'] });
    const capturedInputs: Array<Record<string, unknown>> = [];

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-nofpan',
                  versionNbr: 2,
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          mediaInput: Record<string, unknown>;
        };
        capturedInputs.push(body.mediaInput);
        if (capturedInputs.length === 1) {
          return new Response(
            JSON.stringify({ message: 'ExpressionValueEvaluationFailure' }),
            { status: 500 },
          );
        }
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    expect(capturedInputs).toHaveLength(2);
    expect(capturedInputs[0]).toEqual({
      dpan: 'dpan-nofpan',
      fpan: 'dpan-nofpan',
      versionNbr: '0',
      mediaType: 'CRDNC',
    });
    expect(capturedInputs[1]).toEqual({
      dpan: 'dpan-nofpan',
      versionNbr: '2',
      mediaType: 'CRDNC',
    });
    const data = (await res.json()) as { cards: unknown[]; events: unknown[] };
    expect(data.cards).toHaveLength(1);
    expect(data.events).toEqual([]);
  });

  it('falls back to v4/media/getEvents when v3 returns 500 ExpressionValueEvaluationFailure', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-123'] });

    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-123',
                  fpan: '31240100001234004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            statusCode: 500,
            message: 'ExpressionValueEvaluationFailure',
          }),
          { status: 500 },
        );
      }
      if (url.endsWith('/v4/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T14:20:00Z',
                tripPrice: 330,
                newEpurseBalance: 1950,
                serviceProviderName: 'Toronto Transit Commission',
                locationName: 'ST GEORGE STATION',
                transactionType: 'Fare Payment',
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      cards: Array<{ balanceCents: number | null }>;
      events: Array<{ location: string; amountCents: number }>;
    };
    expect(data.cards[0].balanceCents).toBe(1950);
    expect(data.events).toHaveLength(1);
    expect(data.events[0].location).toBe('ST GEORGE STATION');
    expect(data.events[0].amountCents).toBe(330);
  });

  it('keeps active card events when another card fails getEvents (Promise.allSettled)', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-bad', 'dpan-good'] });

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              { mediaInfo: { dpan: 'dpan-bad', mediaStatus: 'INACTIVE' } },
              {
                mediaInfo: {
                  dpan: 'dpan-good',
                  fpan: '31240100001234004',
                  mediaStatus: 'ACTIVE',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (
        url.endsWith('/v3/media/getEvents') ||
        url.endsWith('/v4/media/getEvents') ||
        url.endsWith('/v4/media/getTransactions')
      ) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          mediaInput: { dpan: string };
        };
        if (body.mediaInput.dpan === 'dpan-bad') {
          return new Response(JSON.stringify({ reason: 'Inactive media' }), {
            status: 400,
          });
        }
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-02T10:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 1200,
                serviceProviderName: 'Toronto Transit Commission',
                locationName: 'SPADINA STATION',
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      cards: unknown[];
      events: Array<{ cardId: string; location: string }>;
    };
    expect(data.cards).toHaveLength(2);
    expect(data.events).toHaveLength(1);
    expect(data.events[0].cardId).toBe('dpan-good');
    expect(data.events[0].location).toBe('SPADINA STATION');
  });

  it('returns 502 EVENTS_FETCH_FAILED with attempt summaries and PII-free schema keys when all strategies fail', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-secret-id'] });

    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-secret-id',
                  fpan: '31240199998888004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({ message: 'ExpressionValueEvaluationFailure' }),
          { status: 500 },
        );
      }
      if (url.endsWith('/v4/media/getEvents')) {
        return new Response(
          JSON.stringify({ reason: 'Resource not found' }),
          { status: 404 },
        );
      }
      if (url.endsWith('/v4/media/getTransactions')) {
        return new Response(
          JSON.stringify({ reason: 'Invalid request' }),
          { status: 400 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'sensitive-rider@example.com',
        password: 'super-secret-password',
      }),
      mockFetch,
    );

    expect(res.status).toBe(502);
    const data = (await res.json()) as { code: string; error: string };
    expect(data.code).toBe('EVENTS_FETCH_FAILED');
    expect(data.error).toContain('v3-exact: HTTP 500 ExpressionValueEvaluationFailure');
    expect(data.error).toContain('v4-events: HTTP 404 Resource not found');
    expect(data.error).toContain('v4-transactions: HTTP 400 Invalid request');
    expect(data.error).toContain('card schema: type=CRDNC status=ACTIVE hasDpan=true hasFpan=true');
    expect(data.error).toContain('keys=[dpan,fpan,mediaStatus,mediaType]');

    // Confirm zero PII/credentials leaked
    expect(data.error).not.toContain('31240199998888004');
    expect(data.error).not.toContain('dpan-secret-id');
    expect(data.error).not.toContain('sensitive-rider@example.com');
    expect(data.error).not.toContain('super-secret-password');
    expect(data.error).not.toContain(accessToken);
  });

  it('returns 401 on invalid credentials without retrying', async () => {
    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(
          JSON.stringify({
            status: '400',
            message: 'Invalid email address or password.',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'wrong' }),
      mockFetch,
    );

    expect(res.status).toBe(401);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    const data = (await res.json()) as { code: string; error: string };
    expect(data.code).toBe('INVALID_CREDENTIALS');
    expect(data.error).toContain('Invalid email address or password');
  });

  it('returns 422 MFA_REQUIRED when /confirmed does not return an authorization code', async () => {
    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        // B2C returns an interactive MFA page instead of a redirect with ?code=
        return new Response('<html>MFA verification required</html>', {
          status: 200,
        });
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'mfa@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(422);
    const data = (await res.json()) as { code: string };
    expect(data.code).toBe('MFA_REQUIRED');
  });

  it('follows multi-hop same-origin B2C redirects with updated cookies until authorization code arrives', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-hop-1'] });
    const seenConfirmedCookies: string[] = [];

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          {
            status: 200,
            headers: [['Set-Cookie', 'x-ms-cpim-trans=hop0; Path=/; HttpOnly']],
          },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        seenConfirmedCookies.push(new Headers(init?.headers).get('Cookie') || '');
        return new Response(null, {
          status: 302,
          headers: [
            [
              'Location',
              'https://prestocardprodb2c.b2clogin.com/b2cprestocard.net/B2C_1A_Mobile_Signinup/api/CombinedSigninAndSignup/continue?tx=tx2',
            ],
            ['Set-Cookie', 'x-ms-cpim-sso=hop2cookie; Path=/; HttpOnly'],
            ['Set-Cookie', 'clearedCookie=; Max-Age=0; Path=/'],
          ],
        });
      }
      if (url.includes('/CombinedSigninAndSignup/continue?tx=tx2')) {
        seenConfirmedCookies.push(new Headers(init?.headers).get('Cookie') || '');
        return new Response(null, {
          status: 302,
          headers: {
            Location:
              'msauth://com.metrolinx.presto.android.consumerapp/uM0KHYczyyjCulP7q1d83n4icUM%3D?code=auth-code-hop2',
          },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        const bodyParams = new URLSearchParams(String(init?.body || ''));
        expect(bodyParams.get('code')).toBe('auth-code-hop2');
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-hop-1',
                  fpan: '31240100001234004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T15:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 2000,
                serviceProviderId: 11,
                locationName: 'ST GEORGE STATION',
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    expect(seenConfirmedCookies).toHaveLength(2);
    expect(seenConfirmedCookies[1]).toContain('x-ms-cpim-sso=hop2cookie');
    expect(seenConfirmedCookies[1]).not.toContain('clearedCookie');
    const data = (await res.json()) as {
      events: Array<{ location: string }>;
    };
    expect(data.events[0].location).toBe('ST GEORGE STATION');
  });

  it('classifies non-MFA B2C interstitials as PRESTO_AUTH_STEP_REQUIRED with PII-free details', async () => {
    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(
          `<html><head><title>Accept Terms</title></head><body><script>var SETTINGS = {"api":"SelfAsserted","remoteResource":"https://b2clogin.prestoprod.net/en/terms","csrf":"secret-csrf-xyz","transId":"secret-tx-xyz"};</script><div>Error AADB2C90205 occurred</div></body></html>`,
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'sensitive-rider@example.com',
        password: 'super-secret-password',
      }),
      mockFetch,
    );

    expect(res.status).toBe(422);
    const data = (await res.json()) as { code: string; error: string };
    expect(data.code).toBe('PRESTO_AUTH_STEP_REQUIRED');
    expect(data.error).toContain('step=SelfAsserted');
    expect(data.error).toContain('page=/en/terms');
    expect(data.error).toContain('code=AADB2C90205');
    expect(data.error).not.toContain('secret-csrf-xyz');
    expect(data.error).not.toContain('secret-tx-xyz');
    expect(data.error).not.toContain('sensitive-rider@example.com');
    expect(data.error).not.toContain('super-secret-password');
  });

  it('includes step and page diagnostics when B2C returns a real PhoneFactor MFA page', async () => {
    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(
          `<html><script>var SETTINGS = {"api":"PhoneFactor","remoteResource":"https://b2clogin.prestoprod.net/en/mfa","csrf":"secret-csrf"};</script></html>`,
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'mfa@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(422);
    const data = (await res.json()) as { code: string; error: string };
    expect(data.code).toBe('MFA_REQUIRED');
    expect(data.error).toContain('step=PhoneFactor');
    expect(data.error).toContain('page=/en/mfa');
    expect(data.error).not.toContain('secret-csrf');
  });

  it('extracts serviceProviderId agency names, tapOn/tapOff locations, route, and redacts PII from rawDetails', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-loc-1'] });

    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-loc-1',
                  fpan: '31240100001111004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T14:20:00Z',
                tripPrice: 625,
                newEpurseBalance: 2100,
                serviceProviderId: 1,
                routeName: 'Lakeshore West',
                origin: { stopName: 'UNION STATION RAIL' },
                destination: { stopName: 'PORT CREDIT GO' },
                dpan: 'dpan-loc-1',
                fpan: '31240100001111004',
                cardNumber: '31240100001111004',
                accountId: 'acct-999',
                email: 'rider@example.com',
              },
              {
                discriminator: 'Usage',
                type: 'Tap Off',
                tapTime: '2026-12-03T09:15:00Z',
                tripPrice: 0,
                newEpurseBalance: 2725,
                serviceProviderId: 11,
                stopName: 'ST PATRICK STATION',
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{
        agency: string;
        location: string;
        tapOnLocation?: string;
        tapOffLocation?: string;
        tapPhase?: string;
        route?: string;
        rawDetails?: Record<string, string>;
      }>;
    };
    expect(data.events).toHaveLength(2);

    const trip = data.events[0];
    expect(trip.agency).toBe('GO Transit');
    expect(trip.tapOnLocation).toBe('UNION STATION RAIL');
    expect(trip.tapOffLocation).toBe('PORT CREDIT GO');
    expect(trip.tapPhase).toBe('trip');
    expect(trip.route).toBe('Lakeshore West');
    expect(trip.location).toBe('UNION STATION RAIL → PORT CREDIT GO');

    const serializedRaw = JSON.stringify(trip.rawDetails ?? {});
    expect(serializedRaw).not.toContain('dpan-loc-1');
    expect(serializedRaw).not.toContain('31240100001111004');
    expect(serializedRaw).not.toContain('acct-999');
    expect(serializedRaw).not.toContain('rider@example.com');

    const tapOff = data.events[1];
    expect(tapOff.agency).toBe('Toronto Transit Commission');
    expect(tapOff.tapOffLocation).toBe('ST PATRICK STATION');
    expect(tapOff.tapPhase).toBe('tap-off');
    expect(tapOff.location).toBe('ST PATRICK STATION');
  });

  it('enriches missing locations via /v3/media/getUsages and stays non-fatal if getUsages returns 500', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-enrich'] });
    let failUsages = false;

    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-enrich',
                  fpan: '31240100002222004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T15:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 1800,
                serviceProviderId: 11,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getUsages')) {
        if (failUsages) {
          return new Response(JSON.stringify({ message: 'Usages error' }), {
            status: 500,
          });
        }
        return new Response(
          JSON.stringify({
            usageList: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T15:00:02Z',
                serviceProviderId: 11,
                tapOnLocation: 'SPADINA STATION',
                tapOffLocation: 'OSSINGTON STATION',
                route: 'Line 2 Bloor-Danforth',
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const okRes = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );
    expect(okRes.status).toBe(200);
    const okData = (await okRes.json()) as {
      events: Array<{
        agency: string;
        location: string;
        tapOnLocation?: string;
        tapOffLocation?: string;
        tapPhase?: string;
        route?: string;
      }>;
    };
    expect(okData.events).toHaveLength(1);
    expect(okData.events[0].agency).toBe('Toronto Transit Commission');
    expect(okData.events[0].tapOnLocation).toBe('SPADINA STATION');
    expect(okData.events[0].tapOffLocation).toBe('OSSINGTON STATION');
    expect(okData.events[0].tapPhase).toBe('trip');
    expect(okData.events[0].route).toBe('Line 2 Bloor-Danforth');
    expect(okData.events[0].location).toBe('SPADINA STATION → OSSINGTON STATION');

    failUsages = true;
    const resilientRes = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );
    expect(resilientRes.status).toBe(200);
    const resilientData = (await resilientRes.json()) as {
      events: Array<{
        agency: string;
        location: string;
        tapOnLocation?: string | null;
      }>;
    };
    expect(resilientData.events).toHaveLength(1);
    expect(resilientData.events[0].agency).toBe('Toronto Transit Commission');
    expect(resilientData.events[0].tapOnLocation).toBeNull();
  });

  it('paginates backwards via endTime cursor with whole-second boundary retry and zero duplicates', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-page-1'] });
    const page1Events = Array.from({ length: 50 }, (_, i) => ({
      discriminator: 'Usage',
      tapTime: new Date(
        Date.UTC(2026, 11, 4, 12, 0, 0) - i * 3_600_000,
      ).toISOString(),
      tripPrice: 330,
      newEpurseBalance: 5000 - i * 10,
      serviceProviderId: 11,
      locationName: `STATION ${i + 1}`,
    }));
    const page2Events = Array.from({ length: 25 }, (_, i) => ({
      discriminator: 'Usage',
      tapTime: new Date(
        Date.UTC(2026, 11, 4, 12, 0, 0) - (50 + i) * 3_600_000,
      ).toISOString(),
      tripPrice: 330,
      newEpurseBalance: 4500 - i * 10,
      serviceProviderId: 11,
      locationName: `STATION ${51 + i}`,
    }));
    const page1BoundaryMsMinus1 = new Date(
      Date.parse(page1Events[49].tapTime) - 1,
    ).toISOString();

    const requestedEndTimes: string[] = [];
    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-page-1',
                  fpan: '31240100003333004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          endTime: string;
        };
        requestedEndTimes.push(body.endTime);
        if (body.endTime === '2040-01-01T00:00:00Z') {
          return new Response(JSON.stringify({ events: page1Events }), {
            status: 200,
          });
        }
        // Simulate whole-second rounding on first -1ms probe after page 1
        if (body.endTime === page1BoundaryMsMinus1) {
          return new Response(
            JSON.stringify({ events: [page1Events[49]] }),
            { status: 200 },
          );
        }
        const cutoff = Date.parse(body.endTime);
        return new Response(
          JSON.stringify({
            events: page2Events.filter((e) => Date.parse(e.tapTime) <= cutoff),
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v4/media/getEvents')) {
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{ location: string }>;
      meta?: { pagesFetched: number; hasMore: boolean };
    };
    expect(data.events).toHaveLength(75);
    expect(requestedEndTimes).toHaveLength(4);
    expect(requestedEndTimes[1]).toBe(page1BoundaryMsMinus1);
    expect(requestedEndTimes[2]).toMatch(/\.000Z$/);
    expect(data.meta?.pagesFetched).toBeGreaterThanOrEqual(4);
    expect(data.meta?.hasMore).toBe(false);
  });

  it('paginates via continuationToken when returned by PRESTO', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-tok-1'] });
    const seenTokens: Array<string | undefined> = [];

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-tok-1',
                  fpan: '31240100004444004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          continuationToken?: string;
        };
        seenTokens.push(body.continuationToken);
        if (!body.continuationToken) {
          return new Response(
            JSON.stringify({
              continuationToken: 'tok-2',
              events: [
                {
                  discriminator: 'Usage',
                  tapTime: '2026-12-03T12:00:00Z',
                  tripPrice: 330,
                  newEpurseBalance: 2000,
                  serviceProviderId: 11,
                  locationName: 'ST GEORGE STATION',
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-11-28T10:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 2330,
                serviceProviderId: 11,
                locationName: 'BAY STATION',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v4/media/getEvents')) {
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{ location: string }>;
    };
    expect(seenTokens).toEqual([undefined, 'tok-2']);
    expect(data.events.map((e) => e.location)).toEqual([
      'ST GEORGE STATION',
      'BAY STATION',
    ]);
  });

  it('runs non-fatal v4/media/getEvents historical backfill past v3 mobile window', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-hist-1'] });
    const recent20 = Array.from({ length: 20 }, (_, i) => ({
      discriminator: 'Usage',
      tapTime: new Date(Date.UTC(2026, 11, 3, 18, 0, 0) - i * 86_400_000).toISOString(),
      tripPrice: 330,
      newEpurseBalance: 4000 - i * 10,
      serviceProviderId: 11,
      locationName: `RECENT ${i + 1}`,
    }));
    let capturedV4EndTime = '';

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-hist-1',
                  fpan: '31240100005555004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          endTime: string;
        };
        if (body.endTime === '2040-01-01T00:00:00Z') {
          return new Response(JSON.stringify({ events: recent20 }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ events: [] }), { status: 200 });
      }
      if (url.endsWith('/v4/media/getEvents')) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          endTime: string;
        };
        capturedV4EndTime = body.endTime;
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                postedDateTime: '2025-08-14T15:10:00Z',
                tripPrice: 330,
                newEpurseBalance: 1500,
                serviceProviderId: 11,
                locationName: 'OLD MUSEUM STATION',
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{ location: string; time: string }>;
    };
    expect(capturedV4EndTime).toBe(
      new Date(Date.parse(recent20[19].tapTime) - 1000).toISOString(),
    );
    expect(data.events).toHaveLength(21);
    expect(data.events[20].location).toBe('OLD MUSEUM STATION');
    expect(data.events[20].time).toBe('2025-08-14T15:10:00Z');
  });

  it('ignores generic description labels and enriches GO Transit trips via /v4/media/getUsages and /v4/media/getUsagesById', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-enrich-v4'] });

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-enrich-v4',
                  fpan: '31240100006666004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T18:00:00Z',
                tripPrice: 625,
                newEpurseBalance: 2500,
                serviceProviderId: 1,
                description: 'Transit Usage',
                usageId: 'usage-go-1',
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-02T09:00:00Z',
                tripPrice: 710,
                newEpurseBalance: 3125,
                serviceProviderId: 1,
                origin: { stopName: 'UNION STATION RAIL' },
                usageId: 'usage-go-42',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getUsages')) {
        return new Response(JSON.stringify({ message: 'Not available on v3' }), {
          status: 500,
        });
      }
      if (url.endsWith('/v4/media/getUsages')) {
        return new Response(
          JSON.stringify({
            usages: [
              {
                discriminator: 'Usage',
                usageId: 'usage-go-1',
                tapTime: '2026-12-03T18:00:10Z',
                serviceProviderId: 1,
                tapOnLocation: 'UNION STATION RAIL',
                tapOffLocation: 'PORT CREDIT GO',
                routeName: 'Lakeshore West',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v4/media/getUsagesById')) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          usageIds?: string[];
        };
        expect(body.usageIds).toContain('usage-go-42');
        return new Response(
          JSON.stringify({
            usages: [
              {
                usageId: 'usage-go-42',
                tapTime: '2026-12-02T09:00:00Z',
                serviceProviderId: 1,
                destination: { stopName: 'OAKVILLE GO' },
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{
        location: string;
        tapOnLocation?: string | null;
        tapOffLocation?: string | null;
        tapPhase?: string | null;
        route?: string | null;
      }>;
    };
    expect(data.events).toHaveLength(2);
    expect(data.events[0].tapOnLocation).toBe('UNION STATION RAIL');
    expect(data.events[0].tapOffLocation).toBe('PORT CREDIT GO');
    expect(data.events[0].tapPhase).toBe('trip');
    expect(data.events[0].route).toBe('Lakeshore West');
    expect(data.events[0].location).toBe('UNION STATION RAIL → PORT CREDIT GO');

    expect(data.events[1].tapOnLocation).toBe('UNION STATION RAIL');
    expect(data.events[1].tapOffLocation).toBe('OAKVILLE GO');
    expect(data.events[1].tapPhase).toBe('trip');
    expect(data.events[1].location).toBe('UNION STATION RAIL → OAKVILLE GO');
  });

  it('resolves numeric stop IDs via STOPS_1 public lookup table with value beating colliding domainValueId', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-stopid-1'] });
    const seenQueryKeys: string[] = [];

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-stopid-1',
                  fpan: '31240100007777004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T16:10:00Z',
                tripPrice: 680,
                newEpurseBalance: 1900,
                serviceProviderId: 1,
                originStopId: 31,
                destinationStopId: 70128,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (
        url.includes('/media/getUsages') ||
        url.includes('/media/getTransactions') ||
        url.endsWith('/v4/media/getEvents')
      ) {
        return new Response(JSON.stringify({ usages: [] }), { status: 200 });
      }
      if (url.endsWith('/atsnewcustomer/v3/domain/queryDomainValues')) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          queryKey?: string;
        };
        if (body.queryKey) seenQueryKeys.push(body.queryKey);
        expect(body.queryKey).toBe('STOPS_1');
        return new Response(
          JSON.stringify({
            domainValues: [
              { domainValueId: 31, value: 999, enLabel: 'Colliding Wrong Stop' },
              { domainValueId: 70127, value: 31, enLabel: 'Mississauga-Lisgar GO' },
              { domainValueId: 70128, value: 37, enLabel: 'Scarborough-Milliken GO' },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
      { staticCatalog: new Map() },
    );

    expect(res.status).toBe(200);
    expect(seenQueryKeys).toEqual(['STOPS_1']);
    const data = (await res.json()) as {
      events: Array<{
        agency: string;
        location: string;
        tapOnLocation?: string;
        tapOffLocation?: string;
        tapPhase?: string;
      }>;
    };
    expect(data.events).toHaveLength(1);
    expect(data.events[0].agency).toBe('GO Transit');
    expect(data.events[0].tapOnLocation).toBe('Mississauga-Lisgar GO');
    expect(data.events[0].tapOffLocation).toBe('Scarborough-Milliken GO');
    expect(data.events[0].tapPhase).toBe('trip');
    expect(data.events[0].location).toBe(
      'Mississauga-Lisgar GO → Scarborough-Milliken GO',
    );
  });

  it('falls back from STOPS_1 to SALES_STOPS_1 when STOPS_1 returns empty', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-stopid-fb'] });
    const seenQueryKeys: string[] = [];

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-stopid-fb',
                  fpan: '31240100007778004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T16:10:00Z',
                tripPrice: 680,
                newEpurseBalance: 1900,
                serviceProviderId: 1,
                originStopId: 101,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (
        url.includes('/media/getUsages') ||
        url.includes('/media/getTransactions') ||
        url.endsWith('/v4/media/getEvents')
      ) {
        return new Response(JSON.stringify({ usages: [] }), { status: 200 });
      }
      if (url.endsWith('/atsnewcustomer/v3/domain/queryDomainValues')) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          queryKey?: string;
        };
        if (body.queryKey) seenQueryKeys.push(body.queryKey);
        if (body.queryKey === 'STOPS_1') {
          return new Response(JSON.stringify({ domainValues: [] }), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({
            domainValues: [
              { domainValueId: 70200, value: 101, enLabel: 'Union Station GO' },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
      { staticCatalog: new Map() },
    );

    expect(res.status).toBe(200);
    expect(seenQueryKeys).toEqual(['STOPS_1', 'SALES_STOPS_1']);
    const data = (await res.json()) as {
      events: Array<{ tapOnLocation?: string; location: string }>;
    };
    expect(data.events[0].tapOnLocation).toBe('Union Station GO');
    expect(data.events[0].location).toBe('Union Station GO');
  });

  it('enriches recent TTC/YRT rides via v4/media/getTransactions (including 2-minute lag) and omits diagnostics when resolved', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-v4tx'] });

    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-v4tx',
                  fpan: '31240100009991004',
                  mediaInstanceId: 'inst-9991',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNCMOB',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T15:06:00Z',
                tripPrice: 0,
                newEpurseBalance: 2450,
                serviceProviderId: 11,
                deviceInfo: { deviceTopology: { locationId: 18511 } },
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T14:34:00Z',
                tripPrice: 330,
                newEpurseBalance: 2450,
                serviceProviderId: 11,
                deviceInfo: { deviceTopology: { locationId: 18510 } },
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T08:31:00Z',
                tripPrice: 400,
                newEpurseBalance: 2780,
                serviceProviderId: 10,
                deviceInfo: { deviceTopology: { locationId: 22101 } },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/media/getUsages')) {
        return new Response(JSON.stringify({ usages: [] }), { status: 200 });
      }
      if (url === 'https://atscustomerciam.prestoprod.net/v4/media/getTransactions') {
        return new Response(JSON.stringify({ reason: 'Not found' }), {
          status: 404,
        });
      }
      if (
        url ===
        'https://api-prod.prestoprod.net/atscustomer-ciam/v4/media/getTransactions'
      ) {
        return new Response(
          JSON.stringify({
            transactions: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T15:06:00Z',
                tripPrice: 0,
                serviceProviderId: 11,
                locationDesc: 'ST GEORGE STATION',
              },
              {
                discriminator: 'Usage',
                postedDateTime: '2026-12-03T14:36:00Z',
                transactionAmount: 330,
                serviceProviderId: 11,
                locationName: 'TMU STATION',
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T08:31:00Z',
                tripPrice: 400,
                serviceProviderId: 10,
                stopName: 'ESNA PARK DR STOP # 1319',
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{ location: string; tapOnLocation?: string; category: string }>;
      meta?: { locationDiagnostics?: string[] };
    };
    expect(data.events.map((e) => e.tapOnLocation)).toEqual([
      'ST GEORGE STATION',
      'TMU STATION',
      'ESNA PARK DR STOP # 1319',
    ]);
    expect(data.events.map((e) => e.category)).toEqual([
      'transfer',
      'ride',
      'ride',
    ]);
    expect(data.meta?.locationDiagnostics).toBeUndefined();
  });

  it('resolves TTC locationId via authenticated STOPS_11 queryDomainValues lookup', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-auth-q'] });

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-auth-q',
                  fpan: '31240100009992004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T15:06:00Z',
                tripPrice: 330,
                newEpurseBalance: 2100,
                serviceProviderId: 11,
                deviceInfo: {
                  deviceTopology: { locationId: 18511, vehicleId: 1801 },
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (
        url.includes('/media/getUsages') ||
        url.includes('/media/getTransactions') ||
        url.endsWith('/v4/media/getEvents')
      ) {
        return new Response(JSON.stringify({ events: [] }), { status: 200 });
      }
      if (url === 'https://atscustomerciam.prestoprod.net/v3/domain/queryDomainValues') {
        const body = JSON.parse(String(init?.body || '{}')) as {
          queryKey?: string;
        };
        expect(body.queryKey).toBe('STOPS_11');
        return new Response(
          JSON.stringify({
            domainValues: [
              { domainValueId: 9001, value: 18511, enLabel: 'ST GEORGE STATION' },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{ location: string; tapOnLocation?: string }>;
      meta?: { locationDiagnostics?: string[] };
    };
    expect(data.events[0].tapOnLocation).toBe('ST GEORGE STATION');
    expect(data.events[0].location).toBe('ST GEORGE STATION');
    expect(data.meta?.locationDiagnostics).toBeUndefined();
  });

  it('resolves TTC locationId via authenticated domainId 50 lookup when STOPS_11 returns empty', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-auth-d50'] });

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-auth-d50',
                  fpan: '31240100009993004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T15:06:00Z',
                tripPrice: 330,
                newEpurseBalance: 2100,
                serviceProviderId: 11,
                deviceInfo: { deviceTopology: { locationId: 18511 } },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (
        url.includes('/media/getUsages') ||
        url.includes('/media/getTransactions') ||
        url.endsWith('/v4/media/getEvents') ||
        url.endsWith('/domain/queryDomainValues')
      ) {
        return new Response(JSON.stringify({ domainValues: [], events: [] }), {
          status: 200,
        });
      }
      if (url === 'https://atscustomerciam.prestoprod.net/v3/domain/getDomainValues') {
        const body = JSON.parse(String(init?.body || '{}')) as {
          domainId?: number;
          domainValueIds?: number[];
        };
        expect(body.domainId).toBe(50);
        expect(body.domainValueIds).toContain(18511);
        return new Response(
          JSON.stringify({
            domainValues: [
              { domainValueId: 9999, value: 18511, enLabel: 'ST GEORGE STATION' },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{ location: string; tapOnLocation?: string }>;
      meta?: { locationDiagnostics?: string[] };
    };
    expect(data.events[0].tapOnLocation).toBe('ST GEORGE STATION');
    expect(data.events[0].location).toBe('ST GEORGE STATION');
    expect(data.meta?.locationDiagnostics).toBeUndefined();
  });

  it('includes PII-free meta.locationDiagnostics when ride locations remain unresolved', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-secret-diag'] });

    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-secret-diag',
                  fpan: '31240199997777004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T15:06:00Z',
                tripPrice: 330,
                newEpurseBalance: 2100,
                serviceProviderId: 11,
                deviceInfo: { deviceTopology: { locationId: 18511 } },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v4/media/getTransactions')) {
        return new Response(
          JSON.stringify({
            transactions: [
              {
                tapTime: '2026-12-03T15:06:00Z',
                deviceInfo: { deviceTopology: { locationId: 18511 } },
                dpan: 'dpan-secret-diag',
                cardNumber: '31240199997777004',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/domain/')) {
        return new Response(JSON.stringify({ domainValues: [] }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ reason: 'Not found' }), {
        status: 404,
      });
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'private-diag@example.com',
        password: 'super-secret-password',
      }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      meta?: { locationDiagnostics?: string[] };
    };
    expect(data.meta?.locationDiagnostics).toBeDefined();
    expect(data.meta!.locationDiagnostics!.length).toBeGreaterThan(0);
    expect(data.meta!.locationDiagnostics!.length).toBeLessThanOrEqual(12);
    const diagText = data.meta!.locationDiagnostics!.join(' | ');
    expect(diagText).toContain('v4-tx: 200 (1 items, keys=[tapTime,deviceInfo])');
    expect(diagText).not.toContain('dpan-secret-diag');
    expect(diagText).not.toContain('31240199997777004');
    expect(diagText).not.toContain('private-diag@example.com');
    expect(diagText).not.toContain('super-secret-password');
    expect(diagText).not.toContain(accessToken);
    expect(diagText).not.toContain('cardNumber');
  });

  it('includes PII-free warning in meta when one card fails and another succeeds', async () => {
    const accessToken = makeFakeJwt({
      medias: ['dpan-secret-fail', 'dpan-secret-ok'],
    });

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-secret-fail',
                  fpan: '31240111112222004',
                  mediaStatus: 'CANCELLED',
                },
              },
              {
                mediaInfo: {
                  dpan: 'dpan-secret-ok',
                  fpan: '31240188889999004',
                  mediaStatus: 'ACTIVE',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (
        url.endsWith('/v3/media/getEvents') ||
        url.endsWith('/v4/media/getEvents') ||
        url.endsWith('/v4/media/getTransactions')
      ) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          mediaInput: { dpan: string };
        };
        if (body.mediaInput.dpan === 'dpan-secret-fail') {
          return new Response(JSON.stringify({ reason: 'Card inactive' }), {
            status: 400,
          });
        }
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T11:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 1450,
                serviceProviderId: 11,
                locationName: 'UNION STATION',
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'private-user@example.com',
        password: 'super-secret-password',
      }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{ location: string }>;
      meta?: { pagesFetched: number; hasMore: boolean; warnings?: string[] };
    };
    expect(data.events).toHaveLength(1);
    expect(data.meta?.warnings).toEqual([
      'Could not load history for 1 card on this account.',
    ]);
    const serializedMeta = JSON.stringify(data.meta);
    expect(serializedMeta).not.toContain('dpan-secret');
    expect(serializedMeta).not.toContain('312401');
    expect(serializedMeta).not.toContain('private-user@example.com');
    expect(serializedMeta).not.toContain('super-secret-password');
  });

  it('classifies $0.00 transit usages as free transfers while preserving Tap Off, Pass Usage, and Load', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-zero'] });

    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-zero',
                  fpan: '31240100001234004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T15:10:00Z',
                tripPrice: 0,
                newEpurseBalance: 2450,
                serviceProviderId: 11,
                locationName: 'ST GEORGE STATION',
              },
              {
                discriminator: 'Usage',
                type: 'Fare Payment',
                tapTime: '2026-12-03T15:05:00Z',
                tripPrice: '0.0',
                newEpurseBalance: 2450,
                serviceProviderId: 11,
                locationName: 'SPADINA STATION',
              },
              {
                discriminator: 'Usage',
                type: 'Fare Payment',
                tapTime: '2026-12-03T15:00:00Z',
                tripPrice: '$0.00',
                newEpurseBalance: 2450,
                serviceProviderId: 11,
                locationName: 'OSSINGTON STATION',
              },
              {
                discriminator: 'Usage',
                type: 'Tap Off',
                tapTime: '2026-12-03T14:50:00Z',
                tripPrice: 0,
                newEpurseBalance: 2450,
                serviceProviderId: 1,
                locationName: 'EXHIBITION GO',
              },
              {
                discriminator: 'Usage',
                type: 'Pass Usage',
                tapTime: '2026-12-03T14:30:00Z',
                tripPrice: 0,
                newEpurseBalance: 2450,
                serviceProviderId: 11,
                locationName: 'UNION STATION',
              },
              {
                discriminator: 'Load',
                tapTime: '2026-12-03T14:00:00Z',
                loadAmount: 0,
                newEpurseBalance: 2450,
                serviceProviderId: 0,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (
        url.includes('/media/getUsages') ||
        url.includes('/media/getTransactions') ||
        url.includes('/v4/media/getEvents')
      ) {
        return new Response(JSON.stringify({ events: [], usages: [], transactions: [] }), {
          status: 200,
        });
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{
        location: string;
        category: string;
        tapPhase?: string | null;
        amountCents: number | null;
      }>;
    };

    expect(
      data.events.map((e) => ({
        location: e.location,
        category: e.category,
        tapPhase: e.tapPhase ?? null,
        amountCents: e.amountCents,
      })),
    ).toEqual([
      {
        location: 'ST GEORGE STATION',
        category: 'transfer',
        tapPhase: 'tap-on',
        amountCents: 0,
      },
      {
        location: 'SPADINA STATION',
        category: 'transfer',
        tapPhase: 'tap-on',
        amountCents: 0,
      },
      {
        location: 'OSSINGTON STATION',
        category: 'transfer',
        tapPhase: 'tap-on',
        amountCents: 0,
      },
      {
        location: 'EXHIBITION GO',
        category: 'ride',
        tapPhase: 'tap-off',
        amountCents: 0,
      },
      {
        location: 'UNION STATION',
        category: 'ride',
        tapPhase: 'tap-on',
        amountCents: 0,
      },
      {
        location: 'PRESTO Load',
        category: 'load',
        tapPhase: null,
        amountCents: 0,
      },
    ]);
  });

  it('paginates well past the legacy 20-page / 202-event cap via continuationToken', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-deep-25'] });
    const totalPages = 25;
    const perPage = 12;

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-deep-25',
                  fpan: '31240100001234004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(JSON.stringify({ reason: 'Not found' }), {
          status: 404,
        });
      }
      if (url.endsWith('/v4/media/getEvents')) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          continuationToken?: string;
        };
        const pageIndex = body.continuationToken
          ? Number(body.continuationToken.replace('tok-', ''))
          : 0;
        const events = Array.from({ length: perPage }, (_, i) => {
          const seq = pageIndex * perPage + i;
          return {
            discriminator: 'Usage',
            tapTime: new Date(
              Date.UTC(2026, 11, 4, 12, 0, 0) - seq * 3_600_000,
            ).toISOString(),
            tripPrice: 330,
            newEpurseBalance: 9000 - seq * 5,
            serviceProviderId: 11,
            locationName: `STATION ${seq + 1}`,
          };
        });
        const nextTok =
          pageIndex + 1 < totalPages ? `tok-${pageIndex + 1}` : undefined;
        return new Response(
          JSON.stringify({
            ...(nextTok ? { continuationToken: nextTok } : {}),
            events,
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{ location: string }>;
      meta?: { pagesFetched: number; hasMore: boolean };
    };
    expect(data.events).toHaveLength(300);
    expect(data.meta?.pagesFetched).toBe(25);
    expect(data.meta?.hasMore).toBe(false);
  });

  it('promotes cursor step to 1000ms after first boundary repeat so page 3 skips wasted -1ms probe', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-cursor-opt'] });
    const makeEv = (seq: number) => ({
      discriminator: 'Usage',
      tapTime: new Date(
        Date.UTC(2026, 11, 4, 12, 0, 0) - seq * 3_600_000,
      ).toISOString(),
      tripPrice: 330,
      newEpurseBalance: 8000 - seq * 10,
      serviceProviderId: 11,
      locationName: `STOP ${seq + 1}`,
    });

    const page1 = Array.from({ length: 50 }, (_, i) => makeEv(i));
    const page2 = Array.from({ length: 25 }, (_, i) => makeEv(50 + i));
    const page3 = Array.from({ length: 10 }, (_, i) => makeEv(75 + i));
    const page1EndMinus1ms = new Date(
      Date.parse(page1[49].tapTime) - 1,
    ).toISOString();
    const page1EndMinus1000ms = new Date(
      Date.parse(page1[49].tapTime) - 1000,
    ).toISOString();
    const page2EndMinus1000ms = new Date(
      Date.parse(page2[24].tapTime) - 1000,
    ).toISOString();

    const requestedEndTimes: string[] = [];
    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-cursor-opt',
                  fpan: '31240100001234004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(JSON.stringify({ reason: 'Not found' }), {
          status: 404,
        });
      }
      if (url.endsWith('/v4/media/getEvents')) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          endTime: string;
        };
        requestedEndTimes.push(body.endTime);
        if (body.endTime === '2040-01-01T00:00:00Z') {
          return new Response(JSON.stringify({ events: page1 }), {
            status: 200,
          });
        }
        if (body.endTime === page1EndMinus1ms) {
          return new Response(JSON.stringify({ events: [page1[49]] }), {
            status: 200,
          });
        }
        if (body.endTime === page1EndMinus1000ms) {
          return new Response(JSON.stringify({ events: page2 }), {
            status: 200,
          });
        }
        if (body.endTime === page2EndMinus1000ms) {
          return new Response(JSON.stringify({ events: page3 }), {
            status: 200,
          });
        }
        throw new Error(`Unexpected endTime cursor: ${body.endTime}`);
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{ location: string }>;
      meta?: { pagesFetched: number; hasMore: boolean };
    };
    expect(data.events).toHaveLength(85);
    expect(requestedEndTimes).toEqual([
      '2040-01-01T00:00:00Z',
      page1EndMinus1ms,
      page1EndMinus1000ms,
      page2EndMinus1000ms,
    ]);
    expect(data.meta?.hasMore).toBe(false);
  });

  it('streams NDJSON progress and final result or error when stream: true', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-stream-1'] });

    const makeAuthMock = (invalidCreds: boolean) =>
      vi.fn<typeof fetch>(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/oauth2/v2.0/authorize')) {
          return new Response(
            `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
            { status: 200 },
          );
        }
        if (url.includes('/SelfAsserted')) {
          if (invalidCreds) {
            return new Response(
              JSON.stringify({ status: '400', message: 'Wrong password' }),
              { status: 200 },
            );
          }
          return new Response(JSON.stringify({ status: '200' }), {
            status: 200,
          });
        }
        if (url.includes('/CombinedSigninAndSignup/confirmed')) {
          return new Response(null, {
            status: 302,
            headers: { Location: 'msauth://app?code=c1' },
          });
        }
        if (url.includes('/oauth2/v2.0/token')) {
          return new Response(JSON.stringify({ access_token: accessToken }), {
            status: 200,
          });
        }
        if (url.endsWith('/v3/media/get')) {
          return new Response(
            JSON.stringify({
              mediaList: [
                {
                  mediaInfo: {
                    dpan: 'dpan-stream-1',
                    fpan: '31240100001234004',
                    mediaStatus: 'ACTIVE',
                    mediaType: 'CRDNC',
                  },
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url.endsWith('/v3/media/getEvents')) {
          return new Response(
            JSON.stringify({
              events: [
                {
                  discriminator: 'Usage',
                  tapTime: '2026-12-03T10:00:00Z',
                  tripPrice: 330,
                  newEpurseBalance: 1800,
                  serviceProviderId: 11,
                  locationName: 'ST GEORGE STATION',
                },
              ],
            }),
            { status: 200 },
          );
        }
        throw new Error(`Unexpected call: ${url}`);
      });

    const okRes = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'rider@example.com',
        password: 'secret',
        stream: true,
      }),
      makeAuthMock(false),
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('content-type')).toContain('application/x-ndjson');
    expect(okRes.headers.get('cache-control')).toContain('no-store');
    const okLines = (await okRes.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(okLines.length).toBeGreaterThanOrEqual(3);
    expect(okLines[0]).toMatchObject({ type: 'progress', stage: 'auth' });
    expect(
      okLines.some((l) => l.type === 'progress' && l.stage === 'cards'),
    ).toBe(true);
    expect(
      okLines.some((l) => l.type === 'progress' && l.stage === 'pages'),
    ).toBe(true);
    const finalLine = okLines[okLines.length - 1];
    expect(finalLine.type).toBe('result');
    const finalData = finalLine.data as { events: Array<{ location: string }> };
    expect(finalData.events).toHaveLength(1);
    expect(finalData.events[0].location).toBe('ST GEORGE STATION');

    const errRes = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'rider@example.com',
        password: 'wrong',
        stream: true,
      }),
      makeAuthMock(true),
    );
    expect(errRes.status).toBe(200);
    expect(errRes.headers.get('content-type')).toContain('application/x-ndjson');
    const errLines = (await errRes.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    const errLast = errLines[errLines.length - 1];
    expect(errLast).toMatchObject({
      type: 'error',
      status: 401,
      code: 'INVALID_CREDENTIALS',
      error: 'Wrong password',
    });
  });

  it('sends full prestocard.ca getTransactions payload/headers and normalizes numeric transactionType and deductedFare', async () => {
    const accessToken = makeFakeJwt({ medias: ['dpan-tx-full'] });
    let capturedTxHeaders: Headers | null = null;
    let capturedTxBody: Record<string, unknown> | null = null;

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-tx-full',
                  fpan: '31240100001234004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T15:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 2100,
                serviceProviderId: 11,
                deviceInfo: { deviceTopology: { locationId: 18511 } },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/media/getUsages')) {
        return new Response(JSON.stringify({ usages: [] }), { status: 200 });
      }
      if (url === 'https://atscustomerciam.prestoprod.net/v4/media/getTransactions') {
        return new Response(JSON.stringify({ reason: 'Not found' }), {
          status: 404,
        });
      }
      if (
        url ===
        'https://api-prod.prestoprod.net/atscustomer-ciam/v4/media/getTransactions'
      ) {
        capturedTxHeaders = new Headers(init?.headers);
        capturedTxBody = JSON.parse(String(init?.body || '{}')) as Record<
          string,
          unknown
        >;
        return new Response(
          JSON.stringify({
            transactions: [
              {
                discriminator: 'Usage',
                transactionTime: '2026-12-03T15:00:02Z',
                uuid: 'tx-dundas-1',
                serviceProviderName: 'Toronto Transit Commission',
                locationName: 'DUNDAS STATION',
                transactionType: 14,
                tapType: 'TAP_ON',
                tripPrice: 330,
                deductedFare: 330,
                newEpurseBalance: 2100,
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    expect(capturedTxHeaders).not.toBeNull();
    expect(capturedTxHeaders!.get('ChannelType')).toBe('SELF_CUSTOMER_WEBSITE');
    expect(capturedTxHeaders!.get('Accept')).toBe('application/json');
    expect(capturedTxHeaders!.get('Origin')).toBe('https://www.prestocard.ca');
    expect(capturedTxHeaders!.get('Referer')).toBe('https://www.prestocard.ca/');

    expect(capturedTxBody).not.toBeNull();
    expect(capturedTxBody!.language).toBe('EN_CA');
    expect(capturedTxBody!.sortDesc).toBe(true);
    expect(capturedTxBody!.recordsReturned).toBe('100');
    expect(capturedTxBody!.mediaInput).toEqual({
      dpan: 'dpan-tx-full',
      mediaType: 'CRDNC',
    });
    expect(Array.isArray(capturedTxBody!.transactionType)).toBe(true);
    expect(capturedTxBody!.transactionType).toEqual(
      expect.arrayContaining([1, 14, 16]),
    );

    const data = (await res.json()) as {
      events: Array<{
        location: string;
        tapOnLocation?: string | null;
        tapPhase?: string | null;
      }>;
      meta?: { locationDiagnostics?: string[] };
    };
    expect(data.events[0].location).toBe('DUNDAS STATION');
    expect(data.events[0].tapOnLocation).toBe('DUNDAS STATION');
    expect(data.events[0].tapPhase).toBe('tap-on');
    expect(data.meta?.locationDiagnostics).toBeUndefined();

    // Also verify Strategy 4 direct v4/media/getTransactions normalizes numeric transactionType and deductedFare
    const directMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `var SETTINGS = {"transId":"tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf1"};`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=c1' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: accessToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-tx-full',
                  fpan: '31240100001234004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents') || url.endsWith('/v4/media/getEvents')) {
        return new Response(JSON.stringify({ reason: 'Not found' }), {
          status: 404,
        });
      }
      if (url === 'https://atscustomerciam.prestoprod.net/v4/media/getTransactions') {
        return new Response(
          JSON.stringify({
            transactions: [
              {
                discriminator: 'Usage',
                transactionTime: '2026-12-03T16:00:00Z',
                uuid: 'tx-direct-1',
                serviceProviderName: 'Toronto Transit Commission',
                locationName: 'DUNDAS STATION',
                transactionType: 14,
                tapType: 'TAP_ON',
                tripPrice: 330,
                deductedFare: 330,
                newEpurseBalance: 2100,
              },
              {
                discriminator: 'Usage',
                transactionTime: '2026-12-03T17:00:00Z',
                uuid: 'tx-direct-2',
                serviceProviderName: 'Toronto Transit Commission',
                locationName: 'ST GEORGE STATION',
                transactionType: 16,
                tapType: 'TAP_ON',
                tripPrice: 330,
                deductedFare: 0,
                newEpurseBalance: 2100,
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    const directRes = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      directMock,
    );
    expect(directRes.status).toBe(200);
    const directData = (await directRes.json()) as {
      events: Array<{
        type: string;
        category: string;
        amountCents: number | null;
        location: string;
      }>;
    };
    expect(directData.events).toHaveLength(2);
    expect(directData.events[0]).toMatchObject({
      type: 'Transfer',
      category: 'transfer',
      amountCents: 0,
      location: 'ST GEORGE STATION',
    });
    expect(directData.events[1]).toMatchObject({
      type: 'Fare Payment',
      category: 'ride',
      amountCents: 330,
      location: 'DUNDAS STATION',
    });
  });

  it('falls back to CWS web B2C token on HTTP 401 from v4-tx-apim and backfills older identical stopIds', async () => {
    const mobileToken = makeFakeJwt({ medias: ['dpan-cws-1'] });
    const cwsIdToken = makeFakeJwt({ aud: 'cws-web-client' });
    const cwsAuthorizeScopes: string[] = [];
    const cwsTokenScopes: string[] = [];
    const cwsConfirmedUrls: string[] = [];

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const lowerUrl = url.toLowerCase();

      if (lowerUrl.includes('/oauth2/v2.0/authorize')) {
        const parsed = new URL(url);
        const scope = parsed.searchParams.get('scope') || '';
        if (lowerUrl.includes('b2c_1a_registered_user_signin_cws_v1')) {
          cwsAuthorizeScopes.push(scope);
          expect(parsed.searchParams.get('redirect_uri')).toBe(
            'https://prestocard.ca/en/signingin',
          );
          return new Response(
            `var SETTINGS = {"transId":"cws-tx1","hosts":{"policy":"B2C_1A_REGISTERED_USER_SIGNIN_CWS_V1"},"csrf":"cws-csrf"};`,
            { status: 200 },
          );
        }
        return new Response(
          `var SETTINGS = {"transId":"mob-tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"mob-csrf"};`,
          { status: 200 },
        );
      }

      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }

      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        if (lowerUrl.includes('b2c_1a_registered_user_signin_cws_v1')) {
          cwsConfirmedUrls.push(url);
          return new Response(null, {
            status: 302,
            headers: {
              Location: 'https://prestocard.ca/en/signingin?code=cws-code-1',
            },
          });
        }
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=mob-code-1' },
        });
      }

      if (url.includes('/oauth2/v2.0/token')) {
        const params = new URLSearchParams(String(init?.body || ''));
        const scope = params.get('scope') || '';
        if (lowerUrl.includes('b2c_1a_registered_user_signin_cws_v1')) {
          cwsTokenScopes.push(scope);
          expect(params.get('code')).toBe('cws-code-1');
          return new Response(
            JSON.stringify({ id_token: cwsIdToken, token_type: 'Bearer' }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ access_token: mobileToken }), {
          status: 200,
        });
      }

      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-cws-1',
                  fpan: '31240100001234004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-04T09:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 1670,
                serviceProviderId: 11,
                deviceInfo: { deviceTopology: { locationId: 18510 } },
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T18:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 2000,
                serviceProviderId: 11,
                deviceInfo: { deviceTopology: { locationId: 18511 } },
              },
              {
                // Older event outside transaction results — should be backfilled via learned locationId 18510
                discriminator: 'Usage',
                tapTime: '2025-10-15T08:15:00Z',
                tripPrice: 330,
                newEpurseBalance: 4000,
                serviceProviderId: 11,
                deviceInfo: { deviceTopology: { locationId: 18510 } },
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.endsWith('/v4/media/getEvents')) {
        return new Response(JSON.stringify({ events: [] }), { status: 200 });
      }

      if (url.includes('/media/getUsages')) {
        return new Response(JSON.stringify({ usages: [] }), { status: 200 });
      }

      if (url === 'https://atscustomerciam.prestoprod.net/v4/media/getTransactions') {
        return new Response(JSON.stringify({ reason: 'Not found' }), {
          status: 404,
        });
      }

      if (
        url ===
        'https://api-prod.prestoprod.net/atscustomer-ciam/v4/media/getTransactions'
      ) {
        const headers = new Headers(init?.headers);
        const auth = headers.get('Authorization');
        if (auth === `Bearer ${mobileToken}`) {
          return new Response(JSON.stringify({ reason: 'Invalid token' }), {
            status: 401,
          });
        }
        expect(auth).toBe(`Bearer ${cwsIdToken}`);
        expect(headers.get('ChannelType')).toBe('SELF_CUSTOMER_WEBSITE');
        const body = JSON.parse(String(init?.body || '{}')) as {
          continuationToken?: string;
        };
        if (!body.continuationToken) {
          return new Response(
            JSON.stringify({
              continuationToken: 'cws-page-2',
              transactions: [
                {
                  discriminator: 'Usage',
                  transactionTime: '2026-12-04T09:00:05Z',
                  uuid: 'cws-tx-1',
                  serviceProviderName: 'Toronto Transit Commission',
                  locationName: 'DUNDAS STATION',
                  transactionType: 14,
                  tapType: 'TAP_ON',
                  deductedFare: 330,
                  newEpurseBalance: 1670,
                },
              ],
            }),
            { status: 200 },
          );
        }
        expect(body.continuationToken).toBe('cws-page-2');
        return new Response(
          JSON.stringify({
            transactions: [
              {
                discriminator: 'Usage',
                transactionTime: '2026-12-03T18:00:03Z',
                uuid: 'cws-tx-2',
                serviceProviderName: 'Toronto Transit Commission',
                locationName: 'ST GEORGE STATION',
                transactionType: 14,
                tapType: 'TAP_ON',
                deductedFare: 330,
                newEpurseBalance: 2000,
              },
            ],
          }),
          { status: 200 },
        );
      }

      throw new Error(`Unexpected call: ${url}`);
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({ email: 'rider@example.com', password: 'secret' }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    expect(cwsAuthorizeScopes).toEqual(['openid profile']);
    expect(cwsTokenScopes).toEqual(['openid profile']);
    expect(cwsAuthorizeScopes[0]).not.toContain('offline_access');
    expect(cwsTokenScopes[0]).not.toContain('offline_access');
    expect(cwsConfirmedUrls[0]).toContain('rememberMe=false');

    const data = (await res.json()) as {
      events: Array<{
        location: string;
        tapOnLocation?: string | null;
        time: string;
      }>;
      meta?: { locationDiagnostics?: string[] };
    };
    expect(data.events).toHaveLength(3);
    expect(data.events.map((e) => e.location)).toEqual([
      'DUNDAS STATION',
      'ST GEORGE STATION',
      'DUNDAS STATION',
    ]);
    expect(data.events.map((e) => e.tapOnLocation)).toEqual([
      'DUNDAS STATION',
      'ST GEORGE STATION',
      'DUNDAS STATION',
    ]);
    expect(data.meta?.locationDiagnostics).toBeUndefined();
  });

  it('stays non-fatal when v4-tx-apim returns 401 and CWS auth encounters MFA', async () => {
    const mobileToken = makeFakeJwt({ medias: ['dpan-cws-mfa'] });

    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      const lowerUrl = url.toLowerCase();

      if (lowerUrl.includes('/oauth2/v2.0/authorize')) {
        if (lowerUrl.includes('b2c_1a_registered_user_signin_cws_v1')) {
          return new Response(
            `var SETTINGS = {"transId":"cws-tx-mfa","hosts":{"policy":"B2C_1A_REGISTERED_USER_SIGNIN_CWS_V1"},"csrf":"cws-csrf"};`,
            { status: 200 },
          );
        }
        return new Response(
          `var SETTINGS = {"transId":"mob-tx1","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"mob-csrf"};`,
          { status: 200 },
        );
      }

      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }

      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        if (lowerUrl.includes('b2c_1a_registered_user_signin_cws_v1')) {
          return new Response(
            '<html><title>Multi-Factor Verification</title><div>Enter your one-time verification code (MFA)</div></html>',
            { status: 200 },
          );
        }
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=mob-code-1' },
        });
      }

      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: mobileToken }), {
          status: 200,
        });
      }

      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-cws-mfa',
                  fpan: '31240100001234004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T15:06:00Z',
                tripPrice: 330,
                newEpurseBalance: 2100,
                serviceProviderId: 11,
                deviceInfo: { deviceTopology: { locationId: 18511 } },
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (
        url ===
        'https://api-prod.prestoprod.net/atscustomer-ciam/v4/media/getTransactions'
      ) {
        return new Response(JSON.stringify({ reason: 'Invalid token' }), {
          status: 401,
        });
      }

      if (url.includes('/domain/')) {
        return new Response(JSON.stringify({ domainValues: [] }), {
          status: 200,
        });
      }

      return new Response(JSON.stringify({ reason: 'Not found' }), {
        status: 404,
      });
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'cws-mfa@example.com',
        password: 'super-secret-password',
      }),
      mockFetch,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{ agency: string; location: string }>;
      meta?: { locationDiagnostics?: string[] };
    };
    expect(data.events).toHaveLength(1);
    expect(data.events[0].agency).toBe('Toronto Transit Commission');
    expect(data.meta?.locationDiagnostics).toContain('cws-auth: mfa-required');
    const diagText = (data.meta?.locationDiagnostics ?? []).join(' | ');
    expect(diagText).not.toContain('cws-mfa@example.com');
    expect(diagText).not.toContain('super-secret-password');
    expect(diagText).not.toContain(mobileToken);
  });

  it('retains priority rawDetails keys past 40-field cap and preserves non-zero vehicleId/locationId on usage merge', async () => {
    const mobileToken = makeFakeJwt({
      medias: [JSON.stringify({ mediaId: 'dpan-wide' })],
      exp: Math.floor(Date.now() / 1000) + 3600,
    });

    const extraNoiseFields: Record<string, string> = {};
    for (let i = 1; i <= 45; i += 1) {
      extraNoiseFields[`noiseField_${String(i).padStart(2, '0')}`] =
        `val-${i}`;
    }

    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `<html><script>var SETTINGS = {"transId":"tx-wide","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf-wide"};</script></html>`,
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=code-wide' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: mobileToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-wide',
                  fpan: '31240100001234004',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T15:06:00Z',
                tripPrice: 330,
                newEpurseBalance: 2100,
                serviceProviderId: 11,
                ...extraNoiseFields,
                deviceInfo: {
                  deviceTopology: {
                    locationId: 18511,
                    vehicleId: 4512,
                  },
                },
                transitMode: 4,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getUsages')) {
        return new Response(
          JSON.stringify({
            usages: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T15:06:00Z',
                tripPrice: 330,
                newEpurseBalance: 2100,
                serviceProviderName: 'Toronto Transit Commission',
                locationName: 'KING ST W AT SPADINA AVE',
                deviceInfo: {
                  deviceTopology: {
                    locationId: 0,
                    vehicleId: 0,
                  },
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/domain/')) {
        return new Response(JSON.stringify({ domainValues: [] }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ usages: [], transactions: [] }), {
        status: 200,
      });
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'rider@example.com',
        password: 'password123',
      }),
      mockFetch,
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{
        location: string;
        rawDetails?: Record<string, string>;
      }>;
    };
    expect(data.events).toHaveLength(1);
    expect(data.events[0].location).toBe('KING ST W AT SPADINA AVE');
    expect(
      data.events[0].rawDetails?.['deviceInfo.deviceTopology.locationId'],
    ).toBe('18511');
    expect(
      data.events[0].rawDetails?.['deviceInfo.deviceTopology.vehicleId'],
    ).toBe('4512');
    expect(data.events[0].rawDetails?.transitMode).toBe('4');
  });

  it('extracts route from deviceInfo.deviceTopology.routeName and routeNo while ignoring 0 placeholders', async () => {
    const mobileToken = makeFakeJwt({
      medias: [JSON.stringify({ mediaId: 'dpan-route' })],
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          '<script>var SETTINGS = {"transId":"tx-route","csrf":"csrf-route","hosts":{"policy":"B2C_1A_MOBILE_SIGNINUP"}};</script>',
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=code-route' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: mobileToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-route',
                  fpan: '31240100001234005',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T16:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 1800,
                serviceProviderName: 'Toronto Transit Commission',
                locationName: 'KING ST W AT SPADINA AVE',
                routeName: '0',
                deviceInfo: {
                  deviceTopology: {
                    routeName: '504 KING',
                    vehicleId: 4512,
                  },
                },
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T18:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 1470,
                serviceProviderName: 'Toronto Transit Commission',
                locationName: 'DUFFERIN ST AT QUEEN ST W',
                routeNo: '29 DUFFERIN',
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T19:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 1140,
                serviceProviderName: 'Toronto Transit Commission',
                locationName: 'QUEEN ST W AT SPADINA AVE',
                routeNumber: '0',
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ usages: [], transactions: [] }), {
        status: 200,
      });
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'rider@example.com',
        password: 'password123',
      }),
      mockFetch,
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{ route: string | null; location: string }>;
    };
    expect(data.events.map((e) => e.route)).toEqual([
      null,
      '29 DUFFERIN',
      '504 KING',
    ]);
  });

  it('isolates auth stop maps per serviceProviderId, matches signed usage amounts, and extracts regex route fields without false *Code matches', async () => {
    const mobileToken = makeFakeJwt({
      medias: [JSON.stringify({ mediaId: 'dpan-iso' })],
      exp: Math.floor(Date.now() / 1000) + 3600,
    });

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          '<script>var SETTINGS = {"transId":"tx-iso","csrf":"csrf-iso","hosts":{"policy":"B2C_1A_MOBILE_SIGNINUP"}};</script>',
          { status: 200 },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), { status: 200 });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'msauth://app?code=code-iso' },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: mobileToken }), {
          status: 200,
        });
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: 'dpan-iso',
                  fpan: '31240100001234009',
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return new Response(
          JSON.stringify({
            events: [
              // 1. Overlapping numeric locationId 5001 across TTC (spId 11), MiWay (spId 6), GO (spId 1)
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T12:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 2500,
                serviceProviderId: 11,
                deviceInfo: {
                  deviceTopology: { locationId: 5001, vehicleId: 6201 },
                },
                declineCode: '05',
                onlineCode: '99',
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T13:00:00Z',
                tripPrice: 340,
                newEpurseBalance: 2160,
                serviceProviderId: 6,
                deviceInfo: { deviceTopology: { locationId: 5001 } },
                tripRouteShortName: '26 BURNHAMTHORPE',
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T14:00:00Z',
                tripPrice: 550,
                newEpurseBalance: 1610,
                serviceProviderId: 1,
                deviceInfo: { deviceTopology: { locationId: 5001 } },
                transitLineLabel: '40 HAMILTON/RICHMOND HILL',
              },
              // 2. Generic TTC location matched >60s away by signed negative amount (-330 vs 330)
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T16:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 1280,
                serviceProviderId: 11,
                deviceInfo: { deviceTopology: { locationId: 0 } },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getUsages')) {
        return new Response(
          JSON.stringify({
            usages: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T16:02:00Z',
                amount: -330,
                serviceProviderId: 11,
                locationName: 'KIPLING AVE AT DIXON RD',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === 'https://api-prod.prestoprod.net/atsnewcustomer/v3/domain/queryDomainValues') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          queryKey?: string;
        };
        if (body.queryKey === 'STOPS_1') {
          return new Response(
            JSON.stringify({
              domainValues: [
                {
                  domainValueId: 5001,
                  value: 5001,
                  enLabel: 'SQUARE ONE GO',
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ domainValues: [] }), {
          status: 200,
        });
      }
      if (url === 'https://atscustomerciam.prestoprod.net/v3/domain/queryDomainValues') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          queryKey?: string;
        };
        if (body.queryKey === 'STOPS_11') {
          return new Response(
            JSON.stringify({
              domainValues: [
                {
                  domainValueId: 5001,
                  value: 5001,
                  enLabel: 'KEELE ST AT FINCH AVE W',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (body.queryKey === 'STOPS_6') {
          return new Response(
            JSON.stringify({
              domainValues: [
                {
                  domainValueId: 5001,
                  value: 5001,
                  enLabel: 'BURNHAMTHORPE RD AT HURONTARIO ST',
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ domainValues: [] }), {
          status: 200,
        });
      }
      if (url.includes('/domain/')) {
        return new Response(JSON.stringify({ domainValues: [] }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ usages: [], transactions: [] }), {
        status: 200,
      });
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'rider@example.com',
        password: 'password123',
      }),
      mockFetch,
      { staticCatalog: new Map() },
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{
        agency: string;
        location: string;
        route: string | null;
      }>;
    };

    // Normalized events sorted newest-first
    expect(data.events.map((e) => [e.agency, e.location, e.route])).toEqual([
      ['Toronto Transit Commission', 'KIPLING AVE AT DIXON RD', null],
      ['GO Transit', 'SQUARE ONE GO', '40 HAMILTON/RICHMOND HILL'],
      ['MiWay', 'BURNHAMTHORPE RD AT HURONTARIO ST', '26 BURNHAMTHORPE'],
      ['Toronto Transit Commission', 'KEELE ST AT FINCH AVE W', null],
    ]);
  });
});

describe('bundled static JSON & in-memory stop catalog', () => {
  function makeB2cFetch(
    emailTag: string,
    cardFpan: string,
    handlers: {
      onGetEvents: () => Response | Promise<Response>;
      onGetUsages?: () => Response | Promise<Response>;
      onGetTransactions?: () => Response | Promise<Response>;
      onQueryDomainValues?: (
        url: string,
        queryKey: string | undefined,
      ) => Response | Promise<Response>;
      onGetDomainValues?: (
        domainId: number | undefined,
        ids: number[],
      ) => Response | Promise<Response>;
    },
  ) {
    const accessToken = makeFakeJwt({
      medias: [JSON.stringify({ mediaId: `dpan-${emailTag}` })],
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    const enrichmentCalls: string[] = [];

    const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.includes('/oauth2/v2.0/authorize')) {
        return new Response(
          `<html><script>var SETTINGS = {"transId":"StateProperties=tx-${emailTag}","hosts":{"policy":"B2C_1A_Mobile_Signinup"},"csrf":"csrf-${emailTag}"};</script></html>`,
          {
            status: 200,
            headers: [
              ['Content-Type', 'text/html'],
              ['Set-Cookie', `x-ms-cpim-trans=tx-${emailTag}; Path=/; HttpOnly`],
            ],
          },
        );
      }
      if (url.includes('/SelfAsserted')) {
        return new Response(JSON.stringify({ status: '200' }), {
          status: 200,
          headers: [['Content-Type', 'application/json']],
        });
      }
      if (url.includes('/CombinedSigninAndSignup/confirmed')) {
        return new Response(null, {
          status: 302,
          headers: {
            Location: `msauth://com.metrolinx.presto.android.consumerapp/uM0KHYczyyjCulP7q1d83n4icUM%3D?code=code-${emailTag}&state=s1`,
          },
        });
      }
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(
          JSON.stringify({
            access_token: accessToken,
            token_type: 'Bearer',
            expires_in: 3600,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/v3/media/get')) {
        return new Response(
          JSON.stringify({
            mediaList: [
              {
                mediaInfo: {
                  dpan: `dpan-${emailTag}`,
                  fpan: cardFpan,
                  visibleCardNumber: cardFpan,
                  mediaStatus: 'ACTIVE',
                  mediaType: 'CRDNC',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/v3/media/getEvents')) {
        return handlers.onGetEvents();
      }
      if (url.includes('/getUsages')) {
        enrichmentCalls.push(url);
        return handlers.onGetUsages
          ? handlers.onGetUsages()
          : new Response(JSON.stringify({ usages: [] }), { status: 200 });
      }
      if (url.includes('/getTransactions')) {
        enrichmentCalls.push(url);
        return handlers.onGetTransactions
          ? handlers.onGetTransactions()
          : new Response(JSON.stringify({ transactions: [] }), { status: 200 });
      }
      if (url.includes('/domain/queryDomainValues')) {
        enrichmentCalls.push(url);
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          queryKey?: string;
        };
        return handlers.onQueryDomainValues
          ? handlers.onQueryDomainValues(url, body.queryKey)
          : new Response(JSON.stringify({ domainValues: [] }), { status: 200 });
      }
      if (url.includes('/domain/getDomainValues')) {
        enrichmentCalls.push(url);
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          domainId?: number;
          domainValueIds?: number[];
          ids?: number[];
        };
        const ids = body.domainValueIds ?? body.ids ?? [];
        return handlers.onGetDomainValues
          ? handlers.onGetDomainValues(body.domainId, ids)
          : new Response(JSON.stringify({ domainValues: [] }), { status: 200 });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    return { fetchImpl, enrichmentCalls };
  }

  it('resolves GO Transit and UP Express stop IDs directly from bundled api/prestoStopCatalog.json on a cold isolate with zero upstream enrichment calls', async () => {
    clearStopLookupCacheForTests();
    const goUpRun = makeB2cFetch('static', '31240100001010001', {
      onGetEvents: () =>
        new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-04T09:00:00Z',
                tripPrice: 680,
                newEpurseBalance: 2000,
                serviceProviderId: 1,
                tapOnLocationId: 1,
                tapOffLocationId: 10,
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-04T10:00:00Z',
                tripPrice: 1235,
                newEpurseBalance: 765,
                serviceProviderId: 14,
                tapOnLocationId: 101,
                tapOffLocationId: 104,
              },
            ],
          }),
          { status: 200 },
        ),
    });

    const res = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'go-up@example.com',
        password: 'password123',
      }),
      goUpRun.fetchImpl,
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      events: Array<{ location: string }>;
    };
    expect(data.events.map((e) => e.location)).toEqual([
      'Union Station → Pearson Station',
      'Agincourt GO Station Rail → Bronte GO Station Rail',
    ]);
    expect(goUpRun.enrichmentCalls).toEqual([]);
  });

  it('reuses discovered TTC and MiWay stops in-memory across users within a warm isolate without extra upstream calls', async () => {
    const user1 = makeB2cFetch('u1', '31240100001111001', {
      onGetEvents: () =>
        new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-04T09:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 2000,
                serviceProviderId: 11,
                locationId: 18511,
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-04T09:30:00Z',
                tripPrice: 330,
                newEpurseBalance: 1670,
                serviceProviderId: 11,
                locationId: 24912,
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-04T10:00:00Z',
                tripPrice: 340,
                newEpurseBalance: 1330,
                serviceProviderId: 6,
                deviceInfo: { deviceTopology: { locationId: 4021 } },
                locationName: 'BURNHAMTHORPE RD AT HURONTARIO ST',
              },
            ],
          }),
          { status: 200 },
        ),
      onQueryDomainValues: (url, queryKey) => {
        if (
          url.includes('atscustomerciam.prestoprod.net') &&
          queryKey === 'STOPS_11'
        ) {
          return new Response(
            JSON.stringify({
              domainValues: [
                {
                  domainValueId: 18511,
                  value: 18511,
                  enLabel: 'ST GEORGE STATION',
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ domainValues: [] }), {
          status: 200,
        });
      },
      onGetDomainValues: (domainId, ids) => {
        if (domainId === 50 && ids.includes(24912)) {
          return new Response(
            JSON.stringify({
              domainValues: [
                {
                  domainValueId: 24912,
                  value: 24912,
                  enLabel: 'DUFFERIN ST AT QUEEN ST W',
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ domainValues: [] }), {
          status: 200,
        });
      },
    });

    const res1 = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'user1@example.com',
        password: 'password111',
      }),
      user1.fetchImpl,
    );
    expect(res1.status).toBe(200);

    // Same warm isolate, different user whose events contain only numeric stop IDs
    const user2 = makeB2cFetch('u2', '31240100002222002', {
      onGetEvents: () =>
        new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-05T08:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 3000,
                serviceProviderId: 11,
                locationId: 18511,
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-05T08:30:00Z',
                tripPrice: 330,
                newEpurseBalance: 2670,
                serviceProviderId: 11,
                locationId: 24912,
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-05T09:00:00Z',
                tripPrice: 340,
                newEpurseBalance: 2330,
                serviceProviderId: 6,
                locationId: 4021,
              },
            ],
          }),
          { status: 200 },
        ),
    });

    const res2 = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'user2@example.com',
        password: 'password222',
      }),
      user2.fetchImpl,
    );
    expect(res2.status).toBe(200);
    const data2 = (await res2.json()) as {
      events: Array<{ location: string }>;
    };
    expect(data2.events.map((e) => e.location)).toEqual([
      'BURNHAMTHORPE RD AT HURONTARIO ST',
      'DUFFERIN ST AT QUEEN ST W',
      'ST GEORGE STATION',
    ]);
    expect(user2.enrichmentCalls).toEqual([]);
  });

  it('shares exact usage matches in the runtime catalog while excluding fuzzy lagged matches', async () => {
    const user1 = makeB2cFetch('fuzzy1', '31240100003333003', {
      onGetEvents: () =>
        new Response(
          JSON.stringify({
            events: [
              // 2-min lagged fuzzy match -> enriches locally only, never shared in runtime catalog
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T16:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 1280,
                serviceProviderId: 11,
                deviceInfo: { deviceTopology: { locationId: 91001 } },
              },
              // Exact timestamp match -> shared in runtime catalog
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T18:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 950,
                serviceProviderId: 11,
                deviceInfo: { deviceTopology: { locationId: 91002 } },
              },
            ],
          }),
          { status: 200 },
        ),
      onGetUsages: () =>
        new Response(
          JSON.stringify({
            usages: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T16:02:00Z',
                amount: -330,
                serviceProviderId: 11,
                locationName: 'FUZZY LAGGED STOP',
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-03T18:00:00Z',
                amount: -330,
                serviceProviderId: 11,
                locationName: 'EXACT USAGE STOP',
              },
            ],
          }),
          { status: 200 },
        ),
    });

    const res1 = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'fuzzy1@example.com',
        password: 'password123',
      }),
      user1.fetchImpl,
    );
    expect(res1.status).toBe(200);
    const data1 = (await res1.json()) as {
      events: Array<{ location: string }>;
    };
    expect(data1.events.map((e) => e.location)).toEqual([
      'EXACT USAGE STOP',
      'FUZZY LAGGED STOP',
    ]);

    // A second user on the same warm isolate gets 91002 immediately, NOT 91001
    const user2 = makeB2cFetch('fuzzy2', '31240100004444004', {
      onGetEvents: () =>
        new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-05T16:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 1280,
                serviceProviderId: 11,
                deviceInfo: { deviceTopology: { locationId: 91001 } },
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-05T18:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 950,
                serviceProviderId: 11,
                deviceInfo: { deviceTopology: { locationId: 91002 } },
              },
            ],
          }),
          { status: 200 },
        ),
    });

    const res2 = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'fuzzy2@example.com',
        password: 'password123',
      }),
      user2.fetchImpl,
    );
    expect(res2.status).toBe(200);
    const data2 = (await res2.json()) as {
      events: Array<{ location: string }>;
    };
    expect(data2.events[0]?.location).toBe('EXACT USAGE STOP');
    expect(data2.events[1]?.location).not.toBe('FUZZY LAGGED STOP');
    expect(user2.enrichmentCalls.length).toBeGreaterThan(0);
  });

  it('rejects generic, paired-arrow, PII-like, and Retailer labels from the shared runtime catalog', async () => {
    const user1 = makeB2cFetch('san1', '31240100005555005', {
      onGetEvents: () =>
        new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-04T08:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 2000,
                serviceProviderId: 11,
                locationId: 55001,
                locationName: 'VALID TTC STOP',
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-04T08:10:00Z',
                tripPrice: 330,
                newEpurseBalance: 1670,
                serviceProviderId: 11,
                locationId: 55002,
                locationName: 'Station A → Station B',
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-04T08:20:00Z',
                tripPrice: 330,
                newEpurseBalance: 1340,
                serviceProviderId: 11,
                locationId: 55003,
                locationName: 'private@example.com',
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-04T08:30:00Z',
                tripPrice: 330,
                newEpurseBalance: 1010,
                serviceProviderId: 11,
                locationId: 55004,
                locationName: 'Card 123456789012',
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-04T08:40:00Z',
                tripPrice: 330,
                newEpurseBalance: 680,
                serviceProviderId: 11,
                locationId: 55005,
                locationName: 'Tap On',
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-04T08:50:00Z',
                tripPrice: 500,
                newEpurseBalance: 180,
                serviceProviderId: 15,
                locationId: 55006,
                locationName: 'SHOPPERS DRUG MART',
              },
            ],
          }),
          { status: 200 },
        ),
    });

    const sanRes = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'san1@example.com',
        password: 'password123',
      }),
      user1.fetchImpl,
    );
    expect(sanRes.status).toBe(200);

    // Second user with only numeric IDs confirms only 55001 entered the shared catalog
    const user2 = makeB2cFetch('san2', '31240100006666006', {
      onGetEvents: () =>
        new Response(
          JSON.stringify({
            events: [
              {
                discriminator: 'Usage',
                tapTime: '2026-12-05T08:00:00Z',
                tripPrice: 330,
                newEpurseBalance: 2000,
                serviceProviderId: 11,
                locationId: 55001,
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-05T08:10:00Z',
                tripPrice: 330,
                newEpurseBalance: 1670,
                serviceProviderId: 11,
                locationId: 55002,
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-05T08:20:00Z',
                tripPrice: 330,
                newEpurseBalance: 1340,
                serviceProviderId: 11,
                locationId: 55003,
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-05T08:30:00Z',
                tripPrice: 330,
                newEpurseBalance: 1010,
                serviceProviderId: 11,
                locationId: 55004,
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-05T08:40:00Z',
                tripPrice: 330,
                newEpurseBalance: 680,
                serviceProviderId: 11,
                locationId: 55005,
              },
              {
                discriminator: 'Usage',
                tapTime: '2026-12-05T08:50:00Z',
                tripPrice: 500,
                newEpurseBalance: 180,
                serviceProviderId: 15,
                locationId: 55006,
              },
            ],
          }),
          { status: 200 },
        ),
    });

    const verifyRes = await handleSyncRequest(
      makeSyncPostRequest({
        email: 'san2@example.com',
        password: 'password123',
      }),
      user2.fetchImpl,
    );
    expect(verifyRes.status).toBe(200);
    const verifyData = (await verifyRes.json()) as {
      events: Array<{ location: string }>;
    };
    expect(verifyData.events.map((e) => e.location)).toEqual([
      'Retailer',
      'Toronto Transit Commission',
      'Toronto Transit Commission',
      'Toronto Transit Commission',
      'Toronto Transit Commission',
      'VALID TTC STOP',
    ]);
  });
});
