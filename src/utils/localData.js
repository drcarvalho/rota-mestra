import { getIdbItem, removeIdbItem } from './idbStorage';

// LGPD: dados do usuário vivem neste aparelho (localStorage + IndexedDB).
const LOCAL_PREFIXES = ['rota_mestra_', 'rotaboa_'];
const LOCAL_EXTRA_KEYS = ['geocode_cache_v4', 'geocode_cache_v3', 'manual_pins_v1'];
const IDB_KEYS = ['rota_mestra_v4_elite', 'rota_mestra_v4_history'];

const isOwnKey = (key) =>
    LOCAL_EXTRA_KEYS.includes(key) || LOCAL_PREFIXES.some((prefix) => key.startsWith(prefix));

export const exportLocalData = async () => {
    const local = {};
    for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && isOwnKey(key)) local[key] = localStorage.getItem(key);
    }
    const indexedDb = {};
    for (const key of IDB_KEYS) indexedDb[key] = await getIdbItem(key);
    const payload = {
        app: 'RotaBoa',
        exportedAt: new Date().toISOString(),
        note: 'Cópia dos dados salvos neste aparelho (rotas, histórico, ajustes e pontos salvos).',
        localStorage: local,
        indexedDb
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'rotaboa-meus-dados.json';
    a.click();
    URL.revokeObjectURL(url);
};

export const eraseLocalData = async () => {
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && isOwnKey(key)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
    await Promise.all(IDB_KEYS.map((key) => removeIdbItem(key)));
};
