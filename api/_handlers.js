import crypto from 'node:crypto';
import { getClientIp, getCorsHeaders, isOriginAllowed, parsePositiveIntEnv } from './_upstash.js';

const EDGE_GEOCODE_CACHE_HEADER = 'public, s-maxage=86400, stale-while-revalidate=604800';
const EDGE_ROUTE_CACHE_HEADER = 'public, s-maxage=3600, stale-while-revalidate=86400';

const ALLOWED_ROUTE_SERVICES = new Set(['route', 'table', 'trip']);
const COORDS_PATTERN = /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?(?:;-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?)+$/;
const MAX_COORDS_POINTS = 120;
const MAX_LOOKUP_KEYS = 200;
const MAX_BATCH_GEOCODE = 100;
const MAX_SHARE_ITEMS = 500;

// --- Commercial plans (honest, backend-only) ---------------------------------
// There is no billing here and nothing pretends otherwise. When the operator
// configures PLAN_PRO_TOKENS (comma-separated secrets, optionally bound to a
// team as "token:teamCode"), requests carrying a valid token — via the
// X-Plan-Token header or Authorization: Bearer — get the Pro limits and
// everyone else gets the Free limits. Without PLAN_PRO_TOKENS the limits are
// NOT enforced (everyone gets the Pro defaults, i.e. the historical
// behaviour), so existing deployments do not regress. Issuing/revoking
// tokens and charging for them is the operator's job, outside this API.
//
// FREE BETA (growth phase, the default): while the beta is on, the Free×Pro
// limits are NOT enforced for anyone — token or not, everyone gets the Pro
// limits — so the product is genuinely free until there are many users. The
// beta is ON by default and only FREE_BETA=false turns it off, restoring the
// exact behaviour above. The frontend mirrors this with VITE_FREE_BETA=false
// (src/config/plans.js); both sides must agree when billing starts. The
// beta never weakens the safety limits (rate limits, payload caps, pins/
// share protections): those are abuse controls, not paywalls.
export const isFreeBetaEnabled = () =>
    String(process.env.FREE_BETA ?? '').trim().toLowerCase() !== 'false';
const parseNonNegativeIntEnv = (value, fallback) => {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

const parseProTokens = () => String(process.env.PLAN_PRO_TOKENS || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
        const separator = entry.indexOf(':');
        if (separator === -1) return { token: entry, teamCode: null };
        return {
            token: entry.slice(0, separator).trim(),
            teamCode: sanitizeTeamCode(entry.slice(separator + 1))
        };
    })
    .filter((entry) => entry.token.length >= 12);

const extractBearerToken = (req) => {
    const authHeader = String(req?.headers?.authorization || '');
    return authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
};

export const resolvePlan = (req) => {
    const freeBeta = isFreeBetaEnabled();
    const proTokens = parseProTokens();
    const provided = String(req?.headers?.['x-plan-token'] || '').trim() || extractBearerToken(req);
    const match = provided
        ? proTokens.find((entry) => timingSafeTokenMatch(provided, entry.token))
        : null;
    // Beta on: nobody is limited, but a valid token still identifies the
    // plan/team truthfully in responses (and pins token checks are separate).
    if (freeBeta) {
        return { plan: match ? 'pro' : 'free', enforced: false, freeBeta: true, teamCode: match?.teamCode ?? null };
    }
    if (proTokens.length === 0) return { plan: 'free', enforced: false, freeBeta: false, teamCode: null };
    return match
        ? { plan: 'pro', enforced: true, freeBeta: false, teamCode: match.teamCode }
        : { plan: 'free', enforced: true, freeBeta: false, teamCode: null };
};

const getPlanLimits = (planInfo) => {
    const isFreeEnforced = !planInfo.freeBeta && planInfo.enforced && planInfo.plan === 'free';
    const pick = (freeEnv, freeDefault, proEnv, proDefault) => (isFreeEnforced
        ? parsePositiveIntEnv(process.env[freeEnv], freeDefault)
        : parsePositiveIntEnv(process.env[proEnv], proDefault));
    return {
        shareMaxItems: Math.min(MAX_SHARE_ITEMS, pick('PLAN_FREE_SHARE_MAX_ITEMS', 150, 'PLAN_PRO_SHARE_MAX_ITEMS', MAX_SHARE_ITEMS)),
        pinsLookupMaxKeys: pick('PLAN_FREE_PINS_LOOKUP_MAX_KEYS', 100, 'PLAN_PRO_PINS_LOOKUP_MAX_KEYS', MAX_LOOKUP_KEYS),
        geocodeBatchMax: pick('PLAN_FREE_GEOCODE_BATCH_MAX', 80, 'PLAN_PRO_GEOCODE_BATCH_MAX', MAX_BATCH_GEOCODE),
        routeMaxPoints: Math.min(MAX_COORDS_POINTS, pick('PLAN_FREE_ROUTE_MAX_POINTS', 100, 'PLAN_PRO_ROUTE_MAX_POINTS', MAX_COORDS_POINTS)),
        shareTtlCapSeconds: isFreeEnforced
            ? parsePositiveIntEnv(process.env.PLAN_FREE_SHARE_TTL_SECONDS, 172800)
            : null
    };
};

const logApiEvent = (level, event, fields = {}) => {
    if (process.env.NODE_ENV === 'test' || process.env.API_SILENT_LOGS === '1') return;
    try {
        console.log(JSON.stringify({
            ts: new Date().toISOString(),
            level,
            event,
            ...fields
        }));
    } catch {
        // noop
    }
};

const getRequestId = (req) => {
    const incoming = String(req?.headers?.['x-request-id'] || '').trim().slice(0, 64);
    return incoming || crypto.randomUUID();
};

const timingSafeTokenMatch = (provided, expected) => {
    const a = Buffer.from(String(provided || ''), 'utf8');
    const b = Buffer.from(String(expected || ''), 'utf8');
    if (!a.length || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
};

const memoryRateCounters = new Map();

const checkStoreRateLimit = async (req, store, namespace, maxPerMinute) => {
    if (!Number.isFinite(maxPerMinute) || maxPerMinute <= 0) {
        return { allowed: true, remaining: maxPerMinute };
    }
    // Hash the IP: rate-limit keys live in Redis/logs and an IP is personal
    // data; the hash is enough to bucket and useless to read back.
    const ipHash = crypto.createHash('sha256').update(getClientIp(req)).digest('hex').slice(0, 16);
    const windowBucket = Math.floor(Date.now() / 60000);
    const key = `rl:${namespace}:${ipHash}:${windowBucket}`;

    if (store?.incrRateLimit) {
        try {
            const count = await store.incrRateLimit(key, 70);
            if (typeof count === 'number') {
                return { allowed: count <= maxPerMinute, remaining: Math.max(0, maxPerMinute - count) };
            }
        } catch {
            // Store outage must not 500 the request: fall through to the
            // in-process limiter below (per-instance, still a real limit).
        }
    }

    // Prune only expired buckets. Clearing the whole map (the old behaviour)
    // reset every counter at once and could be triggered on purpose.
    if (memoryRateCounters.size > 2000) {
        for (const existingKey of memoryRateCounters.keys()) {
            if (!existingKey.endsWith(`:${windowBucket}`)) memoryRateCounters.delete(existingKey);
        }
    }
    const next = (memoryRateCounters.get(key) || 0) + 1;
    memoryRateCounters.set(key, next);
    return { allowed: next <= maxPerMinute, remaining: Math.max(0, maxPerMinute - next) };
};

// Cache reads/writes degrade honestly: a store failure means "no cache",
// never a fabricated result and never an unhandled 500. Writes that carry
// user data (pins/share) check the boolean separately at the call site.
const safeGetJson = async (store, key) => {
    try { return await store?.getJson?.(key); } catch { return null; }
};
const safeMGetJson = async (store, keys) => {
    try {
        const values = await store?.mGetJson?.(keys);
        return Array.isArray(values) ? values : [];
    } catch { return []; }
};
const safeSetJson = async (store, key, value, ttlSeconds) => {
    try { return await store?.setJson?.(key, value, ttlSeconds); } catch { return false; }
};

const extractBrazilZip = (rawZip, rawQuery) => {
    const direct = String(rawZip || '').replace(/\D/g, '');
    if (direct.length === 8) return direct;
    const match = String(rawQuery || '').match(/\b(\d{5})-?(\d{3})\b/);
    return match ? `${match[1]}${match[2]}` : '';
};

const buildGeocodeCacheKey = ({ countrycodes, q, zipDigits, limit }) => {
    const normalizedQuery = String(q || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const digest = crypto.createHash('sha256')
        .update(`${countrycodes}:${normalizedQuery}:${zipDigits || 'nozip'}:${limit}`)
        .digest('hex');
    return `geocode:v4:${digest}`;
};

const sanitizeCountryCodes = (value) => {
    const codes = String(value || 'br').trim().toLowerCase()
        .split(',')
        .map((code) => code.trim())
        .filter((code) => /^[a-z]{2}$/.test(code))
        .slice(0, 5);
    return codes.length > 0 ? codes.join(',') : 'br';
};

// Rejects null, empty strings, booleans and arrays that Number() coerces to 0.
const toFiniteNumber = (value) => {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean' || Array.isArray(value)) {
        return Number.NaN;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : Number.NaN;
};

// Whitelist what we cache/return from Nominatim: bounded strings, no surprise
// nested payloads, and only fields the app actually reads.
const sanitizeGeocodeResults = (data) => (Array.isArray(data) ? data : [])
    .filter((entry) => {
        const lat = toFiniteNumber(entry?.lat);
        const lon = toFiniteNumber(entry?.lon);
        return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    })
    .slice(0, 10)
    .map((entry) => {
        const address = {};
        for (const field of ['house_number', 'road', 'suburb', 'neighbourhood', 'city', 'town', 'village', 'state', 'postcode', 'country']) {
            const value = entry?.address?.[field];
            if (value) address[field] = String(value).slice(0, 200);
        }
        const importance = toFiniteNumber(entry.importance);
        return {
            lat: String(entry.lat),
            lon: String(entry.lon),
            display_name: String(entry.display_name || '').slice(0, 500),
            importance: Number.isFinite(importance) ? importance : 0,
            ...(entry.resultType ? { resultType: String(entry.resultType).slice(0, 40) } : {}),
            address
        };
    });

// Nominatim public-instance policy: at most 1 request/second, a valid
// identifying User-Agent, results cached, attribution shown (the map does).
// This per-instance queue enforces the spacing on cache misses; serverless
// scale-out can still parallelise across instances, so heavy/commercial use
// needs a self-hosted Nominatim or a paid provider (NOMINATIM_BASE_URL /
// HERE_API_KEY). Set NOMINATIM_MIN_INTERVAL_MS=0 only for your own instance.
let nominatimChain = Promise.resolve();
let lastNominatimAt = 0;
let nominatimQueueDepth = 0;
const waitForNominatimSlot = (baseUrl) => {
    const isPublicInstance = /(^|\.)nominatim\.openstreetmap\.org$/i.test(safeHostname(baseUrl));
    const intervalMs = process.env.NOMINATIM_MIN_INTERVAL_MS !== undefined
        ? parseNonNegativeIntEnv(process.env.NOMINATIM_MIN_INTERVAL_MS, 1100)
        : (isPublicInstance ? 1100 : 0);
    if (intervalMs <= 0) return Promise.resolve();
    // Bounded queue: with many free users an unbounded 1 req/s queue just
    // turns into client timeouts piling up. Fail fast (503 + Retry-After,
    // fallbacks still run) instead of queueing minutes of work.
    const maxQueue = parsePositiveIntEnv(process.env.NOMINATIM_MAX_QUEUE, 20);
    if (nominatimQueueDepth >= maxQueue) {
        const busy = new Error('nominatim_queue_full');
        busy.code = 'nominatim_queue_full';
        return Promise.reject(busy);
    }
    nominatimQueueDepth += 1;
    const run = async () => {
        try {
            const waitMs = Math.max(0, lastNominatimAt + intervalMs - Date.now());
            if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
            lastNominatimAt = Date.now();
        } finally {
            nominatimQueueDepth -= 1;
        }
    };
    nominatimChain = nominatimChain.then(run, run);
    return nominatimChain;
};

// In-flight dedupe: identical cache misses arriving together (a whole team
// importing similar routes) share ONE upstream call instead of stampeding
// the public Nominatim/OSRM. Per-instance only; the shared cache covers
// the rest. Bounded so the map itself cannot grow without limit.
const inFlightUpstream = new Map();
const dedupeUpstream = (key, factory) => {
    const existing = inFlightUpstream.get(key);
    if (existing) return existing;
    if (inFlightUpstream.size >= 500) return factory();
    const promise = Promise.resolve()
        .then(factory)
        .finally(() => {
            if (inFlightUpstream.get(key) === promise) inFlightUpstream.delete(key);
        });
    inFlightUpstream.set(key, promise);
    return promise;
};

const safeHostname = (value) => {
    try { return new URL(value).hostname; } catch { return ''; }
};

const resolveUpstreamBaseUrl = (envValue, fallback) => {
    const candidate = String(envValue || '').trim().replace(/\/+$/, '');
    if (!candidate) return fallback;
    try {
        const url = new URL(candidate);
        if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) {
            return candidate;
        }
    } catch {
        // fall through to the safe default
    }
    return fallback;
};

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

const processGeocodeRequestInner = async ({
    req,
    query = {},
    body = {},
    store,
    userAgent = process.env.GEOCODE_USER_AGENT || 'RotaBoa-API/1.1',
    hereApiKey = (process.env.HERE_API_KEY || '').trim(),
    nominatimBaseUrl = resolveUpstreamBaseUrl(process.env.NOMINATIM_BASE_URL, 'https://nominatim.openstreetmap.org')
}) => {
    const cacheTtl = parsePositiveIntEnv(process.env.GEOCODE_CACHE_TTL_SECONDS, 2592000);
    const negativeCacheTtl = parsePositiveIntEnv(process.env.GEOCODE_NEGATIVE_CACHE_TTL_SECONDS, 3600);
    const rateLimit = parsePositiveIntEnv(process.env.GEOCODE_RATE_LIMIT_PER_MIN, 120);
    const planInfo = resolvePlan(req);
    const limits = getPlanLimits(planInfo);

    if (req.method !== 'GET' && req.method !== 'POST') {
        return { status: 405, headers: {}, body: { ok: false, error: 'method_not_allowed' } };
    }
    if (!isOriginAllowed(req)) {
        return { status: 403, headers: {}, body: { ok: false, error: 'origin_not_allowed' } };
    }

    const rate = await checkStoreRateLimit(req, store, 'geocode', rateLimit);
    const rateHeaders = { 'X-RateLimit-Remaining': String(rate.remaining) };
    if (!rate.allowed) {
        return {
            status: 429,
            headers: { ...rateHeaders, 'Retry-After': '60', 'Cache-Control': 'no-store' },
            body: { ok: false, error: 'rate_limit_exceeded' }
        };
    }

    if (req.method === 'POST') {
        // Batch cache lookup only: never calls the upstream, so it is safe to
        // answer even when the shared cache is not configured.
        if (!store?.isConfigured?.()) {
            return { status: 200, headers: { ...rateHeaders, 'Cache-Control': 'no-store' }, body: { ok: true, configured: false, plan: planInfo.plan, freeBeta: planInfo.freeBeta, results: {} } };
        }
        const rawQueries = Array.isArray(body?.queries) ? body.queries.slice(0, limits.geocodeBatchMax) : [];
        const entries = rawQueries
            .map((entry) => {
                const q = String(entry?.q || '').trim();
                if (!q || q.length > 300) return null;
                const limitRaw = Number.parseInt(String(entry?.limit || '3'), 10);
                const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 10) : 3;
                const countrycodes = sanitizeCountryCodes(entry?.countrycodes);
                const zipDigits = countrycodes === 'br' ? extractBrazilZip(entry?.zip, q) : '';
                return {
                    id: String(entry?.id || q.toLowerCase()).slice(0, 180),
                    cacheKey: buildGeocodeCacheKey({ countrycodes, q, zipDigits, limit })
                };
            })
            .filter(Boolean);

        if (entries.length === 0) {
            return { status: 200, headers: { ...rateHeaders, 'Cache-Control': 'no-store' }, body: { ok: true, configured: true, plan: planInfo.plan, freeBeta: planInfo.freeBeta, results: {} } };
        }

        const uniqueCacheKeys = [...new Set(entries.map((entry) => entry.cacheKey))];
        const cachedValues = await safeMGetJson(store, uniqueCacheKeys);
        const byCacheKey = new Map();
        uniqueCacheKeys.forEach((cacheKey, idx) => {
            const parsed = cachedValues[idx];
            // Empty arrays are negative-cache entries ("not found recently"):
            // returning them stops the client re-asking the upstream.
            if (Array.isArray(parsed)) byCacheKey.set(cacheKey, sanitizeGeocodeResults(parsed));
        });

        // Null-prototype object: a client-supplied id like "__proto__" must
        // be a plain key, never a prototype mutation.
        const results = Object.create(null);
        entries.forEach(({ id, cacheKey }) => {
            const hit = byCacheKey.get(cacheKey);
            if (hit) results[id] = hit;
        });
        return { status: 200, headers: { ...rateHeaders, 'Cache-Control': 'no-store' }, body: { ok: true, configured: true, plan: planInfo.plan, freeBeta: planInfo.freeBeta, results } };
    }

    const q = String(query?.q || '').trim();
    const limitRaw = Number.parseInt(String(query?.limit || '3'), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 10) : 3;
    const countrycodes = sanitizeCountryCodes(query?.countrycodes);
    const zipDigits = countrycodes === 'br' ? extractBrazilZip(query?.zip, q) : '';
    const allowCepFallback = String(query?.cepFallback || '0') === '1';

    if (!q || q.length > 300) {
        return { status: 400, headers: rateHeaders, body: { ok: false, error: 'invalid_or_missing_q' } };
    }

    const cacheKey = buildGeocodeCacheKey({ countrycodes, q, zipDigits, limit });
    const cached = await safeGetJson(store, cacheKey);
    if (Array.isArray(cached)) {
        const cleanCached = sanitizeGeocodeResults(cached);
        if (cleanCached.length > 0) {
            return {
                status: 200,
                headers: { ...rateHeaders, 'Cache-Control': EDGE_GEOCODE_CACHE_HEADER },
                body: { ok: true, source: 'upstash-cache', attribution: '© OpenStreetMap contributors', data: cleanCached }
            };
        }
        if (allowCepFallback && zipDigits) {
            const cepLookup = await resolveCepFallback(zipDigits);
            if (cepLookup?.result) {
                const cepData = sanitizeGeocodeResults([cepLookup.result]);
                if (cepData.length > 0) {
                    await safeSetJson(store, cacheKey, cepData, cacheTtl);
                    return {
                        status: 200,
                        headers: { ...rateHeaders, 'Cache-Control': EDGE_GEOCODE_CACHE_HEADER },
                        body: { ok: true, source: 'brasilapi-cep-v2', data: cepData, cepHint: cepLookup.hint || null, status: 200 }
                    };
                }
            }
            return {
                status: 200,
                headers: { ...rateHeaders, 'Cache-Control': 'no-store' },
                body: {
                    ok: true,
                    source: 'upstash-cache',
                    attribution: '© OpenStreetMap contributors',
                    data: [],
                    ...(cepLookup?.hint ? { cepHint: cepLookup.hint } : {})
                }
            };
        }
        return {
            status: 200,
            headers: { ...rateHeaders, 'Cache-Control': 'no-store' },
            body: { ok: true, source: 'upstash-cache', attribution: '© OpenStreetMap contributors', data: [] }
        };
    }

    const upstreamResult = await dedupeUpstream(`geocode:${cacheKey}`, async () => {
        try {
            const upstream = new URL(`${nominatimBaseUrl}/search`);
            upstream.searchParams.set('format', 'json');
            upstream.searchParams.set('addressdetails', '1');
            upstream.searchParams.set('accept-language', 'pt-BR');
            upstream.searchParams.set('q', q);
            upstream.searchParams.set('limit', String(limit));
            upstream.searchParams.set('countrycodes', countrycodes);

            await waitForNominatimSlot(nominatimBaseUrl);
            const upstreamRes = await fetch(upstream, {
                headers: { 'User-Agent': userAgent, Accept: 'application/json' },
                signal: AbortSignal.timeout(7000)
            });
            const data = upstreamRes.ok ? await upstreamRes.json().catch(() => []) : [];
            return {
                upstreamStatus: upstreamRes.status,
                upstreamOk: upstreamRes.ok,
                validData: sanitizeGeocodeResults(data),
                busy: false
            };
        } catch (err) {
            return {
                upstreamStatus: 504,
                upstreamOk: false,
                validData: [],
                busy: err?.code === 'nominatim_queue_full'
            };
        }
    });
    const { upstreamStatus, upstreamOk, validData, busy: upstreamBusy } = upstreamResult;

    if (upstreamOk && validData.length > 0) {
        await safeSetJson(store, cacheKey, validData, cacheTtl);
        return {
            status: 200,
            headers: { ...rateHeaders, 'Cache-Control': EDGE_GEOCODE_CACHE_HEADER },
            body: { ok: true, source: 'nominatim-api', attribution: '© OpenStreetMap contributors', data: validData, status: upstreamStatus }
        };
    }

    if (hereApiKey && countrycodes === 'br') {
        const hereData = sanitizeGeocodeResults(await lookupHereGeocode(q, limit, hereApiKey));
        if (hereData.length > 0) {
            await safeSetJson(store, cacheKey, hereData, cacheTtl);
            return {
                status: 200,
                headers: { ...rateHeaders, 'Cache-Control': EDGE_GEOCODE_CACHE_HEADER },
                body: { ok: true, source: 'here-geocode', data: hereData, status: 200 }
            };
        }
    }

    let cepHint = null;
    if (allowCepFallback && zipDigits) {
        const cepLookup = await resolveCepFallback(zipDigits);
        cepHint = cepLookup?.hint || null;
        if (cepLookup?.result) {
            const cepData = sanitizeGeocodeResults([cepLookup.result]);
            await safeSetJson(store, cacheKey, cepData, cacheTtl);
            return {
                status: 200,
                headers: { ...rateHeaders, 'Cache-Control': EDGE_GEOCODE_CACHE_HEADER },
                body: { ok: true, source: 'brasilapi-cep-v2', data: cepData, cepHint, status: 200 }
            };
        }
    }

    if (upstreamOk) {
        // Honest "not found": cache it briefly so repeated misses do not
        // hammer Nominatim, and never invent a coordinate.
        if (!cepHint) await safeSetJson(store, cacheKey, [], negativeCacheTtl);
        return {
            status: 200,
            headers: { ...rateHeaders, 'Cache-Control': 'no-store' },
            body: {
                ok: true,
                source: 'nominatim-api',
                attribution: '© OpenStreetMap contributors',
                data: [],
                ...(cepHint ? { cepHint } : {}),
                status: upstreamStatus
            }
        };
    }

    if (upstreamBusy) {
        // Queue full: honest backpressure, nothing cached, client retries.
        return {
            status: 503,
            headers: { ...rateHeaders, 'Cache-Control': 'no-store', 'Retry-After': '5' },
            body: {
                ok: false,
                error: 'geocode_upstream_busy',
                source: 'nominatim-api',
                data: [],
                ...(cepHint ? { cepHint } : {}),
                status: 503
            }
        };
    }

    // Upstream failed and every fallback missed: say so, with no data.
    return {
        status: upstreamStatus === 429 ? 429 : 502,
        headers: {
            ...rateHeaders,
            'Cache-Control': 'no-store',
            ...(upstreamStatus === 429 ? { 'Retry-After': '60' } : {})
        },
        body: {
            ok: false,
            error: 'geocode_upstream_failed',
            source: 'nominatim-api',
            data: [],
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
        headers: {
            Accept: 'application/json',
            // Identify the app to the OSRM operator (usage policy), same
            // contact-bearing value the operator sets for geocoding.
            'User-Agent': process.env.ROUTE_USER_AGENT || process.env.GEOCODE_USER_AGENT || 'RotaBoa-API/1.1'
        },
        signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || data.code !== 'Ok') return null;
    // Shape-check per service so a broken/mirrored upstream cannot poison
    // the cache with a payload the client would choke on.
    if (service === 'table' && !Array.isArray(data.distances)) return null;
    if (service === 'route' && !Array.isArray(data.routes)) return null;
    if (service === 'trip' && !Array.isArray(data.trips)) return null;
    return data;
};

const processRouteRequestInner = async ({
    req,
    input = {},
    store,
    primaryOsrm = resolveUpstreamBaseUrl(process.env.OSRM_BASE_URL, 'https://router.project-osrm.org'),
    fallbackOsrm = resolveUpstreamBaseUrl(process.env.OSRM_FALLBACK_URL, 'https://routing.openstreetmap.de/routed-car')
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
    const planInfo = resolvePlan(req);
    const limits = getPlanLimits(planInfo);
    if (pairs.length < 2 || pairs.length > MAX_COORDS_POINTS) {
        return { status: 400, headers, body: { ok: false, error: 'coords_count_out_of_range' } };
    }
    if (pairs.length > limits.routeMaxPoints) {
        return {
            status: 403,
            headers,
            body: { ok: false, error: 'plan_limit_exceeded', plan: planInfo.plan, freeBeta: planInfo.freeBeta, limit: limits.routeMaxPoints }
        };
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

    const cached = await safeGetJson(store, cacheKey);
    if (cached && cached.code === 'Ok') {
        if (req.method === 'GET') headers['Cache-Control'] = EDGE_ROUTE_CACHE_HEADER;
        return { status: 200, headers, body: { ok: true, source: 'upstash-cache', attribution: '© OpenStreetMap contributors', data: cached } };
    }

    const bases = primaryOsrm === fallbackOsrm ? [primaryOsrm] : [primaryOsrm, fallbackOsrm];
    const upstreamResult = await dedupeUpstream(`route:${cacheKey}`, async () => {
        for (let i = 0; i < bases.length; i += 1) {
            try {
                const payload = await fetchOsrmFromBase(bases[i], service, coords, queryString);
                if (payload) return { payload, source: i === 0 ? 'osrm-primary' : 'osrm-fallback' };
            } catch {
                // Try next mirror
            }
        }
        return { payload: null, source: null };
    });
    if (upstreamResult.payload) {
        await safeSetJson(store, cacheKey, upstreamResult.payload, cacheTtl);
        if (req.method === 'GET') headers['Cache-Control'] = EDGE_ROUTE_CACHE_HEADER;
        return {
            status: 200,
            headers,
            body: { ok: true, source: upstreamResult.source, attribution: '© OpenStreetMap contributors', data: upstreamResult.payload }
        };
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

const sanitizeTeamCode = (value) => {
    const clean = String(value ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '')
        .slice(0, 40);
    return clean.length >= 3 ? clean : 'public';
};

// Pin keys are derived from the customer address, so the storage key is a
// hash of team+key: the address itself never sits in a Redis key. Legacy
// (pre-hash) keys are still read so existing pins keep working; new saves
// write only the hashed key.
const buildPinStorageKey = (teamCode, pinKey) => {
    const digest = crypto.createHash('sha256').update(`${teamCode}:${pinKey}`).digest('hex');
    return `pin:v2:${digest}`;
};

const buildLegacyPinStorageKey = (teamCode, pinKey) =>
    (teamCode && teamCode !== 'public' ? `pin:v1:team:${teamCode}:${pinKey}` : `pin:v1:${pinKey}`);

// A pins request is authorised by the operator write token or by a Pro plan
// token (bound tokens only for their own team). The team code alone is a
// namespace, NOT a credential — see PINS_REQUIRE_TOKEN in .env.example.
const hasValidPinsToken = (req, body, teamCode) => {
    const writeToken = String(process.env.PINS_WRITE_TOKEN || '').trim();
    const bearer = extractBearerToken(req);
    const customToken = String(req?.headers?.['x-pins-token'] || body?.token || '').trim();
    const provided = bearer || customToken;
    if (writeToken && timingSafeTokenMatch(provided, writeToken)) return true;
    const planToken = String(req?.headers?.['x-plan-token'] || '').trim() || provided;
    if (!planToken) return false;
    return parseProTokens().some((entry) => timingSafeTokenMatch(planToken, entry.token)
        && (!entry.teamCode || entry.teamCode === teamCode));
};

const publicPinRecord = (record) => ({
    lat: record.lat,
    lon: record.lon,
    ...(record.updatedAt ? { updatedAt: String(record.updatedAt).slice(0, 40) } : {})
});

const processPinsRequestInner = async ({ req, body = {}, store }) => {
    const requestId = getRequestId(req);
    const baseHeaders = { 'Cache-Control': 'no-store', 'X-Request-Id': requestId };
    const cacheTtl = parsePositiveIntEnv(process.env.PINS_CACHE_TTL_SECONDS, 15552000);
    const rateLimit = parsePositiveIntEnv(process.env.PINS_RATE_LIMIT_PER_MIN, 60);
    const writeToken = String(process.env.PINS_WRITE_TOKEN || '').trim();
    const requireToken = process.env.PINS_REQUIRE_TOKEN === '1';
    const teamCode = sanitizeTeamCode(body?.teamCode ?? req?.headers?.['x-team-code']);
    const planInfo = resolvePlan(req);
    const limits = getPlanLimits(planInfo);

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
        if (requireToken && !hasValidPinsToken(req, body, teamCode)) {
            return { status: 401, headers, body: { ok: false, error: 'unauthorized_pin_lookup' } };
        }
        const rawKeys = Array.isArray(body?.keys) ? body.keys.slice(0, limits.pinsLookupMaxKeys * 2) : [];
        const cleanKeys = [...new Set(rawKeys.map(sanitizePinKey).filter(Boolean))].slice(0, limits.pinsLookupMaxKeys);
        if (cleanKeys.length === 0) {
            return { status: 200, headers, body: { ok: true, configured: true, teamCode, plan: planInfo.plan, freeBeta: planInfo.freeBeta, pins: {} } };
        }
        const storageKeys = [
            ...cleanKeys.map((key) => buildPinStorageKey(teamCode, key)),
            ...cleanKeys.map((key) => buildLegacyPinStorageKey(teamCode, key))
        ];
        const values = await safeMGetJson(store, storageKeys);
        const pins = Object.create(null);
        cleanKeys.forEach((key, idx) => {
            const parsed = values[idx] || values[idx + cleanKeys.length];
            if (parsed && Number.isFinite(parsed?.lat) && Number.isFinite(parsed?.lon)
                && Math.abs(parsed.lat) <= 90 && Math.abs(parsed.lon) <= 180) {
                // Data minimisation: coordinates only. The stored address of
                // legacy records is never echoed back to a lookup caller.
                pins[key] = publicPinRecord(parsed);
            }
        });
        return { status: 200, headers, body: { ok: true, configured: true, teamCode, plan: planInfo.plan, freeBeta: planInfo.freeBeta, pins } };
    }

    if (action === 'save') {
        if ((writeToken || requireToken) && !hasValidPinsToken(req, body, teamCode)) {
            return { status: 401, headers, body: { ok: false, error: 'unauthorized_pin_write' } };
        }
        const key = sanitizePinKey(body?.key);
        const lat = toFiniteNumber(body?.lat);
        const lon = toFiniteNumber(body?.lon);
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
        // Address/zip are deliberately NOT stored: the key already identifies
        // the stop and the coordinates are all a lookup needs.
        const record = {
            lat: Number(lat.toFixed(6)),
            lon: Number(lon.toFixed(6)),
            teamCode,
            updatedAt: new Date().toISOString()
        };
        const saved = await safeSetJson(store, buildPinStorageKey(teamCode, key), record, cacheTtl);
        if (saved === false) {
            return { status: 503, headers, body: { ok: false, error: 'pin_storage_unavailable' } };
        }
        logApiEvent('info', 'pin_saved', { requestId });
        return { status: 200, headers, body: { ok: true, configured: true, teamCode, plan: planInfo.plan, freeBeta: planInfo.freeBeta, key, pin: publicPinRecord(record) } };
    }

    return { status: 400, headers, body: { ok: false, error: 'invalid_action' } };
};

const cappedString = (value, maxLength) => {
    const text = String(value ?? '').trim().slice(0, maxLength);
    return text || null;
};

const clampNumber = (value, min, max, fallback) => {
    const parsed = toFiniteNumber(value);
    return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
};

const sanitizeSharedCoords = (coords) => {
    const lat = toFiniteNumber(coords?.lat);
    const lon = toFiniteNumber(coords?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)
        || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) {
        return null;
    }
    return { lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)) };
};

const sanitizeGeocodeMeta = (meta) => {
    if (!meta || typeof meta !== 'object') return undefined;
    const clean = {};
    for (const field of ['strategy', 'precision', 'source']) {
        const value = cappedString(meta[field], 40);
        if (value) clean[field] = value;
    }
    if (typeof meta.approximate === 'boolean') clean.approximate = meta.approximate;
    return Object.keys(clean).length > 0 ? clean : undefined;
};

// Everything stored in a share snapshot is whitelisted and size-capped here:
// no arbitrary nested objects (originalData, free-form meta/baseline/geometry)
// can ride along into Redis or back out to whoever opens the link.
const compactSharedItem = (item) => ({
    id: cappedString(item?.id, 64) || '',
    label: cappedString(item?.label, 120) || '',
    address: cappedString(item?.address, 280) || '',
    displayAddress: cappedString(item?.displayAddress, 280) || '',
    streetAddress: cappedString(item?.streetAddress, 200),
    neighborhood: cappedString(item?.neighborhood, 100),
    city: cappedString(item?.city, 100),
    state: cappedString(item?.state, 16),
    zipCode: cappedString(item?.zipCode, 16),
    trackingCode: cappedString(item?.trackingCode, 64),
    taskId: cappedString(item?.taskId, 64),
    observation: cappedString(item?.observation, 180),
    // Phone is personal data and the share code is the only credential, so
    // it stays OUT of the snapshot by default. Operators who need the
    // contact shortcut on the other device opt in with SHARE_INCLUDE_PHONE=1
    // (SHARE_STRIP_PHONE=1 still forces stripping).
    phone: process.env.SHARE_INCLUDE_PHONE === '1' && process.env.SHARE_STRIP_PHONE !== '1'
        ? cappedString(item?.phone, 24)
        : null,
    cargoZone: cappedString(item?.cargoZone, 32) || undefined,
    priorityWeight: clampNumber(item?.priorityWeight, 0, 100, 1),
    platform: cappedString(item?.platform, 40),
    timeWindowStartMin: Number.isFinite(item?.timeWindowStartMin)
        ? clampNumber(item.timeWindowStartMin, 0, 1440, null) : null,
    timeWindowEndMin: Number.isFinite(item?.timeWindowEndMin)
        ? clampNumber(item.timeWindowEndMin, 0, 1440, null) : null,
    coords: sanitizeSharedCoords(item?.coords),
    status: cappedString(item?.status, 24) || 'success',
    cacheStatus: cappedString(item?.cacheStatus, 24) || 'SHARED',
    geocodeMeta: sanitizeGeocodeMeta(item?.geocodeMeta)
});

const sanitizeSharedGeometry = (geometry) => {
    const coordinates = geometry?.coordinates;
    if (geometry?.type !== 'LineString' || !Array.isArray(coordinates)) return null;
    if (coordinates.length < 2 || coordinates.length > 20000) return null;
    const clean = [];
    for (const pair of coordinates) {
        const lon = toFiniteNumber(pair?.[0]);
        const lat = toFiniteNumber(pair?.[1]);
        if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) {
            return null;
        }
        clean.push([Number(lon.toFixed(6)), Number(lat.toFixed(6))]);
    }
    return { type: 'LineString', coordinates: clean };
};

const sanitizeSharedRouteInfo = (routeInfo) => {
    if (!routeInfo || typeof routeInfo !== 'object') return null;
    const baseline = routeInfo.baseline && typeof routeInfo.baseline === 'object'
        ? {
            distance: clampNumber(routeInfo.baseline.distance, 0, 1e9, 0),
            duration: clampNumber(routeInfo.baseline.duration, 0, 1e9, 0)
        }
        : undefined;
    const meta = routeInfo.meta && typeof routeInfo.meta === 'object'
        ? {
            ...(cappedString(routeInfo.meta.solver, 40) ? { solver: cappedString(routeInfo.meta.solver, 40) } : {}),
            ...(typeof routeInfo.meta.exact === 'boolean' ? { exact: routeInfo.meta.exact } : {}),
            ...(typeof routeInfo.meta.liveReoptimized === 'boolean' ? { liveReoptimized: routeInfo.meta.liveReoptimized } : {}),
            ...(Number.isFinite(routeInfo.meta.clusterCount)
                ? { clusterCount: clampNumber(routeInfo.meta.clusterCount, 0, 1000, 0) } : {})
        }
        : undefined;
    return {
        distance: clampNumber(routeInfo.distance, 0, 1e9, 0),
        duration: clampNumber(routeInfo.duration, 0, 1e9, 0),
        geometry: sanitizeSharedGeometry(routeInfo.geometry),
        optimizeBy: routeInfo.optimizeBy === 'duration' ? 'duration' : 'distance',
        routeProfile: cappedString(routeInfo.routeProfile, 40) || 'neutral',
        ...(baseline ? { baseline } : {}),
        ...(meta && Object.keys(meta).length > 0 ? { meta } : {})
    };
};

// RB + 10 hex chars (40 bits). The old RB+6 (24 bits) was enumerable within
// the 7-day TTL at the allowed rate; legacy codes stay readable until expiry.
const SHARE_CODE_PATTERN = /^RB(?:[A-F0-9]{6}|[A-F0-9]{10})$/;

const processShareRequestInner = async ({ req, query = {}, body = {}, store }) => {
    const requestId = getRequestId(req);
    const baseHeaders = { 'Cache-Control': 'no-store', 'X-Request-Id': requestId };
    const configuredTtl = parsePositiveIntEnv(process.env.SHARE_CACHE_TTL_SECONDS, 604800);
    const rateLimit = parsePositiveIntEnv(process.env.SHARE_RATE_LIMIT_PER_MIN, 30);
    const planInfo = resolvePlan(req);
    const limits = getPlanLimits(planInfo);
    const shareTtl = limits.shareTtlCapSeconds
        ? Math.min(configuredTtl, limits.shareTtlCapSeconds)
        : configuredTtl;

    if (req.method !== 'GET' && req.method !== 'POST') {
        return { status: 405, headers: baseHeaders, body: { ok: false, error: 'method_not_allowed' } };
    }
    if (!isOriginAllowed(req)) {
        return { status: 403, headers: baseHeaders, body: { ok: false, error: 'origin_not_allowed' } };
    }
    if (!store?.isConfigured?.()) {
        return { status: 503, headers: baseHeaders, body: { ok: false, error: 'share_storage_unconfigured' } };
    }

    const rate = await checkStoreRateLimit(req, store, 'share', rateLimit);
    const headers = { ...baseHeaders, 'X-RateLimit-Remaining': String(rate.remaining) };
    if (!rate.allowed) {
        return {
            status: 429,
            headers: { ...headers, 'Retry-After': '60' },
            body: { ok: false, error: 'rate_limit_exceeded' }
        };
    }

    if (req.method === 'GET') {
        const code = String(query?.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!SHARE_CODE_PATTERN.test(code)) {
            return { status: 400, headers, body: { ok: false, error: 'invalid_share_code' } };
        }
        let saved;
        try {
            saved = await (store.getJsonStrict
                ? store.getJsonStrict(`share:v1:${code}`)
                : store.getJson(`share:v1:${code}`));
        } catch {
            return { status: 503, headers, body: { ok: false, error: 'share_storage_unavailable' } };
        }
        if (!saved || !Array.isArray(saved.items) || saved.items.length === 0) {
            return { status: 404, headers, body: { ok: false, error: 'share_not_found' } };
        }
        return { status: 200, headers, body: { ok: true, code, route: saved } };
    }

    const routePayload = body?.route;
    const rawItems = Array.isArray(routePayload?.items) ? routePayload.items : [];
    if (rawItems.length < 2 || rawItems.length > MAX_SHARE_ITEMS) {
        return { status: 400, headers, body: { ok: false, error: 'invalid_route_items' } };
    }
    if (rawItems.length > limits.shareMaxItems) {
        return {
            status: 403,
            headers,
            body: { ok: false, error: 'plan_limit_exceeded', plan: planInfo.plan, freeBeta: planInfo.freeBeta, limit: limits.shareMaxItems }
        };
    }

    const snapshot = {
        code: '',
        createdAt: new Date().toISOString(),
        title: cappedString(routePayload?.title, 120) || 'Rota compartilhada',
        items: rawItems.map(compactSharedItem),
        routeInfo: sanitizeSharedRouteInfo(routePayload?.routeInfo),
        roundTrip: Boolean(routePayload?.roundTrip),
        optimizeBy: routePayload?.optimizeBy === 'duration' ? 'duration' : 'distance',
        routeProfile: cappedString(routePayload?.routeProfile, 40) || 'neutral',
        deliveryCountMode: routePayload?.deliveryCountMode === 'packages' ? 'packages' : 'stops',
        startPointId: cappedString(routePayload?.startPointId, 64)
    };
    if (Buffer.byteLength(JSON.stringify(snapshot), 'utf8') > 900 * 1024) {
        return { status: 413, headers, body: { ok: false, error: 'payload_too_large' } };
    }

    // The code is the only credential for the snapshot: generate it from
    // crypto randomness, avoid collisions with live codes, and never log it.
    let code = '';
    for (let attempt = 0; attempt < 3 && !code; attempt += 1) {
        const candidate = `RB${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
        const existing = await safeGetJson(store, `share:v1:${candidate}`);
        if (!existing) code = candidate;
    }
    if (!code) {
        return { status: 503, headers, body: { ok: false, error: 'share_storage_unavailable' } };
    }
    snapshot.code = code;

    const saved = await safeSetJson(store, `share:v1:${code}`, snapshot, shareTtl);
    if (saved === false) {
        return { status: 503, headers, body: { ok: false, error: 'share_storage_unavailable' } };
    }
    logApiEvent('info', 'route_shared', { requestId, itemCount: snapshot.items.length });
    return { status: 200, headers, body: { ok: true, code, plan: planInfo.plan, freeBeta: planInfo.freeBeta, expiresInSeconds: shareTtl } };
};

// --- Shared guards: security headers, CORS, OPTIONS, honest 500 -------------
// Applied to every endpoint so no handler can forget them. Logs carry only
// the request id and error name — never addresses, codes or tokens.
const withApiGuards = (handler, allowedMethods) => async (args = {}) => {
    const req = args.req || {};
    const requestId = getRequestId(req);
    const corsHeaders = getCorsHeaders(req);
    const guardHeaders = {
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'X-Request-Id': requestId,
        ...corsHeaders
    };
    if (req.method === 'OPTIONS') {
        if (!isOriginAllowed(req)) {
            return { status: 403, headers: { ...guardHeaders, 'Cache-Control': 'no-store' }, body: { ok: false, error: 'origin_not_allowed' } };
        }
        return {
            status: 200,
            headers: { ...guardHeaders, 'Cache-Control': 'no-store', Allow: allowedMethods },
            body: { ok: true }
        };
    }
    try {
        if (args.bodyError) {
            if (!isOriginAllowed(req)) {
                return { status: 403, headers: { ...guardHeaders, 'Cache-Control': 'no-store' }, body: { ok: false, error: 'origin_not_allowed' } };
            }
            return {
                status: args.bodyError === 'payload_too_large' ? 413 : 400,
                headers: { ...guardHeaders, 'Cache-Control': 'no-store' },
                body: { ok: false, error: args.bodyError }
            };
        }
        const result = await handler(args);
        const headers = {
            'Cache-Control': 'no-store',
            ...guardHeaders,
            ...(result.headers || {})
        };
        if (result.status === 405) headers.Allow = allowedMethods;
        return { ...result, headers };
    } catch (err) {
        logApiEvent('error', 'api_internal_error', { requestId, errorName: err?.name || 'Error' });
        return {
            status: 500,
            headers: { ...guardHeaders, 'Cache-Control': 'no-store' },
            body: { ok: false, error: 'internal_error' }
        };
    }
};

export const processGeocodeRequest = withApiGuards(processGeocodeRequestInner, 'GET, POST, OPTIONS');
export const processRouteRequest = withApiGuards(processRouteRequestInner, 'GET, POST, OPTIONS');
export const processPinsRequest = withApiGuards(processPinsRequestInner, 'POST, OPTIONS');
export const processShareRequest = withApiGuards(processShareRequestInner, 'GET, POST, OPTIONS');
