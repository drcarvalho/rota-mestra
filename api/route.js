import { parseRequestBody, upstashStore } from './_upstash.js';
import { processRouteRequest } from './_handlers.js';

export default async function handler(req, res) {
    const input = req.method === 'POST' ? await parseRequestBody(req) : (req.query || {});
    const result = await processRouteRequest({
        req,
        input,
        store: upstashStore
    });
    Object.entries(result.headers || {}).forEach(([key, value]) => res.setHeader(key, value));
    res.status(result.status).json(result.body);
}
