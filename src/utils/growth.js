// Crescimento honesto do beta gratuito: compartilhamento acionado pelo
// usuário, rota de exemplo local, modelo de planilha, favoritos/partida
// salva e resumo só com dados reais do histórico deste aparelho.
// Nada aqui envia dado pessoal: métricas/feedback só existem se o operador
// configurar VITE_ANALYTICS_URL / VITE_FEEDBACK_URL (ver trackEvent).
import * as plansConfig from '../config/plans.js';

// Contrato com a frente de planos: FREE_BETA (boolean) ligado por padrão,
// desligado só com VITE_FREE_BETA=false. Import por namespace para o build
// não quebrar se a exportação ainda não tiver pousado: ausência = ligado,
// que é o padrão do contrato.
export const FREE_BETA = plansConfig.FREE_BETA !== false;

export const FEEDBACK_URL = String(plansConfig.FEEDBACK_URL || import.meta.env.VITE_FEEDBACK_URL || '').trim();
export const ANALYTICS_URL = String(import.meta.env.VITE_ANALYTICS_URL || '').trim();

// Métricas mínimas e anônimas, opt-in do operador: sem endpoint configurado,
// nada sai do aparelho. O payload é só o nome do evento e o instante —
// sem identificador de usuário/aparelho, sem endereço, sem rota.
export const trackEvent = (name) => {
    if (!ANALYTICS_URL || typeof window === 'undefined') return;
    try {
        const body = JSON.stringify({ event: String(name), at: new Date().toISOString() });
        if (navigator.sendBeacon) {
            navigator.sendBeacon(ANALYTICS_URL, new Blob([body], { type: 'application/json' }));
        } else {
            void fetch(ANALYTICS_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body,
                keepalive: true
            }).catch(() => {});
        }
    } catch {
        // Métrica nunca pode atrapalhar a entrega.
    }
};

export const appUrl = () => (typeof window !== 'undefined' ? `${window.location.origin}/` : '');

export const buildInviteText = (url = appUrl()) => (
    `Uso o RotaBoa para montar minhas rotas de entrega: envio a planilha, ele monta a rota na melhor ordem e eu navego pelo Google Maps ou Waze. Está no beta gratuito, sem cartão: ${url}`
);

export const buildTeamInviteText = (teamCode, url = appUrl()) => (
    `Entra na minha equipe no RotaBoa para a gente compartilhar os pontos já conferidos no mapa. Código da equipe: ${teamCode}. Está no beta gratuito: ${url}`
);

export const whatsAppShareUrl = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;
export const telegramShareUrl = (url, text) => (
    `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`
);

// Web Share API com fallback para copiar o link. Retorna
// 'shared' | 'copied' | 'cancelled' | 'failed' para a UI avisar certo.
export const shareText = async ({ title = 'RotaBoa', text, url = appUrl() }) => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
            await navigator.share({ title, text, url });
            return 'shared';
        } catch (err) {
            if (err?.name === 'AbortError') return 'cancelled';
            // Sem suporte real (ex.: desktop): cai para copiar.
        }
    }
    try {
        await navigator.clipboard.writeText(url ? `${text}` : text);
        return 'copied';
    } catch {
        return 'failed';
    }
};

// Modelo de planilha para quem ainda não tem uma: colunas que o importador
// reconhece, com 2 linhas de exemplo claramente fictícias para apagar.
export const CSV_TEMPLATE = [
    'endereco,numero,bairro,cidade,uf,cep,nome,observacao,codigo',
    '"Rua das Flores",120,Centro,"São Paulo",SP,01001-000,"Cliente exemplo 1 (apague)","Portão azul",EXEMPLO1',
    '"Av. Paulista",1000,"Bela Vista","São Paulo",SP,01310-100,"Cliente exemplo 2 (apague)",,EXEMPLO2'
].join('\n');

export const downloadCsvTemplate = () => {
    const blob = new Blob([`\uFEFF${CSV_TEMPLATE}\n`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'rotaboa-modelo-planilha.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// --- Rota de exemplo -------------------------------------------------------
// Dados 100% fictícios, coordenadas embutidas e ordem já montada: não chama
// geocoding nem roteamento externos, funciona offline e em 1 toque. Os
// endereços dizem "(exemplo)" para ninguém sair entregando neles.
const DEMO_STOPS = [
    { label: 'Base (exemplo)', street: 'Rua da Base, 10 (exemplo)', neighborhood: 'Centro', lat: -23.5505, lon: -46.6333 },
    { label: 'Cliente exemplo 1', street: 'Rua das Flores, 120 (exemplo)', neighborhood: 'Centro', lat: -23.5489, lon: -46.6388, observation: 'Portão azul (exemplo)' },
    { label: 'Cliente exemplo 2', street: 'Av. Central, 450 (exemplo)', neighborhood: 'Centro', lat: -23.5452, lon: -46.6401 },
    { label: 'Cliente exemplo 3', street: 'Rua do Comércio, 88 (exemplo)', neighborhood: 'Jardim Exemplo', lat: -23.5421, lon: -46.6352 },
    { label: 'Cliente exemplo 4', street: 'Rua das Palmeiras, 300 (exemplo)', neighborhood: 'Jardim Exemplo', lat: -23.5438, lon: -46.6289, observation: 'Entregar na portaria (exemplo)' },
    { label: 'Cliente exemplo 5', street: 'Av. do Rio, 1500 (exemplo)', neighborhood: 'Vila Exemplo', lat: -23.5519, lon: -46.6245 },
    { label: 'Cliente exemplo 6', street: 'Rua Sete, 45 (exemplo)', neighborhood: 'Vila Exemplo', lat: -23.5562, lon: -46.6298 }
];

const haversineMeters = (a, b) => {
    const rad = (deg) => (deg * Math.PI) / 180;
    const dLat = rad(b.lat - a.lat);
    const dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2
        + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

const pathMeters = (points) => points.reduce(
    (sum, point, idx) => (idx === 0 ? sum : sum + haversineMeters(points[idx - 1], point)),
    0
);

// Ordem "como veio na planilha" (embaralhada) só para mostrar, com números
// da própria demo, quanto a ordem montada encurta o caminho em linha reta.
const DEMO_RAW_ORDER = [0, 5, 2, 6, 3, 1, 4];

export const buildDemoRoute = () => {
    const items = DEMO_STOPS.map((stop, idx) => ({
        id: `demo-${idx}`,
        label: stop.label,
        address: `${stop.street}, ${stop.neighborhood}, Cidade Exemplo`,
        displayAddress: stop.street,
        streetAddress: stop.street,
        neighborhood: stop.neighborhood,
        city: 'Cidade Exemplo',
        observation: stop.observation || '',
        trackingCode: idx === 0 ? '' : `EXEMPLO${idx}`,
        coords: { lat: stop.lat, lon: stop.lon },
        status: 'success',
        cacheStatus: 'DEMO',
        geocodeMeta: { strategy: 'demo', precision: 'demo', approximate: false },
        hasStreetNumber: true,
        priorityWeight: 1,
        isDemo: true
    }));
    const distance = Math.round(pathMeters(items.map((item) => item.coords)) * 1.25);
    const baselineDistance = Math.round(
        pathMeters(DEMO_RAW_ORDER.map((idx) => items[idx].coords)) * 1.25
    );
    return {
        items,
        routeInfo: {
            geometry: {
                type: 'LineString',
                coordinates: items.map((item) => [item.coords.lon, item.coords.lat])
            },
            distance,
            // Estimativa da demo: ~25 km/h de média urbana.
            duration: Math.round((distance / 1000 / 25) * 3600),
            baseline: { distance: baselineDistance },
            meta: { demo: true }
        }
    };
};

export const isDemoItems = (items) => (
    Array.isArray(items) && items.length > 0 && items.every((item) => item?.isDemo)
);

// --- Favoritos e partida salva (só neste aparelho) -------------------------
const FAVORITES_KEY = 'rota_mestra_favorites_v1';
const SAVED_START_KEY = 'rota_mestra_saved_start_v1';

const readJson = (key, fallback) => {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        return fallback;
    }
};

const writeJson = (key, value) => {
    try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(value));
    } catch {
        // Aparelho sem espaço/modo privado: favorito é conveniência, não erro.
    }
};

export const normalizeAddressKey = (value) => String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const loadFavorites = () => {
    const list = readJson(FAVORITES_KEY, []);
    return Array.isArray(list) ? list.filter((fav) => fav && fav.address) : [];
};

export const toggleFavorite = (favorite) => {
    const key = normalizeAddressKey(favorite.address);
    const current = loadFavorites();
    const exists = current.some((fav) => normalizeAddressKey(fav.address) === key);
    const next = exists
        ? current.filter((fav) => normalizeAddressKey(fav.address) !== key)
        : [{ address: favorite.address, coords: favorite.coords || null }, ...current].slice(0, 12);
    writeJson(FAVORITES_KEY, next);
    return next;
};

export const loadSavedStart = () => {
    const saved = readJson(SAVED_START_KEY, null);
    return saved && saved.address ? saved : null;
};

export const saveSavedStart = (start) => {
    writeJson(SAVED_START_KEY, start ? { address: start.address, coords: start.coords || null } : null);
    return loadSavedStart();
};

// --- Resumo real do histórico ----------------------------------------------
// Só conta o que está salvo neste aparelho. Sem histórico, retorna null e a
// UI mostra estado vazio honesto — nunca número inventado.
const entryStats = (entry) => {
    const items = Array.isArray(entry?.items) ? entry.items : [];
    const statuses = entry?.stopStatuses || {};
    let done = 0;
    items.forEach((item, idx) => {
        if (idx > 0 && statuses[String(item.id)] === 'done') done += 1;
    });
    return {
        done,
        total: Math.max(0, items.length - 1),
        km: Number.isFinite(entry?.routeInfo?.distance) ? entry.routeInfo.distance / 1000 : 0,
        min: Number.isFinite(entry?.routeInfo?.duration) ? entry.routeInfo.duration / 60 : 0
    };
};

export const summarizeHistory = (routeHistory, now = new Date()) => {
    if (!Array.isArray(routeHistory) || routeHistory.length === 0) return null;
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const weekAgo = startOfToday - 6 * 24 * 60 * 60 * 1000;
    const bucket = () => ({ routes: 0, done: 0, total: 0, km: 0, min: 0 });
    const today = bucket();
    const week = bucket();
    routeHistory.forEach((entry) => {
        const when = Date.parse(entry?.createdAt || '');
        if (!Number.isFinite(when) || when < weekAgo) return;
        const stats = entryStats(entry);
        [week, ...(when >= startOfToday ? [today] : [])].forEach((target) => {
            target.routes += 1;
            target.done += stats.done;
            target.total += stats.total;
            target.km += stats.km;
            target.min += stats.min;
        });
    });
    return { today, week };
};

// Endereços que mais se repetem nas rotas salvas (mín. 2 vezes), para
// favoritar em 1 toque. Sem repetição, lista vazia.
export const frequentAddresses = (routeHistory, limit = 3) => {
    if (!Array.isArray(routeHistory)) return [];
    const counter = new Map();
    routeHistory.forEach((entry) => {
        const seenInRoute = new Set();
        (Array.isArray(entry?.items) ? entry.items : []).forEach((item, idx) => {
            if (idx === 0 || item?.isDemo) return;
            const address = String(item.streetAddress || item.displayAddress || item.address || '').trim();
            const key = normalizeAddressKey(address);
            if (!key || seenInRoute.has(key)) return;
            seenInRoute.add(key);
            const current = counter.get(key) || { address, coords: item.coords || null, count: 0 };
            current.count += 1;
            if (!current.coords && item.coords) current.coords = item.coords;
            counter.set(key, current);
        });
    });
    return [...counter.values()]
        .filter((entry) => entry.count >= 2)
        .sort((a, b) => b.count - a.count)
        .slice(0, limit);
};
