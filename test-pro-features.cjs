const assert = require('node:assert/strict');

const run = async () => {
    process.env.API_SILENT_LOGS = '1';
    const { processPinsRequest, processShareRequest } = await import('./api/_handlers.js');
    const { geocodeBatch } = await import('./src/utils/geocoding.js');
    const { optimizeRoute } = await import('./src/utils/optimizer.js');

    const memMap = new Map();
    const store = {
        isConfigured: () => true,
        getJson: async (k) => memMap.get(k) ?? null,
        setJson: async (k, v) => { memMap.set(k, v); },
        mGetJson: async (keys) => keys.map((k) => memMap.get(k) ?? null),
        incrRateLimit: async () => 1
    };

    // 1. Team-isolated manual pins + optional PINS_WRITE_TOKEN protection
    process.env.PINS_WRITE_TOKEN = 'secret-team-token';
    try {
        const unauthorizedSave = await processPinsRequest({
            req: { method: 'POST', headers: {} },
            body: { action: 'save', key: 'rua_a|bauru', lat: -22.31, lon: -49.06, teamCode: 'equipe-bauru' },
            store
        });
        assert.equal(unauthorizedSave.status, 401);

        const saveTeamA = await processPinsRequest({
            req: { method: 'POST', headers: { authorization: 'Bearer secret-team-token' } },
            body: { action: 'save', key: 'rua_a|bauru', lat: -22.315, lon: -49.061, teamCode: 'equipe-bauru' },
            store
        });
        assert.equal(saveTeamA.status, 200);
        assert.equal(saveTeamA.body.teamCode, 'equipe-bauru');
        assert.ok(saveTeamA.headers['X-Request-Id']);

        const lookupTeamA = await processPinsRequest({
            req: { method: 'POST', headers: {} },
            body: { action: 'lookup', keys: ['rua_a|bauru'], teamCode: 'equipe-bauru' },
            store
        });
        assert.equal(lookupTeamA.body.pins['rua_a|bauru'].lat, -22.315);

        const lookupTeamB = await processPinsRequest({
            req: { method: 'POST', headers: {} },
            body: { action: 'lookup', keys: ['rua_a|bauru'], teamCode: 'equipe-sp' },
            store
        });
        assert.equal(lookupTeamB.body.pins['rua_a|bauru'], undefined, 'pino de equipe-bauru não deve vazar para equipe-sp');
    } finally {
        delete process.env.PINS_WRITE_TOKEN;
    }

    // 2. Shared route snapshot (/api/share)
    const shareUnconfigured = await processShareRequest({
        req: { method: 'POST', headers: {} },
        body: { route: { items: [{ id: '1' }, { id: '2' }] } },
        store: { isConfigured: () => false }
    });
    assert.equal(shareUnconfigured.status, 503);

    const shareCreated = await processShareRequest({
        req: { method: 'POST', headers: {} },
        body: {
            route: {
                title: 'Rota Teste',
                items: [
                    { id: '0', address: 'Base', coords: { lat: -22.31, lon: -49.06 }, originalData: { secretCol: 'heavy' } },
                    { id: '1', address: 'Rua A, 10', coords: { lat: -22.32, lon: -49.07 }, originalData: { secretCol: 'heavy' } }
                ],
                routeInfo: { distance: 1200, duration: 180 },
                deliveryCountMode: 'stops'
            }
        },
        store
    });
    assert.equal(shareCreated.status, 200);
    assert.match(shareCreated.body.code, /^RB[A-F0-9]{6}$/);

    const shareFetched = await processShareRequest({
        req: { method: 'GET', headers: {} },
        query: { code: shareCreated.body.code },
        store
    });
    assert.equal(shareFetched.status, 200);
    assert.equal(shareFetched.body.route.items.length, 2);
    assert.equal(shareFetched.body.route.items[0].originalData, undefined, 'payload compartilhado deve compactar originalData');

    const shareNotFound = await processShareRequest({
        req: { method: 'GET', headers: {} },
        query: { code: 'RBFFFFFF' },
        store
    });
    assert.equal(shareNotFound.status, 404);

    // 3. Geocoding batch cancellation via AbortController
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    await assert.rejects(
        () => geocodeBatch([{ id: '1', address: 'Rua Teste, 10' }], () => {}, { signal: abortCtrl.signal }),
        (err) => err?.name === 'AbortError'
    );

    // 4. Large route (> 100 stops) clustering optimization with mocked OSRM
    const originalFetch = global.fetch;
    try {
        global.fetch = async (url) => {
            const urlStr = String(url);
            if (urlStr.includes('/table/')) {
                const coordsSegment = urlStr.split('/driving/')[1].split('?')[0];
                const n = coordsSegment.split(';').length;
                const matrix = Array.from({ length: n }, (_, i) => (
                    Array.from({ length: n }, (__, j) => (i === j ? 0 : Math.abs(i - j) * 100))
                ));
                return {
                    ok: true,
                    json: async () => ({ code: 'Ok', distances: matrix, durations: matrix })
                };
            }
            return {
                ok: true,
                json: async () => ({
                    code: 'Ok',
                    routes: [{
                        distance: 2500,
                        duration: 300,
                        geometry: { type: 'LineString', coordinates: [[-49.06, -22.31], [-49.07, -22.32]] }
                    }]
                })
            };
        };

        const largeItems = Array.from({ length: 120 }, (_, i) => ({
            id: `stop-${i}`,
            address: `Rua ${i}, Bauru, SP`,
            coords: {
                lat: -22.30 - (i % 12) * 0.01,
                lon: -49.05 - Math.floor(i / 12) * 0.01
            }
        }));
        const largeResult = await optimizeRoute(largeItems, {
            roundTrip: false,
            startIndex: 0,
            optimizeBy: 'distance',
            routeProfile: 'neutral'
        });
        assert.equal(largeResult.meta.solver, 'osrm-clustered-sectors');
        assert.equal(largeResult.orderedItems.length, 120, 'todas as 120 paradas devem ser preservadas');
        assert.equal(new Set(largeResult.orderedItems.map((it) => it.id)).size, 120);
        assert.ok(largeResult.geometry && largeResult.geometry.coordinates.length >= 2);
    } finally {
        global.fetch = originalFetch;
    }

    console.log('ok - pro features');
};

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
