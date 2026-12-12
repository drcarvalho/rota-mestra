import {
    checkRateLimit,
    isOriginAllowed,
    isUpstashConfigured,
    parsePositiveIntEnv,
    upstashCommand,
    writeJsonCache
} from './_upstash.js';

const PINS_TTL_SECONDS = parsePositiveIntEnv(process.env.PINS_CACHE_TTL_SECONDS, 15552000); // 180 days
const RATE_LIMIT_PER_MIN = parsePositiveIntEnv(process.env.PINS_RATE_LIMIT_PER_MIN, 60);
const MAX_LOOKUP_KEYS = 200;

const sanitizePinKey = (value) =>
    String(value ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9|_-]/g, '')
        .slice(0, 180);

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

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');

    if (req.method !== 'POST') {
        res.status(405).json({ ok: false, error: 'method_not_allowed' });
        return;
    }

    if (!isOriginAllowed(req)) {
        res.status(403).json({ ok: false, error: 'origin_not_allowed' });
        return;
    }

    if (!isUpstashConfigured()) {
        res.status(200).json({ ok: true, configured: false, pins: {} });
        return;
    }

    const rate = await checkRateLimit(req, 'pins', RATE_LIMIT_PER_MIN);
    res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
    if (!rate.allowed) {
        res.setHeader('Retry-After', '60');
        res.status(429).json({ ok: false, error: 'rate_limit_exceeded' });
        return;
    }

    const body = await parseBody(req);
    const action = String(body?.action || '').trim();

    if (action === 'lookup') {
        const rawKeys = Array.isArray(body?.keys) ? body.keys.slice(0, MAX_LOOKUP_KEYS * 2) : [];
        const cleanKeys = [...new Set(rawKeys.map(sanitizePinKey).filter(Boolean))].slice(0, MAX_LOOKUP_KEYS);
        if (cleanKeys.length === 0) {
            res.status(200).json({ ok: true, configured: true, pins: {} });
            return;
        }
        const redisKeys = cleanKeys.map((key) => `pin:v1:${key}`);
        const values = await upstashCommand(['MGET', ...redisKeys]);
        const pins = {};
        if (Array.isArray(values)) {
            cleanKeys.forEach((key, idx) => {
                const raw = values[idx];
                if (!raw) return;
                try {
                    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                    if (Number.isFinite(parsed?.lat) && Number.isFinite(parsed?.lon)) {
                        pins[key] = parsed;
                    }
                } catch {
                    // ignore invalid entry
                }
            });
        }
        res.status(200).json({ ok: true, configured: true, pins });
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
            res.status(400).json({ ok: false, error: 'invalid_pin_payload' });
            return;
        }
        const record = {
            lat: Number(lat.toFixed(6)),
            lon: Number(lon.toFixed(6)),
            address: String(body?.address || '').trim().slice(0, 240),
            zipCode: String(body?.zipCode || '').trim().slice(0, 16),
            updatedAt: new Date().toISOString()
        };
        await writeJsonCache(`pin:v1:${key}`, record, PINS_TTL_SECONDS);
        res.status(200).json({ ok: true, configured: true, key, pin: record });
        return;
    }

    res.status(400).json({ ok: false, error: 'invalid_action' });
}
