import { parseRequestBodyResult, upstashStore } from './_upstash.js';
import { processShareRequest } from './_handlers.js';

export default async function handler(req, res) {
    let body = {};
    if (req.method === 'POST') {
        const parsed = await parseRequestBodyResult(req, 512 * 1024);
        if (parsed.error) {
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.status(parsed.error === 'payload_too_large' ? 413 : 400).json({ ok: false, error: parsed.error });
            return;
        }
        body = parsed.body;
    }
    const result = await processShareRequest({
        req,
        query: req.query || {},
        body,
        store: upstashStore
    });
    Object.entries(result.headers || {}).forEach(([key, value]) => res.setHeader(key, value));
    res.status(result.status).json(result.body);
}
