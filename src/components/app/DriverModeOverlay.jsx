import React from 'react';
import { Navigation, SkipForward } from 'lucide-react';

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
        <div className="operation-mode-overlay">
            <div className="operation-mode-head">
                <span>Tela do motorista · {activeFiltersLabel}</span>
                <div className="operation-mode-head-actions">
                    <button type="button" className="operation-close-btn" onClick={onToggleDetailMode}>
                        {driverDetailMode === 'detailed' ? 'Compactar' : 'Detalhar'}
                    </button>
                    <button type="button" className="operation-close-btn" onClick={onClose}>
                        Fechar
                    </button>
                </div>
            </div>
            {currentItem ? (
                <>
                    <p className="operation-label">
                        PRÓXIMA ENTREGA{currentItem.trackingCode ? ` · ${currentItem.trackingCode}` : ''}
                    </p>
                    {deliveryCountMode === 'stops' && currentStopInfo && (
                        <p className="operation-label">
                            PARADA {currentStopInfo.stopOrder} · {pluralize(currentStopInfo.packageCount, 'pacote')}
                        </p>
                    )}
                    {deliveryCountMode === 'stops' && currentStopProgress && (
                        <p className="operation-label">
                            {currentStopProgress.done}/{currentStopProgress.total} entregues · {currentStopProgress.pending} pendente(s)
                        </p>
                    )}
                    {driverDetailMode === 'detailed' && (
                        <h2 className="operation-address">{currentItem.displayAddress || currentItem.address}</h2>
                    )}
                    {currentItem.geocodeMeta?.approximate && (
                        <p className="operation-approx-note">Pino aproximado (CEP/bairro)</p>
                    )}

                    <div className="primary-actions-bottom-row">
                        <button
                            type="button"
                            className="operation-btn operation-btn-success"
                            onClick={() => onMarkDone(currentIdx)}
                        >
                            Entregue
                        </button>
                        <button
                            type="button"
                            className="operation-btn operation-btn-primary"
                            onClick={onOpenNavigation}
                        >
                            <Navigation size={19} /> Maps
                        </button>
                        <button
                            type="button"
                            className="operation-btn operation-btn-danger"
                            onClick={() => onRequestFail(currentIdx)}
                        >
                            Falha
                        </button>
                    </div>

                    {canSkip && (
                        <button
                            type="button"
                            className="operation-btn operation-btn-neutral"
                            onClick={() => onSkipToEnd(currentIdx)}
                        >
                            <SkipForward size={16} /> Pular para o fim da rota
                        </button>
                    )}

                    {deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1 && (
                        <div className="secondary-actions-row">
                            <button
                                type="button"
                                className="operation-btn operation-btn-success"
                                onClick={() => onMarkStopDone(currentStopInfo.itemIds)}
                            >
                                Entregue parada
                            </button>
                            <button
                                type="button"
                                className="operation-btn operation-btn-danger"
                                onClick={() => onRequestStopFail(currentStopInfo.itemIds)}
                            >
                                Falha parada
                            </button>
                        </div>
                    )}
                </>
            ) : (
                <>
                    <p className="operation-label">CONCLUÍDO</p>
                    <h2 className="operation-address">Todas as entregas foram finalizadas.</h2>
                </>
            )}
        </div>
    );
};

export default DriverModeOverlay;
