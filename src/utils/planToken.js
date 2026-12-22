// Token do plano Pro emitido pelo operador (ver PLAN_PRO_TOKENS no servidor).
// Fica só neste aparelho e é enviado como X-Plan-Token para a API aplicar
// os limites Pro. Sem token, a API aplica os limites Free (ou nenhum, se o
// operador não configurou tokens). Durante o beta gratuito (FREE_BETA em
// src/config/plans.js) o token é desnecessário — a API libera os limites
// para todos — mas enviar um token salvo continua inofensivo.
const PLAN_TOKEN_KEY = 'rota_mestra_plan_token_v1';

export const getPlanToken = () => {
    try {
        return String(localStorage.getItem(PLAN_TOKEN_KEY) || '').trim();
    } catch {
        return '';
    }
};

export const setPlanToken = (token) => {
    try {
        const clean = String(token || '').trim();
        if (clean) localStorage.setItem(PLAN_TOKEN_KEY, clean);
        else localStorage.removeItem(PLAN_TOKEN_KEY);
    } catch {
        // armazenamento indisponível: token vale só para esta sessão via memória do chamador
    }
};

export const planTokenHeaders = () => {
    const token = getPlanToken();
    return token ? { 'X-Plan-Token': token } : {};
};
