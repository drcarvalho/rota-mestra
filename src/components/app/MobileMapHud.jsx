import React from 'react';
import { Check, Navigation, SkipForward, X } from 'lucide-react';

const MobileMapHud = ({
    currentItem,
    currentIdx,
    deliveryCountMode,
    currentStopInfo,
    currentStopProgress,
    canSkipCurrent,
    onOpenNavigation,
    onMarkDone,
    onRequestFail,
    onSkipToEnd,
    onMarkStopDone,
    onRequestStopFail
}) => {
    if (!currentItem) return null;

    return (
        <div className="hud-card">
            <div className="hud-head">
                <span className="hud-title tabular-nums">
                    Próxima{currentItem.trackingCode ? ` · ${currentItem.trackingCode}` : ''}
                </span>
                {deliveryCountMode === 'stops' && currentStopInfo && (
                    <span className="hud-meta tabular-nums">
                        Parada {currentStopInfo.stopOrder}
                        {currentStopProgress ? ` (${currentStopProgress.done}/${currentStopProgress.total})` : ''}
                    </span>
                )}
            </div>
            <h2 className="hud-address">{currentItem.displayAddress || currentItem.address}</h2>
            <div className="hud-action-grid">
                <button type="button" className="btn btn-primary btn-sm" onClick={onOpenNavigation}>
                    <Navigation size={15} /> Maps
                </button>
                <button type="button" className="btn btn-success btn-sm" onClick={() => onMarkDone(currentIdx)}>
                    <Check size={15} /> Entregue
                </button>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => onRequestFail(currentIdx)}>
                    <X size={15} /> Falha
                </button>
            </div>
            {canSkipCurrent && (
                <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-full hud-skip-btn"
                    onClick={() => onSkipToEnd(currentIdx)}
                >
                    <SkipForward size={14} /> Pular para o fim
                </button>
            )}
            {deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1 && (
                <div className="field-grid-2" style={{ marginTop: '0.4rem' }}>
                    <button
                        type="button"
                        className="btn btn-outline btn-sm btn-full"
                        onClick={() => onMarkStopDone(currentStopInfo.itemIds)}
                    >
                        Entregue parada ({currentStopInfo.packageCount})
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
        </div>
    );
};

export default MobileMapHud;
