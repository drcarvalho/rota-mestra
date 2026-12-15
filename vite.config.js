import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { parseRequestBody } from './api/_upstash.js';
import { processGeocodeRequest, processPinsRequest, processRouteRequest, processShareRequest } from './api/_handlers.js';

const devMemCache = new Map();
const devMemStore = {
  isConfigured: () => true,
  getJson: async (key) => devMemCache.get(key) ?? null,
  setJson: async (key, value) => {
    if (devMemCache.size > 1000) devMemCache.clear();
    devMemCache.set(key, value);
  },
  mGetJson: async (keys) => (Array.isArray(keys) ? keys.map((key) => devMemCache.get(key) ?? null) : []),
  incrRateLimit: async () => null
};

const sendHandlerResult = (res, result) => {
  res.statusCode = result.status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  Object.entries(result.headers || {}).forEach(([key, value]) => res.setHeader(key, value));
  res.end(JSON.stringify(result.body));
};

const localApiProxyPlugin = () => ({
  name: 'local-api-proxy',
  configureServer(server) {
    server.middlewares.use('/api/geocode', async (req, res) => {
      try {
        const requestUrl = new URL(req.url || '', 'http://localhost');
        const body = req.method === 'POST' ? await parseRequestBody(req) : {};
        const result = await processGeocodeRequest({
          req,
          query: Object.fromEntries(requestUrl.searchParams.entries()),
          body,
          store: devMemStore,
          userAgent: 'RotaBoa-Vite-Dev/1.1'
        });
        sendHandlerResult(res, result);
      } catch {
        sendHandlerResult(res, { status: 504, headers: {}, body: { ok: false, error: 'geocode_backend_failed' } });
      }
    });

    server.middlewares.use('/api/route', async (req, res) => {
      try {
        const requestUrl = new URL(req.url || '', 'http://localhost');
        const input = req.method === 'POST'
          ? await parseRequestBody(req)
          : Object.fromEntries(requestUrl.searchParams.entries());
        const result = await processRouteRequest({
          req,
          input,
          store: devMemStore
        });
        sendHandlerResult(res, result);
      } catch {
        sendHandlerResult(res, { status: 502, headers: {}, body: { ok: false, error: 'route_proxy_failed' } });
      }
    });

    server.middlewares.use('/api/pins', async (req, res) => {
      try {
        const body = req.method === 'POST' ? await parseRequestBody(req) : {};
        const result = await processPinsRequest({
          req,
          body,
          store: devMemStore
        });
        sendHandlerResult(res, result);
      } catch {
        sendHandlerResult(res, { status: 500, headers: {}, body: { ok: false, error: 'pins_proxy_failed' } });
      }
    });

    server.middlewares.use('/api/share', async (req, res) => {
      try {
        const requestUrl = new URL(req.url || '', 'http://localhost');
        const body = req.method === 'POST' ? await parseRequestBody(req, 512 * 1024) : {};
        const result = await processShareRequest({
          req,
          query: Object.fromEntries(requestUrl.searchParams.entries()),
          body,
          store: devMemStore
        });
        sendHandlerResult(res, result);
      } catch {
        sendHandlerResult(res, { status: 500, headers: {}, body: { ok: false, error: 'share_proxy_failed' } });
      }
    });
  }
});

export default defineConfig({
  plugins: [react(), localApiProxyPlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          maps: ['leaflet', 'react-leaflet'],
          ui: ['lucide-react', 'canvas-confetti']
        }
      }
    }
  }
});
