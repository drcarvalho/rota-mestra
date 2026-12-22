// ÚNICO lugar para ajustar planos/preço. Sem VITE_PAYMENT_CHECKOUT_URL o CTA
// é demonstração rotulada — nunca fingir cobrança.
export const CHECKOUT_URL = import.meta.env.VITE_PAYMENT_CHECKOUT_URL || '';
export const PLANS = [
    {
        key: 'free',
        name: 'Free',
        priceLabel: 'Grátis',
        tagline: 'Para começar hoje',
        features: ['Importar planilha (Shopee, Mercado Livre, CSV/Excel)', 'Otimizar a rota no mapa', 'Modo motorista com Maps/Waze', 'Histórico salvo neste aparelho']
    },
    {
        key: 'pro',
        name: 'Pro',
        // Sugestão editável — NÃO é preço definitivo publicado.
        priceLabel: 'Em breve',
        priceHint: 'Faixa sugerida (editável em src/config/plans.js): R$ 19–29/mês',
        tagline: 'Para quem entrega todo dia',
        features: ['Tudo do Free', 'Rotas maiores e reotimização por GPS sem limites do Free*', 'Pins compartilhados da equipe', 'Compartilhar rota por link', 'Suporte prioritário']
    }
];
