import React, { useRef, useState } from 'react';
import {
    Check, CheckCircle2, ChevronDown, ChevronUp, ChevronsRight,
    Copy, Crosshair, Download, Maximize2, MoreHorizontal, Navigation,
    RotateCcw, SkipForward, X
} from 'lucide-react';
import Button from '../ui/Button';

const SwipeConfirmButton = ({ onConfirm, label = 'Deslize para entregar', confirmedLabel = 'Entregue!' }) => {
    const trackRef = useRef(null);
    const draggingRef = useRef(false);
    const startXRef = useRef(0);
    const maxOffsetRef = useRef(0);
    const [offset, setOffset] = useState(0);
    const [isDragging, setIsDragging] = useState(false);
    const [confirmed, setConfirmed] = useState(false);

    const handlePointerDown = (e) => {
        if (confirmed || !trackRef.current) return;
        const rect = trackRef.current.getBoundingClientRect();
        maxOffsetRef.current = Math.max(0, rect.width - 52);
        startXRef.current = e.clientX;
        draggingRef.current = true;
        setIsDragging(true);
        try {
            e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
            // noop
        }
    };

    const handlePointerMove = (e) => {
        if (!draggingRef.current || confirmed) return;
        const dx = Math.max(0, Math.min(maxOffsetRef.current, e.clientX - startXRef.current));
        setOffset(dx);
    };

    const finishDrag = () => {
        if (!draggingRef.current) return;
        draggingRef.current = false;
        setIsDragging(false);
        const max = maxOffsetRef.current;
        if (max > 0 && offset >= max * 0.72) {
            setOffset(max);
            setConfirmed(true);
            setTimeout(() => {
                onConfirm?.();
            }, 180);
        } else {
            setOffset(0);
        }
    };

    const progress = maxOffsetRef.current > 0 ? Math.min(1, offset / maxOffsetRef.current) : 0;

    return (
        <div
            ref={trackRef}
            className={`swipe-track ${confirmed ? 'swipe-track-confirmed' : ''}`}
            role="button"
            tabIndex={0}
            aria-label={label}
            onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onConfirm?.();
                }
            }}
        >
            <div className="swipe-fill" style={{ width: `${Math.round(progress * 100)}%` }} />
            <span className="swipe-label" style={{ opacity: confirmed ? 1 : Math.max(0.25, 1 - progress * 1.1) }}>
                {confirmed ? confirmedLabel : label}
            </span>
            <div
                className={`swipe-thumb ${isDragging ? 'swipe-thumb-dragging' : ''}`}
                style={{ transform: `translateX(${offset}px)` }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={finishDrag}
                onPointerCancel={finishDrag}
            >
                {confirmed ? <Check size={20} strokeWidth={3} /> : <ChevronsRight size={20} />}
            </div>
        </div>
    );
};

const ActiveDeliveryCard = ({
    currentItem,
    currentIdx,
    stopStatuses = {},
    deliveryStats,
    deliveryProgressPercent,
    remainingKm,
    remainingMin,
    isMobile,
    navApp = 'maps',
    confirmMode = 'swipe',
    deliveryCountMode,
    currentStopInfo,
    currentStopItems = [],
    canUndo = false,
    isLocatingGps = false,
    onUndo,
    onMarkDone,
    onRequestFail,
    onMarkItemByIdDone,
    onRequestItemByIdFail,
    onMarkStopDone,
    onSkipToEnd,
    onPostponeStop,
    onSnapStopToGps,
    onCopyText,
    onOpenDriverMode,
    onOpenNavigation,
    onOpenAlternativeNav,
    onExportExcel,
    onResetWorkspace
}) => {
    const [showMoreActions, setShowMoreActions] = useState(false);

    const canSkip = deliveryStats.pending > 1 && currentIdx > 0;
    const resolvedCount = deliveryStats.done + deliveryStats.failed;
    const isMultiPackageStop = deliveryCountMode === 'stops' && currentStopItems.length > 1;
    const pendingInCurrentStop = isMultiPackageStop
        ? currentStopItems.filter((pkg) => (stopStatuses[String(pkg.id)] || 'pending') === 'pending').length
        : 1;
    const primaryNavLabel = navApp === 'waze' ? 'Abrir no Waze' : 'Abrir no Maps';
    const altNavLabel = navApp === 'waze' ? 'Google Maps' : 'Waze';

    if (!currentItem) {
        return (
            <section className="card finished-card">
                <div className="finished-icon" aria-hidden="true">
                    <CheckCircle2 size={26} />
                </div>
                <h2 className="panel-heading">Rota concluída</h2>
                <p className="clean-muted tabular-nums">
                    {deliveryStats.done} entregue(s) · {deliveryStats.failed} não entregue(s)
                </p>
                <div className="finished-actions">
                    <Button variant="primary" size="lg" fullWidth onClick={onResetWorkspace}>
                        <RotateCcw size={16} /> Nova rota
                    </Button>
                    <div className="field-grid-2">
                        <Button variant="outline" size="sm" fullWidth onClick={onExportExcel}>
                            <Download size={14} /> Exportar Excel
                        </Button>
                        {canUndo && onUndo && (
                            <Button variant="outline" size="sm" fullWidth onClick={onUndo}>
                                <RotateCcw size={14} /> Desfazer
                            </Button>
                        )}
                    </div>
                </div>
            </section>
        );
    }

    return (
        <section className="card active-stop-card" aria-label="Entrega atual">
            <div className="active-stop-head">
                <span className="active-stop-eyebrow tabular-nums">
                    {deliveryCountMode === 'stops' && currentStopInfo
                        ? `Parada ${currentStopInfo.stopOrder} · ${resolvedCount + 1}/${deliveryStats.total}`
                        : `Entrega ${resolvedCount + 1} de ${deliveryStats.total}`}
                    {remainingKm !== null ? ` · ${remainingKm.toFixed(1)} km` : ''}
                    {remainingMin !== null ? ` · ${remainingMin} min` : ''}
                </span>
                <span className="active-stop-pct tabular-nums">{deliveryProgressPercent}%</span>
            </div>

            <div className="progress-track" role="progressbar" aria-valuenow={deliveryProgressPercent} aria-valuemin={0} aria-valuemax={100}>
                <div className="progress-fill progress-fill-success" style={{ width: `${deliveryProgressPercent}%` }} />
            </div>

            {(currentItem.trackingCode || currentItem.geocodeMeta?.approximate) && (
                <div className="meta-chip-row">
                    {currentItem.trackingCode && (
                        <button
                            type="button"
                            className="code-chip tabular-nums"
                            onClick={() => onCopyText(currentItem.trackingCode, 'Código copiado.')}
                        >
                            <span>{currentItem.trackingCode}</span>
                            <Copy size={11} aria-hidden="true" />
                        </button>
                    )}
                    {currentItem.geocodeMeta?.approximate && (
                        <span className="meta-chip meta-chip-warning">Pino aproximado</span>
                    )}
                </div>
            )}

            <h2 className="next-stop-address">
                {currentItem.displayAddress || currentItem.address}
            </h2>

            {currentItem.observation && (
                <p className="stop-reference-box">
                    <span>Ref.:</span> {currentItem.observation}
                </p>
            )}

            {isMultiPackageStop && (
                <div className="stop-packages-box">
                    <div className="stop-packages-head">
                        <span className="field-label tabular-nums">
                            {currentStopItems.length} pacotes nesta parada ({pendingInCurrentStop} pendente(s))
                        </span>
                        {pendingInCurrentStop > 1 && onMarkStopDone && (
                            <button
                                type="button"
                                className="chip-btn"
                                onClick={() => onMarkStopDone(currentStopInfo.itemIds)}
                            >
                                Entregar todos
                            </button>
                        )}
                    </div>
                    <div className="stop-packages-list">
                        {currentStopItems.map((pkg) => {
                            const st = stopStatuses[String(pkg.id)] || 'pending';
                            const isResolved = st === 'done' || st === 'failed';
                            return (
                                <div key={pkg.id} className={`stop-package-row ${isResolved ? 'stop-package-row-resolved' : ''}`}>
                                    <span className="stop-package-code tabular-nums">
                                        {pkg.trackingCode || pkg.recipientName || 'Pacote'}
                                    </span>
                                    <div className="stop-package-actions">
                                        {st === 'pending' ? (
                                            <>
                                                <button
                                                    type="button"
                                                    className="mini-action-btn mini-action-done"
                                                    onClick={() => onMarkItemByIdDone?.(pkg.id)}
                                                    aria-label="Entregue"
                                                >
                                                    <Check size={13} />
                                                </button>
                                                <button
                                                    type="button"
                                                    className="mini-action-btn mini-action-fail"
                                                    onClick={() => onRequestItemByIdFail?.(pkg.id)}
                                                    aria-label="Falha"
                                                >
                                                    <X size={13} />
                                                </button>
                                            </>
                                        ) : (
                                            <span className={`mini-status-pill ${st === 'done' ? 'mini-status-done' : 'mini-status-fail'}`}>
                                                {st === 'done' ? 'Entregue' : 'Falha'}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            <div className="active-stop-actions">
                <Button variant="primary" size="lg" fullWidth onClick={onOpenNavigation}>
                    <Navigation size={17} /> {primaryNavLabel}
                </Button>

                {confirmMode === 'swipe' ? (
                    <SwipeConfirmButton
                        key={`swipe-${currentItem.id}`}
                        label="Deslize para entregar"
                        confirmedLabel="Entregue!"
                        onConfirm={() => onMarkDone(currentIdx)}
                    />
                ) : (
                    <Button variant="success" size="lg" fullWidth onClick={() => onMarkDone(currentIdx)}>
                        <Check size={18} /> Entregue
                    </Button>
                )}

                <div className="delivery-footer-row">
                    <Button
                        variant="ghost"
                        size="sm"
                        className="btn-text-danger"
                        onClick={() => onRequestFail(currentIdx)}
                    >
                        <X size={15} /> Não entregue
                    </Button>

                    <div className="delivery-footer-more">
                        {isMobile && (
                            <Button variant="ghost" size="sm" onClick={onOpenDriverMode}>
                                <Maximize2 size={14} /> Mapa
                            </Button>
                        )}
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setShowMoreActions((prev) => !prev)}
                            aria-expanded={showMoreActions}
                        >
                            <MoreHorizontal size={15} /> Mais
                            {showMoreActions ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </Button>
                    </div>
                </div>

                {showMoreActions && (
                    <div className="delivery-more-drawer">
                        <div className="delivery-more-grid">
                            {onOpenAlternativeNav && (
                                <Button variant="outline" size="sm" fullWidth onClick={onOpenAlternativeNav}>
                                    <Navigation size={14} /> Abrir no {altNavLabel}
                                </Button>
                            )}
                            <Button
                                variant="outline"
                                size="sm"
                                fullWidth
                                onClick={() => onCopyText(currentItem.address, 'Endereço copiado.')}
                            >
                                <Copy size={14} /> Copiar endereço
                            </Button>
                            {canSkip && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    fullWidth
                                    onClick={() => (onPostponeStop ? onPostponeStop(currentIdx, 2) : onSkipToEnd(currentIdx))}
                                >
                                    <SkipForward size={14} /> Fazer depois
                                </Button>
                            )}
                            {onSnapStopToGps && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    fullWidth
                                    disabled={isLocatingGps}
                                    onClick={() => onSnapStopToGps(isMultiPackageStop ? currentStopInfo.itemIds : [currentItem.id])}
                                >
                                    <Crosshair size={14} /> Corrigir pino GPS
                                </Button>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
};

export default ActiveDeliveryCard;
