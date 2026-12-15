import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Zap } from 'lucide-react';
import Button from '../ui/Button';
import { useModalAccessibility } from '../../hooks/useModalAccessibility';
import { parsePastedAddressLines } from '../../utils/navigation';

const PasteAddressesModal = ({ isOpen, onApplyAddresses, onClose }) => {
    const [rawText, setRawText] = useState('');
    const modalRef = useRef(null);

    useEffect(() => {
        if (!isOpen) setRawText('');
    }, [isOpen]);

    useModalAccessibility(Boolean(isOpen), onClose, modalRef);

    const parsedItems = useMemo(() => parsePastedAddressLines(rawText), [rawText]);

    if (!isOpen) return null;

    const handleSubmit = (e) => {
        e.preventDefault();
        if (parsedItems.length === 0) return;
        onApplyAddresses?.(parsedItems);
    };

    return (
        <div
            className="sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Colar lista de endereços"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="sheet-modal sheet-modal-lg" ref={modalRef} tabIndex={-1}>
                <div className="sheet-handle" aria-hidden="true" />
                <div className="sheet-modal-head">
                    <h3 className="sheet-modal-title">
                        Colar endereços
                        {parsedItems.length > 0 && (
                            <span className="sheet-count tabular-nums">{parsedItems.length} detectado(s)</span>
                        )}
                    </h3>
                    <button type="button" className="sheet-close-btn" onClick={onClose} aria-label="Fechar">
                        <X size={16} />
                    </button>
                </div>

                <p className="sheet-modal-subtitle">
                    Cole 1 endereço por linha (WhatsApp ou notas). Não precisa de planilha.
                </p>

                <form onSubmit={handleSubmit} className="panel-stack">
                    <textarea
                        aria-label="Lista de endereços, um por linha"
                        className="field-control paste-textarea"
                        rows={7}
                        value={rawText}
                        onChange={(e) => setRawText(e.target.value)}
                        placeholder={'Rua das Flores, 120, Centro\nAv. Paulista, 1000, São Paulo\nRua Sete de Setembro, 45, 17010-130'}
                    />

                    <div className="field-grid-2">
                        <Button type="button" variant="outline" size="sm" fullWidth onClick={onClose}>
                            Cancelar
                        </Button>
                        <Button type="submit" variant="primary" size="sm" fullWidth disabled={parsedItems.length === 0}>
                            <Zap size={14} /> Usar {parsedItems.length || ''} endereço{parsedItems.length === 1 ? '' : 's'}
                        </Button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default PasteAddressesModal;
