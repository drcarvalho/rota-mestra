import React from 'react';
import Button from '../ui/Button';
import Modal from '../ui/Modal';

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
    return (
        <Modal isOpen={isOpen} onClose={onCancel} title={title} ariaLabel={title}>
            {message && <p className="sheet-modal-subtitle">{message}</p>}
            <div className="field-grid-2">
                <Button type="button" variant="outline" size="sm" fullWidth onClick={onCancel}>
                    {cancelLabel}
                </Button>
                <Button type="button" variant={confirmVariant} size="sm" fullWidth onClick={onConfirm}>
                    {confirmLabel}
                </Button>
            </div>
        </Modal>
    );
};

export default ConfirmDialog;
