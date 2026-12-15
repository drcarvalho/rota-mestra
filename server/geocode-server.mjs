import http from 'node:http';
import { createClient } from 'redis';
import { parseRequestBody } from '../api/_upstash.js';
import { processGeocodeRequest } from '../api/_handlers.js';

const PORT = Number(process.env.GEOCODE_PORT || process.env.PORT || 8787);
const HOST = process.env.GEOCODE_HOST || '0.0.0.0';
const USER_AGENT = process.env.GEOCODE_USER_AGENT || 'RotaBoa-Geocode-Server/1.1';
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

const redisClient = createClient({ url: REDIS_URL });
redisClient.on('error', (err) => console.error('Redis Client Error', err));

try {
    await redisClient.connect();
    console.log('Connected to Redis for caching');
} catch (error) {
    console.error('Could not connect to Redis, caching disabled:', error.message);
}

const redisStore = {
    isConfigured: () => redisClient.isOpen,
    getJson: async (key) => {
        if (!redisClient.isOpen) return null;
        try {
            const raw = await redisClient.get(key);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    },
    setJson: async (key, value, ttlSeconds) => {
        if (!redisClient.isOpen) return;
        try {
            await redisClient.set(key, JSON.stringify(value), { EX: Math.floor(ttlSeconds || 86400) });
        } catch (err) {
            console.warn('Redis write error:', err.message);
        }
    },
    mGetJson: async (keys) => {
        if (!redisClient.isOpen || !keys?.length) return [];
        const values = await redisClient.mGet(keys).catch(() => []);
        return values.map((raw) => {
            try { return raw ? JSON.parse(raw) : null; } catch { return null; }
        });
    },
    incrRateLimit: async (key, ttlSeconds = 70) => {
        if (!redisClient.isOpen) return null;
        try {
            const count = await redisClient.incr(key);
            if (count === 1) await redisClient.expire(key, ttlSeconds);
            return count;
        } catch {
            return null;
        }
    }
};

const sendJson = (res, statusCode, body, extraHeaders = {}) => {
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders });
    res.end(JSON.stringify(body));
};

const server = http.createServer(async (req, res) => {
    try {
        const requestUrl = new URL(req.url || '/', 'http://localhost');

        if (requestUrl.pathname === '/health') {
            sendJson(res, 200, { ok: true, service: 'geocode-server', redis: redisClient.isOpen ? 'connected' : 'disconnected' });
            return;
        }

        if (requestUrl.pathname !== '/api/geocode') {
            sendJson(res, 404, { ok: false, error: 'not_found' });
            return;
        }

        const body = req.method === 'POST' ? await parseRequestBody(req) : {};
        const result = await processGeocodeRequest({
            req,
            query: Object.fromEntries(requestUrl.searchParams.entries()),
            body,
            store: redisStore,
            userAgent: USER_AGENT
        });
        sendJson(res, result.status, result.body, result.headers);
    } catch (error) {
        console.error('Geocode server error:', error);
        sendJson(res, 500, { ok: false, error: 'internal_error' });
    }
});

server.listen(PORT, HOST, () => {
    console.log(`Geocode server running at http://${HOST}:${PORT}`);
});

const shutdown = async () => {
    server.close(async () => {
        if (redisClient.isOpen) {
            await redisClient.quit().catch(() => {});
        }
        process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
