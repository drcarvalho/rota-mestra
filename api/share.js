import { parseRequestBody, upstashStore } from './_upstash.js';
import { processShareRequest } from './_handlers.js';

export default async function handler(req, res) {
    const body = req.method === 'POST' ? await parseRequestBody(req, 512 * 1024) : {};
    const result = await processShareRequest({
        req,
        query: req.query || {},
        body,
        store: upstashStore
    });
    Object.entries(result.headers || {}).forEach(([key, value]) => res.setHeader(key, value));
    res.status(result.status).json(result.body);
}
