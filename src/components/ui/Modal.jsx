import React, { useRef } from 'react';
import { X } from 'lucide-react';
import { useModalAccessibility } from '../../hooks/useModalAccessibility';

const Modal = ({
    isOpen,
    onClose,
    title,
    countLabel = null,
    ariaLabel,
    size = 'md',
    closeDisabled = false,
    children
}) => {
    const modalRef = useRef(null);
    useModalAccessibility(Boolean(isOpen), onClose, modalRef, closeDisabled);

    if (!isOpen) return null;

    return (
        <div
            className="sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel || (typeof title === 'string' ? title : 'Janela')}
            onClick={(e) => {
                if (e.target === e.currentTarget && !closeDisabled) onClose?.();
            }}
        >
            <div
                className={['sheet-modal', size === 'lg' ? 'sheet-modal-lg' : ''].filter(Boolean).join(' ')}
                ref={modalRef}
                tabIndex={-1}
            >
                <div className="sheet-handle" aria-hidden="true" />
                <div className="sheet-modal-head">
                    <h3 className="sheet-modal-title">
                        <span>{title}</span>
                        {countLabel ? <span className="sheet-count tabular-nums">{countLabel}</span> : null}
                    </h3>
                    <button
                        type="button"
                        className="sheet-close-btn"
                        onClick={onClose}
                        disabled={closeDisabled}
                        aria-label="Fechar esta janela"
                    >
                        <X size={16} />
                    </button>
                </div>
                {children}
            </div>
        </div>
    );
};

export default Modal;
