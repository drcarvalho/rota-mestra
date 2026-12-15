import React, { useEffect, useRef, useState } from 'react';
import {
    Check, CheckCircle2, ChevronDown, ChevronUp, Clock,
    Copy, Crosshair, Download, MapPin, MoreHorizontal, Navigation, Package,
    RotateCcw, Share2, SkipForward, X
} from 'lucide-react';
import Button from '../ui/Button';
import SwipeConfirmButton from '../ui/SwipeConfirmButton';
import StopPackagesPreview from './StopPackagesPreview';
import { formatTimeWindow, hasValidCoords } from '../../utils/navigation';

const ActiveStopCardBody = ({
    currentItem,
    currentIdx,
    stopStatuses = {},
    deliveryStats,
    remainingKm,
    remainingMin,
    nextStopPreview,
    navApp = 'maps',
    confirmMode = 'tap',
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
    onFocusStopOnMap,
    onCopyText,
    onOpenNavigation,
    onOpenAlternativeNav
}) => {
    const [showMoreActions, setShowMoreActions] = useState(false);
    const [recipientName, setRecipientName] = useState('');
    const [confirmingId, setConfirmingId] = useState(null);
    const confirmTimerRef = useRef(null);

    useEffect(() => () => {
        if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    }, []);

    const isConfirmingDone = confirmingId !== null && confirmingId === currentItem?.id;

    const completeCurrentDelivery = () => {
        const cleanRecipient = recipientName.trim();
        onMarkDone(currentIdx, cleanRecipient ? { recipient: cleanRecipient } : '');
    };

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
            completeCurrentDelivery();
        }, 170);
    };

    const canSkip = deliveryStats.pending > 1 && currentIdx > 0;
    const resolvedCount = deliveryStats.done + deliveryStats.failed;
    const isMultiPackageStop = deliveryCountMode === 'stops' && currentStopItems.length > 1;
    const pendingInCurrentStop = isMultiPackageStop
        ? currentStopItems.filter((pkg) => (stopStatuses[String(pkg.id)] || 'pending') === 'pending').length
        : 1;
    const primaryNavLabel = navApp === 'waze' ? 'Abrir no Waze' : 'Abrir no Maps';
    const altNavLabel = navApp === 'waze' ? 'Google Maps' : 'Waze';
    const timeWindowLabel = formatTimeWindow(currentItem);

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
                <div className="active-stop-head-right">
                    {hasValidCoords(currentItem) && onFocusStopOnMap && (
                        <button
                            type="button"
                            className="chip-btn"
                            onClick={() => onFocusStopOnMap(currentItem)}
                            title="Focar no mapa"
                        >
                            <MapPin size={11} aria-hidden="true" /> Mapa
                        </button>
                    )}
                    {canUndo && onUndo && (
                        <button type="button" className="chip-btn chip-btn-undo" onClick={onUndo}>
                            <RotateCcw size={10} aria-hidden="true" /> Desfazer
                        </button>
                    )}
                </div>
            </div>

            {(currentItem.trackingCode || currentItem.cargoZone || timeWindowLabel || currentItem.geocodeMeta?.approximate) && (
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
                    {currentItem.cargoZone && (
                        <span className="meta-chip meta-chip-info">
                            <Package size={11} aria-hidden="true" /> {currentItem.cargoZone}
                        </span>
                    )}
                    {timeWindowLabel && (
                        <span className="meta-chip tabular-nums">
                            <Clock size={11} aria-hidden="true" /> {timeWindowLabel}
                        </span>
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
                    <StopPackagesPreview
                        items={currentStopItems}
                        stopStatuses={stopStatuses}
                        onMarkItemDone={onMarkItemByIdDone}
                        onRequestItemFail={onRequestItemByIdFail}
                    />
                </div>
            )}

            <div className="active-stop-actions">
                <p className="delivery-step-hint">
                    <span>1º</span> Abra o GPS → <span>2º</span> Marque o resultado
                </p>
                <Button variant="primary" size="lg" fullWidth onClick={onOpenNavigation}>
                    <Navigation size={17} /> {primaryNavLabel}
                </Button>

                {confirmMode === 'swipe' ? (
                    <>
                        <SwipeConfirmButton
                            key={`swipe-${currentItem.id}`}
                            label="Deslize para entregar"
                            confirmedLabel="Entregue!"
                            onConfirm={completeCurrentDelivery}
                        />
                        <div className="delivery-footer-row">
                            <Button
                                variant="danger-soft"
                                size="sm"
                                onClick={() => onRequestFail(currentIdx)}
                            >
                                <X size={15} /> Não entregue
                            </Button>

                            <div className="delivery-footer-more">
                                <Button
                                    variant={showMoreActions ? 'primary' : 'outline'}
                                    size="sm"
                                    onClick={() => setShowMoreActions((prev) => !prev)}
                                    aria-expanded={showMoreActions}
                                >
                                    <MoreHorizontal size={15} /> Mais
                                    {showMoreActions ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                </Button>
                            </div>
                        </div>
                    </>
                ) : (
                    <>
                        <div className="delivery-outcome-row">
                            <Button
                                variant="success"
                                size="lg"
                                fullWidth
                                className={`outcome-btn-done ${isConfirmingDone ? 'outcome-btn-confirming' : ''}`}
                                onClick={handleInteractiveDone}
                            >
                                <Check size={19} strokeWidth={2.7} />
                                {isConfirmingDone ? 'Entregue!' : 'Entregue'}
                            </Button>
                            <Button
                                variant="danger-soft"
                                size="lg"
                                fullWidth
                                className="outcome-btn-fail"
                                onClick={() => onRequestFail(currentIdx)}
                            >
                                <X size={18} strokeWidth={2.4} /> Não entregue
                            </Button>
                        </div>
                        <div className="delivery-footer-row delivery-footer-row-end">
                            <Button
                                variant={showMoreActions ? 'primary' : 'outline'}
                                size="sm"
                                onClick={() => setShowMoreActions((prev) => !prev)}
                                aria-expanded={showMoreActions}
                            >
                                <MoreHorizontal size={15} /> Mais opções
                                {showMoreActions ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                            </Button>
                        </div>
                    </>
                )}

                {showMoreActions && (
                    <div className="delivery-more-drawer">
                        <label className="field-group" style={{ marginBottom: '0.45rem' }}>
                            <span className="field-label">Recebedor / comprovante (opcional)</span>
                            <input
                                type="text"
                                className="field-control"
                                value={recipientName}
                                onChange={(e) => setRecipientName(e.target.value)}
                                placeholder="Ex.: Portaria / João"
                                maxLength={100}
                            />
                        </label>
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

                {nextStopPreview && (
                    <p className="next-preview-line">
                        <span>Depois:</span> {nextStopPreview}
                    </p>
                )}
            </div>
        </section>
    );
};

const ActiveDeliveryCard = (props) => {
    const {
        currentItem,
        deliveryStats,
        canUndo = false,
        onUndo,
        onExportExcel,
        onShareDaySummary,
        onResetWorkspace
    } = props;

    if (!currentItem) {
        return (
            <section className="card finished-card">
                <div className="finished-icon" aria-hidden="true">
                    <CheckCircle2 size={28} />
                </div>
                <h2 className="panel-heading">Rota concluída</h2>
                <div className="metric-strip metric-strip-2">
                    <div className="metric-cell">
                        <span className="metric-value metric-value-success tabular-nums">{deliveryStats.done}</span>
                        <span className="metric-label">Entregues</span>
                    </div>
                    <div className="metric-cell">
                        <span className="metric-value metric-value-danger tabular-nums">{deliveryStats.failed}</span>
                        <span className="metric-label">Não entregues</span>
                    </div>
                </div>
                <div className="finished-actions">
                    <Button variant="primary" size="lg" fullWidth onClick={onResetWorkspace}>
                        <RotateCcw size={16} /> Nova rota
                    </Button>
                    <div className="field-grid-2">
                        {onShareDaySummary && (
                            <Button variant="success-soft" size="sm" fullWidth onClick={onShareDaySummary}>
                                <Share2 size={14} /> WhatsApp
                            </Button>
                        )}
                        <Button variant="outline" size="sm" fullWidth onClick={onExportExcel}>
                            <Download size={14} /> Excel
                        </Button>
                    </div>
                    {canUndo && onUndo && (
                        <Button variant="outline" size="sm" fullWidth onClick={onUndo}>
                            <RotateCcw size={14} /> Desfazer última ação
                        </Button>
                    )}
                </div>
            </section>
        );
    }

    return <ActiveStopCardBody key={currentItem.id} {...props} />;
};

export default ActiveDeliveryCard;
