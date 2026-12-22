// Legado: este servidor expõe só /api/geocode e /health (para `npm run dev:api`).
// Em produção use `prod-server.mjs` (`npm start`), que serve também
// /api/route, /api/pins, /api/share e o frontend buildado em dist/.
import http from 'node:http';
import { createClient } from 'redis';
import { parseRequestBodyResult } from '../api/_upstash.js';
import { processGeocodeRequest } from '../api/_handlers.js';

const PORT = Number(process.env.GEOCODE_PORT || process.env.PORT || 8787);
const HOST = process.env.GEOCODE_HOST || '0.0.0.0';
const USER_AGENT = process.env.GEOCODE_USER_AGENT || 'RotaBoa-Geocode-Server/1.1';
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

const redisClient = createClient({
    url: REDIS_URL,
    socket: {
        connectTimeout: 3000,
        reconnectStrategy: (retries) => (retries > 5 ? false : Math.min(retries * 200, 2000))
    },
    disableOfflineQueue: true
});
redisClient.on('error', (err) => console.error('Redis Client Error:', err.message));

// Never block startup on Redis: without it the API still answers (no cache).
redisClient.connect()
    .then(() => console.log('Connected to Redis for caching'))
    .catch((error) => console.error('Could not connect to Redis, caching disabled:', error.message));

const redisStore = {
    isConfigured: () => redisClient.isReady,
    getJson: async (key) => {
        if (!redisClient.isReady) return null;
        try {
            const raw = await redisClient.get(key);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    },
    setJson: async (key, value, ttlSeconds) => {
        if (!redisClient.isReady) return false;
        try {
            const serialized = JSON.stringify(value);
            if (!serialized || Buffer.byteLength(serialized, 'utf8') > 1024 * 1024) return false;
            await redisClient.set(key, serialized, { EX: Math.floor(ttlSeconds || 86400) });
            return true;
        } catch (err) {
            console.warn('Redis write error:', err.message);
            return false;
        }
    },
    mGetJson: async (keys) => {
        if (!redisClient.isReady || !keys?.length) return [];
        const values = await redisClient.mGet(keys).catch(() => []);
        return values.map((raw) => {
            try { return raw ? JSON.parse(raw) : null; } catch { return null; }
        });
    },
    incrRateLimit: async (key, ttlSeconds = 70) => {
        if (!redisClient.isReady) return null;
        try {
            const count = await redisClient.incr(key);
            if (count === 1) {
                await redisClient.expire(key, ttlSeconds);
            } else if (count % 5 === 0) {
                const ttl = await redisClient.ttl(key);
                if (ttl === -1) await redisClient.expire(key, ttlSeconds);
            }
            return count;
        } catch {
            return null;
        }
    }
};

const sendJson = (res, statusCode, body, extraHeaders = {}) => {
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
        ...extraHeaders
    });
    res.end(JSON.stringify(body));
};

const server = http.createServer(async (req, res) => {
    try {
        const requestUrl = new URL(req.url || '/', 'http://localhost');

        if (requestUrl.pathname === '/health') {
            sendJson(res, 200, { ok: true, service: 'geocode-server', redis: redisClient.isReady ? 'connected' : 'disconnected' });
            return;
        }

        if (requestUrl.pathname !== '/api/geocode') {
            sendJson(res, 404, { ok: false, error: 'not_found' });
            return;
        }

        const parsed = req.method === 'POST' ? await parseRequestBodyResult(req) : { body: {}, error: null };
        const result = await processGeocodeRequest({
            req,
            query: Object.fromEntries(requestUrl.searchParams.entries()),
            body: parsed.body,
            bodyError: parsed.error,
            store: redisStore,
            userAgent: USER_AGENT
        });
        sendJson(res, result.status, result.body, result.headers);
    } catch (error) {
        console.error('Geocode server error:', error?.message || 'unknown');
        sendJson(res, 500, { ok: false, error: 'internal_error' });
    }
});

server.headersTimeout = 10000;
server.requestTimeout = 30000;
server.keepAliveTimeout = 5000;

server.listen(PORT, HOST, () => {
    console.log(`Geocode server running at http://${HOST}:${PORT}`);
});

const shutdown = async () => {
    server.close(async () => {
        if (redisClient.isReady) {
            await redisClient.quit().catch(() => {});
        }
        process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
