// ÚNICO lugar para ajustar planos/preço. Sem VITE_PAYMENT_CHECKOUT_URL o CTA
// é demonstração rotulada — nunca fingir cobrança.
//
// BETA GRATUITO (contrato com o backend): FREE_BETA vem LIGADO por padrão e
// só desliga com VITE_FREE_BETA=false no build do frontend. Com o beta
// ligado, tudo é grátis para todos (sem limites Free×Pro, sem token) e a UI
// não deve empurrar checkout/upgrade. Para encerrar o beta e ligar a
// cobrança depois: VITE_FREE_BETA=false aqui E FREE_BETA=false no servidor
// (ver .env.example) — os dois lados precisam concordar, senão a UI promete
// uma coisa e a API aplica outra.
export const FREE_BETA = String(import.meta.env.VITE_FREE_BETA ?? '').trim().toLowerCase() !== 'false';

export const CHECKOUT_URL = import.meta.env.VITE_PAYMENT_CHECKOUT_URL || '';

// Feedback sem backend próprio (enxuto, sem dado pessoal coletado pela API):
// aponte para um formulário externo (ex.: Google Forms/Tally) via
// VITE_FEEDBACK_URL. Vazio = sem botão de feedback na UI.
export const FEEDBACK_URL = import.meta.env.VITE_FEEDBACK_URL || '';

export const PLANS = [
    {
        key: 'free',
        name: 'Free',
        priceLabel: 'Grátis',
        tagline: 'Para começar hoje',
        features: ['Enviar planilha (Shopee, Mercado Livre, CSV/Excel)', 'Montar a rota na melhor ordem', 'Entregar parada por parada com Google Maps ou Waze', 'Histórico salvo neste aparelho']
    },
    {
        key: 'pro',
        name: 'Pro',
        // Sugestão editável — NÃO é preço definitivo publicado.
        priceLabel: 'Em breve',
        priceHint: 'Preço ainda em estudo: algo entre R$ 19 e R$ 29 por mês.',
        tagline: 'Para quem entrega todo dia',
        features: ['Tudo do Free', 'Rotas maiores e reordenar pelo GPS sem os limites do Free*', 'Pontos conferidos compartilhados com a equipe', 'Compartilhar a rota por link', 'Recursos novos em primeira mão']
    }
];
