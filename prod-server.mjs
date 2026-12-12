import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from 'redis';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, 'dist');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const USER_AGENT = process.env.GEOCODE_USER_AGENT || 'RotaBoa-Prod/1.0';
const REDIS_URL = process.env.REDIS_URL || '';

let redisClient = null;
if (REDIS_URL) {
    redisClient = createClient({ url: REDIS_URL });
    redisClient.on('error', (err) => console.error('Redis Client Error:', err.message));
    try {
        await redisClient.connect();
        console.log('Connected to Redis for geocoding cache');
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

const sendJson = (res, statusCode, body) => {
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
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
            if (redisClient?.isOpen) {
                try {
                    const cachedData = await redisClient.get(cacheKey);
                    if (cachedData) {
                        sendJson(res, 200, {
                            ok: true,
                            source: 'redis-cache',
                            data: JSON.parse(cachedData)
                        });
                        return;
                    }
                } catch (cacheErr) {
                    console.warn('Redis read error:', cacheErr.message);
                }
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

            if (upstreamRes.ok && redisClient?.isOpen && Array.isArray(data) && data.length > 0) {
                try {
                    await redisClient.set(cacheKey, JSON.stringify(data), { EX: 86400 });
                } catch (cacheErr) {
                    console.warn('Redis write error:', cacheErr.message);
                }
            }

            sendJson(res, upstreamRes.ok ? 200 : upstreamRes.status, {
                ok: upstreamRes.ok,
                source: 'nominatim-api',
                data: Array.isArray(data) ? data : [],
                status: upstreamRes.status
            });
            return;
        }

        // Static files with strict path traversal protection
        let decodedPath = '/';
        try {
            decodedPath = decodeURIComponent(url.pathname);
        } catch {
            res.writeHead(400);
            res.end('Bad Request');
            return;
        }

        const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
        let filePath = path.resolve(DIST_DIR, relativePath);

        if (filePath !== DIST_DIR && !filePath.startsWith(DIST_DIR + path.sep)) {
            res.writeHead(403);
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
                res.writeHead(500);
                res.end('Error loading file');
                return;
            }
            const headers = { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' };
            if (isHtml) {
                headers['Cache-Control'] = 'no-cache';
            } else if (isAsset) {
                headers['Cache-Control'] = 'public, max-age=31536000, immutable';
            }
            res.writeHead(200, headers);
            res.end(content);
        });
    } catch (error) {
        sendJson(res, 500, { ok: false, error: 'internal_error', detail: String(error?.message || error) });
    }
});

server.listen(PORT, HOST, () => {
    console.log(`Server running at http://${HOST}:${PORT}`);
});
