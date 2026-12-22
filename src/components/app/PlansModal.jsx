import React from 'react';
import { Check } from 'lucide-react';
import Button from '../ui/Button';
import Modal from '../ui/Modal';
import { CHECKOUT_URL, PLANS } from '../../config/plans';

const PlansModal = ({ isOpen, onClose }) => (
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
                                    Demonstração: pagamento ainda não configurado
                                    (VITE_PAYMENT_CHECKOUT_URL). Nenhuma cobrança é feita aqui.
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

export default PlansModal;
