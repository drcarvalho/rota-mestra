const assert = require('node:assert/strict');

const run = async () => {
    process.env.API_SILENT_LOGS = '1';
    const { processGeocodeRequest, processPinsRequest, processRouteRequest, processShareRequest } = await import('./api/_handlers.js');
    const { getClientIp, parseRequestBodyResult } = await import('./api/_upstash.js');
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
    assert.match(shareCreated.body.code, /^RB[A-F0-9]{10}$/, 'código novo tem 40 bits (o de 6 hex era enumerável)');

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


    // 5. OOM regression: >100 stops must terminate, even at identical coords
    // (k-means tie-breaks everything into one cluster; the partition must
    // still bound cluster size or optimizeRoute recurses forever).
    const originalFetch2 = global.fetch;
    try {
        global.fetch = async (url) => {
            const urlStr = String(url);
            if (urlStr.includes('/table/')) {
                const n = urlStr.split('/driving/')[1].split('?')[0].split(';').length;
                const matrix = Array.from({ length: n }, (_, i) => (
                    Array.from({ length: n }, (__, j) => (i === j ? 0 : Math.abs(i - j) * 100))
                ));
                return { ok: true, json: async () => ({ code: 'Ok', distances: matrix, durations: matrix }) };
            }
            return {
                ok: true,
                json: async () => ({
                    code: 'Ok',
                    routes: [{ distance: 1000, duration: 120, geometry: { type: 'LineString', coordinates: [[-49.06, -22.31], [-49.07, -22.32]] } }]
                })
            };
        };
        const identicalItems = Array.from({ length: 150 }, (_, i) => ({
            id: `same-${i}`,
            address: 'Mesmo prédio, Bauru, SP',
            coords: { lat: -22.31, lon: -49.06 }
        }));
        const identicalResult = await optimizeRoute(identicalItems, {
            roundTrip: false, startIndex: 0, optimizeBy: 'distance', routeProfile: 'neutral'
        });
        assert.equal(identicalResult.orderedItems.length, 150);
        assert.equal(new Set(identicalResult.orderedItems.map((it) => it.id)).size, 150);
    } finally {
        global.fetch = originalFetch2;
    }

    // 6. Plan limits: enforced only when PLAN_PRO_TOKENS is configured AND
    // the free beta is off (beta is the default; see test-free-beta-import)
    process.env.PLAN_PRO_TOKENS = 'pro-secret-token-123:equipe-bauru';
    process.env.FREE_BETA = 'false';
    try {
        const manyItems = Array.from({ length: 151 }, (_, i) => ({
            id: String(i), address: `Rua ${i}`, coords: { lat: -22.31, lon: -49.06 }
        }));
        const freeShare = await processShareRequest({
            req: { method: 'POST', headers: {} },
            body: { route: { items: manyItems } },
            store
        });
        assert.equal(freeShare.status, 403);
        assert.equal(freeShare.body.error, 'plan_limit_exceeded');
        assert.equal(freeShare.body.limit, 150);

        const proShare = await processShareRequest({
            req: { method: 'POST', headers: { 'x-plan-token': 'pro-secret-token-123' } },
            body: { route: { items: manyItems } },
            store
        });
        assert.equal(proShare.status, 200);
        assert.equal(proShare.body.plan, 'pro');
        assert.equal(proShare.body.expiresInSeconds, 604800);

        const freeSmallShare = await processShareRequest({
            req: { method: 'POST', headers: {} },
            body: { route: { items: manyItems.slice(0, 2) } },
            store
        });
        assert.equal(freeSmallShare.status, 200);
        assert.equal(freeSmallShare.body.expiresInSeconds, 172800, 'TTL free é limitado quando planos estão ativos');

        const coords101 = Array.from({ length: 101 }, (_, i) => `-49.0${i % 10},-22.31`).join(';');
        const freeRoute = await processRouteRequest({
            req: { method: 'GET', headers: {} },
            input: { service: 'route', coords: coords101 },
            store
        });
        assert.equal(freeRoute.status, 403);
        assert.equal(freeRoute.body.error, 'plan_limit_exceeded');

        // Pins lookup truncation follows the plan (free 100 keys, pro 200)
        await processPinsRequest({
            req: { method: 'POST', headers: {} },
            body: { action: 'save', key: 'rua_limite|bauru', lat: -22.31, lon: -49.06, teamCode: 'equipe-bauru' },
            store
        });
        const lookupKeys = [
            ...Array.from({ length: 120 }, (_, i) => `chave_${i}|bauru`),
            'rua_limite|bauru'
        ];
        const freeLookup = await processPinsRequest({
            req: { method: 'POST', headers: {} },
            body: { action: 'lookup', keys: lookupKeys, teamCode: 'equipe-bauru' },
            store
        });
        assert.equal(freeLookup.body.pins['rua_limite|bauru'], undefined);
        const proLookup = await processPinsRequest({
            req: { method: 'POST', headers: { 'x-plan-token': 'pro-secret-token-123' } },
            body: { action: 'lookup', keys: lookupKeys, teamCode: 'equipe-bauru' },
            store
        });
        assert.equal(proLookup.body.pins['rua_limite|bauru'].lat, -22.31);
    } finally {
        delete process.env.PLAN_PRO_TOKENS;
        delete process.env.FREE_BETA;
    }

    // 7. Pins: hashed storage keys, no address stored/echoed, legacy read,
    // optional token on lookup, __proto__ cannot pollute
    const pinSave = await processPinsRequest({
        req: { method: 'POST', headers: {} },
        body: { action: 'save', key: 'rua_secreta|bauru', lat: -22.31, lon: -49.06, address: 'Rua Secreta, 123', zipCode: '17000-000', teamCode: 'equipe-x' },
        store
    });
    assert.equal(pinSave.status, 200);
    assert.equal(pinSave.body.pin.address, undefined);
    for (const storageKey of memMap.keys()) {
        assert.ok(!storageKey.includes('rua_secreta'), `chave de storage vazou endereço: ${storageKey}`);
    }
    const storedPin = [...memMap.values()].find((v) => v && v.teamCode === 'equipe-x');
    assert.equal(storedPin.address, undefined, 'endereço não deve ser armazenado no pin');

    memMap.set('pin:v1:team:equipe-legado:rua_legada', { lat: -22.3, lon: -49.0, address: 'Rua Legada, 1' });
    const legacyLookup = await processPinsRequest({
        req: { method: 'POST', headers: {} },
        body: { action: 'lookup', keys: ['rua_legada'], teamCode: 'equipe-legado' },
        store
    });
    assert.equal(legacyLookup.body.pins.rua_legada.lat, -22.3, 'pin legado continua legível');
    assert.equal(legacyLookup.body.pins.rua_legada.address, undefined, 'endereço legado não é ecoado');

    process.env.PINS_REQUIRE_TOKEN = '1';
    process.env.PINS_WRITE_TOKEN = 'write-token-abc';
    try {
        const deniedLookup = await processPinsRequest({
            req: { method: 'POST', headers: {} },
            body: { action: 'lookup', keys: ['rua_legada'], teamCode: 'equipe-legado' },
            store
        });
        assert.equal(deniedLookup.status, 401);
        const allowedLookup = await processPinsRequest({
            req: { method: 'POST', headers: { authorization: 'Bearer write-token-abc' } },
            body: { action: 'lookup', keys: ['rua_legada'], teamCode: 'equipe-legado' },
            store
        });
        assert.equal(allowedLookup.status, 200);
    } finally {
        delete process.env.PINS_REQUIRE_TOKEN;
        delete process.env.PINS_WRITE_TOKEN;
    }

    await processPinsRequest({
        req: { method: 'POST', headers: {} },
        body: { action: 'save', key: '__proto__', lat: -22.31, lon: -49.06, teamCode: 'equipe-x' },
        store
    });
    const protoLookup = await processPinsRequest({
        req: { method: 'POST', headers: {} },
        body: { action: 'lookup', keys: ['__proto__'], teamCode: 'equipe-x' },
        store
    });
    assert.equal({}.lat, undefined, 'Object.prototype não pode ser poluído');
    assert.equal(protoLookup.body.pins['__proto__'].lat, -22.31);

    // 8. Origin policy, CORS allowlist, OPTIONS and security headers
    const crossOrigin = await processShareRequest({
        req: { method: 'GET', headers: { origin: 'https://evil.example', host: 'app.example' } },
        query: { code: 'RBABC123' },
        store
    });
    assert.equal(crossOrigin.status, 403, 'outro site não gasta a cota da API');
    assert.equal(crossOrigin.headers['X-Content-Type-Options'], 'nosniff');

    process.env.ALLOWED_ORIGINS = 'https://app.example';
    try {
        const preflight = await processShareRequest({
            req: { method: 'OPTIONS', headers: { origin: 'https://app.example', host: 'api.example' } },
            store
        });
        assert.equal(preflight.status, 200);
        assert.equal(preflight.headers['Access-Control-Allow-Origin'], 'https://app.example');
        const evilPreflight = await processShareRequest({
            req: { method: 'OPTIONS', headers: { origin: 'https://evil.example', host: 'api.example' } },
            store
        });
        assert.equal(evilPreflight.status, 403);
        assert.equal(evilPreflight.headers['Access-Control-Allow-Origin'], undefined);
    } finally {
        delete process.env.ALLOWED_ORIGINS;
    }

    // 9. Payload cap also for pre-parsed bodies; forwarded IP not trusted raw
    const tooLarge = await parseRequestBodyResult(
        { body: { data: 'x'.repeat(200 * 1024) } }, 128 * 1024
    );
    assert.equal(tooLarge.error, 'payload_too_large');
    const invalidJson = await parseRequestBodyResult({ body: '{quebrado' });
    assert.equal(invalidJson.error, 'invalid_json');
    delete process.env.TRUST_PROXY_HEADERS;
    delete process.env.VERCEL;
    assert.equal(
        getClientIp({ headers: { 'x-forwarded-for': '9.9.9.9' }, socket: { remoteAddress: '1.2.3.4' } }),
        '1.2.3.4',
        'X-Forwarded-For forjado não pode furar o rate limit sem proxy confiável'
    );

    // 10. Geocode: negative cache, hashed keys, honest upstream failure
    process.env.NOMINATIM_MIN_INTERVAL_MS = '0';
    const originalFetch3 = global.fetch;
    try {
        let upstreamCalls = 0;
        global.fetch = async () => {
            upstreamCalls += 1;
            return { ok: true, status: 200, json: async () => [] };
        };
        const miss1 = await processGeocodeRequest({
            req: { method: 'GET', headers: {} },
            query: { q: 'Rua Inexistente XYZ, Bauru' },
            store
        });
        assert.equal(miss1.status, 200);
        assert.deepEqual(miss1.body.data, []);
        const miss2 = await processGeocodeRequest({
            req: { method: 'GET', headers: {} },
            query: { q: 'Rua Inexistente XYZ, Bauru' },
            store
        });
        assert.equal(miss2.body.source, 'upstash-cache');
        assert.equal(upstreamCalls, 1, 'miss repetido não martela o Nominatim');
        for (const storageKey of memMap.keys()) {
            assert.ok(!storageKey.toLowerCase().includes('inexistente'), 'endereço não fica em chave de cache');
        }

        global.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
        const upstreamDown = await processGeocodeRequest({
            req: { method: 'GET', headers: {} },
            query: { q: 'Rua Outra, Bauru' },
            store
        });
        assert.equal(upstreamDown.status, 502);
        assert.equal(upstreamDown.body.ok, false);
        assert.deepEqual(upstreamDown.body.data, [], 'falha upstream nunca inventa coordenada');

        global.fetch = async () => ({ ok: false, status: 429, json: async () => ({}) });
        const upstreamLimited = await processGeocodeRequest({
            req: { method: 'GET', headers: {} },
            query: { q: 'Rua Terceira, Bauru' },
            store
        });
        assert.equal(upstreamLimited.status, 429);
        assert.equal(upstreamLimited.headers['Retry-After'], '60');
    } finally {
        global.fetch = originalFetch3;
        delete process.env.NOMINATIM_MIN_INTERVAL_MS;
    }

    // 11. Share snapshot sanitisation + legacy code + phone stripping
    const dirtyShare = await processShareRequest({
        req: { method: 'POST', headers: {} },
        body: {
            route: {
                title: 'Rota Suja',
                items: [
                    {
                        id: '1', address: 'Rua A', phone: '14999990000',
                        coords: { lat: 999, lon: 0 }, priorityWeight: 9999,
                        geocodeMeta: { strategy: 'exact', queryUsed: 'Rua A, 10', evil: { deep: true } },
                        originalData: { secretCol: 'heavy' }
                    },
                    { id: '2', address: 'Rua B', coords: { lat: -22.32, lon: -49.07 } }
                ],
                routeInfo: {
                    distance: 'não-número', duration: 60,
                    geometry: { type: 'LineString', coordinates: [[999, 0], [-49.06, -22.31]] },
                    baseline: { distance: 100, duration: 5, extra: 'drop' },
                    meta: { solver: 'x'.repeat(100), evil: { deep: true } }
                }
            }
        },
        store
    });
    assert.equal(dirtyShare.status, 200);
    const dirtyFetched = await processShareRequest({
        req: { method: 'GET', headers: {} },
        query: { code: dirtyShare.body.code },
        store
    });
    const dirtyItem = dirtyFetched.body.route.items[0];
    assert.equal(dirtyItem.coords, null, 'coordenada fora do mapa vira null, não é inventada');
    assert.equal(dirtyItem.priorityWeight, 100);
    assert.equal(dirtyItem.phone, null, 'telefone fora do link compartilhado por padrão');
    assert.equal(dirtyItem.geocodeMeta.queryUsed, undefined);
    assert.equal(dirtyItem.geocodeMeta.evil, undefined);
    assert.equal(dirtyFetched.body.route.routeInfo.geometry, null);
    assert.equal(dirtyFetched.body.route.routeInfo.distance, 0);
    assert.equal(dirtyFetched.body.route.routeInfo.baseline.extra, undefined);
    assert.equal(dirtyFetched.body.route.routeInfo.meta.solver.length, 40);
    assert.equal(dirtyFetched.body.route.routeInfo.meta.evil, undefined);

    process.env.SHARE_INCLUDE_PHONE = '1';
    try {
        const stripped = await processShareRequest({
            req: { method: 'POST', headers: {} },
            body: { route: { items: [
                { id: '1', address: 'Rua A', phone: '14999990000' },
                { id: '2', address: 'Rua B' }
            ] } },
            store
        });
        const strippedFetched = await processShareRequest({
            req: { method: 'GET', headers: {} },
            query: { code: stripped.body.code },
            store
        });
        assert.equal(strippedFetched.body.route.items[0].phone, '14999990000', 'operador pode optar por incluir o telefone');
    } finally {
        delete process.env.SHARE_INCLUDE_PHONE;
    }

    memMap.set('share:v1:RBABC123', { code: 'RBABC123', items: [{ id: '1' }, { id: '2' }] });
    const legacyShare = await processShareRequest({
        req: { method: 'GET', headers: {} },
        query: { code: 'RBABC123' },
        store
    });
    assert.equal(legacyShare.status, 200, 'código legado continua legível até expirar');

    // 12. Route input validation
    for (const input of [
        { service: 'admin', coords: '-49.06,-22.31;-49.07,-22.32' },
        { service: 'route', coords: 'não-é-coordenada' },
        { service: 'route', coords: '-999,-22.31;-49.07,-22.32' },
        { service: 'route', coords: '-49.06,-22.31' }
    ]) {
        const invalid = await processRouteRequest({
            req: { method: 'GET', headers: {} },
            input,
            store
        });
        assert.equal(invalid.status, 400, JSON.stringify(input));
    }

    console.log('ok - pro features');
};

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
