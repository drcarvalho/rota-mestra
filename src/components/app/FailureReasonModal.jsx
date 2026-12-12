import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import Button from '../ui/Button';
import { FAILURE_REASONS } from '../../utils/navigation';

const FailureReasonModal = ({ target, onConfirm, onCancel }) => {
    const [customReason, setCustomReason] = useState('');

    useEffect(() => {
        setCustomReason('');
    }, [target]);

    useEffect(() => {
        if (!target) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') onCancel();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [target, onCancel]);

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
        <div
            className="sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Motivo da não entrega"
            onClick={(e) => {
                if (e.target === e.currentTarget) onCancel();
            }}
        >
            <div className="sheet-modal">
                <div className="sheet-handle" aria-hidden="true" />
                <div className="sheet-modal-head">
                    <h3 className="sheet-modal-title">Motivo da não entrega</h3>
                    <button type="button" className="sheet-close-btn" onClick={onCancel} aria-label="Cancelar">
                        <X size={16} />
                    </button>
                </div>
                {target.address && (
                    <p className="sheet-modal-subtitle">{target.address}</p>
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
                        className="field-control"
                        value={customReason}
                        onChange={(e) => setCustomReason(e.target.value)}
                        placeholder="Outro motivo (opcional)"
                        maxLength={120}
                    />
                    <div className="field-grid-2">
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
