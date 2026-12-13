import React, { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import Button from '../ui/Button';
import { useModalAccessibility } from '../../hooks/useModalAccessibility';

const AddStopModal = ({ isOpen, isSubmitting = false, onAddStop, onClose }) => {
    const [address, setAddress] = useState('');
    const [observation, setObservation] = useState('');
    const [trackingCode, setTrackingCode] = useState('');
    const [errorMsg, setErrorMsg] = useState('');
    const modalRef = useRef(null);

    useEffect(() => {
        if (!isOpen) {
            setAddress('');
            setObservation('');
            setTrackingCode('');
            setErrorMsg('');
        }
    }, [isOpen]);

    useModalAccessibility(Boolean(isOpen), onClose, modalRef);

    if (!isOpen) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        const trimmed = address.trim();
        if (trimmed.length < 4) {
            setErrorMsg('Digite um endereço ou CEP válido.');
            return;
        }
        setErrorMsg('');
        const ok = await onAddStop?.({
            address: trimmed,
            observation: observation.trim(),
            trackingCode: trackingCode.trim()
        });
        if (ok === false) {
            setErrorMsg('Não foi possível localizar esse endereço. Inclua cidade ou CEP.');
        }
    };

    return (
        <div
            className="sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Adicionar parada avulsa"
            onClick={(e) => {
                if (e.target === e.currentTarget && !isSubmitting) onClose();
            }}
        >
            <div className="sheet-modal" ref={modalRef} tabIndex={-1}>
                <div className="sheet-handle" aria-hidden="true" />
                <div className="sheet-modal-head">
                    <h3 className="sheet-modal-title">Adicionar parada</h3>
                    <button
                        type="button"
                        className="sheet-close-btn"
                        onClick={onClose}
                        disabled={isSubmitting}
                        aria-label="Fechar"
                    >
                        <X size={16} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="panel-stack">
                    <label className="field-group">
                        <span className="field-label">Endereço ou CEP *</span>
                        <input
                            type="text"
                            className="field-control"
                            value={address}
                            onChange={(e) => setAddress(e.target.value)}
                            placeholder="Ex.: Rua Augusta, 1500, São Paulo"
                            disabled={isSubmitting}
                            maxLength={240}
                        />
                    </label>

                    <div className="field-grid-2">
                        <label className="field-group">
                            <span className="field-label">Referência (opcional)</span>
                            <input
                                type="text"
                                className="field-control"
                                value={observation}
                                onChange={(e) => setObservation(e.target.value)}
                                placeholder="Ex.: Portão azul"
                                disabled={isSubmitting}
                                maxLength={120}
                            />
                        </label>
                        <label className="field-group">
                            <span className="field-label">Código (opcional)</span>
                            <input
                                type="text"
                                className="field-control"
                                value={trackingCode}
                                onChange={(e) => setTrackingCode(e.target.value)}
                                placeholder="Ex.: BR12345"
                                disabled={isSubmitting}
                                maxLength={60}
                            />
                        </label>
                    </div>

                    {errorMsg && (
                        <p className="clean-muted" style={{ color: 'var(--danger-text)', fontWeight: 700 }}>
                            {errorMsg}
                        </p>
                    )}

                    <div className="field-grid-2">
                        <Button type="button" variant="outline" size="sm" fullWidth onClick={onClose} disabled={isSubmitting}>
                            Cancelar
                        </Button>
                        <Button type="submit" variant="primary" size="sm" fullWidth disabled={isSubmitting}>
                            <Plus size={14} /> {isSubmitting ? 'Buscando...' : 'Adicionar na rota'}
                        </Button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default AddStopModal;
