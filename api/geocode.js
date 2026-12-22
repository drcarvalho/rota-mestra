import { parseRequestBodyResult, upstashStore } from './_upstash.js';
import { processGeocodeRequest } from './_handlers.js';

export default async function handler(req, res) {
    let body = {};
    let bodyError = null;
    if (req.method === 'POST') {
        const parsed = await parseRequestBodyResult(req);
        bodyError = parsed.error;
        body = parsed.body;
    }
    const result = await processGeocodeRequest({
        req,
        query: req.query || {},
        body,
        bodyError,
        store: upstashStore,
        userAgent: process.env.GEOCODE_USER_AGENT || 'RotaBoa-Vercel/1.1'
    });
    Object.entries(result.headers || {}).forEach(([key, value]) => res.setHeader(key, value));
    res.status(result.status).json(result.body);
}
