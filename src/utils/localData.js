import { getIdbItem, removeIdbItem } from './idbStorage.js';

// LGPD: dados do usuário vivem neste aparelho (localStorage + IndexedDB).
const LOCAL_PREFIXES = ['rota_mestra_', 'rotaboa_'];
const LOCAL_EXTRA_KEYS = ['geocode_cache_v4', 'geocode_cache_v3', 'manual_pins_v1'];
const IDB_KEYS = ['rota_mestra_v4_elite', 'rota_mestra_v4_history'];

// Trava anti-regravação: apagar e recarregar disparava o flush de pagehide
// da persistência, que gravava a rota de volta. A trava vive no
// sessionStorage (sobrevive ao reload da mesma aba e some ao fechar).
const ERASING_KEY = 'rotaboa_erasing_local_data';

export const isErasingLocalData = () => {
    try {
        return sessionStorage.getItem(ERASING_KEY) === '1';
    } catch {
        return false;
    }
};

export const clearErasingLocalDataFlag = () => {
    try {
        sessionStorage.removeItem(ERASING_KEY);
    } catch {
        // noop
    }
};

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
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const eraseLocalData = async () => {
    try {
        sessionStorage.setItem(ERASING_KEY, '1');
    } catch {
        // noop
    }
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && isOwnKey(key)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
    await Promise.all(IDB_KEYS.map((key) => removeIdbItem(key)));
};
