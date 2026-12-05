import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { handleHealthRequest, handleSyncRequest } from './api/prestoSync.ts';

function readIncomingBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function toWebRequest(req: IncomingMessage, pathname: string): Promise<Request> {
  const host = req.headers.host || 'localhost:5173';
  const url = `http://${host}${pathname}`;
  const method = req.method || 'GET';

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.set(key, value);
    }
  }

  const init: RequestInit = { method, headers };
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const bodyBuf = await readIncomingBody(req);
    if (bodyBuf.length > 0) {
      init.body = new Uint8Array(bodyBuf);
    }
  }

  return new Request(url, init);
}

async function writeWebResponse(res: ServerResponse, webRes: Response): Promise<void> {
  res.statusCode = webRes.status;
  webRes.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  if (!webRes.body) {
    res.end();
    return;
  }
  res.flushHeaders?.();
  const reader = webRes.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        res.write(Buffer.from(value));
      }
    }
  } finally {
    res.end();
  }
}

function prestoApiDevPlugin(): Plugin {
  return {
    name: 'presto-wrapped-api-dev',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || '/';
        const pathOnly = rawUrl.split('?')[0];

        if (pathOnly !== '/api/sync' && pathOnly !== '/api/health') {
          next();
          return;
        }

        try {
          const webReq = await toWebRequest(req, rawUrl);
          const webRes =
            pathOnly === '/api/health'
              ? handleHealthRequest(webReq)
              : await handleSyncRequest(webReq);
          await writeWebResponse(res, webRes);
        } catch {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ code: 'DEV_PROXY_ERROR', error: 'Unexpected proxy error' }));
        }
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [tailwindcss(), react(), prestoApiDevPlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: true,
    allowedHosts: true,
  },
});
