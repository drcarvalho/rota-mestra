import React, { useState } from 'react';
import { ChevronRight, SkipForward } from 'lucide-react';
import Button from '../ui/Button';
import Modal from '../ui/Modal';
import { FAILURE_REASONS } from '../../utils/navigation';

const FailureReasonBody = ({ target, onConfirm, onPostpone }) => {
    const [customReason, setCustomReason] = useState('');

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
        <>
            {target?.address && (
                <p className="sheet-modal-subtitle">{target.address}</p>
            )}
            <p className="field-hint">Toque em um motivo para marcar como não entregue.</p>

            {onPostpone && (
                <Button type="button" variant="outline" size="sm" fullWidth onClick={onPostpone}>
                    <SkipForward size={14} /> Pular e tentar mais tarde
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
                    aria-label="Outro motivo"
                    maxLength={120}
                />
                <div className="field-grid-2">
                    <Button type="button" variant="outline" size="sm" fullWidth onClick={() => handleQuickPick('')}>
                        Marcar sem motivo
                    </Button>
                    <Button type="submit" variant="danger" size="sm" fullWidth>
                        Marcar não entregue
                    </Button>
                </div>
            </form>
        </>
    );
};

const FailureReasonModal = ({ target, onConfirm, onPostpone, onCancel }) => {
    return (
        <Modal
            isOpen={Boolean(target)}
            onClose={onCancel}
            title="Não consegui entregar porque..."
            ariaLabel="Não consegui entregar porque"
        >
            {target && (
                <FailureReasonBody
                    key={target.key || target.address}
                    target={target}
                    onConfirm={onConfirm}
                    onPostpone={onPostpone}
                />
            )}
        </Modal>
    );
};

export default FailureReasonModal;
