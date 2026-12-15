import React, { useMemo, useState } from 'react';
import { Zap } from 'lucide-react';
import Button from '../ui/Button';
import Modal from '../ui/Modal';
import { parsePastedAddressLines } from '../../utils/navigation';

const PasteAddressesForm = ({ onApplyAddresses, onClose }) => {
    const [rawText, setRawText] = useState('');
    const parsedItems = useMemo(() => parsePastedAddressLines(rawText), [rawText]);

    const handleSubmit = (e) => {
        e.preventDefault();
        if (parsedItems.length === 0) return;
        onApplyAddresses?.(parsedItems);
    };

    return (
        <>
            <p className="sheet-modal-subtitle">
                Cole 1 endereço por linha (WhatsApp, notas ou planilha).
                {parsedItems.length > 0 && (
                    <strong className="tabular-nums"> · {parsedItems.length} detectado(s)</strong>
                )}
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
        </>
    );
};

const PasteAddressesModal = ({ isOpen, onApplyAddresses, onClose }) => {
    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Colar endereços"
            ariaLabel="Colar lista de endereços"
            size="lg"
        >
            {isOpen && (
                <PasteAddressesForm
                    onApplyAddresses={onApplyAddresses}
                    onClose={onClose}
                />
            )}
        </Modal>
    );
};

export default PasteAddressesModal;
