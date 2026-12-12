import React from 'react';
import { Check, Navigation, SkipForward, X } from 'lucide-react';

const pluralize = (count, singular, plural = `${singular}s`) => `${count} ${count === 1 ? singular : plural}`;

const DriverModeOverlay = ({
    activeFiltersLabel,
    driverDetailMode,
    onToggleDetailMode,
    onClose,
    currentItem,
    currentIdx,
    canSkip,
    deliveryCountMode,
    currentStopInfo,
    currentStopProgress,
    onMarkDone,
    onRequestFail,
    onSkipToEnd,
    onOpenNavigation,
    onMarkStopDone,
    onRequestStopFail
}) => {
    return (
        <div className="operation-mode-overlay" role="region" aria-label="Modo motorista">
            <div className="operation-mode-head">
                <span className="operation-mode-tag">{activeFiltersLabel}</span>
                <div className="operation-mode-head-actions">
                    <button type="button" className="chip-btn" onClick={onToggleDetailMode}>
                        {driverDetailMode === 'detailed' ? 'Compactar' : 'Detalhar'}
                    </button>
                    <button type="button" className="chip-btn" onClick={onClose}>
                        Fechar
                    </button>
                </div>
            </div>

            {currentItem ? (
                <>
                    <p className="operation-label tabular-nums">
                        Próxima entrega{currentItem.trackingCode ? ` · ${currentItem.trackingCode}` : ''}
                    </p>
                    {deliveryCountMode === 'stops' && currentStopInfo && (
                        <p className="operation-sublabel tabular-nums">
                            Parada {currentStopInfo.stopOrder} · {pluralize(currentStopInfo.packageCount, 'pacote')}
                            {currentStopProgress ? ` · ${currentStopProgress.done}/${currentStopProgress.total} entregues` : ''}
                        </p>
                    )}
                    {driverDetailMode === 'detailed' && (
                        <h2 className="operation-address">{currentItem.displayAddress || currentItem.address}</h2>
                    )}
                    {currentItem.geocodeMeta?.approximate && (
                        <span className="meta-chip meta-chip-warning">Pino aproximado (CEP/bairro)</span>
                    )}

                    <div className="primary-actions-bottom-row">
                        <button
                            type="button"
                            className="btn btn-success btn-lg"
                            onClick={() => onMarkDone(currentIdx)}
                        >
                            <Check size={17} /> Entregue
                        </button>
                        <button
                            type="button"
                            className="btn btn-primary btn-lg"
                            onClick={onOpenNavigation}
                        >
                            <Navigation size={17} /> Maps
                        </button>
                        <button
                            type="button"
                            className="btn btn-danger btn-lg"
                            onClick={() => onRequestFail(currentIdx)}
                        >
                            <X size={17} /> Falha
                        </button>
                    </div>

                    {canSkip && (
                        <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-full"
                            onClick={() => onSkipToEnd(currentIdx)}
                        >
                            <SkipForward size={15} /> Pular para o fim da rota
                        </button>
                    )}

                    {deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1 && (
                        <div className="field-grid-2">
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full"
                                onClick={() => onMarkStopDone(currentStopInfo.itemIds)}
                            >
                                Entregue parada
                            </button>
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full btn-danger-soft"
                                onClick={() => onRequestStopFail(currentStopInfo.itemIds)}
                            >
                                Falha parada
                            </button>
                        </div>
                    )}
                </>
            ) : (
                <>
                    <p className="operation-label">Concluído</p>
                    <h2 className="operation-address">Todas as entregas foram finalizadas.</h2>
                </>
            )}
        </div>
    );
};

export default DriverModeOverlay;
