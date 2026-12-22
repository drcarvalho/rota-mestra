import { parseRequestBodyResult, upstashStore } from './_upstash.js';
import { processGeocodeRequest } from './_handlers.js';

export default async function handler(req, res) {
    let body = {};
    if (req.method === 'POST') {
        const parsed = await parseRequestBodyResult(req);
        if (parsed.error) {
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.status(parsed.error === 'payload_too_large' ? 413 : 400).json({ ok: false, error: parsed.error });
            return;
        }
        body = parsed.body;
    }
    const result = await processGeocodeRequest({
        req,
        query: req.query || {},
        body,
        store: upstashStore,
        userAgent: process.env.GEOCODE_USER_AGENT || 'RotaBoa-Vercel/1.1'
    });
    Object.entries(result.headers || {}).forEach(([key, value]) => res.setHeader(key, value));
    res.status(result.status).json(result.body);
}
