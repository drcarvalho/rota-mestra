const assert = require('node:assert/strict');

const run = async () => {
    const { buildDaySummaryWhatsAppUrl } = await import('./src/utils/navigation.js');
    const { parseFileWithInspection } = await import('./src/utils/fileParser.js');
    const { exportEnrichedExcel } = await import('./src/utils/cacheExport.js');
    const { recalculateRoutePath } = await import('./src/utils/optimizer.js');
    const { default: writeExcelFile } = await import('write-excel-file/universal-single-thread');

    // 1. Resumo do dia com km, taxa de entrega e falhas agrupadas por motivo
    const summaryItems = [
        { id: 'origin', address: 'Base' },
        { id: '1', address: 'Rua 1', trackingCode: 'SPX1' },
        { id: '2', address: 'Rua 2', trackingCode: 'SPX2' },
        { id: '3', address: 'Rua 3', trackingCode: 'SPX3' },
        { id: '4', address: 'Rua 4', trackingCode: 'SPX4' }
    ];
    const summaryUrl = buildDaySummaryWhatsAppUrl({
        deliveryStats: { total: 4, done: 1, failed: 3 },
        items: summaryItems,
        stopStatuses: { 1: 'done', 2: 'failed', 3: 'failed', 4: 'failed' },
        failureReasons: { 2: 'Ninguém atendeu', 3: 'Ninguém atendeu', 4: 'Estava fechado' },
        routeInfo: { distance: 12450 }
    });
    const decoded = decodeURIComponent(summaryUrl);
    assert.ok(decoded.includes('Entregues: 1/4 (25%)'));
    assert.ok(decoded.includes('Distância estimada: 12,4 km') || decoded.includes('Distância estimada: 12,5 km'));
    assert.ok(decoded.includes('• Ninguém atendeu: 2'));
    assert.ok(decoded.includes('• Estava fechado: 1'));

    // 2. Round-trip .xlsx Shopee e Mercado Livre em parseFileWithInspection
    const buildXlsxFile = async (rows, name) => {
        const sheet = rows.map((row) => row.map((value) => ({ value: String(value), type: String })));
        const blob = await writeExcelFile(sheet, { sheet: 'Entregas' }).toBlob();
        const arrayBuffer = await blob.arrayBuffer();
        return { name, size: arrayBuffer.byteLength, arrayBuffer: async () => arrayBuffer };
    };

    const shopeeFile = await buildXlsxFile([
        ['SPX TN', 'AT ID', 'Destination Address', 'Bairro', 'City', 'Zipcode/Postal code'],
        ['BR123456', 'AT01', 'Rua das Flores, 120', 'Centro', 'Bauru', '17010-001'],
        ['BR654321', 'AT02', 'Av. Brasil, 500', 'Jardim Estoril', 'Bauru', '17016-000']
    ], 'shopee.xlsx');
    const shopeeParsed = await parseFileWithInspection(shopeeFile);
    assert.equal(shopeeParsed.inspection.sourceFormat, 'shopee');
    assert.equal(shopeeParsed.inspection.confidence, 'high');
    assert.equal(shopeeParsed.items.length, 2);
    assert.equal(shopeeParsed.items[0].platform, 'shopee');

    const mlFile = await buildXlsxFile([
        ['Número da venda', 'Comprador', 'Endereço', 'Bairro', 'Cidade', 'CEP'],
        ['20001234', 'Ana', 'Rua Goiás, 300', 'Centro', 'Campinas', '13010-050'],
        ['20005678', 'Bruno', 'Av. Paulista, 1000', 'Bela Vista', 'São Paulo', '01310-100']
    ], 'mercadolivre.xlsx');
    const mlParsed = await parseFileWithInspection(mlFile);
    assert.equal(mlParsed.inspection.sourceFormat, 'mercado_livre');
    assert.equal(mlParsed.inspection.confidence, 'high');
    assert.equal(mlParsed.items.length, 2);

    // 3. exportEnrichedExcel gera sem lançar erro fora do browser
    const exportedCount = await exportEnrichedExcel(shopeeParsed.items, { [shopeeParsed.items[0].id]: 'done' });
    assert.equal(exportedCount, 2);

    // 4. recalculateRoutePath respeita a ordem e degrada para linha reta quando OSRM falha
    const originalFetch = global.fetch;
    global.fetch = async () => ({ ok: false, status: 502 });
    try {
        const pathResult = await recalculateRoutePath([
            { id: 'a', coords: { lat: -22.31, lon: -49.06 } },
            { id: 'b', coords: { lat: -22.32, lon: -49.07 } },
            { id: 'c', coords: { lat: -22.33, lon: -49.08 } }
        ], false);
        assert.equal(pathResult.geometry?.type, 'LineString');
        assert.equal(pathResult.geometry?.coordinates?.length, 3);
        assert.ok(pathResult.distance > 0 && pathResult.duration > 0);
    } finally {
        global.fetch = originalFetch;
    }

    console.log('test-roundtrip-summary: ok');
};

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
