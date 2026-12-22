const assert = require('node:assert/strict');
const { Readable } = require('node:stream');

const run = async () => {
    const {
        buildPendingGoogleMapsBlocks,
        buildPinKey,
        formatStopAddressParts,
        formatTimeWindow
    } = await import('./src/utils/navigation.js');
    const { buildAllPointsGoogleMapsBlocks } = await import('./src/utils/routeExport.js');
    const { processData } = await import('./src/utils/fileParser.js');
    const { isOriginAllowed, getClientIp, parseRequestBody } = await import('./api/_upstash.js');

    // 1. Overlapping Google Maps blocks of up to 9 intermediate waypoints (10 stops per link)
    const stops = Array.from({ length: 26 }, (_, i) => ({
        id: `s-${i + 1}`,
        address: `Rua ${i + 1}, Bauru, SP`,
        coords: { lat: -22.31 - i * 0.001, lon: -49.06 - i * 0.001 }
    }));
    const { blocks } = buildAllPointsGoogleMapsBlocks(stops);
    assert.equal(blocks.length, 3, '25 entregas devem gerar 3 blocos (1-10, 11-20, 21-25)');
    assert.deepEqual(
        blocks.map((b) => [b.fromOrder, b.toOrder]),
        [[1, 10], [11, 20], [21, 25]]
    );

    const statuses = { 's-2': 'done', 's-3': 'done', 's-4': 'failed' };
    const pendingRes = buildAllPointsGoogleMapsBlocks(stops.slice(0, 7), { onlyPending: true, stopStatuses: statuses });
    assert.equal(pendingRes.blocks.length, 1);
    assert.equal(pendingRes.totalStops, 3, 'deve manter só as 3 entregas pendentes');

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

    // 5. Client IP extraction (forwarded headers only behind a trusted
    // proxy — otherwise they are spoofable and would bypass rate limits)
    // & stream body parser
    assert.equal(
        getClientIp({ headers: { 'x-vercel-forwarded-for': '203.0.113.5, 10.0.0.1', 'x-forwarded-for': '198.51.100.9' } }),
        'unknown',
        'sem proxy confiável, header forjado é ignorado'
    );
    process.env.TRUST_PROXY_HEADERS = '1';
    try {
        assert.equal(
            getClientIp({ headers: { 'x-vercel-forwarded-for': '203.0.113.5, 10.0.0.1', 'x-forwarded-for': '198.51.100.9' } }),
            '203.0.113.5'
        );
    } finally {
        delete process.env.TRUST_PROXY_HEADERS;
    }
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

    // 8. Pending multi-stop Google Maps route blocks (with point deduplication)
    const routeWithDups = [
        { id: '0', address: 'Base', coords: { lat: -22.31, lon: -49.06 } },
        { id: '1', address: 'Rua A, 10', coords: { lat: -22.311, lon: -49.061 } },
        { id: '2', address: 'Rua A, 10 apto 2', coords: { lat: -22.311, lon: -49.061 } },
        { id: '3', address: 'Rua B, 20', coords: { lat: -22.312, lon: -49.062 } },
        { id: '4', address: 'Rua C, 30', coords: { lat: -22.313, lon: -49.063 } }
    ];
    const multiBlocks = buildPendingGoogleMapsBlocks(routeWithDups, {
        stopStatuses: { '1': 'done' },
        dedupeByPoint: true
    });
    assert.equal(multiBlocks.length, 1);
    assert.equal(multiBlocks[0].stopCount, 3, 'deve incluir os 3 pontos pendentes distintos');
    assert.ok(multiBlocks[0].url.includes('waypoints='), 'URL do Maps deve incluir waypoints para rota multi-paradas');
    assert.ok(multiBlocks[0].url.includes(encodeURIComponent('-22.311,-49.061')), 'origem deve continuar do último ponto concluído');

    // 9. Shared backend handlers (Vercel + prod-server parity)
    const { processPinsRequest, processRouteRequest } = await import('./api/_handlers.js');
    const memMap = new Map();
    const mockStore = {
        isConfigured: () => true,
        getJson: async (k) => memMap.get(k) ?? null,
        setJson: async (k, v) => { memMap.set(k, v); },
        mGetJson: async (keys) => keys.map((k) => memMap.get(k) ?? null),
        incrRateLimit: async () => 1
    };
    const pinSave = await processPinsRequest({
        req: { method: 'POST', headers: {} },
        body: { action: 'save', key: 'rua_teste|bauru|17010130', lat: -22.315, lon: -49.061, address: 'Rua Teste' },
        store: mockStore
    });
    assert.equal(pinSave.status, 200);
    assert.equal(pinSave.body.ok, true);
    const pinLookup = await processPinsRequest({
        req: { method: 'POST', headers: {} },
        body: { action: 'lookup', keys: ['rua_teste|bauru|17010130'] },
        store: mockStore
    });
    assert.equal(pinLookup.body.pins['rua_teste|bauru|17010130'].lat, -22.315);
    const invalidRoute = await processRouteRequest({
        req: { method: 'GET', headers: {} },
        input: { service: 'invalid', coords: '0,0;1,1' },
        store: mockStore
    });
    assert.equal(invalidRoute.status, 400);

    // 10. Clean delivery address & time window formatting
    const formatted = formatStopAddressParts({
        label: 'Maria Silva',
        trackingCode: 'BR123456',
        streetAddress: 'Rua das Flores, 120',
        neighborhood: 'Centro',
        city: 'Bauru'
    });
    assert.deepEqual(formatted, {
        primary: 'Rua das Flores, 120',
        secondary: 'Centro · Bauru',
        recipient: 'Maria Silva'
    });
    const genericLabelFormatted = formatStopAddressParts({
        label: 'BR123456',
        trackingCode: 'BR123456',
        displayAddress: 'Av. Paulista, 1000, São Paulo'
    });
    assert.equal(genericLabelFormatted.recipient, null);
    assert.equal(genericLabelFormatted.primary, 'Av. Paulista, 1000, São Paulo');
    assert.equal(formatTimeWindow({ timeWindowStartMin: 510, timeWindowEndMin: 750 }), '08:30–12:30');
    assert.equal(formatTimeWindow({}), null);

    // 11. Driver UX helpers: omitOrigin blocks, tracking code split, phone/WhatsApp parsing
    const {
        splitTrackingCode,
        parsePhoneBr,
        buildWhatsAppDeliveryUrl,
        buildDaySummaryWhatsAppUrl,
        buildDailyReminderIcs,
        parsePastedAddressLines
    } = await import('./src/utils/navigation.js');
    const liveOriginBlocks = buildPendingGoogleMapsBlocks(routeWithDups, {
        stopStatuses: { '1': 'done' },
        dedupeByPoint: true,
        omitOrigin: true
    });
    assert.equal(liveOriginBlocks.length, 1);
    assert.equal(liveOriginBlocks[0].url.includes('origin='), false, 'bloco com omitOrigin deve deixar o Maps usar o GPS atual');
    assert.deepEqual(splitTrackingCode('BR26BAURU10008492'), { prefix: 'BR26BAURU1000', highlight: '8492' });
    assert.deepEqual(splitTrackingCode('12345'), { prefix: '', highlight: '12345' });
    const parsedPhone = parsePhoneBr('(14) 99123-4567');
    assert.equal(parsedPhone.e164, '5514991234567');
    assert.equal(parsedPhone.display, '(14) 99123-4567');
    assert.equal(parsePhoneBr('00000000000'), null);
    const waUrl = buildWhatsAppDeliveryUrl({ phone: '14991234567', trackingCode: 'BR123' });
    assert.ok(waUrl.startsWith('https://wa.me/5514991234567?text='));
    const summaryUrl = buildDaySummaryWhatsAppUrl({
        deliveryStats: { total: 3, done: 2, failed: 1 },
        items: [
            { id: '0', address: 'Origem' },
            { id: '1', address: 'Rua A, 10', trackingCode: 'BR01' },
            { id: '2', address: 'Rua B, 20', trackingCode: 'BR02' },
            { id: '3', address: 'Rua C, 30', trackingCode: 'BR03' }
        ],
        stopStatuses: { '1': 'done', '2': 'done', '3': 'failed' },
        failureReasons: { '3': 'Ausente' }
    });
    assert.ok(summaryUrl.startsWith('https://wa.me/?text='));
    assert.ok(decodeURIComponent(summaryUrl).includes('Entregues: 2/3'));
    assert.ok(decodeURIComponent(summaryUrl).includes('BR03 - Rua C, 30 (Ausente)'));
    const ics = buildDailyReminderIcs({ hour: 8, minute: 0, appUrl: 'https://rotaboa.app' });
    assert.ok(ics.includes('BEGIN:VCALENDAR'));
    assert.ok(ics.includes('RRULE:FREQ=DAILY'));
    assert.ok(ics.includes('https://rotaboa.app'));
    const pasted = parsePastedAddressLines('1. Rua das Flores, 120\n- Av. Brasil, 500, 17010-130\n\nok');
    assert.equal(pasted.length, 2);
    assert.equal(pasted[0].address, 'Rua das Flores, 120');
    assert.equal(pasted[1].zipCode, '17010-130');

    const rowsWithPhone = [
        { Endereco: 'Rua das Flores, 120', Cidade: 'Bauru', CEP: '17010-130', Telefone: '(14) 99888-7766' },
        { Endereco: 'Rua das Palmas, 200', Cidade: 'Bauru', CEP: '17010-140', Observacao: 'Chamar no (14) 99777-6655 ao chegar' }
    ];
    const parsedWithPhone = processData(rowsWithPhone);
    assert.equal(parsedWithPhone[0].phone, '14998887766');
    assert.equal(parsedWithPhone[1].phone, '14997776655');

    console.log('ok - free upgrades');
};

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
