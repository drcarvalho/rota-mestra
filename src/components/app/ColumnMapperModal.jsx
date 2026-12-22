import React, { useState } from 'react';
import Button from '../ui/Button';
import Modal from '../ui/Modal';

const MAPPER_FIELDS = [
    { key: 'address', label: 'Endereço / Logradouro *' },
    { key: 'number', label: 'Número' },
    { key: 'neighborhood', label: 'Bairro' },
    { key: 'city', label: 'Cidade' },
    { key: 'state', label: 'UF / Estado' },
    { key: 'zip', label: 'CEP' },
    { key: 'trackingCode', label: 'Código / SPX TN' },
    { key: 'name', label: 'Nome / Cliente' },
    { key: 'phone', label: 'Telefone / WhatsApp' },
    { key: 'observation', label: 'Observação / Referência' },
    { key: 'lat', label: 'Latitude' },
    { key: 'lon', label: 'Longitude' }
];

const ColumnMapperForm = ({ inspection, onApply, onCancel }) => {
    const [mapping, setMapping] = useState(() => ({ ...(inspection?.suggestedMapping || {}) }));
    const headers = inspection.headers || [];
    const sampleRow = inspection.sampleRows?.[0] || {};
    const canConfirm = Boolean(mapping.address);

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!canConfirm) return;
        onApply(mapping);
    };

    return (
        <>
            <p className="sheet-modal-subtitle">
                Não reconheci as colunas sozinho. Diga qual coluna é o endereço (só ele é obrigatório); o resto ajuda a achar cada parada.
            </p>

            <form onSubmit={handleSubmit}>
                <div className="mapper-grid">
                    {MAPPER_FIELDS.map((field) => {
                        const selected = mapping[field.key] || '';
                        const sampleVal = selected ? String(sampleRow[selected] ?? '').trim() : '';
                        return (
                            <label key={field.key} className="field-group">
                                <span className="field-label">{field.label}</span>
                                <select
                                    className="field-control"
                                    value={selected}
                                    onChange={(e) => setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))}
                                >
                                    <option value="">Não usar</option>
                                    {headers.map((header) => (
                                        <option key={header} value={header}>{header}</option>
                                    ))}
                                </select>
                                {sampleVal && (
                                    <span className="field-hint mapper-sample">Ex.: {sampleVal.slice(0, 65)}</span>
                                )}
                            </label>
                        );
                    })}
                </div>

                <div className="field-grid-2 mapper-actions">
                    <Button type="button" variant="outline" size="sm" fullWidth onClick={onCancel}>
                        Cancelar
                    </Button>
                    <Button type="submit" variant="primary" size="sm" fullWidth disabled={!canConfirm}>
                        Aplicar mapeamento
                    </Button>
                </div>
            </form>
        </>
    );
};

const ColumnMapperModal = ({ inspection, onApply, onCancel }) => {
    return (
        <Modal
            isOpen={Boolean(inspection)}
            onClose={onCancel}
            title="Mapear colunas"
            countLabel={inspection ? `${inspection.totalRows || 0} linhas` : null}
            ariaLabel="Mapear colunas da planilha"
            size="lg"
        >
            {inspection && (
                <ColumnMapperForm
                    key={`${inspection.fileName}-${inspection.openedAt}`}
                    inspection={inspection}
                    onApply={onApply}
                    onCancel={onCancel}
                />
            )}
        </Modal>
    );
};

export default ColumnMapperModal;
