const assert = require('node:assert/strict');

// Free beta (default ON) + tolerant import (XLSX via read-excel-file, CSV,
// pasted addresses, Shopee/Mercado Livre detection, descriptive errors).
// XLSX fixtures are generated in-test with write-excel-file — no binary
// fixture is committed.
const run = async () => {
    process.env.API_SILENT_LOGS = '1';
    const {
        isFreeBetaEnabled, resolvePlan,
        processGeocodeRequest, processPinsRequest, processRouteRequest, processShareRequest
    } = await import('./api/_handlers.js');
    const {
        parseFile, inspectFileColumns, parsePastedAddresses, detectImportFormat, processData
    } = await import('./src/utils/fileParser.js');
    const { default: writeExcelFile } = await import('write-excel-file/universal-single-thread');

    const makeStore = () => {
        const memMap = new Map();
        const calls = { mGetKeys: [] };
        return {
            memMap,
            calls,
            isConfigured: () => true,
            getJson: async (k) => memMap.get(k) ?? null,
            setJson: async (k, v) => { memMap.set(k, v); return true; },
            mGetJson: async (keys) => { calls.mGetKeys.push(keys.length); return keys.map((k) => memMap.get(k) ?? null); },
            incrRateLimit: async () => 1
        };
    };
    const manyItems = (n) => Array.from({ length: n }, (_, i) => ({
        id: String(i), address: `Rua ${i}`, coords: { lat: -22.31, lon: -49.06 }
    }));
    const coords = (n) => Array.from({ length: n }, (_, i) => `-49.0${i % 10},-22.31`).join(';');

    const originalFetch = global.fetch;
    global.fetch = async (url) => {
        const href = String(url);
        if (href.includes('/route/v1/') || href.includes('osrm')) {
            return { ok: true, status: 200, json: async () => ({ code: 'Ok', routes: [{ distance: 1, duration: 1 }] }) };
        }
        return { ok: true, status: 200, json: async () => [] };
    };

    try {
        // --- 1. Beta ON by default: limits liberated even with Pro tokens set
        delete process.env.FREE_BETA;
        process.env.PLAN_PRO_TOKENS = 'pro-secret-token-123:equipe-bauru';
        assert.equal(isFreeBetaEnabled(), true, 'beta ligado por padrão');
        assert.deepEqual(
            (({ plan, enforced, freeBeta }) => ({ plan, enforced, freeBeta }))(resolvePlan({ headers: {} })),
            { plan: 'free', enforced: false, freeBeta: true }
        );
        assert.equal(resolvePlan({ headers: { 'x-plan-token': 'pro-secret-token-123' } }).plan, 'pro');

        let store = makeStore();
        const betaShare = await processShareRequest({
            req: { method: 'POST', headers: {} },
            body: { route: { items: manyItems(151) } },
            store
        });
        assert.equal(betaShare.status, 200, 'beta: share acima do limite Free passa sem token');
        assert.equal(betaShare.body.freeBeta, true);
        assert.equal(betaShare.body.expiresInSeconds, 604800, 'beta: TTL sem teto Free');

        const betaRoute = await processRouteRequest({
            req: { method: 'GET', headers: {} },
            input: { service: 'route', coords: coords(101) },
            store
        });
        assert.equal(betaRoute.status, 200, 'beta: rota acima do limite Free passa sem token');

        await processPinsRequest({
            req: { method: 'POST', headers: {} },
            body: { action: 'save', key: 'rua_beta|bauru', lat: -22.31, lon: -49.06, teamCode: 'equipe-bauru' },
            store
        });
        const betaLookup = await processPinsRequest({
            req: { method: 'POST', headers: {} },
            body: {
                action: 'lookup',
                keys: [...Array.from({ length: 120 }, (_, i) => `chave_${i}|bauru`), 'rua_beta|bauru'],
                teamCode: 'equipe-bauru'
            },
            store
        });
        assert.equal(betaLookup.body.pins['rua_beta|bauru'].lat, -22.31, 'beta: lookup de pins sem truncamento Free');
        assert.equal(betaLookup.body.freeBeta, true);

        store = makeStore();
        await processGeocodeRequest({
            req: { method: 'POST', headers: {} },
            body: { queries: Array.from({ length: 100 }, (_, i) => ({ id: `q${i}`, q: `Rua ${i}, Bauru` })) },
            store
        });
        assert.equal(store.calls.mGetKeys[0], 100, 'beta: batch de geocode no teto Pro (100), não Free (80)');

        // Safety caps are NOT paywalls: they stay in the beta.
        const tooMany = await processShareRequest({
            req: { method: 'POST', headers: {} },
            body: { route: { items: manyItems(501) } },
            store: makeStore()
        });
        assert.equal(tooMany.status, 400, 'beta: teto absoluto de itens continua');

        // --- 2. Beta OFF: previous Free×Pro behaviour returns in full
        process.env.FREE_BETA = 'false';
        assert.equal(isFreeBetaEnabled(), false);
        store = makeStore();
        const freeShare = await processShareRequest({
            req: { method: 'POST', headers: {} },
            body: { route: { items: manyItems(151) } },
            store
        });
        assert.equal(freeShare.status, 403);
        assert.equal(freeShare.body.error, 'plan_limit_exceeded');
        assert.equal(freeShare.body.freeBeta, false);
        const freeRoute = await processRouteRequest({
            req: { method: 'GET', headers: {} },
            input: { service: 'route', coords: coords(101) },
            store
        });
        assert.equal(freeRoute.status, 403, 'beta desligado: limite Free de rota volta');
        store = makeStore();
        await processGeocodeRequest({
            req: { method: 'POST', headers: {} },
            body: { queries: Array.from({ length: 100 }, (_, i) => ({ id: `q${i}`, q: `Rua ${i}, Bauru` })) },
            store
        });
        assert.equal(store.calls.mGetKeys[0], 80, 'beta desligado: batch Free (80) volta');

        // Beta off + no tokens = historical behaviour (limits not enforced).
        delete process.env.PLAN_PRO_TOKENS;
        const legacyShare = await processShareRequest({
            req: { method: 'POST', headers: {} },
            body: { route: { items: manyItems(151) } },
            store: makeStore()
        });
        assert.equal(legacyShare.status, 200);

        // Only the literal "false" (any case) turns the beta off.
        process.env.FREE_BETA = 'FALSE';
        assert.equal(isFreeBetaEnabled(), false);
        process.env.FREE_BETA = 'true';
        assert.equal(isFreeBetaEnabled(), true);
        process.env.FREE_BETA = '';
        assert.equal(isFreeBetaEnabled(), true);
        delete process.env.FREE_BETA;
    } finally {
        global.fetch = originalFetch;
        delete process.env.PLAN_PRO_TOKENS;
        delete process.env.FREE_BETA;
    }

    // --- 3. XLSX import (fixture generated in-test, Shopee/SPX shape)
    const xlsxFile = async (matrix, name = 'planilha.xlsx') => {
        const sheetData = matrix.map((row) => row.map((value) => (
            value === null || value === '' ? null
                : typeof value === 'number' ? { value, type: Number }
                    : { value: String(value), type: String }
        )));
        const blob = await writeExcelFile(sheetData).toBlob();
        return new File([blob], name);
    };

    const shopeeFile = await xlsxFile([
        ['AT ID', 'Sequence', 'SPX TN', 'Destination Address', 'Bairro', 'City', 'Zipcode/Postal code', 'Latitude', 'Longitude'],
        ['AT1', 2, 'BR26BAURU0002', 'Avenida Paulista, 1000', 'Bela Vista', 'São Paulo', 1310100, -23.561, -46.656],
        ['AT1', 1, 'BR26BAURU0001', 'Rua das Flores, 120', 'Centro', 'Bauru', '17015-904', '', '']
    ], 'shopee.xlsx');
    const shopeeItems = await parseFile(shopeeFile);
    assert.equal(shopeeItems.length, 2);
    assert.equal(shopeeItems[0].trackingCode, 'BR26BAURU0001', 'ordena por Sequence');
    assert.equal(shopeeItems[0].platform, 'shopee');
    assert.equal(shopeeItems[1].zipCode, '01310-100', 'CEP com zero à esquerda comido pelo Excel é restaurado');
    assert.deepEqual(shopeeItems[1].coords, { lat: -23.561, lon: -46.656 });
    const shopeeInspection = await inspectFileColumns(shopeeFile);
    assert.equal(shopeeInspection.sourceFormat, 'shopee');
    assert.equal(shopeeInspection.suggestedMapping.address, 'Destination Address');

    // Mercado Livre shape: "Número da venda" is tracking, never street number.
    const mlCsv = [
        'Número da venda;Nome do comprador;Endereço de entrega;Bairro;Cidade;CEP de destino',
        '2000001234;Maria Silva;Rua Sete de Setembro, 45;Centro;Bauru;17010-130'
    ].join('\n');
    const mlItems = await parseFile(new File([mlCsv], 'mercado-livre.csv'));
    assert.equal(mlItems.length, 1);
    assert.equal(mlItems[0].platform, 'mercado_livre');
    assert.equal(mlItems[0].label, 'Maria Silva');
    assert.equal(mlItems[0].trackingCode, '2000001234');
    assert.ok(!mlItems[0].address.includes('2000001234'), 'número da venda não vira número da rua');
    assert.equal(detectImportFormat(['Número da venda', 'Endereço']), 'mercado_livre');
    assert.equal(detectImportFormat(['SPX TN', 'Destination Address']), 'shopee');
    assert.equal(detectImportFormat(['Endereço', 'Cidade']), 'generic');

    // CSV latin1 (Excel-BR) + semicolon: accents survive.
    const latin1 = Buffer.from('Endereço;Bairro;Cidade;CEP\nPraça Dom Pedro II, 10;Centro;Bauru;17015-904\n', 'latin1');
    const latinItems = await parseFile(new File([latin1], 'entregas.csv'));
    assert.equal(latinItems[0].streetAddress, 'Praça Dom Pedro II, 10');

    // Preamble/title rows above the real header are skipped.
    const preambleCsv = [
        'Relatório de entregas do dia,,,,',
        'Gerado em 22/12,,,,',
        'Endereço,Bairro,Cidade,CEP',
        '"Rua A, 10",Centro,Bauru,17010-130'
    ].join('\n');
    const preambleItems = await parseFile(new File([preambleCsv], 'relatorio.csv'));
    assert.equal(preambleItems.length, 1);
    assert.ok(preambleItems[0].address.includes('Rua A'));

    // No header at all, and single-column address list (with/without header).
    const noHeader = await parseFile(new File(['"Rua B, 20",Centro,Bauru\n"Rua C, 30",Centro,Bauru'], 'sem-cabecalho.csv'));
    assert.equal(noHeader.length, 2);
    const singleCol = await parseFile(await xlsxFile([['Endereço'], ['Rua D, 40, Centro, Bauru'], ['Rua E, 50, Centro, Bauru']]));
    assert.equal(singleCol.length, 2);
    const singleColNoHeader = await parseFile(await xlsxFile([['Rua F, 60, Centro, Bauru'], ['Rua G, 70, Centro, Bauru']]));
    assert.equal(singleColNoHeader.length, 2);

    // Extension lies, content wins (both directions).
    const misnamedXlsx = await parseFile(await xlsxFile([
        ['Endereço', 'Cidade'], ['Rua H, 80', 'Bauru']
    ], 'planilha.csv'));
    assert.equal(misnamedXlsx.length, 1);
    const misnamedCsv = await parseFile(new File(['Endereço,Cidade\n"Rua I, 90",Bauru'], 'planilha.xlsx'));
    assert.equal(misnamedCsv.length, 1);

    // Descriptive errors that teach the fix.
    await assert.rejects(
        parseFile(new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3])], 'antigo.xls')),
        /Salvar como.*\.xlsx/
    );
    await assert.rejects(parseFile(new File([''], 'vazio.csv')), /vazio/);
    await assert.rejects(parseFile(new File(['%PDF-1.4 fake'], 'entregas.pdf')), /não entram aqui/);
    await assert.rejects(
        parseFile(new File([new Uint8Array([0x50, 0x4b, 3, 4, 9, 9, 9, 9])], 'corrompido.xlsx')),
        /danificado ou protegido por senha/
    );
    const noAddressInspection = await inspectFileColumns(new File(['Produto;Quantidade\nCaixa;3'], 'estoque.csv'));
    assert.equal(noAddressInspection.suggestedMapping.address, '');
    assert.ok(noAddressInspection.warnings[0].includes('coluna de endereço'));

    // Swapped lat/lon only corrected when unambiguous; never invented.
    const swapped = processData([{ Endereço: 'Rua J, 100', Cidade: 'Bauru', Latitude: -49.06, Longitude: -22.31 }]);
    assert.deepEqual(swapped[0].coords, { lat: -22.31, lon: -49.06 });
    const noCoords = processData([{ Endereço: 'Rua K, 110', Cidade: 'Bauru' }]);
    assert.equal(noCoords[0].coords, null);

    // --- 4. Pasted addresses
    const pasted = parsePastedAddresses('1. Rua das Flores, 120, Centro, Bauru\n- Av. Paulista, 1000, São Paulo\n• Rua Sete, 45, 17010-130');
    assert.equal(pasted.length, 3);
    const pastedColumns = parsePastedAddresses('Endereço\tBairro\tCidade\tCEP\nRua L, 12\tCentro\tBauru\t17010-130');
    assert.equal(pastedColumns.length, 1);
    assert.equal(pastedColumns[0].city, 'Bauru');
    assert.throws(() => parsePastedAddresses('   '), /pelo menos um endereço/);
    assert.throws(() => parsePastedAddresses('oi'), /Nenhum endereço válido/);

    // --- 5. Excel export round-trip (write-excel-file, injection-safe)
    const { exportEnrichedExcel } = await import('./src/utils/cacheExport.js');
    const { readSheet } = await import('read-excel-file/universal-single-thread');
    let capturedBlob = null;
    const originalCreateObjectURL = URL.createObjectURL;
    global.document = {
        createElement: () => ({ click() {}, remove() {} }),
        body: { appendChild() {} }
    };
    URL.createObjectURL = (blob) => { capturedBlob = blob; return 'blob:fake'; };
    try {
        const count = await exportEnrichedExcel([
            {
                id: '0', address: 'Base, Bauru', coords: { lat: -22.31, lon: -49.06 },
                originalData: { 'Destination Address': '=2+5', Bairro: 'Centro', City: 'Bauru' }
            },
            {
                id: '1', address: 'Rua M, 15, Bauru', coords: { lat: -22.32, lon: -49.07 },
                originalData: { 'Destination Address': 'Rua M, 15', Bairro: 'Centro', City: 'Bauru' }
            }
        ], { 1: 'done' });
        assert.equal(count, 2);
        assert.ok(capturedBlob, 'export gerou o arquivo');
        const matrix = await readSheet(capturedBlob);
        assert.ok(matrix[0].includes('Latitude'));
        const latIndex = matrix[0].indexOf('Latitude');
        assert.equal(matrix[1][latIndex], -22.31, 'latitude volta como número');
        assert.ok(String(matrix[1][0]).startsWith("'="), 'célula com fórmula é neutralizada');
    } finally {
        URL.createObjectURL = originalCreateObjectURL;
        delete global.document;
    }

    // --- 6. Upstream protection: dedupe + bounded Nominatim queue
    process.env.NOMINATIM_MIN_INTERVAL_MS = '0';
    let geocodeFetches = 0;
    global.fetch = async () => {
        geocodeFetches += 1;
        await new Promise((resolve) => setTimeout(resolve, 30));
        return {
            ok: true, status: 200,
            json: async () => [{ lat: '-22.31', lon: '-49.06', display_name: 'Rua N, Bauru', address: {} }]
        };
    };
    try {
        const store = makeStore();
        const [a, b] = await Promise.all([
            processGeocodeRequest({ req: { method: 'GET', headers: {} }, query: { q: 'Rua N, 1, Bauru' }, store }),
            processGeocodeRequest({ req: { method: 'GET', headers: {} }, query: { q: 'Rua N, 1, Bauru' }, store })
        ]);
        assert.equal(a.status, 200);
        assert.equal(b.status, 200);
        assert.equal(geocodeFetches, 1, 'misses idênticos simultâneos = 1 chamada ao Nominatim');
    } finally {
        global.fetch = originalFetch;
        delete process.env.NOMINATIM_MIN_INTERVAL_MS;
    }

    process.env.NOMINATIM_MIN_INTERVAL_MS = '250';
    process.env.NOMINATIM_MAX_QUEUE = '2';
    global.fetch = async () => ({
        ok: true, status: 200,
        json: async () => [{ lat: '-22.31', lon: '-49.06', display_name: 'Rua O, Bauru', address: {} }]
    });
    try {
        // Let the previous test's Nominatim spacing expire so the first
        // request takes its slot immediately and only one queues.
        await new Promise((resolve) => setTimeout(resolve, 300));
        const store = makeStore();
        const results = await Promise.all([1, 2, 3].map((i) => processGeocodeRequest({
            req: { method: 'GET', headers: {} },
            query: { q: `Rua O, ${i}, Bauru` },
            store
        })));
        const busy = results.filter((r) => r.status === 503 && r.body.error === 'geocode_upstream_busy');
        assert.equal(busy.length, 1, 'fila cheia responde 503 honesto em vez de enfileirar sem fim');
        assert.equal(busy[0].headers['Retry-After'], '5');
        assert.equal(results.filter((r) => r.status === 200).length, 2);
    } finally {
        global.fetch = originalFetch;
        delete process.env.NOMINATIM_MIN_INTERVAL_MS;
        delete process.env.NOMINATIM_MAX_QUEUE;
    }

    // 7. Confiança de detecção de colunas (parseFileWithInspection)
    const { parseFileWithInspection } = await import('./src/utils/fileParser.js');
    const makeCsvFile = (content, name = 'planilha.csv') => ({
        name,
        size: Buffer.byteLength(content, 'utf8'),
        arrayBuffer: async () => {
            const buf = Buffer.from(content, 'utf8');
            return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        }
    });
    const highCsv = await parseFileWithInspection(makeCsvFile(
        'endereco,cidade,cep\nRua das Flores, 120,Bauru,17010-001\nAv. Paulista, 1000,São Paulo,01310-100'
    ));
    assert.equal(highCsv.inspection.confidence, 'high', 'cabeçalho conhecido + cidade/CEP = alta confiança');
    assert.equal(highCsv.items.length, 2);

    const lowCsv = await parseFileWithInspection(makeCsvFile(
        'col_x,col_y\nAlpha,Rua das Flores 120 - Bauru\nBeta,Av. Brasil 500 - Bauru'
    ));
    assert.equal(lowCsv.inspection.confidence, 'low', 'sem cabeçalho reconhecido = baixa confiança (abre mapeador)');
    assert.ok(lowCsv.inspection.warnings.length > 0);

    console.log('ok - free beta + import');
};

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
