const assert = require('node:assert/strict');

const run = async () => {
    const { normalizeAddressKey, cleanOptimizationItems } = await import('./src/utils/routeCleanup.js');

    assert.equal(normalizeAddressKey('Rua São José, 100 - Bauru'), 'ruasaojose100bauru');

    const baseStart = { id: '0', address: 'Origem, Bauru', coords: { lat: -22.315, lon: -49.060 } };
    const p1 = { id: '1', address: 'Rua A, 10', coords: { lat: -22.316, lon: -49.061 } };
    const p1Dup = { id: '2', address: 'Rua A, 10', coords: { lat: -22.316, lon: -49.061 } };
    const p2 = { id: '3', address: 'Rua B, 20', coords: { lat: -22.318, lon: -49.063 } };
    const p3 = { id: '4', address: 'Rua C, 30', coords: { lat: -22.320, lon: -49.065 } };
    const outlier = { id: '5', address: 'Ponto Distante', coords: { lat: -23.550, lon: -46.633 } };

    const result = cleanOptimizationItems([baseStart, p1, p1Dup, p2, p3, outlier]);
    assert.equal(result.removedDuplicates, 1);
    assert.equal(result.removedOutliers, 1);
    assert.equal(result.items.length, 4);
    assert.equal(result.items[0].id, '0');

    const smallWithOutlier = cleanOptimizationItems([baseStart, p1, p2, outlier]);
    assert.equal(smallWithOutlier.removedOutliers, 1);
    assert.equal(smallWithOutlier.items.length, 3);

    console.log('test-route-cleanup: OK');
};

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
