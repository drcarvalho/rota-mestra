const RAW_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
const UPSTASH_URL = RAW_URL.trim().replace(/\/+$/, '');
const UPSTASH_TOKEN = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '').trim();

export const isUpstashConfigured = () => Boolean(UPSTASH_URL && UPSTASH_TOKEN);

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

export const writeJsonCache = async (key, value, ttlSeconds) => {
    const serialized = JSON.stringify(value);
    if (Number.isFinite(ttlSeconds) && ttlSeconds > 0) {
        await upstashCommand(['SET', key, serialized, 'EX', Math.floor(ttlSeconds)]);
        return;
    }
    await upstashCommand(['SET', key, serialized]);
};

export const getClientIp = (req) => {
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
    const socketAddr = req.socket?.remoteAddress;
    if (typeof socketAddr === 'string' && socketAddr.trim()) {
        return socketAddr.trim().slice(0, 64);
    }
    return 'unknown';
};

export const parseRequestBody = async (req, maxBytes = 128 * 1024) => {
    if (req.body && typeof req.body === 'object') return req.body;
    if (typeof req.body === 'string') {
        try {
            return JSON.parse(req.body);
        } catch {
            return {};
        }
    }
    if (typeof req?.on !== 'function') return {};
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
            if (settled) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
            totalBytes += buf.length;
            if (totalBytes > maxBytes) {
                finish({});
                return;
            }
            chunks.push(buf);
        });
        req.on('end', () => {
            if (settled) return;
            const raw = Buffer.concat(chunks).toString('utf8').trim();
            if (!raw) {
                finish({});
                return;
            }
            try {
                const parsed = JSON.parse(raw);
                finish(parsed && typeof parsed === 'object' ? parsed : {});
            } catch {
                finish({});
            }
        });
        req.on('error', () => finish({}));
    });
};

export const checkRateLimit = async (req, namespace, maxPerMinute = 120) => {
    if (!isUpstashConfigured() || !Number.isFinite(maxPerMinute) || maxPerMinute <= 0) {
        return { allowed: true, remaining: maxPerMinute };
    }
    const ip = getClientIp(req);
    const windowBucket = Math.floor(Date.now() / 60000);
    const key = `rl:${namespace}:${ip}:${windowBucket}`;
    const count = await upstashCommand(['INCR', key], 1500);
    if (typeof count !== 'number') {
        return { allowed: true, remaining: maxPerMinute };
    }
    if (count === 1) {
        await upstashCommand(['EXPIRE', key, 70], 1500);
    }
    return {
        allowed: count <= maxPerMinute,
        remaining: Math.max(0, maxPerMinute - count)
    };
};

export const isOriginAllowed = (req, allowedOriginsEnv = process.env.ALLOWED_ORIGINS || '') => {
    const raw = String(allowedOriginsEnv || '').trim();
    if (!raw) return true;
    const allowedList = raw
        .split(',')
        .map((entry) => entry.trim().toLowerCase().replace(/\/+$/, ''))
        .filter(Boolean);
    if (allowedList.length === 0 || allowedList.includes('*')) return true;

    const originHeader = String(req.headers?.origin || '').trim().toLowerCase().replace(/\/+$/, '');
    if (originHeader) {
        return allowedList.includes(originHeader);
    }

    const refererHeader = String(req.headers?.referer || '').trim();
    if (!refererHeader) return false;
    try {
        const refOrigin = new URL(refererHeader).origin.toLowerCase().replace(/\/+$/, '');
        return allowedList.includes(refOrigin);
    } catch {
        return false;
    }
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
