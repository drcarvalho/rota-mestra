import crypto from 'node:crypto';
import {
    checkRateLimit,
    isOriginAllowed,
    parsePositiveIntEnv,
    readJsonCache,
    writeJsonCache
} from './_upstash.js';

const PRIMARY_OSRM = (process.env.OSRM_BASE_URL || 'https://router.project-osrm.org').trim().replace(/\/+$/, '');
const FALLBACK_OSRM = (process.env.OSRM_FALLBACK_URL || 'https://routing.openstreetmap.de/routed-car').trim().replace(/\/+$/, '');
const CACHE_TTL_SECONDS = parsePositiveIntEnv(process.env.ROUTE_CACHE_TTL_SECONDS, 86400); // 24 hours
const RATE_LIMIT_PER_MIN = parsePositiveIntEnv(process.env.ROUTE_RATE_LIMIT_PER_MIN, 90);
const EDGE_CACHE_HEADER = 'public, s-maxage=3600, stale-while-revalidate=86400';

const ALLOWED_SERVICES = new Set(['route', 'table', 'trip']);
const COORDS_PATTERN = /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?(?:;-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?)+$/;
const MAX_COORDS_POINTS = 120;

const parseBody = async (req) => {
    if (req.body && typeof req.body === 'object') return req.body;
    if (typeof req.body === 'string') {
        try {
            return JSON.parse(req.body);
        } catch {
            return {};
        }
    }
    return {};
};

const buildQueryParams = (service, input) => {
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
    return params.toString();
};

const fetchFromBase = async (baseUrl, service, coords, queryString) => {
    const url = `${baseUrl}/${service}/v1/driving/${coords}?${queryString}`;
    const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || data.code !== 'Ok') return null;
    return data;
};

export default async function handler(req, res) {
    if (req.method !== 'GET' && req.method !== 'POST') {
        res.status(405).json({ ok: false, error: 'method_not_allowed' });
        return;
    }

    if (!isOriginAllowed(req)) {
        res.status(403).json({ ok: false, error: 'origin_not_allowed' });
        return;
    }

    const rate = await checkRateLimit(req, 'route', RATE_LIMIT_PER_MIN);
    res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
    if (!rate.allowed) {
        res.setHeader('Retry-After', '60');
        res.setHeader('Cache-Control', 'no-store');
        res.status(429).json({ ok: false, error: 'rate_limit_exceeded' });
        return;
    }

    const input = req.method === 'POST' ? await parseBody(req) : (req.query || {});
    const service = String(input.service || '').trim().toLowerCase();
    const coords = String(input.coords || '').trim();

    if (!ALLOWED_SERVICES.has(service)) {
        res.status(400).json({ ok: false, error: 'invalid_service' });
        return;
    }

    if (!coords || coords.length > 6000 || !COORDS_PATTERN.test(coords)) {
        res.status(400).json({ ok: false, error: 'invalid_coords' });
        return;
    }

    const pairs = coords.split(';');
    if (pairs.length < 2 || pairs.length > MAX_COORDS_POINTS) {
        res.status(400).json({ ok: false, error: 'coords_count_out_of_range' });
        return;
    }
    const hasOutOfRange = pairs.some((pair) => {
        const [lonStr, latStr] = pair.split(',');
        const lon = Number(lonStr);
        const lat = Number(latStr);
        return !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90;
    });
    if (hasOutOfRange) {
        res.status(400).json({ ok: false, error: 'coords_out_of_bounds' });
        return;
    }

    const queryString = buildQueryParams(service, input);
    const digest = crypto
        .createHash('sha256')
        .update(`${service}:${queryString}:${coords}`)
        .digest('hex')
        .slice(0, 32);
    const cacheKey = `osrm:v1:${service}:${digest}`;

    const cached = await readJsonCache(cacheKey);
    if (cached && cached.code === 'Ok') {
        if (req.method === 'GET') res.setHeader('Cache-Control', EDGE_CACHE_HEADER);
        res.status(200).json({ ok: true, source: 'upstash-cache', data: cached });
        return;
    }

    const bases = PRIMARY_OSRM === FALLBACK_OSRM ? [PRIMARY_OSRM] : [PRIMARY_OSRM, FALLBACK_OSRM];
    for (let i = 0; i < bases.length; i += 1) {
        try {
            const payload = await fetchFromBase(bases[i], service, coords, queryString);
            if (payload) {
                await writeJsonCache(cacheKey, payload, CACHE_TTL_SECONDS);
                if (req.method === 'GET') res.setHeader('Cache-Control', EDGE_CACHE_HEADER);
                res.status(200).json({
                    ok: true,
                    source: i === 0 ? 'osrm-primary' : 'osrm-fallback',
                    data: payload
                });
                return;
            }
        } catch {
            // Try next mirror
        }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, error: 'route_upstream_failed' });
}
