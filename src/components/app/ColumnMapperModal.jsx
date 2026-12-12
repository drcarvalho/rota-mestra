import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import Button from '../ui/Button';

const MAPPER_FIELDS = [
    { key: 'address', label: 'Endereço / Logradouro *' },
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

    useEffect(() => {
        setMapping({ ...(inspection?.suggestedMapping || {}) });
    }, [inspection]);

    useEffect(() => {
        if (!inspection) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') onCancel();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [inspection, onCancel]);

    if (!inspection) return null;

    const headers = inspection.headers || [];
    const sampleRow = inspection.sampleRows?.[0] || {};
    const canConfirm = Boolean(mapping.address);

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!canConfirm) return;
        onApply(mapping);
    };

    return (
        <div
            className="sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Mapear colunas da planilha"
            onClick={(e) => {
                if (e.target === e.currentTarget) onCancel();
            }}
        >
            <div className="sheet-modal sheet-modal-lg">
                <div className="sheet-handle" aria-hidden="true" />
                <div className="sheet-modal-head">
                    <h3 className="sheet-modal-title">
                        Mapear colunas <span className="sheet-count tabular-nums">{inspection.totalRows || 0} linhas</span>
                    </h3>
                    <button type="button" className="sheet-close-btn" onClick={onCancel} aria-label="Fechar">
                        <X size={16} />
                    </button>
                </div>
                <p className="sheet-modal-subtitle">
                    Associe as colunas da planilha aos campos do RotaBoa. Apenas endereço é obrigatório.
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
            </div>
        </div>
    );
};

export default ColumnMapperModal;
