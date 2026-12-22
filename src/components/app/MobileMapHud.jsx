import React, { useEffect, useRef, useState } from 'react';
import {
    Check, ChevronDown, ChevronUp, Crosshair, ExternalLink, MessageCircle,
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
    onOpenAllPoints,
    onShareDaySummary,
    onResetWorkspace
}) => {
    const [extraForStopKey, setExtraForStopKey] = useState(null);
    // Começa enxuto (2 linhas) para deixar a maior parte do mapa livre no celular.
    const [compactMode, setCompactMode] = useState(true);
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
                            {deliveryStats.done} {deliveryStats.done === 1 ? 'entregue' : 'entregues'} · {deliveryStats.failed} {deliveryStats.failed === 1 ? 'não entregue' : 'não entregues'}
                        </span>
                    )}
                </div>
                <div className={onShareDaySummary ? 'field-grid-2' : 'hud-action-grid'} style={!onShareDaySummary ? { gridTemplateColumns: '1fr' } : undefined}>
                    {onShareDaySummary && (
                        <Button variant="success-soft" size="sm" fullWidth onClick={onShareDaySummary}>
                            <Share2 size={15} aria-hidden="true" /> Resumo no WhatsApp
                        </Button>
                    )}
                    <Button variant="primary" size="sm" fullWidth onClick={onResetWorkspace}>
                        <RotateCcw size={15} aria-hidden="true" /> Começar nova rota
                    </Button>
                </div>
            </div>
        );
    }

    const addressParts = formatStopAddressParts(currentItem);
    const isMultiPackageStop = deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1;
    const currentStopKey = currentStopInfo?.stopKey || String(currentItem.id);
    const showExtra = extraForStopKey === currentStopKey;
    const setShowExtra = (next) => {
        setExtraForStopKey((prev) => {
            const isOpen = prev === currentStopKey;
            const resolved = typeof next === 'function' ? next(isOpen) : Boolean(next);
            return resolved ? currentStopKey : null;
        });
    };
    const pendingInStop = currentStopProgress?.pending ?? 0;
    const whatsappUrl = buildWhatsAppDeliveryUrl(currentItem);
    const hasExtraActions = canSkipCurrent || isMultiPackageStop || Boolean(whatsappUrl) || Boolean(onSnapStopToGps) || Boolean(onOpenPackageFinder) || Boolean(onOpenAllPoints);
    const navLabel = navApp === 'waze' ? 'Abrir no Waze' : 'Abrir no Google Maps';
    const navLabelShort = navApp === 'waze' ? 'Waze' : 'Maps';

    const toggleCompactMode = () => {
        setCompactMode((wasCompact) => {
            if (!wasCompact) setExtraForStopKey(null);
            return !wasCompact;
        });
    };

    return (
        <div className={`hud-card ${compactMode ? 'hud-card-compact' : ''}`} role="region" aria-label="Próxima entrega no mapa">
            <button
                type="button"
                className="hud-sheet-handle"
                onClick={toggleCompactMode}
                aria-label={compactMode ? 'Expandir detalhes da entrega' : 'Recolher detalhes da entrega'}
                aria-expanded={!compactMode}
            >
                <span className="hud-sheet-grip" aria-hidden="true" />
            </button>

            <div className="hud-head">
                <div className="hud-head-left">
                    <span className="hud-title tabular-nums">
                        {deliveryCountMode === 'stops' && currentStopInfo
                            ? `Parada ${currentStopInfo.stopOrder}`
                            : `Entrega ${currentIdx}`}
                    </span>
                    {!compactMode && <TrackingCodeChip code={currentItem.trackingCode} onCopy={onCopyText} compact />}
                    {!compactMode && currentItem.cargoZone && (
                        <span className="meta-chip meta-chip-info">
                            <Package size={10} aria-hidden="true" /> {currentItem.cargoZone}
                        </span>
                    )}
                    {compactMode && isMultiPackageStop && (
                        <span className="hud-meta tabular-nums">
                            · {currentStopProgress?.done > 0
                                ? `${currentStopProgress.done}/${currentStopProgress.total} pct`
                                : `${currentStopInfo.packageCount} pct`}
                        </span>
                    )}
                </div>
                <div className="hud-head-right">
                    {canUndo && onUndo && (
                        <button type="button" className="chip-btn chip-btn-undo" onClick={onUndo} aria-label="Desfazer última marcação">
                            <RotateCcw size={10} aria-hidden="true" /> Desfazer
                        </button>
                    )}
                    {!compactMode && isMultiPackageStop && (
                        <span className="hud-meta tabular-nums">
                            {currentStopProgress
                                ? `${currentStopProgress.done} de ${currentStopProgress.total} pacotes`
                                : `${currentStopInfo.packageCount} ${currentStopInfo.packageCount === 1 ? 'pacote' : 'pacotes'}`}
                        </span>
                    )}
                    <button
                        type="button"
                        className="hud-toggle-btn"
                        onClick={toggleCompactMode}
                        aria-label={compactMode ? 'Mostrar detalhes da entrega' : 'Recolher detalhes da entrega'}
                        aria-expanded={!compactMode}
                        title={compactMode ? 'Ver mais' : 'Recolher'}
                    >
                        {compactMode ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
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
                    <strong>Referência:</strong> {currentItem.observation}
                </p>
            )}

            {compactMode ? (
                <div className="hud-compact-actions">
                    <Button variant="primary" size="sm" className="hud-compact-nav" onClick={onOpenNavigation} aria-label={navLabel}>
                        <Navigation size={15} aria-hidden="true" /> {navLabelShort}
                    </Button>
                    <Button
                        variant="success"
                        size="sm"
                        className={`hud-compact-done ${isConfirmingDone ? 'outcome-btn-confirming' : ''}`}
                        onClick={handleInteractiveDone}
                    >
                        <Check size={16} strokeWidth={2.7} aria-hidden="true" /> {isConfirmingDone ? 'Feito!' : 'Entreguei'}
                    </Button>
                    <Button
                        variant="danger-soft"
                        size="sm"
                        className="hud-compact-icon-btn"
                        onClick={() => onRequestFail(currentIdx)}
                        aria-label="Não entreguei"
                        title="Não entreguei"
                    >
                        <X size={16} strokeWidth={2.4} aria-hidden="true" />
                    </Button>
                    {hasExtraActions && (
                        <Button
                            variant="outline"
                            size="sm"
                            className="hud-compact-icon-btn"
                            onClick={() => {
                                setCompactMode(false);
                                setShowExtra(true);
                            }}
                            aria-label="Mais opções desta entrega"
                            title="Mais opções"
                        >
                            <MoreHorizontal size={16} aria-hidden="true" />
                        </Button>
                    )}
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
                        >
                            <X size={15} aria-hidden="true" /> Não entreguei
                        </Button>
                        {hasExtraActions && (
                            <Button
                                variant={showExtra ? 'primary' : 'outline'}
                                size="sm"
                                onClick={() => setShowExtra((v) => !v)}
                                aria-label="Mais opções desta entrega"
                                aria-expanded={showExtra}
                            >
                                <MoreHorizontal size={15} aria-hidden="true" />
                            </Button>
                        )}
                    </div>

                    <SwipeConfirmButton
                        key={`hud-swipe-${currentItem.id}`}
                        compact
                        label="Deslize: entreguei"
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
                                aria-label="Mais opções desta entrega"
                                aria-expanded={showExtra}
                            >
                                <MoreHorizontal size={16} aria-hidden="true" />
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
                            {isConfirmingDone ? 'Entregue!' : 'Entreguei'}
                        </Button>
                        <Button
                            variant="danger-soft"
                            size="md"
                            fullWidth
                            className="outcome-btn-fail"
                            onClick={() => onRequestFail(currentIdx)}
                        >
                            <X size={17} strokeWidth={2.4} aria-hidden="true" /> Não entreguei
                        </Button>
                    </div>
                </>
            )}

            {!compactMode && nextStopPreview && (
                <p className="next-preview-line">
                    <span>A seguir:</span> {nextStopPreview}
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
                        {onOpenAllPoints && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full"
                                onClick={() => {
                                    setShowExtra(false);
                                    onOpenAllPoints();
                                }}
                            >
                                <ExternalLink size={14} aria-hidden="true" /> Maps / KML
                            </button>
                        )}
                        {onOpenPackageFinder && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full"
                                onClick={() => {
                                    setShowExtra(false);
                                    onOpenPackageFinder();
                                }}
                            >
                                <Search size={14} aria-hidden="true" /> Achar pacote
                            </button>
                        )}
                        {isMultiPackageStop && pendingInStop > 1 && onMarkStopDone && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full btn-success-soft"
                                onClick={() => onMarkStopDone(currentStopInfo.itemIds)}
                            >
                                <Check size={14} aria-hidden="true" /> Todos entregues ({pendingInStop})
                            </button>
                        )}
                        {canSkipCurrent && onPostponeStop && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full"
                                onClick={() => onPostponeStop(currentIdx, 2)}
                            >
                                <SkipForward size={14} aria-hidden="true" /> Deixar para depois
                            </button>
                        )}
                        {canSkipCurrent && (
                            <button
                                type="button"
                                className="btn btn-ghost btn-sm btn-full"
                                onClick={() => onSkipToEnd(currentIdx)}
                            >
                                <SkipForward size={14} aria-hidden="true" /> Deixar para o fim
                            </button>
                        )}
                        {onSnapStopToGps && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full"
                                disabled={isLocatingGps}
                                onClick={() => onSnapStopToGps(isMultiPackageStop ? currentStopInfo.itemIds : [currentItem.id])}
                            >
                                <Crosshair size={14} aria-hidden="true" /> {isLocatingGps ? 'Buscando GPS...' : 'Ajustar pelo meu GPS'}
                            </button>
                        )}
                        {whatsappUrl && (
                            <a
                                href={whatsappUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn-outline btn-sm btn-full"
                            >
                                <MessageCircle size={14} aria-hidden="true" /> Falar no WhatsApp
                            </a>
                        )}
                        {isMultiPackageStop && pendingInStop > 1 && onRequestStopFail && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full btn-danger-soft"
                                onClick={() => onRequestStopFail(currentStopInfo.itemIds)}
                            >
                                Não entreguei ({pendingInStop})
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default MobileMapHud;
