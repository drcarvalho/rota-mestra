import React, { useRef } from 'react';
import { X } from 'lucide-react';
import Button from '../ui/Button';
import { useModalAccessibility } from '../../hooks/useModalAccessibility';

const ConfirmDialog = ({
    isOpen,
    title,
    message,
    confirmLabel = 'Confirmar',
    cancelLabel = 'Cancelar',
    confirmVariant = 'danger',
    onConfirm,
    onCancel
}) => {
    const modalRef = useRef(null);
    useModalAccessibility(Boolean(isOpen), onCancel, modalRef);

    if (!isOpen) return null;

    return (
        <div
            className="sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onClick={(e) => {
                if (e.target === e.currentTarget) onCancel();
            }}
        >
            <div className="sheet-modal" ref={modalRef} tabIndex={-1}>
                <div className="sheet-handle" aria-hidden="true" />
                <div className="sheet-modal-head">
                    <h3 className="sheet-modal-title">{title}</h3>
                    <button type="button" className="sheet-close-btn" onClick={onCancel} aria-label="Fechar">
                        <X size={16} />
                    </button>
                </div>
                {message && <p className="sheet-modal-subtitle">{message}</p>}
                <div className="field-grid-2">
                    <Button type="button" variant="outline" size="sm" fullWidth onClick={onCancel}>
                        {cancelLabel}
                    </Button>
                    <Button type="button" variant={confirmVariant} size="sm" fullWidth onClick={onConfirm}>
                        {confirmLabel}
                    </Button>
                </div>
            </div>
        </div>
    );
};

export default ConfirmDialog;
