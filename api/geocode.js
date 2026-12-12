const UPSTASH_URL = (process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || '';
const USER_AGENT = process.env.GEOCODE_USER_AGENT || 'RotaBoa-Vercel/1.0';
const CACHE_TTL_SECONDS = 86400; // 24 hours
const EDGE_CACHE_HEADER = 'public, s-maxage=86400, stale-while-revalidate=604800';

const upstashCommand = async (command) => {
    if (!UPSTASH_URL || !UPSTASH_TOKEN) return null;
    try {
        const res = await fetch(UPSTASH_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${UPSTASH_TOKEN}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(command),
            signal: AbortSignal.timeout(2500)
        });
        if (!res.ok) return null;
        const payload = await res.json();
        return payload?.result ?? null;
    } catch {
        return null;
    }
};

const readUpstashCache = async (key) => {
    const raw = await upstashCommand(['GET', key]);
    if (!raw) return null;
    try {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return Array.isArray(parsed) ? parsed : null;
    } catch {
        return null;
    }
};

const writeUpstashCache = async (key, value) => {
    await upstashCommand(['SET', key, JSON.stringify(value), 'EX', CACHE_TTL_SECONDS]);
};

const extractBrazilZip = (rawZip, rawQuery) => {
    const direct = String(rawZip || '').replace(/\D/g, '');
    if (direct.length === 8) return direct;
    const match = String(rawQuery || '').match(/\b(\d{5})-?(\d{3})\b/);
    return match ? `${match[1]}${match[2]}` : '';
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

export default async function handler(req, res) {
    if (req.method !== 'GET') {
        res.status(405).json({ ok: false, error: 'method_not_allowed' });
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

    const cacheKey = `geocode:v2:${countrycodes}:${q.toLowerCase()}:${zipDigits || 'nozip'}:${limit}`;

    const cached = await readUpstashCache(cacheKey);
    if (Array.isArray(cached) && cached.length > 0) {
        res.setHeader('Cache-Control', EDGE_CACHE_HEADER);
        res.status(200).json({ ok: true, source: 'upstash-cache', data: cached });
        return;
    }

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
        const data = await upstreamRes.json().catch(() => []);
        const validData = Array.isArray(data) ? data : [];

        if (upstreamRes.ok && validData.length > 0) {
            res.setHeader('Cache-Control', EDGE_CACHE_HEADER);
            await writeUpstashCache(cacheKey, validData);
            res.status(200).json({
                ok: true,
                source: 'nominatim-api',
                data: validData,
                status: upstreamRes.status
            });
            return;
        }

        let cepHint = null;
        if (allowCepFallback && zipDigits) {
            const cepLookup = await lookupBrasilApiCep(zipDigits);
            cepHint = cepLookup?.hint || null;
            if (cepLookup?.result) {
                const cepData = [cepLookup.result];
                res.setHeader('Cache-Control', EDGE_CACHE_HEADER);
                await writeUpstashCache(cacheKey, cepData);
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
        res.status(upstreamRes.ok ? 200 : upstreamRes.status).json({
            ok: upstreamRes.ok,
            source: 'nominatim-api',
            data: validData,
            ...(cepHint ? { cepHint } : {}),
            status: upstreamRes.status
        });
    } catch (error) {
        if (allowCepFallback && zipDigits) {
            const cepLookup = await lookupBrasilApiCep(zipDigits);
            if (cepLookup?.result) {
                const cepData = [cepLookup.result];
                res.setHeader('Cache-Control', EDGE_CACHE_HEADER);
                await writeUpstashCache(cacheKey, cepData);
                res.status(200).json({
                    ok: true,
                    source: 'brasilapi-cep-v2',
                    data: cepData,
                    cepHint: cepLookup.hint,
                    status: 200
                });
                return;
            }
        }
        res.setHeader('Cache-Control', 'no-store');
        res.status(504).json({
            ok: false,
            error: 'geocode_upstream_failed',
            detail: String(error?.message || error)
        });
    }
}
