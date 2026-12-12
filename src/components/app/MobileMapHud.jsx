import React, { useState } from 'react';
import { Check, Crosshair, MessageCircle, MoreHorizontal, Navigation, RotateCcw, SkipForward, X } from 'lucide-react';
import SwipeConfirmButton from '../ui/SwipeConfirmButton';
import TrackingCodeChip from './TrackingCodeChip';
import StopPackagesPreview from './StopPackagesPreview';
import { buildWhatsAppDeliveryUrl, formatStopAddressParts } from '../../utils/navigation';

const MobileMapHud = ({
    currentItem,
    currentIdx,
    stopStatuses = {},
    navApp = 'maps',
    confirmMode = 'swipe',
    deliveryCountMode,
    currentStopInfo,
    currentStopProgress,
    currentStopItems = [],
    canSkipCurrent,
    canUndo = false,
    isLocatingGps = false,
    onUndo,
    onOpenNavigation,
    onMarkDone,
    onRequestFail,
    onMarkItemByIdDone,
    onRequestItemByIdFail,
    onPostponeStop,
    onSkipToEnd,
    onMarkStopDone,
    onRequestStopFail,
    onSnapStopToGps,
    onCopyText
}) => {
    const [showExtra, setShowExtra] = useState(false);

    if (!currentItem) return null;
    const addressParts = formatStopAddressParts(currentItem);
    const isMultiPackageStop = deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1;
    const pendingInStop = currentStopProgress?.pending ?? 0;
    const whatsappUrl = buildWhatsAppDeliveryUrl(currentItem);
    const hasExtraActions = canSkipCurrent || isMultiPackageStop || Boolean(whatsappUrl) || Boolean(onSnapStopToGps);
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
                    <TrackingCodeChip code={currentItem.trackingCode} onCopy={onCopyText} compact />
                </div>
                <div className="hud-head-right">
                    {canUndo && onUndo && (
                        <button type="button" className="chip-btn chip-btn-undo" onClick={onUndo}>
                            <RotateCcw size={10} aria-hidden="true" /> Desfazer
                        </button>
                    )}
                    {isMultiPackageStop && (
                        <span className="hud-meta tabular-nums">
                            {currentStopProgress ? `${currentStopProgress.done}/${currentStopProgress.total} pct` : `${currentStopInfo.packageCount} pct`}
                        </span>
                    )}
                </div>
            </div>

            <div className="hud-address-wrap">
                {addressParts.recipient && (
                    <p className="hud-recipient">{addressParts.recipient}</p>
                )}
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

            {isMultiPackageStop && (
                <StopPackagesPreview
                    items={currentStopItems}
                    stopStatuses={stopStatuses}
                    onMarkItemDone={onMarkItemByIdDone}
                    onRequestItemFail={onRequestItemByIdFail}
                    compact
                />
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

            {isMultiPackageStop && pendingInStop > 1 && onMarkStopDone && (
                <button
                    type="button"
                    className="btn btn-outline btn-sm btn-full btn-success-soft"
                    onClick={() => onMarkStopDone(currentStopInfo.itemIds)}
                >
                    <Check size={14} /> Entregar parada ({pendingInStop} pendentes)
                </button>
            )}

            {((confirmMode === 'tap' && hasExtraActions) || (confirmMode === 'swipe' && showExtra)) && (
                <div className="hud-extra-drawer">
                    <div className="field-grid-2">
                        {canSkipCurrent && onPostponeStop && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full"
                                onClick={() => onPostponeStop(currentIdx, 2)}
                            >
                                <SkipForward size={14} /> Pular depois
                            </button>
                        )}
                        {canSkipCurrent && (
                            <button
                                type="button"
                                className="btn btn-ghost btn-sm btn-full"
                                onClick={() => onSkipToEnd(currentIdx)}
                            >
                                <SkipForward size={14} /> Ir pro fim
                            </button>
                        )}
                        {onSnapStopToGps && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full"
                                disabled={isLocatingGps}
                                onClick={() => onSnapStopToGps(isMultiPackageStop ? currentStopInfo.itemIds : [currentItem.id])}
                            >
                                <Crosshair size={14} /> Ajustar pino GPS
                            </button>
                        )}
                        {whatsappUrl && (
                            <a
                                href={whatsappUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn-outline btn-sm btn-full"
                            >
                                <MessageCircle size={14} /> WhatsApp
                            </a>
                        )}
                    </div>

                    {isMultiPackageStop && pendingInStop > 1 && (
                        <button
                            type="button"
                            className="btn btn-outline btn-sm btn-full btn-danger-soft"
                            onClick={() => onRequestStopFail(currentStopInfo.itemIds)}
                        >
                            Falha em toda parada ({pendingInStop})
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};

export default MobileMapHud;
