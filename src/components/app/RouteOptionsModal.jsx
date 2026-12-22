import React from 'react';
import { Crosshair, Settings as SettingsIcon, SlidersHorizontal } from 'lucide-react';
import Button from '../ui/Button';
import Modal from '../ui/Modal';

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
    optimizeBy = 'distance',
    onChangeOptimizeBy,
    canMapColumns,
    onOpenColumnMapper,
    onOpenSettings,
    onClose
}) => {
    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Opções da rota"
            ariaLabel="Opções da rota"
        >
            <div className="panel-stack">
                <div className="field-group">
                    <span className="field-label">Contar entregas</span>
                    <div className="segmented-control" role="group" aria-label="Como contar as entregas">
                        <button
                            type="button"
                            className={`segmented-btn ${deliveryCountMode === 'stops' ? 'segmented-btn-active' : ''}`}
                            onClick={() => onChangeDeliveryCountMode('stops')}
                            aria-pressed={deliveryCountMode === 'stops'}
                        >
                            Por parada
                        </button>
                        <button
                            type="button"
                            className={`segmented-btn ${deliveryCountMode === 'packages' ? 'segmented-btn-active' : ''}`}
                            onClick={() => onChangeDeliveryCountMode('packages')}
                            aria-pressed={deliveryCountMode === 'packages'}
                        >
                            Por pacote
                        </button>
                    </div>
                </div>

                {onChangeOptimizeBy && (
                    <div className="field-group">
                        <span className="field-label">Montar a rota pensando em</span>
                        <div className="segmented-control" role="group" aria-label="Montar a rota pensando em">
                            <button
                                type="button"
                                className={`segmented-btn ${optimizeBy === 'distance' ? 'segmented-btn-active' : ''}`}
                                onClick={() => onChangeOptimizeBy('distance')}
                                aria-pressed={optimizeBy === 'distance'}
                            >
                                Menor distância
                            </button>
                            <button
                                type="button"
                                className={`segmented-btn ${optimizeBy === 'duration' ? 'segmented-btn-active' : ''}`}
                                onClick={() => onChangeOptimizeBy('duration')}
                                aria-pressed={optimizeBy === 'duration'}
                            >
                                Menor tempo
                            </button>
                        </div>
                    </div>
                )}

                <div className="field-group">
                    <span className="field-label">Onde a rota termina</span>
                    <div className="segmented-control" role="group" aria-label="Onde a rota termina">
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
                            Ponto de partida
                        </button>
                    </div>
                </div>

                <label className="field-group">
                    <span className="field-label">Ponto de partida</span>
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
                        ? 'Buscando sua localização...'
                        : hasGpsOrigin
                            ? 'Atualizar ponto de partida pelo GPS'
                            : 'Usar meu GPS como ponto de partida'}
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
                        <SlidersHorizontal size={14} /> Dizer qual coluna é o endereço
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
                        <SettingsIcon size={14} /> Ajustes do app
                    </Button>
                )}

                <Button variant="primary" size="md" fullWidth onClick={onClose}>
                    Voltar para a rota
                </Button>
            </div>
        </Modal>
    );
};

export default RouteOptionsModal;
