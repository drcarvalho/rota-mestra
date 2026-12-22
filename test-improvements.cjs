const assert = require('node:assert/strict');
const fs = require('node:fs');
const { Readable } = require('node:stream');

const run = async () => {
    const { processGeocodeRequest, processRouteRequest } = await import('./api/_handlers.js');
    const { parseRequestBody } = await import('./api/_upstash.js');
    const { sanitizeSpreadsheetCell } = await import('./src/utils/cacheExport.js');
    const { solveOptimizationCore, selectAdaptiveStartIndex } = await import('./src/utils/optimizerCore.js');

    // 1. Geocode cache key whitespace normalization + 429 Retry-After consistency
    const memMap = new Map();
    const store = {
        isConfigured: () => true,
        getJson: async (k) => memMap.get(k) ?? null,
        setJson: async (k, v) => { memMap.set(k, v); },
        mGetJson: async (keys) => keys.map((k) => memMap.get(k) ?? null),
        incrRateLimit: async () => 1
    };

    // Cache keys are hashes now: the customer address must not sit in a
    // Redis key. Seed the v4 key for the normalized query.
    const { createHash } = require('node:crypto');
    const cacheDigest = createHash('sha256')
        .update('br:rua das flores, 100, bauru:17010130:3')
        .digest('hex');
    memMap.set(`geocode:v4:${cacheDigest}`, [
        { lat: '-22.315', lon: '-49.061', display_name: 'Rua das Flores, 100, Bauru' }
    ]);

    const normalizedHit = await processGeocodeRequest({
        req: { method: 'GET', headers: {} },
        query: { q: '  Rua   das   Flores,   100,   Bauru  ', zip: '17010-130', limit: '3', countrycodes: 'br' },
        store
    });
    assert.equal(normalizedHit.status, 200);
    assert.equal(normalizedHit.body.source, 'upstash-cache');
    assert.ok(normalizedHit.headers['X-RateLimit-Remaining'] !== undefined);

    const batchHit = await processGeocodeRequest({
        req: { method: 'POST', headers: {} },
        body: { queries: [{ id: 'row1', q: 'Rua   das Flores, 100,   Bauru', zip: '17010130', limit: 3 }] },
        store
    });
    assert.equal(batchHit.status, 200);
    assert.equal(batchHit.body.results.row1.length, 1);

    const rateLimitedStore = {
        ...store,
        incrRateLimit: async () => 999
    };
    const rateLimitedGeo = await processGeocodeRequest({
        req: { method: 'GET', headers: {} },
        query: { q: 'Rua A, 10' },
        store: rateLimitedStore
    });
    assert.equal(rateLimitedGeo.status, 429);
    assert.equal(rateLimitedGeo.headers['Retry-After'], '60');
    assert.equal(rateLimitedGeo.headers['X-RateLimit-Remaining'], '0');

    // 2. Route mirror fallback & coord range validation
    const originalFetch = global.fetch;
    try {
        let fetchCalls = 0;
        global.fetch = async (url) => {
            fetchCalls += 1;
            if (String(url).startsWith('https://primary.osrm')) {
                throw new Error('primary down');
            }
            return {
                ok: true,
                json: async () => ({
                    code: 'Ok',
                    routes: [{ distance: 1200, duration: 180, geometry: { type: 'LineString', coordinates: [[-49.06, -22.31], [-49.07, -22.32]] } }]
                })
            };
        };

        const routeFallback = await processRouteRequest({
            req: { method: 'GET', headers: {} },
            input: { service: 'route', coords: '-49.06,-22.31;-49.07,-22.32' },
            store,
            primaryOsrm: 'https://primary.osrm',
            fallbackOsrm: 'https://fallback.osrm'
        });
        assert.equal(routeFallback.status, 200);
        assert.equal(routeFallback.body.source, 'osrm-fallback');
        assert.equal(fetchCalls, 2);

        const outOfBounds = await processRouteRequest({
            req: { method: 'GET', headers: {} },
            input: { service: 'route', coords: '200,-22.31;-49.07,-22.32' },
            store
        });
        assert.equal(outOfBounds.status, 400);
        assert.equal(outOfBounds.body.error, 'coords_out_of_bounds');
    } finally {
        global.fetch = originalFetch;
    }

    // 3. Oversized request body protection
    const hugePayload = JSON.stringify({ data: 'x'.repeat(200) });
    const tinyLimitStream = Readable.from([hugePayload]);
    tinyLimitStream.destroy = () => {};
    const parsedOversized = await parseRequestBody(tinyLimitStream, 50);
    assert.deepEqual(parsedOversized, {});

    // 4. CSV / Excel formula injection sanitization
    assert.equal(sanitizeSpreadsheetCell('=CMD|"/C calc"!A0'), '\'=CMD|"/C calc"!A0');
    assert.equal(sanitizeSpreadsheetCell('+1+1'), '\'+1+1');
    assert.equal(sanitizeSpreadsheetCell('-2+3'), '\'-2+3');
    assert.equal(sanitizeSpreadsheetCell('@SUM(A1:A2)'), '\'@SUM(A1:A2)');
    assert.equal(sanitizeSpreadsheetCell('\t=1'), '\'\t=1');
    assert.equal(sanitizeSpreadsheetCell('Rua das Flores, 120'), 'Rua das Flores, 120');
    assert.equal(sanitizeSpreadsheetCell(42), 42);

    // 5. Optimizer core: exact road solution skips redundant haversine fallback & constrained 2-opt honors priority
    const smallItems = [
        { coords: { lat: -22.31, lon: -49.06 }, priorityWeight: 1 },
        { coords: { lat: -22.32, lon: -49.07 }, priorityWeight: 1 },
        { coords: { lat: -22.33, lon: -49.08 }, priorityWeight: 1 }
    ];
    const smallTable = {
        distanceMatrix: [
            [0, 1000, 3000],
            [1000, 0, 1200],
            [3000, 1200, 0]
        ],
        durationMatrix: [
            [0, 100, 300],
            [100, 0, 120],
            [300, 120, 0]
        ]
    };
    const exactCandidates = solveOptimizationCore({
        items: smallItems,
        roadTable: smallTable,
        startIdx: 0,
        roundTrip: false,
        optimizeBy: 'distance',
        routeProfile: 'neutral',
        advancedConstraints: false
    });
    assert.equal(exactCandidates[0].meta.solver, 'osrm-table-held-karp');
    assert.equal(exactCandidates.some((c) => c.meta.solver === 'local-haversine'), false);

    const constrainedTable = {
        distanceMatrix: [
            [0, 1000, 1100],
            [1000, 0, 1000],
            [1100, 1000, 0]
        ],
        durationMatrix: [
            [0, 240, 240],
            [240, 0, 240],
            [240, 240, 0]
        ]
    };
    const constrainedItems = [
        { coords: { lat: -22.31, lon: -49.06 }, priorityWeight: 1 },
        { coords: { lat: -22.32, lon: -49.07 }, priorityWeight: 1 },
        { coords: { lat: -22.321, lon: -49.071 }, priorityWeight: 3, timeWindowEndMin: 5 }
    ];
    const constrainedCandidates = solveOptimizationCore({
        items: constrainedItems,
        roadTable: constrainedTable,
        startIdx: 0,
        roundTrip: false,
        optimizeBy: 'distance',
        routeProfile: 'neutral',
        advancedConstraints: true
    });
    assert.equal(constrainedCandidates[0].meta.solver, 'osrm-table-2opt');
    assert.equal(constrainedCandidates[0].indexRoute[1], 2, 'entrega urgente com janela curta deve ser priorizada');
    assert.equal(selectAdaptiveStartIndex(smallItems, 'distance', smallTable), 1, 'ponto central deve ter menor soma de custos');

    // 6. CSS custom property integrity check
    const cssFiles = ['src/styles/tokens.css', 'src/styles/panels.css', 'src/styles/map.css', 'src/styles/overlays.css'];
    const cssDefs = new Set();
    const cssRefs = [];
    for (const file of cssFiles) {
        const content = fs.readFileSync(file, 'utf8');
        for (const m of content.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) cssDefs.add(m[1]);
        for (const m of content.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)\s*(?:,|\))/g)) cssRefs.push(`${file}: ${m[1]}`);
    }
    const undefinedVars = cssRefs.filter((entry) => !cssDefs.has(entry.split(': ')[1]));
    assert.deepEqual(undefinedVars, [], 'nenhuma variável CSS indefinida deve existir nos estilos');

    console.log('ok - improvements');
};

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
