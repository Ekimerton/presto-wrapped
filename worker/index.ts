import type { StopCatalogStore } from '../api/prestoStopCatalog.ts';
import { handleHealthRequest, handleSyncRequest } from '../api/prestoSync.ts';

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      return handleHealthRequest(request);
    }

    if (url.pathname === '/api/sync') {
      const kv = env.STOP_CATALOG_KV;
      const stopCatalog: StopCatalogStore | undefined = kv
        ? {
            get: (key) => kv.get(key, 'text'),
            put: (key, value, options) => kv.put(key, value, options),
          }
        : undefined;
      return handleSyncRequest(request, fetch, {
        stopCatalog,
        waitUntil: (promise) => {
          ctx.waitUntil(promise);
        },
      });
    }

    if (url.pathname.startsWith('/api/')) {
      return new Response(
        JSON.stringify({ code: 'NOT_FOUND', error: 'API route not found.' }),
        {
          status: 404,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store, no-cache, must-revalidate, private',
            Pragma: 'no-cache',
            'Referrer-Policy': 'no-referrer',
          },
        },
      );
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
