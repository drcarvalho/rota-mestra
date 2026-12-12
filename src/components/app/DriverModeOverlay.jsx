import React, { useState } from 'react';
import { Check, Crosshair, MessageCircle, MoreHorizontal, Navigation, RotateCcw, SkipForward, Sun, X } from 'lucide-react';
import SwipeConfirmButton from '../ui/SwipeConfirmButton';
import TrackingCodeChip from './TrackingCodeChip';
import StopPackagesPreview from './StopPackagesPreview';
import { buildWhatsAppDeliveryUrl, formatStopAddressParts, pluralize } from '../../utils/navigation';

const DriverModeOverlay = ({
    activeFiltersLabel,
    driverDetailMode,
    onToggleDetailMode,
    onClose,
    currentItem,
    currentIdx,
    stopStatuses = {},
    canSkip,
    canUndo = false,
    wakeLockActive = false,
    isLocatingGps = false,
    navApp = 'maps',
    confirmMode = 'swipe',
    deliveryCountMode,
    deliveryStats,
    deliveryProgressPercent,
    currentStopInfo,
    currentStopProgress,
    currentStopItems = [],
    onUndo,
    onMarkDone,
    onRequestFail,
    onMarkItemByIdDone,
    onRequestItemByIdFail,
    onPostponeStop,
    onSkipToEnd,
    onOpenNavigation,
    onMarkStopDone,
    onRequestStopFail,
    onSnapStopToGps,
    onCopyText
}) => {
    const [showExtra, setShowExtra] = useState(false);

    const addressParts = formatStopAddressParts(currentItem);
    const isMultiPackageStop = deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1;
    const pendingInStop = currentStopProgress?.pending ?? 0;
    const whatsappUrl = buildWhatsAppDeliveryUrl(currentItem);
    const hasExtraActions = canSkip || isMultiPackageStop || Boolean(whatsappUrl) || Boolean(onSnapStopToGps);
    const navLabel = navApp === 'waze' ? 'Navegar · Waze' : 'Navegar · Maps';

    return (
        <div className="operation-mode-overlay" role="region" aria-label="Modo motorista">
            <div className="operation-mode-head">
                <span className="operation-mode-tag tabular-nums">
                    {deliveryStats
                        ? `${deliveryStats.done}/${deliveryStats.total} (${deliveryProgressPercent}%) · ${activeFiltersLabel}`
                        : activeFiltersLabel}
                </span>
                <div className="operation-mode-head-actions">
                    {wakeLockActive && (
                        <span className="wake-pill" title="Tela mantida acesa">
                            <Sun size={10} aria-hidden="true" /> Acesa
                        </span>
                    )}
                    {canUndo && onUndo && (
                        <button type="button" className="chip-btn chip-btn-undo" onClick={onUndo}>
                            <RotateCcw size={10} aria-hidden="true" /> Desfazer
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
                    <div className="hud-head">
                        <p className="operation-label tabular-nums">
                            {deliveryCountMode === 'stops' && currentStopInfo
                                ? `Parada ${currentStopInfo.stopOrder}`
                                : `Próxima · #${currentIdx}`}
                        </p>
                        <TrackingCodeChip code={currentItem.trackingCode} onCopy={onCopyText} compact />
                    </div>

                    {isMultiPackageStop && (
                        <p className="operation-sublabel tabular-nums">
                            {pluralize(currentStopInfo.packageCount, 'pacote')}
                            {currentStopProgress ? ` · ${currentStopProgress.done}/${currentStopProgress.total} entregues` : ''}
                        </p>
                    )}

                    {driverDetailMode === 'detailed' && (
                        <div className="hud-address-wrap">
                            {addressParts.recipient && (
                                <p className="hud-recipient">{addressParts.recipient}</p>
                            )}
                            <h2 className="operation-address">{addressParts.primary}</h2>
                            {addressParts.secondary && (
                                <p className="operation-subaddress">{addressParts.secondary}</p>
                            )}
                            {currentItem.observation && (
                                <p className="hud-ref" style={{ marginTop: '0.25rem' }}>
                                    <strong>Ref.:</strong> {currentItem.observation}
                                </p>
                            )}
                        </div>
                    )}

                    {driverDetailMode === 'detailed' && isMultiPackageStop && (
                        <StopPackagesPreview
                            items={currentStopItems}
                            stopStatuses={stopStatuses}
                            onMarkItemDone={onMarkItemByIdDone}
                            onRequestItemFail={onRequestItemByIdFail}
                            compact
                        />
                    )}

                    {currentItem.geocodeMeta?.approximate && (
                        <div className="driver-approx-row">
                            <span className="meta-chip meta-chip-warning">Pino aproximado (CEP/bairro)</span>
                            {onSnapStopToGps && (
                                <button
                                    type="button"
                                    className="chip-btn"
                                    disabled={isLocatingGps}
                                    onClick={() => onSnapStopToGps(isMultiPackageStop ? currentStopInfo.itemIds : [currentItem.id])}
                                >
                                    <Crosshair size={11} aria-hidden="true" /> Corrigir GPS
                                </button>
                            )}
                        </div>
                    )}

                    {confirmMode === 'swipe' ? (
                        <>
                            <div className="hud-primary-row">
                                <button
                                    type="button"
                                    className="btn btn-primary btn-lg hud-nav-btn"
                                    onClick={onOpenNavigation}
                                >
                                    <Navigation size={17} /> {navLabel}
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-danger-soft btn-lg"
                                    onClick={() => onRequestFail(currentIdx)}
                                >
                                    <X size={17} /> Falha
                                </button>
                                {hasExtraActions && (
                                    <button
                                        type="button"
                                        className="btn btn-outline btn-lg"
                                        onClick={() => setShowExtra((v) => !v)}
                                        aria-label="Mais ações"
                                        aria-expanded={showExtra}
                                    >
                                        <MoreHorizontal size={17} />
                                    </button>
                                )}
                            </div>

                            <SwipeConfirmButton
                                key={`driver-swipe-${currentItem.id}`}
                                label="Deslize para entregar"
                                confirmedLabel="Entregue!"
                                onConfirm={() => onMarkDone(currentIdx)}
                            />
                        </>
                    ) : (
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
                                <Navigation size={17} /> {navApp === 'waze' ? 'Waze' : 'Maps'}
                            </button>
                            <button
                                type="button"
                                className="btn btn-danger-soft btn-lg"
                                onClick={() => onRequestFail(currentIdx)}
                            >
                                <X size={17} /> Falha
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
                                {canSkip && onPostponeStop && (
                                    <button
                                        type="button"
                                        className="btn btn-outline btn-sm btn-full"
                                        onClick={() => onPostponeStop(currentIdx, 2)}
                                    >
                                        <SkipForward size={14} /> Pular depois
                                    </button>
                                )}
                                {canSkip && (
                                    <button
                                        type="button"
                                        className="btn btn-ghost btn-sm btn-full"
                                        onClick={() => onSkipToEnd(currentIdx)}
                                    >
                                        <SkipForward size={14} /> Ir pro fim
                                    </button>
                                )}
                                {!currentItem.geocodeMeta?.approximate && onSnapStopToGps && (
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
