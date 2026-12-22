const assert = require('node:assert/strict');

const run = async () => {
    const makeStorage = () => {
        const map = new Map();
        return {
            get length() { return map.size; },
            key: (i) => [...map.keys()][i] ?? null,
            getItem: (k) => (map.has(k) ? map.get(k) : null),
            setItem: (k, v) => map.set(k, String(v)),
            removeItem: (k) => map.delete(k)
        };
    };
    global.localStorage = makeStorage();
    global.sessionStorage = makeStorage();
    localStorage.setItem('rota_mestra_v4_elite', '{"items":[1]}');
    localStorage.setItem('rotaboa_settings', '{}');
    localStorage.setItem('outro_app', 'fica');

    const { eraseLocalData, isErasingLocalData, clearErasingLocalDataFlag } =
        await import('./src/utils/localData.js');

    assert.equal(isErasingLocalData(), false);
    await eraseLocalData();
    assert.equal(localStorage.getItem('rota_mestra_v4_elite'), null, 'workspace apagado');
    assert.equal(localStorage.getItem('rotaboa_settings'), null, 'ajustes apagados');
    assert.equal(localStorage.getItem('outro_app'), 'fica', 'dado de outro app não é tocado');
    assert.equal(isErasingLocalData(), true, 'trava ligada para o flush do reload não regravar');
    clearErasingLocalDataFlag();
    assert.equal(isErasingLocalData(), false);
    delete global.localStorage;
    delete global.sessionStorage;
    console.log('test-local-data-erase: ok');
};

run().catch((err) => { console.error(err); process.exit(1); });
