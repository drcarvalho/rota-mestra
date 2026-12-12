import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createClient } from 'redis';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, 'dist');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const USER_AGENT = process.env.GEOCODE_USER_AGENT || 'RotaBoa-Prod/1.1';
const REDIS_URL = process.env.REDIS_URL || '';
const PRIMARY_OSRM = (process.env.OSRM_BASE_URL || 'https://router.project-osrm.org').trim().replace(/\/+$/, '');
const FALLBACK_OSRM = (process.env.OSRM_FALLBACK_URL || 'https://routing.openstreetmap.de/routed-car').trim().replace(/\/+$/, '');
const ALLOWED_SERVICES = new Set(['route', 'table', 'trip']);
const COORDS_PATTERN = /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?(?:;-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?)+$/;
const MAX_COORDS_POINTS = 120;
const MAX_LOOKUP_KEYS = 200;

const parsePositiveIntEnv = (value, fallback) => {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const GEOCODE_CACHE_TTL_SECONDS = parsePositiveIntEnv(process.env.GEOCODE_CACHE_TTL_SECONDS, 2592000);
const ROUTE_CACHE_TTL_SECONDS = parsePositiveIntEnv(process.env.ROUTE_CACHE_TTL_SECONDS, 86400);
const PINS_CACHE_TTL_SECONDS = parsePositiveIntEnv(process.env.PINS_CACHE_TTL_SECONDS, 15552000);
const GEOCODE_RATE_LIMIT = parsePositiveIntEnv(process.env.GEOCODE_RATE_LIMIT_PER_MIN, 120);
const ROUTE_RATE_LIMIT = parsePositiveIntEnv(process.env.ROUTE_RATE_LIMIT_PER_MIN, 90);
const PINS_RATE_LIMIT = parsePositiveIntEnv(process.env.PINS_RATE_LIMIT_PER_MIN, 60);

let redisClient = null;
if (REDIS_URL) {
    redisClient = createClient({ url: REDIS_URL });
    redisClient.on('error', (err) => console.error('Redis Client Error:', err.message));
    try {
        await redisClient.connect();
        console.log('Connected to Redis for geocoding, route and pin cache');
    } catch (error) {
        console.warn('Could not connect to Redis, caching disabled:', error.message);
    }
}

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2'
};

const SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=()',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https://*.tile.openstreetmap.org https://server.arcgisonline.com; connect-src 'self' https://nominatim.openstreetmap.org https://router.project-osrm.org https://routing.openstreetmap.de https://brasilapi.com.br https://viacep.com.br; worker-src 'self'; manifest-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
};

const COMPRESSIBLE_CONTENT = /^(?:text\/|application\/javascript|application\/json|application\/manifest\+json|image\/svg\+xml)/i;

const sendBuffer = (req, res, statusCode, bodyBuffer, headers = {}) => {
    const contentType = String(headers['Content-Type'] || '');
    const acceptEncoding = String(req?.headers?.['accept-encoding'] || '').toLowerCase();
    const shouldCompress = bodyBuffer.length >= 1024 && COMPRESSIBLE_CONTENT.test(contentType);

    if (shouldCompress && acceptEncoding.includes('br')) {
        zlib.brotliCompress(bodyBuffer, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }, (err, compressed) => {
            if (err) {
                res.writeHead(statusCode, headers);
                res.end(bodyBuffer);
                return;
            }
            res.writeHead(statusCode, { ...headers, 'Content-Encoding': 'br', Vary: 'Accept-Encoding' });
            res.end(compressed);
        });
        return;
    }

    if (shouldCompress && acceptEncoding.includes('gzip')) {
        zlib.gzip(bodyBuffer, (err, compressed) => {
            if (err) {
                res.writeHead(statusCode, headers);
                res.end(bodyBuffer);
                return;
            }
            res.writeHead(statusCode, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
            res.end(compressed);
        });
        return;
    }

    res.writeHead(statusCode, headers);
    res.end(bodyBuffer);
};

const sendJson = (res, statusCode, body, extraHeaders = {}, req = null) => {
    const payload = Buffer.from(JSON.stringify(body), 'utf8');
    const headers = {
        'Content-Type': 'application/json; charset=utf-8',
        ...SECURITY_HEADERS,
        ...extraHeaders
    };
    if (req) {
        sendBuffer(req, res, statusCode, payload, headers);
        return;
    }
    res.writeHead(statusCode, headers);
    res.end(payload);
};

const isOriginAllowed = (req) => {
    const raw = String(process.env.ALLOWED_ORIGINS || '').trim();
    if (!raw) return true;
    const allowedList = raw
        .split(',')
        .map((entry) => entry.trim().toLowerCase().replace(/\/+$/, ''))
        .filter(Boolean);
    if (allowedList.length === 0 || allowedList.includes('*')) return true;

    const originHeader = String(req.headers?.origin || '').trim().toLowerCase().replace(/\/+$/, '');
    if (originHeader) return allowedList.includes(originHeader);

    const refererHeader = String(req.headers?.referer || '').trim();
    if (!refererHeader) return false;
    try {
        const refOrigin = new URL(refererHeader).origin.toLowerCase().replace(/\/+$/, '');
        return allowedList.includes(refOrigin);
    } catch {
        return false;
    }
};

const getClientIp = (req) => {
    const realIp = req.headers?.['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim()) return realIp.trim().slice(0, 64);
    const forwarded = req.headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim().slice(0, 64);
    return String(req.socket?.remoteAddress || 'unknown').slice(0, 64);
};

const memoryRateMap = new Map();
const checkRateLimit = async (req, namespace, maxPerMinute) => {
    const ip = getClientIp(req);
    const bucket = Math.floor(Date.now() / 60000);
    const key = `rl:${namespace}:${ip}:${bucket}`;

    if (redisClient?.isOpen) {
        try {
            const count = await redisClient.incr(key);
            if (count === 1) await redisClient.expire(key, 70);
            return { allowed: count <= maxPerMinute, remaining: Math.max(0, maxPerMinute - count) };
        } catch {
            // Fall back to in-memory counter
        }
    }

    if (memoryRateMap.size > 2000) memoryRateMap.clear();
    const nextCount = (memoryRateMap.get(key) || 0) + 1;
    memoryRateMap.set(key, nextCount);
    return { allowed: nextCount <= maxPerMinute, remaining: Math.max(0, maxPerMinute - nextCount) };
};

const parseJsonBody = (req, maxBytes = 128 * 1024) => new Promise((resolve) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;
    const finish = (val) => {
        if (!settled) {
            settled = true;
            resolve(val);
        }
    };
    req.on('data', (chunk) => {
        if (settled) return;
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
        totalBytes += buf.length;
        if (totalBytes > maxBytes) {
            finish(null);
            return;
        }
        chunks.push(buf);
    });
    req.on('end', () => {
        if (settled) return;
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw) {
            finish({});
            return;
        }
        try {
            const parsed = JSON.parse(raw);
            finish(parsed && typeof parsed === 'object' ? parsed : {});
        } catch {
            finish({});
        }
    });
    req.on('error', () => finish({}));
});

const sanitizePinKey = (value) =>
    String(value ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9|_-]/g, '')
        .slice(0, 180);

const readRedisJson = async (key) => {
    if (!redisClient?.isOpen) return null;
    try {
        const raw = await redisClient.get(key);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
};

const writeRedisJson = async (key, value, ttlSeconds) => {
    if (!redisClient?.isOpen) return;
    try {
        await redisClient.set(key, JSON.stringify(value), { EX: ttlSeconds });
    } catch (cacheErr) {
        console.warn('Redis write error:', cacheErr.message);
    }
};

const handleGeocode = async (req, res, url) => {
    if (req.method !== 'GET' && req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
        return;
    }
    if (!isOriginAllowed(req)) {
        sendJson(res, 403, { ok: false, error: 'origin_not_allowed' });
        return;
    }
    const rate = await checkRateLimit(req, 'geocode', GEOCODE_RATE_LIMIT);
    if (!rate.allowed) {
        sendJson(res, 429, { ok: false, error: 'rate_limit_exceeded' }, { 'Cache-Control': 'no-store' });
        return;
    }

    if (req.method === 'POST') {
        if (!redisClient?.isOpen) {
            sendJson(res, 200, { ok: true, configured: false, results: {} }, { 'Cache-Control': 'no-store' });
            return;
        }
        const body = await parseJsonBody(req);
        if (!body) {
            sendJson(res, 413, { ok: false, error: 'payload_too_large' }, { 'Cache-Control': 'no-store' });
            return;
        }
        const rawQueries = Array.isArray(body?.queries) ? body.queries.slice(0, 100) : [];
        const entries = rawQueries
            .map((entry) => {
                const q = String(entry?.q || '').trim();
                if (!q || q.length > 300) return null;
                const limitRaw = Number.parseInt(String(entry?.limit || '3'), 10);
                const limit = String(Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 10) : 3);
                const countrycodes = String(entry?.countrycodes || 'br')
                    .trim()
                    .toLowerCase()
                    .replace(/[^a-z,]/g, '') || 'br';
                return {
                    id: String(entry?.id || q.toLowerCase()),
                    cacheKey: `geocode:${countrycodes}:${q.toLowerCase()}:${limit}`
                };
            })
            .filter(Boolean);
        if (entries.length === 0) {
            sendJson(res, 200, { ok: true, configured: true, results: {} }, { 'Cache-Control': 'no-store' });
            return;
        }
        const uniqueKeys = [...new Set(entries.map((entry) => entry.cacheKey))];
        const cachedValues = await redisClient.mGet(uniqueKeys).catch(() => []);
        const byCacheKey = new Map();
        if (Array.isArray(cachedValues)) {
            uniqueKeys.forEach((cacheKey, idx) => {
                const raw = cachedValues[idx];
                if (!raw) return;
                try {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed) && parsed.length > 0) byCacheKey.set(cacheKey, parsed);
                } catch {
                    // ignore invalid entry
                }
            });
        }
        const results = {};
        entries.forEach(({ id, cacheKey }) => {
            const hit = byCacheKey.get(cacheKey);
            if (hit) results[id] = hit;
        });
        sendJson(res, 200, { ok: true, configured: true, results }, { 'Cache-Control': 'no-store' }, req);
        return;
    }

    const q = String(url.searchParams.get('q') || '').trim();
    const limitRaw = Number.parseInt(String(url.searchParams.get('limit') || '3'), 10);
    const limit = String(Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 10) : 3);
    const countrycodes = String(url.searchParams.get('countrycodes') || 'br')
        .trim()
        .toLowerCase()
        .replace(/[^a-z,]/g, '') || 'br';

    if (!q || q.length > 300) {
        sendJson(res, 400, { ok: false, error: 'invalid_or_missing_q' });
        return;
    }

    const cacheKey = `geocode:${countrycodes}:${q.toLowerCase()}:${limit}`;
    const cachedData = await readRedisJson(cacheKey);
    if (Array.isArray(cachedData) && cachedData.length > 0) {
        sendJson(res, 200, { ok: true, source: 'redis-cache', data: cachedData });
        return;
    }

    const upstream = new URL('https://nominatim.openstreetmap.org/search');
    upstream.searchParams.set('format', 'json');
    upstream.searchParams.set('addressdetails', '1');
    upstream.searchParams.set('accept-language', 'pt-BR');
    upstream.searchParams.set('q', q);
    upstream.searchParams.set('limit', limit || '3');
    upstream.searchParams.set('countrycodes', countrycodes || 'br');

    const upstreamRes = await fetch(upstream, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(8000)
    });
    const data = await upstreamRes.json().catch(() => []);

    if (upstreamRes.ok && Array.isArray(data) && data.length > 0) {
        await writeRedisJson(cacheKey, data, GEOCODE_CACHE_TTL_SECONDS);
    }

    sendJson(res, upstreamRes.ok ? 200 : upstreamRes.status, {
        ok: upstreamRes.ok,
        source: 'nominatim-api',
        data: Array.isArray(data) ? data : [],
        status: upstreamRes.status
    });
};

const handleRoute = async (req, res, url) => {
    if (req.method !== 'GET' && req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
        return;
    }
    if (!isOriginAllowed(req)) {
        sendJson(res, 403, { ok: false, error: 'origin_not_allowed' });
        return;
    }
    const rate = await checkRateLimit(req, 'route', ROUTE_RATE_LIMIT);
    if (!rate.allowed) {
        sendJson(res, 429, { ok: false, error: 'rate_limit_exceeded' }, { 'Cache-Control': 'no-store', 'Retry-After': '60' });
        return;
    }

    const input = req.method === 'POST'
        ? await parseJsonBody(req)
        : Object.fromEntries(url.searchParams.entries());
    if (!input) {
        sendJson(res, 413, { ok: false, error: 'payload_too_large' });
        return;
    }

    const service = String(input.service || '').trim().toLowerCase();
    const coords = String(input.coords || '').trim();
    if (!ALLOWED_SERVICES.has(service)) {
        sendJson(res, 400, { ok: false, error: 'invalid_service' });
        return;
    }
    if (!coords || coords.length > 6000 || !COORDS_PATTERN.test(coords)) {
        sendJson(res, 400, { ok: false, error: 'invalid_coords' });
        return;
    }
    const pairs = coords.split(';');
    if (pairs.length < 2 || pairs.length > MAX_COORDS_POINTS) {
        sendJson(res, 400, { ok: false, error: 'coords_count_out_of_range' });
        return;
    }
    const hasOutOfRange = pairs.some((pair) => {
        const [lonStr, latStr] = pair.split(',');
        const lon = Number(lonStr);
        const lat = Number(latStr);
        return !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90;
    });
    if (hasOutOfRange) {
        sendJson(res, 400, { ok: false, error: 'coords_out_of_bounds' });
        return;
    }

    const params = new URLSearchParams();
    if (service === 'table') {
        params.set('annotations', 'distance,duration');
    } else if (service === 'trip') {
        params.set('source', 'first');
        params.set('roundtrip', String(input.roundtrip) === 'true' ? 'true' : 'false');
        params.set('overview', 'full');
        params.set('geometries', 'geojson');
    } else {
        params.set('overview', 'full');
        params.set('geometries', 'geojson');
    }
    const queryString = params.toString();
    const digest = crypto.createHash('sha256').update(`${service}:${queryString}:${coords}`).digest('hex').slice(0, 32);
    const cacheKey = `osrm:v1:${service}:${digest}`;

    const cached = await readRedisJson(cacheKey);
    if (cached && cached.code === 'Ok') {
        sendJson(res, 200, { ok: true, source: 'redis-cache', data: cached }, {}, req);
        return;
    }

    const bases = PRIMARY_OSRM === FALLBACK_OSRM ? [PRIMARY_OSRM] : [PRIMARY_OSRM, FALLBACK_OSRM];
    for (let i = 0; i < bases.length; i += 1) {
        try {
            const upstreamRes = await fetch(`${bases[i]}/${service}/v1/driving/${coords}?${queryString}`, {
                headers: { Accept: 'application/json' },
                signal: AbortSignal.timeout(10000)
            });
            if (!upstreamRes.ok) continue;
            const payload = await upstreamRes.json().catch(() => null);
            if (payload && payload.code === 'Ok') {
                await writeRedisJson(cacheKey, payload, ROUTE_CACHE_TTL_SECONDS);
                sendJson(res, 200, { ok: true, source: i === 0 ? 'osrm-primary' : 'osrm-fallback', data: payload }, {}, req);
                return;
            }
        } catch {
            // Try next mirror
        }
    }

    sendJson(res, 502, { ok: false, error: 'route_upstream_failed' }, { 'Cache-Control': 'no-store' });
};

const handlePins = async (req, res) => {
    if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, { 'Cache-Control': 'no-store' });
        return;
    }
    if (!isOriginAllowed(req)) {
        sendJson(res, 403, { ok: false, error: 'origin_not_allowed' }, { 'Cache-Control': 'no-store' });
        return;
    }
    if (!redisClient?.isOpen) {
        sendJson(res, 200, { ok: true, configured: false, pins: {} }, { 'Cache-Control': 'no-store' });
        return;
    }
    const rate = await checkRateLimit(req, 'pins', PINS_RATE_LIMIT);
    if (!rate.allowed) {
        sendJson(res, 429, { ok: false, error: 'rate_limit_exceeded' }, { 'Cache-Control': 'no-store', 'Retry-After': '60' });
        return;
    }

    const body = await parseJsonBody(req);
    if (!body) {
        sendJson(res, 413, { ok: false, error: 'payload_too_large' }, { 'Cache-Control': 'no-store' });
        return;
    }
    const action = String(body?.action || '').trim();

    if (action === 'lookup') {
        const rawKeys = Array.isArray(body?.keys) ? body.keys.slice(0, MAX_LOOKUP_KEYS * 2) : [];
        const cleanKeys = [...new Set(rawKeys.map(sanitizePinKey).filter(Boolean))].slice(0, MAX_LOOKUP_KEYS);
        if (cleanKeys.length === 0) {
            sendJson(res, 200, { ok: true, configured: true, pins: {} }, { 'Cache-Control': 'no-store' });
            return;
        }
        const values = await redisClient.mGet(cleanKeys.map((key) => `pin:v1:${key}`)).catch(() => []);
        const pins = {};
        if (Array.isArray(values)) {
            cleanKeys.forEach((key, idx) => {
                const raw = values[idx];
                if (!raw) return;
                try {
                    const parsed = JSON.parse(raw);
                    if (Number.isFinite(parsed?.lat) && Number.isFinite(parsed?.lon)) {
                        pins[key] = parsed;
                    }
                } catch {
                    // ignore invalid entry
                }
            });
        }
        sendJson(res, 200, { ok: true, configured: true, pins }, { 'Cache-Control': 'no-store' });
        return;
    }

    if (action === 'save') {
        const key = sanitizePinKey(body?.key);
        const lat = Number(body?.lat);
        const lon = Number(body?.lon);
        if (
            !key
            || !Number.isFinite(lat)
            || !Number.isFinite(lon)
            || Math.abs(lat) > 90
            || Math.abs(lon) > 180
            || (lat === 0 && lon === 0)
        ) {
            sendJson(res, 400, { ok: false, error: 'invalid_pin_payload' }, { 'Cache-Control': 'no-store' });
            return;
        }
        const record = {
            lat: Number(lat.toFixed(6)),
            lon: Number(lon.toFixed(6)),
            address: String(body?.address || '').trim().slice(0, 240),
            zipCode: String(body?.zipCode || '').trim().slice(0, 16),
            updatedAt: new Date().toISOString()
        };
        await writeRedisJson(`pin:v1:${key}`, record, PINS_CACHE_TTL_SECONDS);
        sendJson(res, 200, { ok: true, configured: true, key, pin: record }, { 'Cache-Control': 'no-store' });
        return;
    }

    sendJson(res, 400, { ok: false, error: 'invalid_action' }, { 'Cache-Control': 'no-store' });
};

const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

        if (url.pathname === '/health') {
            const redisStatus = redisClient?.isOpen ? 'connected' : 'disabled';
            sendJson(res, 200, { ok: true, service: 'rotaboa-prod', redis: redisStatus });
            return;
        }

        if (url.pathname === '/api/geocode') {
            await handleGeocode(req, res, url);
            return;
        }
        if (url.pathname === '/api/route') {
            await handleRoute(req, res, url);
            return;
        }
        if (url.pathname === '/api/pins') {
            await handlePins(req, res);
            return;
        }
        if (url.pathname.startsWith('/api/')) {
            sendJson(res, 404, { ok: false, error: 'api_endpoint_not_found' });
            return;
        }

        // Static files with strict path traversal protection
        let decodedPath = '/';
        try {
            decodedPath = decodeURIComponent(url.pathname);
        } catch {
            res.writeHead(400, SECURITY_HEADERS);
            res.end('Bad Request');
            return;
        }

        const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
        let filePath = path.resolve(DIST_DIR, relativePath);

        if (filePath !== DIST_DIR && !filePath.startsWith(DIST_DIR + path.sep)) {
            res.writeHead(403, SECURITY_HEADERS);
            res.end('Forbidden');
            return;
        }

        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
            filePath = path.join(DIST_DIR, 'index.html');
        }

        const ext = path.extname(filePath).toLowerCase();
        const isHtml = ext === '.html';
        const isAsset = filePath.startsWith(path.join(DIST_DIR, 'assets') + path.sep);

        fs.readFile(filePath, (err, content) => {
            if (err) {
                res.writeHead(500, SECURITY_HEADERS);
                res.end('Error loading file');
                return;
            }
            const headers = {
                'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
                ...SECURITY_HEADERS
            };
            if (isHtml || decodedPath === '/sw.js') {
                headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
            } else if (isAsset) {
                headers['Cache-Control'] = 'public, max-age=31536000, immutable';
            }
            sendBuffer(req, res, 200, content, headers);
        });
    } catch (error) {
        console.error('Unhandled request error:', error);
        sendJson(res, 500, { ok: false, error: 'internal_error' });
    }
});

server.listen(PORT, HOST, () => {
    console.log(`Server running at http://${HOST}:${PORT}`);
});

const shutdown = async () => {
    server.close(async () => {
        if (redisClient?.isOpen) {
            await redisClient.quit().catch(() => {});
        }
        process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
