import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import Button from '../ui/Button';
import Modal from '../ui/Modal';

const AddStopForm = ({ isSubmitting, onAddStop, onClose }) => {
    const [address, setAddress] = useState('');
    const [observation, setObservation] = useState('');
    const [trackingCode, setTrackingCode] = useState('');
    const [errorMsg, setErrorMsg] = useState('');

    const handleSubmit = async (e) => {
        e.preventDefault();
        const trimmed = address.trim();
        if (trimmed.length < 4) {
            setErrorMsg('Escreva o endereço com rua e número, ou o CEP.');
            return;
        }
        setErrorMsg('');
        const ok = await onAddStop?.({
            address: trimmed,
            observation: observation.trim(),
            trackingCode: trackingCode.trim()
        });
        if (ok === false) {
            setErrorMsg('Não achei esse endereço. Confira o número e acrescente bairro, cidade ou CEP.');
        }
    };

    return (
        <form onSubmit={handleSubmit} className="panel-stack">
            <label className="field-group">
                <span className="field-label">Endereço ou CEP (obrigatório)</span>
                <input
                    type="text"
                    className={`field-control ${errorMsg ? 'field-control-has-error' : ''}`}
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
                    <span className="field-label">Código de rastreio (opcional)</span>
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

            {errorMsg && <p className="field-error" role="alert">{errorMsg}</p>}

            <div className="field-grid-2">
                <Button type="button" variant="outline" size="sm" fullWidth onClick={onClose} disabled={isSubmitting}>
                    Cancelar
                </Button>
                <Button type="submit" variant="primary" size="sm" fullWidth disabled={isSubmitting}>
                    <Plus size={14} /> {isSubmitting ? 'Buscando endereço...' : 'Adicionar parada'}
                </Button>
            </div>
        </form>
    );
};

const AddStopModal = ({ isOpen, isSubmitting = false, onAddStop, onClose }) => {
    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Adicionar parada"
            ariaLabel="Adicionar parada"
            closeDisabled={isSubmitting}
        >
            {isOpen && (
                <AddStopForm
                    isSubmitting={isSubmitting}
                    onAddStop={onAddStop}
                    onClose={onClose}
                />
            )}
        </Modal>
    );
};

export default AddStopModal;
