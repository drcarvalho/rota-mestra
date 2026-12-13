import React, { useEffect, useRef, useState } from 'react';
import {
    Check, ChevronDown, ChevronUp, Crosshair, MessageCircle,
    MoreHorizontal, Navigation, Package, RotateCcw, Search, Share2, SkipForward, X
} from 'lucide-react';
import Button from '../ui/Button';
import SwipeConfirmButton from '../ui/SwipeConfirmButton';
import TrackingCodeChip from './TrackingCodeChip';
import StopPackagesPreview from './StopPackagesPreview';
import { buildWhatsAppDeliveryUrl, formatStopAddressParts } from '../../utils/navigation';

const MobileMapHud = ({
    currentItem,
    currentIdx,
    deliveryStats,
    stopStatuses = {},
    navApp = 'maps',
    confirmMode = 'tap',
    deliveryCountMode,
    currentStopInfo,
    currentStopProgress,
    currentStopItems = [],
    nextStopPreview,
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
    onCopyText,
    onOpenPackageFinder,
    onShareDaySummary,
    onResetWorkspace
}) => {
    const [showExtra, setShowExtra] = useState(false);
    const [compactMode, setCompactMode] = useState(false);
    const [confirmingId, setConfirmingId] = useState(null);
    const confirmTimerRef = useRef(null);

    useEffect(() => () => {
        if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    }, []);

    const isConfirmingDone = confirmingId !== null && confirmingId === currentItem?.id;

    const handleInteractiveDone = () => {
        if (!currentItem || isConfirmingDone) return;
        setConfirmingId(currentItem.id);
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            try {
                navigator.vibrate(18);
            } catch {
                // noop
            }
        }
        if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = setTimeout(() => {
            setConfirmingId(null);
            onMarkDone(currentIdx);
        }, 170);
    };

    if (!currentItem) {
        return (
            <div className="hud-card" role="region" aria-label="Rota concluída">
                <div className="hud-head">
                    <span className="hud-title">Rota concluída</span>
                    {deliveryStats && (
                        <span className="hud-meta tabular-nums">
                            {deliveryStats.done} entregue(s) · {deliveryStats.failed} falha(s)
                        </span>
                    )}
                </div>
                <div className={onShareDaySummary ? 'field-grid-2' : 'hud-action-grid'} style={!onShareDaySummary ? { gridTemplateColumns: '1fr' } : undefined}>
                    {onShareDaySummary && (
                        <Button variant="success-soft" size="sm" fullWidth onClick={onShareDaySummary}>
                            <Share2 size={15} /> Resumo WhatsApp
                        </Button>
                    )}
                    <Button variant="primary" size="sm" fullWidth onClick={onResetWorkspace}>
                        <RotateCcw size={15} /> Nova rota
                    </Button>
                </div>
            </div>
        );
    }

    const addressParts = formatStopAddressParts(currentItem);
    const isMultiPackageStop = deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1;
    const pendingInStop = currentStopProgress?.pending ?? 0;
    const whatsappUrl = buildWhatsAppDeliveryUrl(currentItem);
    const hasExtraActions = canSkipCurrent || isMultiPackageStop || Boolean(whatsappUrl) || Boolean(onSnapStopToGps) || Boolean(onOpenPackageFinder);
    const navLabel = navApp === 'waze' ? 'Waze' : 'Navegar';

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
                    {currentItem.cargoZone && (
                        <span className="meta-chip meta-chip-info">
                            <Package size={10} aria-hidden="true" /> {currentItem.cargoZone}
                        </span>
                    )}
                </div>
                <div className="hud-head-right">
                    {canUndo && onUndo && (
                        <button type="button" className="chip-btn chip-btn-undo" onClick={onUndo}>
                            <RotateCcw size={10} aria-hidden="true" /> Desfazer
                        </button>
                    )}
                    {isMultiPackageStop && (
                        <span className="hud-meta tabular-nums">
                            {currentStopProgress ? `${currentStopProgress.done}/${currentStopProgress.total}` : currentStopInfo.packageCount} pct
                        </span>
                    )}
                    <button
                        type="button"
                        className="chip-btn"
                        onClick={() => {
                            setCompactMode((v) => !v);
                            if (!compactMode) setShowExtra(false);
                        }}
                        aria-label={compactMode ? 'Expandir cartão' : 'Compactar cartão'}
                        title={compactMode ? 'Expandir cartão' : 'Compactar cartão'}
                    >
                        {compactMode ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                </div>
            </div>

            <div className="hud-address-wrap">
                <h2 className="hud-address">{addressParts.primary}</h2>
                {!compactMode && addressParts.secondary && (
                    <p className="hud-subaddress">{addressParts.secondary}</p>
                )}
            </div>

            {!compactMode && currentItem.observation && (
                <p className="hud-ref">
                    <strong>Ref.:</strong> {currentItem.observation}
                </p>
            )}

            {compactMode ? (
                <div className="hud-outcome-row">
                    <Button variant="primary" size="sm" fullWidth onClick={onOpenNavigation}>
                        <Navigation size={15} /> {navLabel}
                    </Button>
                    <Button
                        variant="success"
                        size="sm"
                        fullWidth
                        className={isConfirmingDone ? 'outcome-btn-confirming' : ''}
                        onClick={handleInteractiveDone}
                    >
                        <Check size={16} strokeWidth={2.7} /> {isConfirmingDone ? 'Entregue!' : 'Entregue'}
                    </Button>
                    <Button variant="danger-soft" size="sm" fullWidth onClick={() => onRequestFail(currentIdx)}>
                        <X size={15} /> Falha
                    </Button>
                </div>
            ) : confirmMode === 'swipe' ? (
                <>
                    <div className="hud-primary-row">
                        <Button variant="primary" size="sm" className="hud-nav-btn" onClick={onOpenNavigation}>
                            <Navigation size={15} /> {navLabel}
                        </Button>
                        <Button
                            variant="danger-soft"
                            size="sm"
                            onClick={() => onRequestFail(currentIdx)}
                            aria-label="Não entregue"
                        >
                            <X size={15} /> Falha
                        </Button>
                        {hasExtraActions && (
                            <Button
                                variant={showExtra ? 'primary' : 'outline'}
                                size="sm"
                                onClick={() => setShowExtra((v) => !v)}
                                aria-label="Mais ações"
                                aria-expanded={showExtra}
                            >
                                <MoreHorizontal size={15} />
                            </Button>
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
                <>
                    <div className="hud-primary-row">
                        <Button variant="primary" size="sm" className="hud-nav-btn" onClick={onOpenNavigation}>
                            <Navigation size={16} /> {navLabel}
                        </Button>
                        {hasExtraActions && (
                            <Button
                                variant={showExtra ? 'primary' : 'outline'}
                                size="sm"
                                onClick={() => setShowExtra((v) => !v)}
                                aria-label="Mais ações"
                                aria-expanded={showExtra}
                            >
                                <MoreHorizontal size={16} />
                            </Button>
                        )}
                    </div>

                    <div className="hud-outcome-row hud-outcome-row-2">
                        <Button
                            variant="success"
                            size="md"
                            fullWidth
                            className={`outcome-btn-done ${isConfirmingDone ? 'outcome-btn-confirming' : ''}`}
                            onClick={handleInteractiveDone}
                        >
                            <Check size={18} strokeWidth={2.7} />
                            {isConfirmingDone ? 'Entregue!' : 'Entregue'}
                        </Button>
                        <Button
                            variant="danger-soft"
                            size="md"
                            fullWidth
                            className="outcome-btn-fail"
                            onClick={() => onRequestFail(currentIdx)}
                        >
                            <X size={17} strokeWidth={2.4} /> Não entregue
                        </Button>
                    </div>
                </>
            )}

            {!compactMode && nextStopPreview && (
                <p className="next-preview-line">
                    <span>Depois:</span> {nextStopPreview}
                </p>
            )}

            {!compactMode && showExtra && (
                <div className="hud-extra-drawer">
                    {isMultiPackageStop && (
                        <StopPackagesPreview
                            items={currentStopItems}
                            stopStatuses={stopStatuses}
                            onMarkItemDone={onMarkItemByIdDone}
                            onRequestItemFail={onRequestItemByIdFail}
                            compact
                        />
                    )}
                    <div className="field-grid-2">
                        {onOpenPackageFinder && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full"
                                onClick={() => {
                                    setShowExtra(false);
                                    onOpenPackageFinder();
                                }}
                            >
                                <Search size={14} /> Achar pacote
                            </button>
                        )}
                        {isMultiPackageStop && pendingInStop > 1 && onMarkStopDone && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full btn-success-soft"
                                onClick={() => onMarkStopDone(currentStopInfo.itemIds)}
                            >
                                <Check size={14} /> Entregar todos ({pendingInStop})
                            </button>
                        )}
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
                        {isMultiPackageStop && pendingInStop > 1 && onRequestStopFail && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full btn-danger-soft"
                                onClick={() => onRequestStopFail(currentStopInfo.itemIds)}
                            >
                                Falha parada ({pendingInStop})
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default MobileMapHud;
