const assert = require('node:assert/strict');

const run = async () => {
    const { buildGoogleMapsBlocks, buildPinKey } = await import('./src/utils/navigation.js');
    const { processData } = await import('./src/utils/fileParser.js');
    const { isOriginAllowed } = await import('./api/_upstash.js');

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

    console.log('ok - free upgrades');
};

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
