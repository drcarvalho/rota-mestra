import { parseRequestBodyResult, upstashStore } from './_upstash.js';
import { processPinsRequest } from './_handlers.js';

export default async function handler(req, res) {
    let body = {};
    let bodyError = null;
    if (req.method === 'POST') {
        const parsed = await parseRequestBodyResult(req);
        bodyError = parsed.error;
        body = parsed.body;
    }
    const result = await processPinsRequest({
        req,
        body,
        bodyError,
        store: upstashStore
    });
    Object.entries(result.headers || {}).forEach(([key, value]) => res.setHeader(key, value));
    res.status(result.status).json(result.body);
}
