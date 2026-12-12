const assert = require('node:assert/strict');
const { Readable } = require('node:stream');

const run = async () => {
    const { buildGoogleMapsBlocks, buildPinKey } = await import('./src/utils/navigation.js');
    const { processData } = await import('./src/utils/fileParser.js');
    const { isOriginAllowed, getClientIp, parseRequestBody } = await import('./api/_upstash.js');

    // 1. Overlapping Google Maps blocks of up to 9 intermediate waypoints (step = 10 edges -> 11 stops)
    const stops = Array.from({ length: 25 }, (_, i) => ({
        id: `s-${i + 1}`,
        address: `Rua ${i + 1}, Bauru, SP`,
        coords: { lat: -22.31 - i * 0.001, lon: -49.06 - i * 0.001 }
    }));
    const blocks = buildGoogleMapsBlocks(stops);
    assert.equal(blocks.length, 3, '25 pontos devem gerar 3 blocos (1-11, 11-21, 21-25)');
    assert.deepEqual(
        blocks.map((b) => [b.fromOrder, b.toOrder]),
        [[1, 11], [11, 21], [21, 25]]
    );

    const statuses = { 's-1': 'done', 's-2': 'done', 's-3': 'failed' };
    const pendingBlocks = buildGoogleMapsBlocks(stops.slice(0, 6), { onlyPending: true, stopStatuses: statuses });
    assert.equal(pendingBlocks.length, 1);
    assert.equal(pendingBlocks[0].count, 4, 'deve manter partida + 3 pendentes');

    // 2. Normalized pin key shared between geocoding and /api/pins
    const keyA = buildPinKey({ streetAddress: 'Praça Dom Pedro II', city: 'Bauru', zipCode: '17015-904' });
    const keyB = buildPinKey({ streetAddress: 'Praca Dom Pedro II', city: 'bauru', zipCode: '17015904' });
    assert.equal(keyA, keyB, 'chaves de pino devem ser normalizadas sem acento nem hífen');

    // 3. Manual column overrides in processData
    const customRows = [
        { col_a: 'Rua das Acácias, 4-20', col_b: 'Centro', col_c: 'Bauru', col_d: '17010-130', col_e: 'PED-99' }
    ];
    const parsed = processData(customRows, {
        address: 'col_a',
        neighborhood: 'col_b',
        city: 'col_c',
        zip: 'col_d',
        trackingCode: 'col_e'
    });
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].neighborhood, 'Centro');
    assert.equal(parsed[0].state, 'SP');
    assert.equal(parsed[0].trackingCode, 'PED-99');

    // 4. Optional origin allowlist check
    assert.equal(isOriginAllowed({ headers: { origin: 'https://qualquer.vercel.app' } }, ''), true);
    assert.equal(isOriginAllowed({ headers: { origin: 'https://meu-app.vercel.app' } }, 'https://meu-app.vercel.app'), true);
    assert.equal(isOriginAllowed({ headers: { origin: 'https://intruso.com' } }, 'https://meu-app.vercel.app'), false);

    // 5. Trusted client IP extraction & stream body parser
    assert.equal(
        getClientIp({ headers: { 'x-vercel-forwarded-for': '203.0.113.5, 10.0.0.1', 'x-forwarded-for': '198.51.100.9' } }),
        '203.0.113.5'
    );
    const streamReq = Readable.from([JSON.stringify({ service: 'route', coords: '-49.06,-22.31;-49.07,-22.32' })]);
    const parsedStreamBody = await parseRequestBody(streamReq);
    assert.equal(parsedStreamBody.service, 'route');

    // 6. Manual pins survive clearGeocodeCache
    const store = new Map();
    global.localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k)
    };
    const { saveManualPin, clearGeocodeCache } = await import('./src/utils/geocoding.js');
    await saveManualPin({ address: 'Rua Teste, 100, Bauru, SP', city: 'Bauru', zipCode: '17010-130' }, { lat: -22.315, lon: -49.061 });
    store.set('geocode_cache_v4', JSON.stringify([['rua x', { lat: -22.3, lon: -49.0 }]]));
    clearGeocodeCache();
    assert.equal(store.has('geocode_cache_v4'), false);
    assert.equal(store.has('manual_pins_v1'), true, 'clearGeocodeCache não deve apagar pinos manuais locais');
    delete global.localStorage;

    // 7. Flat TypedArray Held-Karp exact TSP sanity check
    const { heldKarp } = await import('./src/utils/optimizerCore.js');
    const matrix = [
        [0, 10, 2, 20],
        [10, 0, 15, 3],
        [2, 15, 0, 4],
        [20, 3, 4, 0]
    ];
    assert.deepEqual(heldKarp(matrix, 0, false), [0, 2, 3, 1], 'heldKarp deve encontrar caminho ótimo 0->2->3->1');
    assert.deepEqual(heldKarp(matrix, 0, true), [0, 2, 3, 1], 'heldKarp roundtrip deve manter ciclo ótimo');

    console.log('ok - free upgrades');
};

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
