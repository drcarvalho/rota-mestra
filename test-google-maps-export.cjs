const assert = require('node:assert/strict');

const run = async () => {
    const {
        buildAllPointsGoogleMapsBlocks,
        buildRouteKml,
        buildRouteGpx,
        escapeXml,
        GOOGLE_MAPS_MAX_WAYPOINTS
    } = await import('./src/utils/routeExport.js');

    const makeRoute = (deliveries) => [
        { id: 'origin', address: 'Base, Bauru, SP', coords: { lat: -22.31, lon: -49.06 } },
        ...Array.from({ length: deliveries }, (_, i) => ({
            id: `s-${i + 1}`,
            address: `Rua ${i + 1}, 100, Bauru, SP`,
            phone: '(14) 99123-4567',
            trackingCode: `BR${i + 1}`,
            coords: { lat: -22.31 - (i + 1) * 0.001, lon: -49.06 - (i + 1) * 0.001 }
        }))
    ];

    // 1. Blocos encadeados de 10 paradas: 1–10, 11–20, 21–25 (9 waypoints máx.)
    const route25 = makeRoute(25);
    const { blocks, totalStops, skipped } = buildAllPointsGoogleMapsBlocks(route25);
    assert.equal(totalStops, 25);
    assert.equal(skipped, 0);
    assert.deepEqual(blocks.map((b) => [b.fromOrder, b.toOrder]), [[1, 10], [11, 20], [21, 25]]);
    blocks.forEach((block) => {
        const url = new URL(block.url);
        assert.equal(url.searchParams.get('api'), '1');
        const waypoints = (url.searchParams.get('waypoints') || '').split('|').filter(Boolean);
        assert.ok(waypoints.length <= GOOGLE_MAPS_MAX_WAYPOINTS, 'nunca passa de 9 pontos no meio');
        assert.ok(block.url.length <= 2048, 'URL dentro do teto do Google');
        assert.ok(!block.url.includes('99123'), 'telefone nunca vai no link');
    });
    // Encadeamento: destino do bloco 1 é a origem do bloco 2.
    const first = new URL(blocks[0].url);
    const second = new URL(blocks[1].url);
    assert.equal(first.searchParams.get('destination'), second.searchParams.get('origin'));
    assert.equal(first.searchParams.get('destination'), '-22.32,-49.07');

    // 2. Rota pequena vira 1 bloco; 1 parada e rota vazia não quebram.
    assert.equal(buildAllPointsGoogleMapsBlocks(makeRoute(3)).blocks.length, 1);
    const one = buildAllPointsGoogleMapsBlocks(makeRoute(1));
    assert.equal(one.blocks.length, 1);
    assert.equal(one.blocks[0].stopCount, 1);
    assert.deepEqual(buildAllPointsGoogleMapsBlocks([]).blocks, []);
    assert.deepEqual(buildAllPointsGoogleMapsBlocks(makeRoute(0)).blocks, []);
    assert.deepEqual(buildAllPointsGoogleMapsBlocks(null).blocks, []);

    // 3. Sem coordenada usa o endereço; sem endereço nem coordenada é pulada e contada.
    const mixed = [
        { id: 'origin', address: 'Base' },
        { id: 'a', address: 'Rua A, 10, Bauru' },
        { id: 'b', address: '', displayAddress: '' },
        { id: 'c', address: 'Rua C, 30', coords: { lat: -22.3, lon: -49.0 } }
    ];
    const mixedResult = buildAllPointsGoogleMapsBlocks(mixed);
    assert.equal(mixedResult.totalStops, 2);
    assert.equal(mixedResult.skipped, 1);
    assert.ok(mixedResult.blocks[0].url.includes(encodeURIComponent('Rua C, 30')) === false);
    assert.ok(decodeURIComponent(mixedResult.blocks[0].url).includes('Rua A, 10, Bauru'));

    // 4. Endereços longos encolhem o bloco até a URL caber em 2.048 caracteres.
    const longRoute = [
        { id: 'origin', address: 'Base '.repeat(40) },
        ...Array.from({ length: 12 }, (_, i) => ({
            id: `long-${i}`,
            address: `Avenida Muito Longa Número ${i}, Bairro Comprido, Cidade Grande, São Paulo, Brasil `.repeat(4)
        }))
    ];
    const longBlocks = buildAllPointsGoogleMapsBlocks(longRoute).blocks;
    assert.ok(longBlocks.length > 1, 'endereço longo gera mais blocos');
    longBlocks.forEach((block) => assert.ok(block.url.length <= 2048));

    // 5. Só pendentes: resolvidas saem e a origem avança para o último resolvido.
    const statuses = { 's-1': 'done', 's-2': 'done', 's-3': 'failed' };
    const pending = buildAllPointsGoogleMapsBlocks(makeRoute(6), { onlyPending: true, stopStatuses: statuses });
    assert.equal(pending.totalStops, 3);
    assert.deepEqual([pending.blocks[0].fromOrder, pending.blocks[0].toOrder], [4, 6]);
    assert.equal(new URL(pending.blocks[0].url).searchParams.get('origin'), '-22.313,-49.063');

    // 6. KML: todos os pontos numerados na ordem, escape e sem telefone/código.
    const kmlRoute = makeRoute(3);
    kmlRoute[1].address = 'Rua <A> & "B", 10';
    const kml = buildRouteKml(kmlRoute);
    assert.equal(kml.pointCount, 4);
    assert.equal(kml.skipped, 0);
    assert.ok(kml.content.includes('<name>Ponto de partida</name>'));
    assert.ok(kml.content.includes('<name>Parada 3</name>'));
    assert.ok(kml.content.includes('Rua &lt;A&gt; &amp; &quot;B&quot;, 10'));
    assert.ok(!kml.content.includes('99123') && !kml.content.includes('BR1'));
    assert.ok(kml.content.indexOf('Parada 1') < kml.content.indexOf('Parada 2'));
    assert.ok(kml.content.includes('<LineString>'));

    // 7. GPX: waypoints + rota; parada sem coordenada é contada, não inventada.
    const gpxRoute = [...makeRoute(2), { id: 'sem-coord', address: 'Rua Sem Ponto, 1' }];
    const gpx = buildRouteGpx(gpxRoute);
    assert.equal(gpx.pointCount, 3);
    assert.equal(gpx.skipped, 1);
    assert.ok(gpx.content.includes('<wpt lat="-22.311" lon="-49.061">'));
    assert.ok(gpx.content.includes('<rtept'));
    assert.ok(!gpx.content.includes('99123'));
    assert.equal(escapeXml('<a>&"\''), '&lt;a&gt;&amp;&quot;&apos;');
    assert.equal(buildRouteKml([]).pointCount, 0);
    assert.equal(buildRouteGpx(null).pointCount, 0);

    // 8. Modo "stops": agrupa pacotes no mesmo endereço em 1 slot/placemark.
    const multiPkg = [
        { id: 'origin', address: 'Base, Bauru, SP', coords: { lat: -22.31, lon: -49.06 } },
        { id: 'p1', address: 'Rua Alpha, 100, Centro, Bauru, SP', city: 'Bauru', zipCode: '17010-001', coords: { lat: -22.311, lon: -49.061 } },
        { id: 'p2', address: 'Rua Alpha, 100, Apto 2, Centro, Bauru, SP', city: 'Bauru', zipCode: '17010-001', coords: { lat: -22.311, lon: -49.061 } },
        { id: 'p3', address: 'Rua Beta, 250, Centro, Bauru, SP', city: 'Bauru', zipCode: '17010-002', coords: { lat: -22.312, lon: -49.062 } }
    ];
    const groupedBlocks = buildAllPointsGoogleMapsBlocks(multiPkg, {
        deliveryCountMode: 'stops',
        onlyPending: true,
        stopStatuses: { p1: 'done', p2: 'pending', p3: 'pending' }
    });
    assert.equal(groupedBlocks.totalStops, 2, 'dois pacotes no mesmo endereço viram 1 parada');
    assert.deepEqual([groupedBlocks.blocks[0].fromOrder, groupedBlocks.blocks[0].toOrder], [1, 2]);
    const groupedAllDone = buildAllPointsGoogleMapsBlocks(multiPkg, {
        deliveryCountMode: 'stops',
        onlyPending: true,
        stopStatuses: { p1: 'done', p2: 'done', p3: 'pending' }
    });
    assert.equal(groupedAllDone.totalStops, 1, 'parada só sai quando todos os pacotes foram resolvidos');
    const groupedKml = buildRouteKml(multiPkg, { deliveryCountMode: 'stops' });
    assert.equal(groupedKml.pointCount, 3, 'origem + 2 paradas agrupadas');
    assert.ok(groupedKml.content.includes('Parada 1 (2 pacotes)'));

    // 9. Sinaliza URL acima de 2.048 mesmo quando take === 1.
    const hugePair = [
        { id: 'origin', address: 'Origem Muito Longa '.repeat(80) },
        { id: 'dest', address: 'Destino Muito Longo '.repeat(80) }
    ];
    const oversized = buildAllPointsGoogleMapsBlocks(hugePair);
    assert.equal(oversized.hasOversizedUrl, true);
    assert.equal(oversized.blocks[0].exceedsMaxLength, true);

    console.log('test-google-maps-export: ok');
};

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
