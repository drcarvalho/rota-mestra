const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');

const waitForServer = async (baseUrl, timeoutMs = 5000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const res = await fetch(`${baseUrl}/health`);
            if (res.ok) return res;
        } catch {
            // ainda subindo
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('prod-server.mjs não subiu dentro do tempo esperado');
};

const run = async () => {
    const port = 39000 + Math.floor(Math.random() * 9000);
    const baseUrl = `http://127.0.0.1:${port}`;
    const child = spawn(process.execPath, [path.join(__dirname, 'prod-server.mjs')], {
        env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', REDIS_URL: '' },
        stdio: ['ignore', 'pipe', 'pipe']
    });

    try {
        // 1. /health + headers de segurança
        const healthRes = await waitForServer(baseUrl);
        assert.equal(healthRes.status, 200);
        const health = await healthRes.json();
        assert.equal(health.ok, true);
        assert.equal(health.redis, 'disabled');
        assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(healthRes.headers.get('x-frame-options'), 'SAMEORIGIN');
        assert.ok(String(healthRes.headers.get('content-security-policy') || '').includes("default-src 'self'"));

        // 2. Endpoint de API desconhecido -> 404
        const notFoundRes = await fetch(`${baseUrl}/api/nao-existe`);
        assert.equal(notFoundRes.status, 404);

        // 3. Bloqueio de path traversal fora de DIST_DIR
        const traversalRes = await fetch(`${baseUrl}/%2e%2e/package.json`);
        assert.ok(traversalRes.status === 403 || traversalRes.status === 404, `status inesperado: ${traversalRes.status}`);
        const traversalBody = await traversalRes.text();
        assert.ok(!traversalBody.includes('"dependencies"'), 'nunca pode vazar package.json');

        // 4. Validação de query em /api/geocode
        const badGeoRes = await fetch(`${baseUrl}/api/geocode`);
        assert.equal(badGeoRes.status, 400);
        const badGeo = await badGeoRes.json();
        assert.equal(badGeo.error, 'invalid_or_missing_q');

        // 5. Bloqueio cross-origin sem ALLOWED_ORIGINS
        const crossOriginRes = await fetch(`${baseUrl}/api/geocode?q=Rua%20A`, {
            headers: { Origin: 'https://intruso.example' }
        });
        assert.equal(crossOriginRes.status, 403);
        const crossOrigin = await crossOriginRes.json();
        assert.equal(crossOrigin.error, 'origin_not_allowed');

        console.log('test-prod-server: ok');
    } finally {
        child.kill('SIGTERM');
        await new Promise((resolve) => {
            child.once('exit', resolve);
            setTimeout(resolve, 1500).unref();
        });
    }
};

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
