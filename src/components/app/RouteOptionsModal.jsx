import React, { useRef } from 'react';
import { Crosshair, Settings as SettingsIcon, SlidersHorizontal, X } from 'lucide-react';
import Button from '../ui/Button';
import { useModalAccessibility } from '../../hooks/useModalAccessibility';

const RouteOptionsModal = ({
    isOpen,
    items = [],
    hasGpsOrigin = false,
    isLocatingGps = false,
    onUseGpsStart,
    deliveryCountMode,
    onChangeDeliveryCountMode,
    roundTrip,
    onChangeRoundTrip,
    startPointId,
    onChangeStartPointId,
    canMapColumns,
    onOpenColumnMapper,
    onOpenSettings,
    onClose
}) => {
    const modalRef = useRef(null);
    useModalAccessibility(Boolean(isOpen), onClose, modalRef);

    if (!isOpen) return null;

    return (
        <div
            className="sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Editar opções da rota"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="sheet-modal" ref={modalRef} tabIndex={-1}>
                <div className="sheet-handle" aria-hidden="true" />
                <div className="sheet-modal-head">
                    <h3 className="sheet-modal-title">Editar opções</h3>
                    <button type="button" className="sheet-close-btn" onClick={onClose} aria-label="Fechar">
                        <X size={16} />
                    </button>
                </div>

                <div className="panel-stack">
                    <div className="field-group">
                        <span className="field-label">Agrupamento</span>
                        <div className="segmented-control" role="group" aria-label="Agrupamento">
                            <button
                                type="button"
                                className={`segmented-btn ${deliveryCountMode === 'stops' ? 'segmented-btn-active' : ''}`}
                                onClick={() => onChangeDeliveryCountMode('stops')}
                                aria-pressed={deliveryCountMode === 'stops'}
                            >
                                Por paradas
                            </button>
                            <button
                                type="button"
                                className={`segmented-btn ${deliveryCountMode === 'packages' ? 'segmented-btn-active' : ''}`}
                                onClick={() => onChangeDeliveryCountMode('packages')}
                                aria-pressed={deliveryCountMode === 'packages'}
                            >
                                Por pacotes
                            </button>
                        </div>
                    </div>

                    <div className="field-group">
                        <span className="field-label">Final da rota</span>
                        <div className="segmented-control" role="group" aria-label="Final da rota">
                            <button
                                type="button"
                                className={`segmented-btn ${!roundTrip ? 'segmented-btn-active' : ''}`}
                                onClick={() => onChangeRoundTrip(false)}
                                aria-pressed={!roundTrip}
                            >
                                Última entrega
                            </button>
                            <button
                                type="button"
                                className={`segmented-btn ${roundTrip ? 'segmented-btn-active' : ''}`}
                                onClick={() => onChangeRoundTrip(true)}
                                aria-pressed={roundTrip}
                            >
                                Ida e volta
                            </button>
                        </div>
                    </div>

                    <label className="field-group">
                        <span className="field-label">Iniciar em</span>
                        <select
                            className="field-control"
                            value={startPointId ?? ''}
                            onChange={(e) => onChangeStartPointId(e.target.value)}
                        >
                            <option value="">Automático</option>
                            {items.map((it, i) => (
                                <option key={it.id} value={it.id}>
                                    {i + 1}. {it.displayAddress || it.address}
                                </option>
                            ))}
                        </select>
                    </label>

                    <Button
                        variant={hasGpsOrigin ? 'success-soft' : 'outline'}
                        size="sm"
                        fullWidth
                        onClick={onUseGpsStart}
                        disabled={isLocatingGps}
                    >
                        <Crosshair size={14} />
                        {isLocatingGps
                            ? 'Buscando GPS...'
                            : hasGpsOrigin
                                ? 'Atualizar partida pelo GPS'
                                : 'Usar meu GPS como partida'}
                    </Button>

                    {canMapColumns && (
                        <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            onClick={() => {
                                onClose();
                                onOpenColumnMapper();
                            }}
                        >
                            <SlidersHorizontal size={14} /> Mapear colunas da planilha
                        </Button>
                    )}

                    {onOpenSettings && (
                        <Button
                            variant="ghost"
                            size="sm"
                            fullWidth
                            onClick={() => {
                                onClose();
                                onOpenSettings();
                            }}
                        >
                            <SettingsIcon size={14} /> Preferências (GPS, Botão/Deslizar)
                        </Button>
                    )}

                    <Button variant="primary" size="md" fullWidth onClick={onClose}>
                        Pronto
                    </Button>
                </div>
            </div>
        </div>
    );
};

export default RouteOptionsModal;
