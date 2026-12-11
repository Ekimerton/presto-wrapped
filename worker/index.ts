import { handleHealthRequest, handleSyncRequest } from '../api/prestoSync.ts';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      return handleHealthRequest(request);
    }

    if (url.pathname === '/api/sync') {
      return handleSyncRequest(request);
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
