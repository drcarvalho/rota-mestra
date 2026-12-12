import crypto from 'node:crypto';
import { getClientIp, isOriginAllowed, parsePositiveIntEnv } from './_upstash.js';

const EDGE_GEOCODE_CACHE_HEADER = 'public, s-maxage=86400, stale-while-revalidate=604800';
const EDGE_ROUTE_CACHE_HEADER = 'public, s-maxage=3600, stale-while-revalidate=86400';

const ALLOWED_ROUTE_SERVICES = new Set(['route', 'table', 'trip']);
const COORDS_PATTERN = /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?(?:;-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?)+$/;
const MAX_COORDS_POINTS = 120;
const MAX_LOOKUP_KEYS = 200;
const MAX_BATCH_GEOCODE = 100;

const memoryRateCounters = new Map();

const checkStoreRateLimit = async (req, store, namespace, maxPerMinute) => {
    if (!Number.isFinite(maxPerMinute) || maxPerMinute <= 0) {
        return { allowed: true, remaining: maxPerMinute };
    }
    const ip = getClientIp(req);
    const windowBucket = Math.floor(Date.now() / 60000);
    const key = `rl:${namespace}:${ip}:${windowBucket}`;

    if (store?.incrRateLimit) {
        const count = await store.incrRateLimit(key, 70);
        if (typeof count === 'number') {
            return { allowed: count <= maxPerMinute, remaining: Math.max(0, maxPerMinute - count) };
        }
    }

    if (memoryRateCounters.size > 2000) memoryRateCounters.clear();
    const next = (memoryRateCounters.get(key) || 0) + 1;
    memoryRateCounters.set(key, next);
    return { allowed: next <= maxPerMinute, remaining: Math.max(0, maxPerMinute - next) };
};

const extractBrazilZip = (rawZip, rawQuery) => {
    const direct = String(rawZip || '').replace(/\D/g, '');
    if (direct.length === 8) return direct;
    const match = String(rawQuery || '').match(/\b(\d{5})-?(\d{3})\b/);
    return match ? `${match[1]}${match[2]}` : '';
};

const buildGeocodeCacheKey = ({ countrycodes, q, zipDigits, limit }) =>
    `geocode:v3:${countrycodes}:${q.toLowerCase()}:${zipDigits || 'nozip'}:${limit}`;

const lookupHereGeocode = async (query, limit, hereApiKey) => {
    if (!hereApiKey) return [];
    try {
        const url = new URL('https://geocode.search.hereapi.com/v1/geocode');
        url.searchParams.set('q', query);
        url.searchParams.set('limit', String(limit));
        url.searchParams.set('lang', 'pt-BR');
        url.searchParams.set('in', 'countryCode:BRA');
        url.searchParams.set('apiKey', hereApiKey);

        const res = await fetch(url, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(5000)
        });
        if (!res.ok) return [];
        const payload = await res.json();
        const items = Array.isArray(payload?.items) ? payload.items : [];
        return items
            .filter((entry) => Number.isFinite(entry?.position?.lat) && Number.isFinite(entry?.position?.lng))
            .map((entry) => ({
                lat: String(entry.position.lat),
                lon: String(entry.position.lng),
                display_name: entry?.address?.label || entry?.title || query,
                importance: Number(entry?.scoring?.queryScore ?? 0.65),
                resultType: entry?.resultType || '',
                address: {
                    house_number: entry?.address?.houseNumber || undefined,
                    road: entry?.address?.street || undefined,
                    suburb: entry?.address?.district || undefined,
                    city: entry?.address?.city || undefined,
                    state: entry?.address?.stateCode || entry?.address?.state || undefined,
                    postcode: entry?.address?.postalCode || undefined
                }
            }));
    } catch {
        return [];
    }
};

const lookupBrasilApiCep = async (zipDigits) => {
    if (!/^\d{8}$/.test(zipDigits)) return null;
    try {
        const res = await fetch(`https://brasilapi.com.br/api/cep/v2/${zipDigits}`, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(3000)
        });
        if (!res.ok) return null;
        const cepData = await res.json();
        const lon = Number.parseFloat(String(cepData?.location?.coordinates?.longitude ?? ''));
        const lat = Number.parseFloat(String(cepData?.location?.coordinates?.latitude ?? ''));
        const formattedZip = `${zipDigits.slice(0, 5)}-${zipDigits.slice(5)}`;
        const displayName = [cepData?.street, cepData?.neighborhood, cepData?.city, cepData?.state, formattedZip, 'Brasil']
            .filter(Boolean)
            .join(', ');
        const hint = {
            street: cepData?.street || '',
            neighborhood: cepData?.neighborhood || '',
            city: cepData?.city || '',
            state: cepData?.state || '',
            zipCode: formattedZip
        };
        if (Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0)) {
            return {
                hint,
                result: {
                    lat: String(lat),
                    lon: String(lon),
                    display_name: displayName || formattedZip,
                    importance: 0.45,
                    address: {
                        road: cepData?.street || undefined,
                        suburb: cepData?.neighborhood || undefined,
                        city: cepData?.city || undefined,
                        state: cepData?.state || undefined,
                        postcode: formattedZip
                    }
                }
            };
        }
        return { hint, result: null };
    } catch {
        return null;
    }
};

const lookupViaCepHint = async (zipDigits) => {
    if (!/^\d{8}$/.test(zipDigits)) return null;
    try {
        const res = await fetch(`https://viacep.com.br/ws/${zipDigits}/json/`, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(2500)
        });
        if (!res.ok) return null;
        const data = await res.json();
        if (!data || data.erro) return null;
        return {
            street: data.logradouro || '',
            neighborhood: data.bairro || '',
            city: data.localidade || '',
            state: data.uf || '',
            zipCode: data.cep || `${zipDigits.slice(0, 5)}-${zipDigits.slice(5)}`
        };
    } catch {
        return null;
    }
};

const resolveCepFallback = async (zipDigits) => {
    if (!zipDigits) return { hint: null, result: null };
    const brasilApi = await lookupBrasilApiCep(zipDigits);
    if (brasilApi?.result || brasilApi?.hint?.street) {
        return brasilApi;
    }
    const viaCepHint = await lookupViaCepHint(zipDigits);
    return { hint: viaCepHint || brasilApi?.hint || null, result: null };
};

export const processGeocodeRequest = async ({
    req,
    query = {},
    body = {},
    store,
    userAgent = process.env.GEOCODE_USER_AGENT || 'RotaBoa-API/1.1',
    hereApiKey = (process.env.HERE_API_KEY || '').trim()
}) => {
    const cacheTtl = parsePositiveIntEnv(process.env.GEOCODE_CACHE_TTL_SECONDS, 2592000);
    const rateLimit = parsePositiveIntEnv(process.env.GEOCODE_RATE_LIMIT_PER_MIN, 120);

    if (req.method !== 'GET' && req.method !== 'POST') {
        return { status: 405, headers: {}, body: { ok: false, error: 'method_not_allowed' } };
    }
    if (!isOriginAllowed(req)) {
        return { status: 403, headers: {}, body: { ok: false, error: 'origin_not_allowed' } };
    }

    const rate = await checkStoreRateLimit(req, store, 'geocode', rateLimit);
    if (!rate.allowed) {
        return { status: 429, headers: { 'Cache-Control': 'no-store' }, body: { ok: false, error: 'rate_limit_exceeded' } };
    }

    if (req.method === 'POST') {
        if (!store?.isConfigured?.()) {
            return { status: 200, headers: { 'Cache-Control': 'no-store' }, body: { ok: true, configured: false, results: {} } };
        }
        const rawQueries = Array.isArray(body?.queries) ? body.queries.slice(0, MAX_BATCH_GEOCODE) : [];
        const entries = rawQueries
            .map((entry) => {
                const q = String(entry?.q || '').trim();
                if (!q || q.length > 300) return null;
                const limitRaw = Number.parseInt(String(entry?.limit || '3'), 10);
                const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 10) : 3;
                const countrycodes = String(entry?.countrycodes || 'br').trim().toLowerCase().replace(/[^a-z,]/g, '') || 'br';
                const zipDigits = countrycodes === 'br' ? extractBrazilZip(entry?.zip, q) : '';
                return {
                    id: String(entry?.id || q.toLowerCase()),
                    cacheKey: buildGeocodeCacheKey({ countrycodes, q, zipDigits, limit })
                };
            })
            .filter(Boolean);

        if (entries.length === 0) {
            return { status: 200, headers: { 'Cache-Control': 'no-store' }, body: { ok: true, configured: true, results: {} } };
        }

        const uniqueCacheKeys = [...new Set(entries.map((entry) => entry.cacheKey))];
        const cachedValues = await store.mGetJson(uniqueCacheKeys);
        const byCacheKey = new Map();
        uniqueCacheKeys.forEach((cacheKey, idx) => {
            const parsed = cachedValues[idx];
            if (Array.isArray(parsed) && parsed.length > 0) byCacheKey.set(cacheKey, parsed);
        });

        const results = {};
        entries.forEach(({ id, cacheKey }) => {
            const hit = byCacheKey.get(cacheKey);
            if (hit) results[id] = hit;
        });
        return { status: 200, headers: { 'Cache-Control': 'no-store' }, body: { ok: true, configured: true, results } };
    }

    const q = String(query?.q || '').trim();
    const limitRaw = Number.parseInt(String(query?.limit || '3'), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 10) : 3;
    const countrycodes = String(query?.countrycodes || 'br').trim().toLowerCase().replace(/[^a-z,]/g, '') || 'br';
    const zipDigits = countrycodes === 'br' ? extractBrazilZip(query?.zip, q) : '';
    const allowCepFallback = String(query?.cepFallback || '0') === '1';

    if (!q || q.length > 300) {
        return { status: 400, headers: {}, body: { ok: false, error: 'invalid_or_missing_q' } };
    }

    const cacheKey = buildGeocodeCacheKey({ countrycodes, q, zipDigits, limit });
    const cached = await store?.getJson?.(cacheKey);
    if (Array.isArray(cached) && cached.length > 0) {
        return {
            status: 200,
            headers: { 'Cache-Control': EDGE_GEOCODE_CACHE_HEADER },
            body: { ok: true, source: 'upstash-cache', data: cached }
        };
    }

    let upstreamStatus = 504;
    let upstreamOk = false;
    let validData = [];

    try {
        const upstream = new URL('https://nominatim.openstreetmap.org/search');
        upstream.searchParams.set('format', 'json');
        upstream.searchParams.set('addressdetails', '1');
        upstream.searchParams.set('accept-language', 'pt-BR');
        upstream.searchParams.set('q', q);
        upstream.searchParams.set('limit', String(limit));
        upstream.searchParams.set('countrycodes', countrycodes);

        const upstreamRes = await fetch(upstream, {
            headers: { 'User-Agent': userAgent },
            signal: AbortSignal.timeout(7000)
        });
        upstreamStatus = upstreamRes.status;
        upstreamOk = upstreamRes.ok;
        const data = await upstreamRes.json().catch(() => []);
        validData = Array.isArray(data) ? data : [];
    } catch {
        upstreamStatus = 504;
        upstreamOk = false;
    }

    if (upstreamOk && validData.length > 0) {
        await store?.setJson?.(cacheKey, validData, cacheTtl);
        return {
            status: 200,
            headers: { 'Cache-Control': EDGE_GEOCODE_CACHE_HEADER },
            body: { ok: true, source: 'nominatim-api', data: validData, status: upstreamStatus }
        };
    }

    if (hereApiKey && countrycodes === 'br') {
        const hereData = await lookupHereGeocode(q, limit, hereApiKey);
        if (hereData.length > 0) {
            await store?.setJson?.(cacheKey, hereData, cacheTtl);
            return {
                status: 200,
                headers: { 'Cache-Control': EDGE_GEOCODE_CACHE_HEADER },
                body: { ok: true, source: 'here-geocode', data: hereData, status: 200 }
            };
        }
    }

    let cepHint = null;
    if (allowCepFallback && zipDigits) {
        const cepLookup = await resolveCepFallback(zipDigits);
        cepHint = cepLookup?.hint || null;
        if (cepLookup?.result) {
            const cepData = [cepLookup.result];
            await store?.setJson?.(cacheKey, cepData, cacheTtl);
            return {
                status: 200,
                headers: { 'Cache-Control': EDGE_GEOCODE_CACHE_HEADER },
                body: { ok: true, source: 'brasilapi-cep-v2', data: cepData, cepHint, status: 200 }
            };
        }
    }

    return {
        status: upstreamOk ? 200 : upstreamStatus,
        headers: { 'Cache-Control': 'no-store' },
        body: {
            ok: upstreamOk,
            source: 'nominatim-api',
            data: validData,
            ...(cepHint ? { cepHint } : {}),
            status: upstreamStatus
        }
    };
};

const buildOsrmQueryParams = (service, input) => {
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

const fetchOsrmFromBase = async (baseUrl, service, coords, queryString) => {
    const res = await fetch(`${baseUrl}/${service}/v1/driving/${coords}?${queryString}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data && data.code === 'Ok' ? data : null;
};

export const processRouteRequest = async ({
    req,
    input = {},
    store,
    primaryOsrm = (process.env.OSRM_BASE_URL || 'https://router.project-osrm.org').trim().replace(/\/+$/, ''),
    fallbackOsrm = (process.env.OSRM_FALLBACK_URL || 'https://routing.openstreetmap.de/routed-car').trim().replace(/\/+$/, '')
}) => {
    const cacheTtl = parsePositiveIntEnv(process.env.ROUTE_CACHE_TTL_SECONDS, 86400);
    const rateLimit = parsePositiveIntEnv(process.env.ROUTE_RATE_LIMIT_PER_MIN, 90);

    if (req.method !== 'GET' && req.method !== 'POST') {
        return { status: 405, headers: {}, body: { ok: false, error: 'method_not_allowed' } };
    }
    if (!isOriginAllowed(req)) {
        return { status: 403, headers: {}, body: { ok: false, error: 'origin_not_allowed' } };
    }

    const rate = await checkStoreRateLimit(req, store, 'route', rateLimit);
    const headers = { 'X-RateLimit-Remaining': String(rate.remaining) };
    if (!rate.allowed) {
        return {
            status: 429,
            headers: { ...headers, 'Retry-After': '60', 'Cache-Control': 'no-store' },
            body: { ok: false, error: 'rate_limit_exceeded' }
        };
    }

    const service = String(input?.service || '').trim().toLowerCase();
    const coords = String(input?.coords || '').trim();
    if (!ALLOWED_ROUTE_SERVICES.has(service)) {
        return { status: 400, headers, body: { ok: false, error: 'invalid_service' } };
    }
    if (!coords || coords.length > 6000 || !COORDS_PATTERN.test(coords)) {
        return { status: 400, headers, body: { ok: false, error: 'invalid_coords' } };
    }
    const pairs = coords.split(';');
    if (pairs.length < 2 || pairs.length > MAX_COORDS_POINTS) {
        return { status: 400, headers, body: { ok: false, error: 'coords_count_out_of_range' } };
    }
    const hasOutOfRange = pairs.some((pair) => {
        const [lonStr, latStr] = pair.split(',');
        const lon = Number(lonStr);
        const lat = Number(latStr);
        return !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90;
    });
    if (hasOutOfRange) {
        return { status: 400, headers, body: { ok: false, error: 'coords_out_of_bounds' } };
    }

    const queryString = buildOsrmQueryParams(service, input);
    const digest = crypto.createHash('sha256').update(`${service}:${queryString}:${coords}`).digest('hex').slice(0, 32);
    const cacheKey = `osrm:v1:${service}:${digest}`;

    const cached = await store?.getJson?.(cacheKey);
    if (cached && cached.code === 'Ok') {
        if (req.method === 'GET') headers['Cache-Control'] = EDGE_ROUTE_CACHE_HEADER;
        return { status: 200, headers, body: { ok: true, source: 'upstash-cache', data: cached } };
    }

    const bases = primaryOsrm === fallbackOsrm ? [primaryOsrm] : [primaryOsrm, fallbackOsrm];
    for (let i = 0; i < bases.length; i += 1) {
        try {
            const payload = await fetchOsrmFromBase(bases[i], service, coords, queryString);
            if (payload) {
                await store?.setJson?.(cacheKey, payload, cacheTtl);
                if (req.method === 'GET') headers['Cache-Control'] = EDGE_ROUTE_CACHE_HEADER;
                return {
                    status: 200,
                    headers,
                    body: { ok: true, source: i === 0 ? 'osrm-primary' : 'osrm-fallback', data: payload }
                };
            }
        } catch {
            // Try next mirror
        }
    }

    return {
        status: 502,
        headers: { ...headers, 'Cache-Control': 'no-store' },
        body: { ok: false, error: 'route_upstream_failed' }
    };
};

const sanitizePinKey = (value) =>
    String(value ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9|_-]/g, '')
        .slice(0, 180);

export const processPinsRequest = async ({ req, body = {}, store }) => {
    const baseHeaders = { 'Cache-Control': 'no-store' };
    const cacheTtl = parsePositiveIntEnv(process.env.PINS_CACHE_TTL_SECONDS, 15552000);
    const rateLimit = parsePositiveIntEnv(process.env.PINS_RATE_LIMIT_PER_MIN, 60);

    if (req.method !== 'POST') {
        return { status: 405, headers: baseHeaders, body: { ok: false, error: 'method_not_allowed' } };
    }
    if (!isOriginAllowed(req)) {
        return { status: 403, headers: baseHeaders, body: { ok: false, error: 'origin_not_allowed' } };
    }
    if (!store?.isConfigured?.()) {
        return { status: 200, headers: baseHeaders, body: { ok: true, configured: false, pins: {} } };
    }

    const rate = await checkStoreRateLimit(req, store, 'pins', rateLimit);
    const headers = { ...baseHeaders, 'X-RateLimit-Remaining': String(rate.remaining) };
    if (!rate.allowed) {
        return {
            status: 429,
            headers: { ...headers, 'Retry-After': '60' },
            body: { ok: false, error: 'rate_limit_exceeded' }
        };
    }

    const action = String(body?.action || '').trim();

    if (action === 'lookup') {
        const rawKeys = Array.isArray(body?.keys) ? body.keys.slice(0, MAX_LOOKUP_KEYS * 2) : [];
        const cleanKeys = [...new Set(rawKeys.map(sanitizePinKey).filter(Boolean))].slice(0, MAX_LOOKUP_KEYS);
        if (cleanKeys.length === 0) {
            return { status: 200, headers, body: { ok: true, configured: true, pins: {} } };
        }
        const values = await store.mGetJson(cleanKeys.map((key) => `pin:v1:${key}`));
        const pins = {};
        cleanKeys.forEach((key, idx) => {
            const parsed = values[idx];
            if (parsed && Number.isFinite(parsed?.lat) && Number.isFinite(parsed?.lon)) {
                pins[key] = parsed;
            }
        });
        return { status: 200, headers, body: { ok: true, configured: true, pins } };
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
            return { status: 400, headers, body: { ok: false, error: 'invalid_pin_payload' } };
        }
        const record = {
            lat: Number(lat.toFixed(6)),
            lon: Number(lon.toFixed(6)),
            address: String(body?.address || '').trim().slice(0, 240),
            zipCode: String(body?.zipCode || '').trim().slice(0, 16),
            updatedAt: new Date().toISOString()
        };
        await store.setJson(`pin:v1:${key}`, record, cacheTtl);
        return { status: 200, headers, body: { ok: true, configured: true, key, pin: record } };
    }

    return { status: 400, headers, body: { ok: false, error: 'invalid_action' } };
};
