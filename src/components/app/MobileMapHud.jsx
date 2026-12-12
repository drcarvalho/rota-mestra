import React, { useState } from 'react';
import { Check, Copy, MoreHorizontal, Navigation, SkipForward, X } from 'lucide-react';
import SwipeConfirmButton from '../ui/SwipeConfirmButton';
import { formatStopAddressParts } from '../../utils/navigation';

const MobileMapHud = ({
    currentItem,
    currentIdx,
    navApp = 'maps',
    confirmMode = 'swipe',
    deliveryCountMode,
    currentStopInfo,
    currentStopProgress,
    canSkipCurrent,
    onOpenNavigation,
    onMarkDone,
    onRequestFail,
    onSkipToEnd,
    onMarkStopDone,
    onRequestStopFail,
    onCopyText
}) => {
    const [showExtra, setShowExtra] = useState(false);

    if (!currentItem) return null;
    const addressParts = formatStopAddressParts(currentItem);
    const isMultiPackageStop = deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1;
    const hasExtraActions = canSkipCurrent || isMultiPackageStop;
    const navLabel = navApp === 'waze' ? 'Navegar · Waze' : 'Navegar';

    return (
        <div className="hud-card" role="region" aria-label="Próxima entrega no mapa">
            <div className="hud-head">
                <div className="hud-head-left">
                    <span className="hud-title tabular-nums">
                        {deliveryCountMode === 'stops' && currentStopInfo
                            ? `Parada ${currentStopInfo.stopOrder}`
                            : `Entrega #${currentIdx}`}
                    </span>
                    {currentItem.trackingCode && (
                        <button
                            type="button"
                            className="code-chip tabular-nums"
                            onClick={() => onCopyText?.(currentItem.trackingCode, 'Código copiado.')}
                            title="Copiar código"
                        >
                            <span>{currentItem.trackingCode}</span>
                            <Copy size={10} aria-hidden="true" />
                        </button>
                    )}
                </div>
                {isMultiPackageStop && (
                    <span className="hud-meta tabular-nums">
                        {currentStopProgress ? `${currentStopProgress.done}/${currentStopProgress.total} pct` : `${currentStopInfo.packageCount} pct`}
                    </span>
                )}
            </div>

            <div className="hud-address-wrap">
                <h2 className="hud-address">{addressParts.primary}</h2>
                {addressParts.secondary && (
                    <p className="hud-subaddress">{addressParts.secondary}</p>
                )}
            </div>

            {currentItem.observation && (
                <p className="hud-ref">
                    <strong>Ref.:</strong> {currentItem.observation}
                </p>
            )}

            {confirmMode === 'swipe' ? (
                <>
                    <div className="hud-primary-row">
                        <button type="button" className="btn btn-primary btn-sm hud-nav-btn" onClick={onOpenNavigation}>
                            <Navigation size={15} /> {navLabel}
                        </button>
                        <button
                            type="button"
                            className="btn btn-danger-soft btn-sm"
                            onClick={() => onRequestFail(currentIdx)}
                            aria-label="Não entregue"
                        >
                            <X size={15} /> Falha
                        </button>
                        {hasExtraActions && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() => setShowExtra((v) => !v)}
                                aria-label="Mais ações"
                                aria-expanded={showExtra}
                            >
                                <MoreHorizontal size={15} />
                            </button>
                        )}
                    </div>

                    <SwipeConfirmButton
                        key={`hud-swipe-${currentItem.id}`}
                        compact
                        label="Deslize para entregar"
                        confirmedLabel="Entregue!"
                        onConfirm={() => onMarkDone(currentIdx)}
                    />
                </>
            ) : (
                <div className="hud-action-grid">
                    <button type="button" className="btn btn-primary btn-sm" onClick={onOpenNavigation}>
                        <Navigation size={15} /> {navApp === 'waze' ? 'Waze' : 'Navegar'}
                    </button>
                    <button type="button" className="btn btn-success btn-sm" onClick={() => onMarkDone(currentIdx)}>
                        <Check size={15} /> Entregue
                    </button>
                    <button type="button" className="btn btn-danger-soft btn-sm" onClick={() => onRequestFail(currentIdx)}>
                        <X size={15} /> Falha
                    </button>
                </div>
            )}

            {((confirmMode === 'tap' && hasExtraActions) || (confirmMode === 'swipe' && showExtra)) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    {canSkipCurrent && (
                        <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-full hud-skip-btn"
                            onClick={() => onSkipToEnd(currentIdx)}
                        >
                            <SkipForward size={14} /> Pular para o fim
                        </button>
                    )}

                    {isMultiPackageStop && (
                        <div className="field-grid-2">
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
            )}
        </div>
    );
};

export default MobileMapHud;
