import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, SkipForward, X } from 'lucide-react';
import Button from '../ui/Button';
import { FAILURE_REASONS } from '../../utils/navigation';
import { useModalAccessibility } from '../../hooks/useModalAccessibility';

const FailureReasonModal = ({ target, onConfirm, onPostpone, onCancel }) => {
    const [customReason, setCustomReason] = useState('');
    const modalRef = useRef(null);

    useEffect(() => {
        setCustomReason('');
    }, [target]);

    useModalAccessibility(Boolean(target), onCancel, modalRef);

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
            <div className="sheet-modal" ref={modalRef} tabIndex={-1}>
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

                {onPostpone && (
                    <Button type="button" variant="outline" size="sm" fullWidth onClick={onPostpone}>
                        <SkipForward size={14} /> Tentar novamente depois (pular por agora)
                    </Button>
                )}

                <div className="reason-chip-grid">
                    {FAILURE_REASONS.map((reason) => (
                        <button
                            key={reason}
                            type="button"
                            className="reason-chip"
                            onClick={() => handleQuickPick(reason)}
                        >
                            <span>{reason}</span>
                            <ChevronRight size={15} className="reason-chip-arrow" aria-hidden="true" />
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
