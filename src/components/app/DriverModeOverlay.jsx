import React from 'react';
import { Check, Navigation, RotateCcw, X } from 'lucide-react';

const DriverModeOverlay = ({
    driverDetailMode,
    onToggleDetailMode,
    onClose,
    currentItem,
    currentIdx,
    navApp = 'maps',
    deliveryStats,
    deliveryCountMode,
    currentStopInfo,
    canUndo = false,
    onUndo,
    onMarkDone,
    onRequestFail,
    onOpenNavigation
}) => {
    const resolvedCount = (deliveryStats?.done || 0) + (deliveryStats?.failed || 0);
    const totalCount = deliveryStats?.total || 0;
    const navLabel = navApp === 'waze' ? 'Waze' : 'Maps';

    return (
        <div className="operation-mode-overlay" role="region" aria-label="Modo mapa">
            <div className="operation-mode-head">
                <span className="operation-mode-tag tabular-nums">
                    {totalCount > 0 ? `${Math.min(resolvedCount + 1, totalCount)}/${totalCount}` : 'Modo mapa'}
                </span>
                <div className="operation-mode-head-actions">
                    {canUndo && onUndo && (
                        <button type="button" className="chip-btn" onClick={onUndo}>
                            <RotateCcw size={12} /> Desfazer
                        </button>
                    )}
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
                        {deliveryCountMode === 'stops' && currentStopInfo
                            ? `Parada ${currentStopInfo.stopOrder}`
                            : 'Próxima entrega'}
                        {currentItem.trackingCode ? ` · ${currentItem.trackingCode}` : ''}
                    </p>
                    {driverDetailMode === 'detailed' && (
                        <h2 className="operation-address">{currentItem.displayAddress || currentItem.address}</h2>
                    )}

                    <div className="primary-actions-bottom-row">
                        <button
                            type="button"
                            className="btn btn-primary btn-lg"
                            onClick={onOpenNavigation}
                        >
                            <Navigation size={17} /> {navLabel}
                        </button>
                        <button
                            type="button"
                            className="btn btn-success btn-lg"
                            onClick={() => onMarkDone(currentIdx)}
                        >
                            <Check size={17} /> Entregue
                        </button>
                        <button
                            type="button"
                            className="btn btn-danger btn-lg"
                            onClick={() => onRequestFail(currentIdx)}
                            aria-label="Não entregue"
                        >
                            <X size={17} /> Falha
                        </button>
                    </div>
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
