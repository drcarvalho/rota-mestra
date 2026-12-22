import { parseRequestBodyResult, upstashStore } from './_upstash.js';
import { processRouteRequest } from './_handlers.js';

export default async function handler(req, res) {
    let input = req.query || {};
    let bodyError = null;
    if (req.method === 'POST') {
        const parsed = await parseRequestBodyResult(req);
        bodyError = parsed.error;
        input = parsed.body;
    }
    const result = await processRouteRequest({
        req,
        input,
        bodyError,
        store: upstashStore
    });
    Object.entries(result.headers || {}).forEach(([key, value]) => res.setHeader(key, value));
    res.status(result.status).json(result.body);
}
