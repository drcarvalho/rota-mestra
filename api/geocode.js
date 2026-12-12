import {
    checkRateLimit,
    isOriginAllowed,
    isUpstashConfigured,
    parsePositiveIntEnv,
    parseRequestBody,
    readJsonCache,
    upstashCommand,
    writeJsonCache
} from './_upstash.js';

const USER_AGENT = process.env.GEOCODE_USER_AGENT || 'RotaBoa-Vercel/1.1';
const HERE_API_KEY = (process.env.HERE_API_KEY || '').trim();
const CACHE_TTL_SECONDS = parsePositiveIntEnv(process.env.GEOCODE_CACHE_TTL_SECONDS, 2592000); // 30 days
const RATE_LIMIT_PER_MIN = parsePositiveIntEnv(process.env.GEOCODE_RATE_LIMIT_PER_MIN, 120);
const EDGE_CACHE_HEADER = 'public, s-maxage=86400, stale-while-revalidate=604800';
const MAX_BATCH_LOOKUPS = 100;

const buildGeocodeCacheKey = ({ countrycodes, q, zipDigits, limit }) =>
    `geocode:v3:${countrycodes}:${q.toLowerCase()}:${zipDigits || 'nozip'}:${limit}`;

const extractBrazilZip = (rawZip, rawQuery) => {
    const direct = String(rawZip || '').replace(/\D/g, '');
    if (direct.length === 8) return direct;
    const match = String(rawQuery || '').match(/\b(\d{5})-?(\d{3})\b/);
    return match ? `${match[1]}${match[2]}` : '';
};

const lookupHereGeocode = async (query, limit) => {
    if (!HERE_API_KEY) return [];
    try {
        const url = new URL('https://geocode.search.hereapi.com/v1/geocode');
        url.searchParams.set('q', query);
        url.searchParams.set('limit', String(limit));
        url.searchParams.set('lang', 'pt-BR');
        url.searchParams.set('in', 'countryCode:BRA');
        url.searchParams.set('apiKey', HERE_API_KEY);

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

export default async function handler(req, res) {
    if (req.method !== 'GET' && req.method !== 'POST') {
        res.status(405).json({ ok: false, error: 'method_not_allowed' });
        return;
    }

    if (!isOriginAllowed(req)) {
        res.status(403).json({ ok: false, error: 'origin_not_allowed' });
        return;
    }

    const rate = await checkRateLimit(req, 'geocode', RATE_LIMIT_PER_MIN);
    if (!rate.allowed) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(429).json({ ok: false, error: 'rate_limit_exceeded' });
        return;
    }

    if (req.method === 'POST') {
        res.setHeader('Cache-Control', 'no-store');
        if (!isUpstashConfigured()) {
            res.status(200).json({ ok: true, configured: false, results: {} });
            return;
        }
        const body = await parseRequestBody(req);
        const rawQueries = Array.isArray(body?.queries) ? body.queries.slice(0, MAX_BATCH_LOOKUPS) : [];
        const normalizedEntries = rawQueries
            .map((entry) => {
                const q = String(entry?.q || '').trim();
                if (!q || q.length > 300) return null;
                const limitRaw = Number.parseInt(String(entry?.limit || '3'), 10);
                const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 10) : 3;
                const countrycodes = String(entry?.countrycodes || 'br')
                    .trim()
                    .toLowerCase()
                    .replace(/[^a-z,]/g, '') || 'br';
                const zipDigits = countrycodes === 'br' ? extractBrazilZip(entry?.zip, q) : '';
                const cacheKey = buildGeocodeCacheKey({ countrycodes, q, zipDigits, limit });
                return { id: String(entry?.id || q.toLowerCase()), cacheKey };
            })
            .filter(Boolean);

        if (normalizedEntries.length === 0) {
            res.status(200).json({ ok: true, configured: true, results: {} });
            return;
        }

        const uniqueCacheKeys = [...new Set(normalizedEntries.map((item) => item.cacheKey))];
        const cachedValues = await upstashCommand(['MGET', ...uniqueCacheKeys]);
        const byCacheKey = new Map();
        if (Array.isArray(cachedValues)) {
            uniqueCacheKeys.forEach((cacheKey, idx) => {
                const raw = cachedValues[idx];
                if (!raw) return;
                try {
                    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        byCacheKey.set(cacheKey, parsed);
                    }
                } catch {
                    // ignore invalid cache entry
                }
            });
        }

        const results = {};
        normalizedEntries.forEach(({ id, cacheKey }) => {
            const hit = byCacheKey.get(cacheKey);
            if (hit) results[id] = hit;
        });
        res.status(200).json({ ok: true, configured: true, results });
        return;
    }

    const q = String(req.query?.q || '').trim();
    const limitRaw = Number.parseInt(String(req.query?.limit || '3'), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 10) : 3;
    const countrycodes = String(req.query?.countrycodes || 'br')
        .trim()
        .toLowerCase()
        .replace(/[^a-z,]/g, '') || 'br';
    const zipDigits = countrycodes === 'br' ? extractBrazilZip(req.query?.zip, q) : '';
    const allowCepFallback = String(req.query?.cepFallback || '0') === '1';

    if (!q || q.length > 300) {
        res.status(400).json({ ok: false, error: 'invalid_or_missing_q' });
        return;
    }

    const cacheKey = buildGeocodeCacheKey({ countrycodes, q, zipDigits, limit });

    const cached = await readJsonCache(cacheKey);
    if (Array.isArray(cached) && cached.length > 0) {
        res.setHeader('Cache-Control', EDGE_CACHE_HEADER);
        res.status(200).json({ ok: true, source: 'upstash-cache', data: cached });
        return;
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
            headers: { 'User-Agent': USER_AGENT },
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
        res.setHeader('Cache-Control', EDGE_CACHE_HEADER);
        await writeJsonCache(cacheKey, validData, CACHE_TTL_SECONDS);
        res.status(200).json({
            ok: true,
            source: 'nominatim-api',
            data: validData,
            status: upstreamStatus
        });
        return;
    }

    // Optional HERE Geocoding v1 fallback (30,000 free requests/month when HERE_API_KEY is configured)
    if (HERE_API_KEY && countrycodes === 'br') {
        const hereData = await lookupHereGeocode(q, limit);
        if (hereData.length > 0) {
            res.setHeader('Cache-Control', EDGE_CACHE_HEADER);
            await writeJsonCache(cacheKey, hereData, CACHE_TTL_SECONDS);
            res.status(200).json({
                ok: true,
                source: 'here-geocode',
                data: hereData,
                status: 200
            });
            return;
        }
    }

    let cepHint = null;
    if (allowCepFallback && zipDigits) {
        const cepLookup = await resolveCepFallback(zipDigits);
        cepHint = cepLookup?.hint || null;
        if (cepLookup?.result) {
            const cepData = [cepLookup.result];
            res.setHeader('Cache-Control', EDGE_CACHE_HEADER);
            await writeJsonCache(cacheKey, cepData, CACHE_TTL_SECONDS);
            res.status(200).json({
                ok: true,
                source: 'brasilapi-cep-v2',
                data: cepData,
                cepHint,
                status: 200
            });
            return;
        }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(upstreamOk ? 200 : upstreamStatus).json({
        ok: upstreamOk,
        source: 'nominatim-api',
        data: validData,
        ...(cepHint ? { cepHint } : {}),
        status: upstreamStatus
    });
}
