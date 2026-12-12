const assert = require('node:assert/strict');

const run = async () => {
    const { processData } = await import('./src/utils/fileParser.js');
    const { cleanOptimizationItems } = await import('./src/utils/routeCleanup.js');

    const spxRows = [
        {
            'AT ID': 'AT20260811BAURU002',
            Sequence: 2,
            Stop: 2,
            'SPX TN': 'BR26BAURU100000000001',
            'Destination Address': 'Praça Dom Pedro II',
            Bairro: 'Centro',
            City: 'Bauru',
            'Zipcode/Postal code': '17015-904',
            Latitude: '',
            Longitude: '',
            'Valkey Cache Status': 'NOT_FOUND'
        },
        {
            'AT ID': 'AT20260811BAURU001',
            Sequence: 1,
            Stop: 1,
            'SPX TN': 'BR26BAURU100000000000',
            'Destination Address': 'Avenida Industrial',
            Bairro: 'Cidade Industrial III',
            City: 'Bauru',
            'Zipcode/Postal code': '17066-770',
            Latitude: '',
            Longitude: '',
            'Valkey Cache Status': 'NOT_FOUND'
        },
        {
            'AT ID': 'AT20260811BAURU003',
            Sequence: 3,
            Stop: 3,
            'SPX TN': 'BR26BAURU100000000002',
            'Destination Address': 'Rua Professor Ayrton Busch, 14-12',
            Bairro: 'Parque Jaraguá',
            City: 'Bauru',
            'Zipcode/Postal code': '17066-590',
            Latitude: '',
            Longitude: '',
            'Valkey Cache Status': 'NOT_FOUND'
        }
    ];

    const parsed = processData(spxRows);
    assert.equal(parsed.length, 3);
    assert.equal(parsed[0].originalSequence, 1, 'deve respeitar ordenação por Sequence');
    assert.equal(parsed[0].neighborhood, 'Cidade Industrial III', 'deve extrair bairro preservando numeral romano');
    assert.equal(parsed[0].state, 'SP', 'deve inferir UF a partir do CEP');
    assert.equal(parsed[0].platform, 'shopee', 'deve detectar plataforma shopee via SPX TN');
    assert.equal(parsed[0].hasStreetNumber, false);
    assert.equal(parsed[1].streetAddress, 'Praça Dom Pedro II');
    assert.equal(parsed[1].isSpecialZip, true, 'deve sinalizar CEP de grande usuário (-9xx)');
    assert.equal(parsed[2].hasStreetNumber, true);

    const sameSpotDifferentTn = [
        { id: '0', trackingCode: 'BR0', address: 'Base', coords: { lat: -22.315, lon: -49.060 } },
        { id: '1', trackingCode: 'BR1', address: 'Av. Nações Unidas', coords: { lat: -22.320, lon: -49.065 } },
        { id: '2', trackingCode: 'BR2', address: 'Av. Nações Unidas', coords: { lat: -22.320, lon: -49.065 } },
        { id: '3', trackingCode: 'BR2', address: 'Av. Nações Unidas', coords: { lat: -22.320, lon: -49.065 } }
    ];
    const cleaned = cleanOptimizationItems(sameSpotDifferentTn);
    assert.equal(cleaned.items.length, 3, 'deve manter SPX TNs distintos no mesmo ponto e remover apenas TN repetido');
    assert.equal(cleaned.removedDuplicates, 1);

    console.log('ok - spx parser and cleanup');
};

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
