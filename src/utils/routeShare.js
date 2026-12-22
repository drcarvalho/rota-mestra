import { planTokenHeaders } from './planToken.js';

const SHARE_ENDPOINT = (import.meta?.env?.VITE_SHARE_API_URL || '/api/share').trim();

export const shareRouteSnapshot = async (routePayload) => {
    const res = await fetch(SHARE_ENDPOINT, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...planTokenHeaders()
        },
        body: JSON.stringify({ route: routePayload }),
        signal: AbortSignal.timeout(8000)
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok || !payload?.ok || !payload.code) {
        const reason = payload?.error === 'share_storage_unconfigured'
            ? 'Compartilhamento na nuvem requer Redis/Upstash configurado.'
            : 'Não foi possível gerar o código da rota.';
        throw new Error(reason);
    }
    return payload;
};

export const fetchSharedRouteSnapshot = async (code) => {
    const clean = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!clean) throw new Error('Código de rota inválido.');
    const res = await fetch(`${SHARE_ENDPOINT}?code=${encodeURIComponent(clean)}`, {
        headers: { Accept: 'application/json', ...planTokenHeaders() },
        signal: AbortSignal.timeout(8000)
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok || !payload?.ok || !payload.route) {
        throw new Error('Rota compartilhada não encontrada ou expirada.');
    }
    return payload.route;
};
