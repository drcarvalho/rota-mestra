import React, { useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import Button from '../ui/Button';

const MAPPER_FIELDS = [
    { key: 'address', label: 'Endereço / Logradouro *', required: true },
    { key: 'number', label: 'Número' },
    { key: 'neighborhood', label: 'Bairro' },
    { key: 'city', label: 'Cidade' },
    { key: 'state', label: 'UF / Estado' },
    { key: 'zip', label: 'CEP' },
    { key: 'trackingCode', label: 'Código / SPX TN' },
    { key: 'name', label: 'Nome / Cliente' },
    { key: 'observation', label: 'Observação / Referência' },
    { key: 'lat', label: 'Latitude' },
    { key: 'lon', label: 'Longitude' }
];

const ColumnMapperModal = ({ inspection, onApply, onCancel }) => {
    const [mapping, setMapping] = useState(() => ({ ...(inspection?.suggestedMapping || {}) }));

    if (!inspection) return null;

    const headers = inspection.headers || [];
    const sampleRow = inspection.sampleRows?.[0] || {};
    const canConfirm = Boolean(mapping.address);

    const handleChange = (fieldKey, columnName) => {
        setMapping((prev) => ({ ...prev, [fieldKey]: columnName }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!canConfirm) return;
        onApply(mapping);
    };

    return (
        <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="Mapear colunas da planilha">
            <div className="sheet-modal sheet-modal-lg">
                <div className="sheet-modal-head">
                    <span className="sheet-modal-title">
                        <SlidersHorizontal size={17} /> Mapear colunas ({inspection.totalRows || 0} linhas)
                    </span>
                    <button type="button" className="sheet-close-btn" onClick={onCancel} aria-label="Fechar">
                        <X size={18} />
                    </button>
                </div>
                <p className="clean-muted sheet-modal-subtitle">
                    Associe as colunas da sua planilha aos campos do RotaBoa. Apenas Endereço é obrigatório.
                </p>

                <form onSubmit={handleSubmit}>
                    <div className="mapper-grid">
                        {MAPPER_FIELDS.map((field) => {
                            const selected = mapping[field.key] || '';
                            const sampleVal = selected ? String(sampleRow[selected] ?? '').trim() : '';
                            return (
                                <label key={field.key} className="mapper-row">
                                    <span className="config-label">{field.label}</span>
                                    <select
                                        value={selected}
                                        onChange={(e) => handleChange(field.key, e.target.value)}
                                    >
                                        <option value="">-- Não usar --</option>
                                        {headers.map((header) => (
                                            <option key={header} value={header}>{header}</option>
                                        ))}
                                    </select>
                                    {sampleVal && (
                                        <span className="clean-muted mapper-sample">Ex.: {sampleVal.slice(0, 60)}</span>
                                    )}
                                </label>
                            );
                        })}
                    </div>

                    <div className="secondary-actions-row mapper-actions">
                        <Button type="button" variant="outline" size="sm" fullWidth onClick={onCancel}>
                            Cancelar
                        </Button>
                        <Button type="submit" variant="primary" size="sm" fullWidth disabled={!canConfirm}>
                            Aplicar mapeamento
                        </Button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default ColumnMapperModal;
