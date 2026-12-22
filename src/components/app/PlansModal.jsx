import React from 'react';
import { Check, MessageSquareHeart } from 'lucide-react';
import Button from '../ui/Button';
import Modal from '../ui/Modal';
import ShareAppCard from './ShareAppCard';
import { CHECKOUT_URL, PLANS } from '../../config/plans';
import { FEEDBACK_URL, FREE_BETA } from '../../utils/growth';

const BETA_FEATURES = [
    'Enviar planilha: Shopee, Mercado Livre, CSV, Excel',
    'Rota na melhor ordem, sem limite de paradas',
    'Entregar com Google Maps ou Waze',
    'Reordenar o que falta pelo GPS',
    'Pontos conferidos da equipe',
    'Rota por link em outro celular',
    'Histórico e favoritos neste aparelho'
];

// No beta gratuito esta tela é de benefícios, não de venda: sem paywall,
// sem cartão, sem preço como cobrança. Fora do beta, volta a mostrar os
// planos de src/config/plans.js como antes.
const PlansModal = ({ isOpen, onClose, teamCode = '', onFeedback }) => {
    if (FREE_BETA) {
        return (
            <Modal isOpen={isOpen} onClose={onClose} title="Beta gratuito" ariaLabel="Beta gratuito do RotaBoa">
                <p className="sheet-modal-subtitle">
                    <strong>Tudo liberado, de graça, por tempo limitado.</strong>{' '}
                    Sem cartão, sem cadastro.
                </p>
                <ul className="plan-features beta-features">
                    {BETA_FEATURES.map((feature) => (
                        <li key={feature}><Check size={14} aria-hidden="true" /> {feature}</li>
                    ))}
                </ul>
                <p className="field-hint">
                    Um dia pode haver plano pago. Nada muda sem aviso aqui.
                </p>
                <Button variant="primary" fullWidth onClick={onClose}>
                    Começar grátis
                </Button>
                <ShareAppCard teamCode={teamCode} onFeedback={onFeedback} />
                {FEEDBACK_URL && (
                    <a
                        className="btn btn-outline btn-sm btn-full"
                        href={FEEDBACK_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        <MessageSquareHeart size={14} aria-hidden="true" /> Dar minha opinião
                    </a>
                )}
            </Modal>
        );
    }

    return (
        <Modal isOpen={isOpen} onClose={onClose} title="Planos" ariaLabel="Planos Free e Pro">
            <p className="sheet-modal-subtitle">
                Comece grátis. Pro para quem entrega todo dia.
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
                                        Assinatura em breve
                                    </Button>
                                    <p className="field-hint">Nada é cobrado aqui.</p>
                                </>
                            )
                        )}
                    </section>
                ))}
            </div>
            <p className="field-hint">* Limites finais definidos no lançamento do Pro.</p>
        </Modal>
    );
};

export default PlansModal;
