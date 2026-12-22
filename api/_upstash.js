const RAW_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
const UPSTASH_URL = RAW_URL.trim().replace(/\/+$/, '');
const UPSTASH_TOKEN = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '').trim();

// The REST token travels in the Authorization header: refuse to send it over
// plaintext HTTP to a non-local host (misconfigured env would leak the secret
// and every cached address/pin). Localhost HTTP stays allowed for dev.
const isSafeUpstashUrl = (value) => {
    try {
        const url = new URL(value);
        if (url.username || url.password) return false;
        if (url.protocol === 'https:') return true;
        return url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
    } catch {
        return false;
    }
};

export const isUpstashConfigured = () => Boolean(UPSTASH_URL && UPSTASH_TOKEN && isSafeUpstashUrl(UPSTASH_URL));

export const upstashCommand = async (command, timeoutMs = 2500) => {
    if (!isUpstashConfigured()) return null;
    try {
        const res = await fetch(UPSTASH_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${UPSTASH_TOKEN}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(command),
            signal: AbortSignal.timeout(timeoutMs)
        });
        if (!res.ok) return null;
        const payload = await res.json();
        return payload?.result ?? null;
    } catch {
        return null;
    }
};

export const readJsonCache = async (key) => {
    const raw = await upstashCommand(['GET', key]);
    if (!raw) return null;
    try {
        return typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
        return null;
    }
};

const MAX_CACHE_VALUE_BYTES = 1024 * 1024;

export const writeJsonCache = async (key, value, ttlSeconds) => {
    const serialized = JSON.stringify(value);
    // Hard cap so a single share/route payload can never bloat the store.
    if (!serialized || serialized.length > MAX_CACHE_VALUE_BYTES) return false;
    const result = Number.isFinite(ttlSeconds) && ttlSeconds > 0
        ? await upstashCommand(['SET', key, serialized, 'EX', Math.floor(ttlSeconds)])
        : await upstashCommand(['SET', key, serialized]);
    return result !== null;
};

export const getClientIp = (req) => {
    // Forwarded-for headers are trivially spoofable when prod-server.mjs is
    // exposed directly, which would let anyone rotate fake IPs past the rate
    // limit. Only trust them behind a known proxy: Vercel (VERCEL=1 is set by
    // the platform) or when the operator opts in with TRUST_PROXY_HEADERS=1
    // (e.g. behind nginx/Cloudflare that overwrites these headers).
    const trustProxy = process.env.VERCEL === '1' || process.env.TRUST_PROXY_HEADERS === '1';
    if (trustProxy) {
        const vercelForwarded = req.headers?.['x-vercel-forwarded-for'];
        if (typeof vercelForwarded === 'string' && vercelForwarded.trim()) {
            return vercelForwarded.split(',')[0].trim().slice(0, 64);
        }
        const realIp = req.headers?.['x-real-ip'];
        if (typeof realIp === 'string' && realIp.trim()) {
            return realIp.trim().slice(0, 64);
        }
        const forwarded = req.headers?.['x-forwarded-for'];
        if (typeof forwarded === 'string' && forwarded.trim()) {
            return forwarded.split(',')[0].trim().slice(0, 64);
        }
    }
    const socketAddr = req.socket?.remoteAddress;
    if (typeof socketAddr === 'string' && socketAddr.trim()) {
        return socketAddr.trim().slice(0, 64);
    }
    return 'unknown';
};

// Returns { body, error } where error is 'payload_too_large' | 'invalid_json'
// | null. The size cap applies to EVERY shape: Vercel pre-parses JSON into
// req.body, so capping only the raw stream left the serverless path with the
// platform limit (~4.5 MB) instead of ours.
export const parseRequestBodyResult = async (req, maxBytes = 128 * 1024) => {
    if (req.body && typeof req.body === 'object') {
        let serialized = '';
        try { serialized = JSON.stringify(req.body); } catch { return { body: {}, error: 'invalid_json' }; }
        if (serialized.length > maxBytes) return { body: {}, error: 'payload_too_large' };
        return { body: req.body, error: null };
    }
    if (typeof req.body === 'string') {
        if (req.body.length > maxBytes) return { body: {}, error: 'payload_too_large' };
        if (!req.body.trim()) return { body: {}, error: null };
        try {
            const parsed = JSON.parse(req.body);
            return { body: parsed && typeof parsed === 'object' ? parsed : {}, error: null };
        } catch {
            return { body: {}, error: 'invalid_json' };
        }
    }
    if (typeof req?.on !== 'function') return { body: {}, error: null };
    return new Promise((resolve) => {
        const chunks = [];
        let totalBytes = 0;
        let settled = false;
        const finish = (value) => {
            if (!settled) {
                settled = true;
                resolve(value);
            }
        };
        req.on('data', (chunk) => {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
            totalBytes += buf.length;
            if (settled) {
                // Drain and discard the rest so the 413 response can still be
                // sent; only cut the socket on absurd volumes.
                if (totalBytes > maxBytes * 8) req.destroy?.();
                return;
            }
            if (totalBytes > maxBytes) {
                finish({ body: {}, error: 'payload_too_large' });
                return;
            }
            chunks.push(buf);
        });
        req.on('end', () => {
            if (settled) return;
            const raw = Buffer.concat(chunks).toString('utf8').trim();
            if (!raw) {
                finish({ body: {}, error: null });
                return;
            }
            try {
                const parsed = JSON.parse(raw);
                finish({ body: parsed && typeof parsed === 'object' ? parsed : {}, error: null });
            } catch {
                finish({ body: {}, error: 'invalid_json' });
            }
        });
        req.on('error', () => finish({ body: {}, error: 'invalid_json' }));
    });
};

export const parseRequestBody = async (req, maxBytes = 128 * 1024) => {
    const { body } = await parseRequestBodyResult(req, maxBytes);
    return body;
};

const parseAllowedOrigins = (allowedOriginsEnv) => String(allowedOriginsEnv || '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase().replace(/\/+$/, ''))
    .filter(Boolean);

const requestOrigin = (req) => {
    const originHeader = String(req.headers?.origin || '').trim().toLowerCase().replace(/\/+$/, '');
    if (originHeader) return originHeader;
    const refererHeader = String(req.headers?.referer || '').trim();
    if (!refererHeader) return '';
    try {
        return new URL(refererHeader).origin.toLowerCase().replace(/\/+$/, '');
    } catch {
        return '';
    }
};

// Origin policy:
// - ALLOWED_ORIGINS set: only those origins (browser requests without an
//   Origin/Referer are rejected, as before).
// - ALLOWED_ORIGINS unset: same-origin and non-browser requests pass, but a
//   cross-origin browser request is rejected — another website must not be
//   able to spend this deployment's geocode/route quota from visitors'
//   browsers. Split deploys (frontend on another domain) must set
//   ALLOWED_ORIGINS, which also enables the CORS response headers below.
export const isOriginAllowed = (req, allowedOriginsEnv = process.env.ALLOWED_ORIGINS || '') => {
    const allowedList = parseAllowedOrigins(allowedOriginsEnv);
    if (allowedList.includes('*')) return true;
    const origin = requestOrigin(req);
    if (allowedList.length > 0) {
        return Boolean(origin) && allowedList.includes(origin);
    }
    if (!origin) return true;
    const host = String(req.headers?.host || '').trim().toLowerCase();
    if (!host) return true;
    try {
        return new URL(origin).host.toLowerCase() === host;
    } catch {
        return false;
    }
};

// CORS headers only for an explicitly allowlisted cross-origin caller; the
// same-origin app needs none. Never reflects arbitrary origins.
export const getCorsHeaders = (req, allowedOriginsEnv = process.env.ALLOWED_ORIGINS || '') => {
    const allowedList = parseAllowedOrigins(allowedOriginsEnv);
    const origin = String(req.headers?.origin || '').trim().replace(/\/+$/, '');
    if (!origin || !allowedList.includes(origin.toLowerCase())) return {};
    return {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, X-Plan-Token, X-Pins-Token, X-Team-Code',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin'
    };
};

export const parsePositiveIntEnv = (value, fallback) => {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const upstashStore = {
    isConfigured: isUpstashConfigured,
    getJson: readJsonCache,
    setJson: writeJsonCache,
    mGetJson: async (keys) => {
        if (!isUpstashConfigured() || !Array.isArray(keys) || keys.length === 0) return [];
        const rawList = await upstashCommand(['MGET', ...keys]);
        if (!Array.isArray(rawList)) return [];
        return rawList.map((raw) => {
            if (!raw) return null;
            try {
                return typeof raw === 'string' ? JSON.parse(raw) : raw;
            } catch {
                return null;
            }
        });
    },
    incrRateLimit: async (key, ttlSeconds = 70) => {
        if (!isUpstashConfigured()) return null;
        const count = await upstashCommand(['INCR', key], 1500);
        if (typeof count !== 'number') return null;
        if (count === 1) {
            await upstashCommand(['EXPIRE', key, ttlSeconds], 1500);
        }
        return count;
    }
};
