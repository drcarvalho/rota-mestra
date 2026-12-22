import React, { useState } from 'react';
import Button from '../ui/Button';
import Modal from '../ui/Modal';

const MAPPER_FIELDS = [
    { key: 'address', label: 'Endereço *' },
    { key: 'number', label: 'Número' },
    { key: 'neighborhood', label: 'Bairro' },
    { key: 'city', label: 'Cidade' },
    { key: 'state', label: 'Estado (UF)' },
    { key: 'zip', label: 'CEP' },
    { key: 'trackingCode', label: 'Código da entrega' },
    { key: 'name', label: 'Quem recebe' },
    { key: 'phone', label: 'Telefone / WhatsApp' },
    { key: 'observation', label: 'Referência' },
    { key: 'lat', label: 'Latitude' },
    { key: 'lon', label: 'Longitude' }
];

const PRIMARY_KEYS = ['address', 'number', 'neighborhood', 'city', 'zip'];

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
                {inspection.suggestedMapping?.address
                    ? 'Confira a coluna do endereço — só ele é obrigatório.'
                    : 'Aponte a coluna do endereço — só ele é obrigatório.'}
            </p>
            {Array.isArray(inspection.warnings) && inspection.warnings.length > 0 && (
                <p className="field-hint">{inspection.warnings[0]}</p>
            )}

            <form onSubmit={handleSubmit}>
                <div className="mapper-grid">
                    {MAPPER_FIELDS.filter((field) => PRIMARY_KEYS.includes(field.key)).map((field) => {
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

                <details className="home-help-details">
                    <summary>Mais colunas (opcional)</summary>
                    <div className="mapper-grid">
                        {MAPPER_FIELDS.filter((field) => !PRIMARY_KEYS.includes(field.key)).map((field) => {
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
                </details>

                <div className="field-grid-2 mapper-actions">
                    <Button type="button" variant="outline" size="sm" fullWidth onClick={onCancel}>
                        Cancelar
                    </Button>
                    <Button type="submit" variant="primary" size="sm" fullWidth disabled={!canConfirm}>
                        Montar a rota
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
            title="Qual coluna é o quê?"
            countLabel={inspection ? `${inspection.totalRows || 0} ${(inspection.totalRows || 0) === 1 ? 'linha' : 'linhas'}` : null}
            ariaLabel="Escolher as colunas da planilha"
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
