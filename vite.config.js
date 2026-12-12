import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const readRawBody = (req) => new Promise((resolve) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => resolve(body));
  req.on('error', () => resolve(''));
});

const localApiProxyPlugin = () => ({
  name: 'local-api-proxy',
  configureServer(server) {
    server.middlewares.use('/api/geocode', async (req, res) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      try {
        const requestUrl = new URL(req.url || '', 'http://localhost');
        const query = String(requestUrl.searchParams.get('q') || '').trim();
        const limit = String(requestUrl.searchParams.get('limit') || '3').trim();
        const countrycodes = String(requestUrl.searchParams.get('countrycodes') || 'br').trim();
        if (!query || query.length > 300) {
          res.statusCode = 400;
          res.end(JSON.stringify({ ok: false, error: 'invalid_or_missing_q' }));
          return;
        }
        const upstream = new URL('https://nominatim.openstreetmap.org/search');
        upstream.searchParams.set('format', 'json');
        upstream.searchParams.set('addressdetails', '1');
        upstream.searchParams.set('accept-language', 'pt-BR');
        upstream.searchParams.set('q', query);
        upstream.searchParams.set('limit', limit || '3');
        upstream.searchParams.set('countrycodes', countrycodes || 'br');

        const upstreamRes = await fetch(upstream.toString(), {
          headers: { 'User-Agent': 'RotaBoa-Vite-Dev/1.1' },
          signal: AbortSignal.timeout(7000)
        });
        const data = await upstreamRes.json().catch(() => []);
        res.statusCode = upstreamRes.status;
        res.end(JSON.stringify({
          ok: upstreamRes.ok,
          source: 'vite-proxy',
          data: upstreamRes.ok && Array.isArray(data) ? data : [],
          status: upstreamRes.status
        }));
      } catch {
        res.statusCode = 504;
        res.end(JSON.stringify({ ok: false, error: 'geocode_backend_failed' }));
      }
    });

    server.middlewares.use('/api/route', async (req, res) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      try {
        let input = {};
        if (req.method === 'POST') {
          const raw = await readRawBody(req);
          input = raw ? JSON.parse(raw) : {};
        } else {
          const requestUrl = new URL(req.url || '', 'http://localhost');
          input = Object.fromEntries(requestUrl.searchParams.entries());
        }
        const service = String(input.service || '').toLowerCase();
        const coords = String(input.coords || '').trim();
        if (!['route', 'table', 'trip'].includes(service) || !coords) {
          res.statusCode = 400;
          res.end(JSON.stringify({ ok: false, error: 'invalid_route_params' }));
          return;
        }
        const query = service === 'table'
          ? 'annotations=distance,duration'
          : service === 'trip'
            ? `source=first&roundtrip=${String(input.roundtrip) === 'true' ? 'true' : 'false'}&overview=full&geometries=geojson`
            : 'overview=full&geometries=geojson';
        const upstreamRes = await fetch(`https://router.project-osrm.org/${service}/v1/driving/${coords}?${query}`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(10000)
        });
        const data = await upstreamRes.json().catch(() => null);
        res.statusCode = upstreamRes.ok && data?.code === 'Ok' ? 200 : 502;
        res.end(JSON.stringify({ ok: res.statusCode === 200, source: 'vite-proxy', data }));
      } catch {
        res.statusCode = 502;
        res.end(JSON.stringify({ ok: false, error: 'route_proxy_failed' }));
      }
    });

    server.middlewares.use('/api/pins', (req, res) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.statusCode = req.method === 'POST' ? 200 : 405;
      res.end(JSON.stringify({ ok: res.statusCode === 200, configured: false, pins: {} }));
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
