const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL || '';
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || '';
const USER_AGENT = process.env.GEOCODE_USER_AGENT || 'RotaBoa-Vercel/1.0';

const readUpstashCache = async (key) => {
    if (!UPSTASH_URL || !UPSTASH_TOKEN) return null;
    try {
        const res = await fetch(`${UPSTASH_URL}/get/${encodeURIComponent(key)}`, {
            headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
            signal: AbortSignal.timeout(2500)
        });
        if (!res.ok) return null;
        const payload = await res.json();
        return payload?.result ? JSON.parse(payload.result) : null;
    } catch {
        return null;
    }
};

const writeUpstashCache = async (key, value) => {
    if (!UPSTASH_URL || !UPSTASH_TOKEN) return;
    try {
        await fetch(`${UPSTASH_URL}/set/${encodeURIComponent(key)}`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${UPSTASH_TOKEN}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ value: JSON.stringify(value), ex: 86400 }),
            signal: AbortSignal.timeout(2500)
        });
    } catch {
        // Cache write failure should never block geocoding response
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

    if (!q || q.length > 300) {
        res.status(400).json({ ok: false, error: 'invalid_or_missing_q' });
        return;
    }

    const cacheKey = `geocode:${countrycodes}:${q.toLowerCase()}:${limit}`;

    const cached = await readUpstashCache(cacheKey);
    if (Array.isArray(cached) && cached.length > 0) {
        res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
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
            signal: AbortSignal.timeout(8000)
        });
        const data = await upstreamRes.json().catch(() => []);
        const validData = Array.isArray(data) ? data : [];

        if (upstreamRes.ok && validData.length > 0) {
            res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
            await writeUpstashCache(cacheKey, validData);
        } else {
            res.setHeader('Cache-Control', 'no-store');
        }

        res.status(upstreamRes.ok ? 200 : upstreamRes.status).json({
            ok: upstreamRes.ok,
            source: 'nominatim-api',
            data: validData,
            status: upstreamRes.status
        });
    } catch (error) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(504).json({
            ok: false,
            error: 'geocode_upstream_failed',
            detail: String(error?.message || error)
        });
    }
}
