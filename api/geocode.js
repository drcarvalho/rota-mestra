import { parseRequestBody, upstashStore } from './_upstash.js';
import { processGeocodeRequest } from './_handlers.js';

export default async function handler(req, res) {
    const body = req.method === 'POST' ? await parseRequestBody(req) : {};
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
