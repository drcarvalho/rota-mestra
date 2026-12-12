import React, { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import Button from '../ui/Button';
import { FAILURE_REASONS } from '../../utils/navigation';

const FailureReasonModal = ({ target, onConfirm, onCancel }) => {
    const [customReason, setCustomReason] = useState('');

    if (!target) return null;

    const handleCustomSubmit = (e) => {
        e.preventDefault();
        onConfirm(customReason.trim() || 'Outro motivo');
        setCustomReason('');
    };

    const handleQuickPick = (reason) => {
        setCustomReason('');
        onConfirm(reason);
    };

    return (
        <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="Motivo da não entrega">
            <div className="sheet-modal">
                <div className="sheet-modal-head">
                    <span className="sheet-modal-title">
                        <AlertTriangle size={17} /> Motivo da não entrega
                    </span>
                    <button type="button" className="sheet-close-btn" onClick={onCancel} aria-label="Cancelar">
                        <X size={18} />
                    </button>
                </div>
                {target.address && (
                    <p className="clean-muted sheet-modal-subtitle">{target.address}</p>
                )}

                <div className="reason-chip-grid">
                    {FAILURE_REASONS.map((reason) => (
                        <button
                            key={reason}
                            type="button"
                            className="reason-chip"
                            onClick={() => handleQuickPick(reason)}
                        >
                            {reason}
                        </button>
                    ))}
                </div>

                <form onSubmit={handleCustomSubmit} className="reason-custom-form">
                    <input
                        type="text"
                        value={customReason}
                        onChange={(e) => setCustomReason(e.target.value)}
                        placeholder="Outro motivo (opcional)..."
                        maxLength={120}
                    />
                    <div className="secondary-actions-row">
                        <Button type="button" variant="outline" size="sm" fullWidth onClick={() => handleQuickPick('')}>
                            Sem motivo
                        </Button>
                        <Button type="submit" variant="danger" size="sm" fullWidth>
                            Confirmar falha
                        </Button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default FailureReasonModal;
