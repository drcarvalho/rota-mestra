import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createClient } from 'redis';
import { parseRequestBody } from './api/_upstash.js';
import { processGeocodeRequest, processPinsRequest, processRouteRequest } from './api/_handlers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, 'dist');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const USER_AGENT = process.env.GEOCODE_USER_AGENT || 'RotaBoa-Prod/1.1';
const REDIS_URL = process.env.REDIS_URL || '';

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

const redisStore = {
    isConfigured: () => Boolean(redisClient?.isOpen),
    getJson: async (key) => {
        if (!redisClient?.isOpen) return null;
        try {
            const raw = await redisClient.get(key);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    },
    setJson: async (key, value, ttlSeconds) => {
        if (!redisClient?.isOpen) return;
        try {
            const serialized = JSON.stringify(value);
            if (Number.isFinite(ttlSeconds) && ttlSeconds > 0) {
                await redisClient.set(key, serialized, { EX: Math.floor(ttlSeconds) });
                return;
            }
            await redisClient.set(key, serialized);
        } catch (cacheErr) {
            console.warn('Redis write error:', cacheErr.message);
        }
    },
    mGetJson: async (keys) => {
        if (!redisClient?.isOpen || !Array.isArray(keys) || keys.length === 0) return [];
        try {
            const values = await redisClient.mGet(keys);
            if (!Array.isArray(values)) return [];
            return values.map((raw) => {
                if (!raw) return null;
                try {
                    return JSON.parse(raw);
                } catch {
                    return null;
                }
            });
        } catch {
            return [];
        }
    },
    incrRateLimit: async (key, ttlSeconds = 70) => {
        if (!redisClient?.isOpen) return null;
        try {
            const count = await redisClient.incr(key);
            if (count === 1) await redisClient.expire(key, ttlSeconds);
            return count;
        } catch {
            return null;
        }
    }
};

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

const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

        if (url.pathname === '/health') {
            const redisStatus = redisClient?.isOpen ? 'connected' : 'disabled';
            sendJson(res, 200, { ok: true, service: 'rotaboa-prod', redis: redisStatus });
            return;
        }

        if (url.pathname === '/api/geocode') {
            const body = req.method === 'POST' ? await parseRequestBody(req) : {};
            const result = await processGeocodeRequest({
                req,
                query: Object.fromEntries(url.searchParams.entries()),
                body,
                store: redisStore,
                userAgent: USER_AGENT
            });
            sendJson(res, result.status, result.body, result.headers, req);
            return;
        }

        if (url.pathname === '/api/route') {
            const input = req.method === 'POST'
                ? await parseRequestBody(req)
                : Object.fromEntries(url.searchParams.entries());
            const result = await processRouteRequest({
                req,
                input,
                store: redisStore
            });
            sendJson(res, result.status, result.body, result.headers, req);
            return;
        }

        if (url.pathname === '/api/pins') {
            const body = req.method === 'POST' ? await parseRequestBody(req) : {};
            const result = await processPinsRequest({
                req,
                body,
                store: redisStore
            });
            sendJson(res, result.status, result.body, result.headers, req);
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
