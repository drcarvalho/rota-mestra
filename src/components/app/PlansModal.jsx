import React from 'react';
import { Check, MessageSquareHeart } from 'lucide-react';
import Button from '../ui/Button';
import Modal from '../ui/Modal';
import ShareAppCard from './ShareAppCard';
import { CHECKOUT_URL, PLANS } from '../../config/plans';
import { FEEDBACK_URL, FREE_BETA } from '../../utils/growth';

const BETA_FEATURES = [
    'Importar planilha Shopee, Mercado Livre, CSV ou Excel',
    'Montar a rota na melhor ordem, sem limite de paradas do beta',
    'Modo motorista com Google Maps ou Waze, parada por parada',
    'Reordenar a partir do seu GPS quando o dia muda',
    'Pinos compartilhados com a sua equipe',
    'Enviar a rota por link para outro celular',
    'Histórico e favoritos salvos neste aparelho'
];

// No beta gratuito esta tela é de benefícios, não de venda: sem paywall,
// sem cartão, sem preço como cobrança. Fora do beta, volta a mostrar os
// planos de src/config/plans.js como antes.
const PlansModal = ({ isOpen, onClose, teamCode = '', onFeedback }) => {
    if (FREE_BETA) {
        return (
            <Modal isOpen={isOpen} onClose={onClose} title="Beta gratuito" ariaLabel="Beta gratuito do RotaBoa">
                <p className="sheet-modal-subtitle">
                    <strong>Todos os recursos liberados, de graça, por tempo limitado.</strong>{' '}
                    Sem cartão e sem cadastro para usar. A ideia é simples: muita gente
                    usando, a gente melhorando com o retorno de quem entrega.
                </p>
                <ul className="plan-features beta-features">
                    {BETA_FEATURES.map((feature) => (
                        <li key={feature}><Check size={14} aria-hidden="true" /> {feature}</li>
                    ))}
                </ul>
                <p className="field-hint">
                    Mais para frente deve existir um plano pago para quem roda todo dia.
                    O preço ainda não está fechado — e nada muda sem aviso aqui no app.
                </p>
                <Button variant="primary" fullWidth onClick={onClose}>
                    Usar grátis agora
                </Button>
                <ShareAppCard teamCode={teamCode} onFeedback={onFeedback} />
                {FEEDBACK_URL && (
                    <a
                        className="btn btn-outline btn-sm btn-full"
                        href={FEEDBACK_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        <MessageSquareHeart size={14} aria-hidden="true" /> Contar o que achou
                    </a>
                )}
            </Modal>
        );
    }

    return (
        <Modal isOpen={isOpen} onClose={onClose} title="Planos" ariaLabel="Planos Free e Pro">
            <p className="sheet-modal-subtitle">
                Comece grátis. O Pro é para quem roda todo dia e quer menos limite e mais equipe.
            </p>
            <div className="plans-grid">
                {PLANS.map((plan) => (
                    <section key={plan.key} className={`plan-card ${plan.key === 'pro' ? 'plan-card-pro' : ''}`}>
                        <h4 className="plan-name">{plan.name}</h4>
                        <p className="plan-price">{plan.priceLabel}</p>
                        <p className="field-hint">{plan.tagline}</p>
                        <ul className="plan-features">
                            {plan.features.map((feature) => (
                                <li key={feature}><Check size={14} aria-hidden="true" /> {feature}</li>
                            ))}
                        </ul>
                        {plan.priceHint && <p className="field-hint">{plan.priceHint}</p>}
                        {plan.key === 'pro' && (
                            CHECKOUT_URL ? (
                                <Button
                                    variant="primary"
                                    fullWidth
                                    onClick={() => window.open(CHECKOUT_URL, '_blank', 'noopener,noreferrer')}
                                >
                                    Assinar o Pro
                                </Button>
                            ) : (
                                <>
                                    <Button variant="primary" fullWidth disabled>
                                        Pro em breve
                                    </Button>
                                    <p className="field-hint">
                                        Pagamento ainda não configurado. Nenhuma cobrança é feita aqui.
                                    </p>
                                </>
                            )
                        )}
                    </section>
                ))}
            </div>
            <p className="field-hint">* Limites finais do Free/Pro serão definidos no lançamento do Pro.</p>
        </Modal>
    );
};

export default PlansModal;
