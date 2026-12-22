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
    onOpenAllPoints,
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
    const primaryNavLabel = navApp === 'waze' ? 'Abrir no Waze' : 'Abrir no Google Maps';
    const altNavLabel = navApp === 'waze' ? 'Google Maps' : 'Waze';
    const timeWindowLabel = formatTimeWindow(currentItem);

    return (
        <section className="card active-stop-card" aria-label="Entrega atual">
            <div className="active-stop-head">
                <span className="active-stop-eyebrow tabular-nums">
                    {deliveryCountMode === 'stops' && currentStopInfo
                        ? `Parada ${currentStopInfo.stopOrder} · ${resolvedCount + 1} de ${deliveryStats.total}`
                        : `Entrega ${resolvedCount + 1} de ${deliveryStats.total}`}
                    {remainingKm !== null ? ` · ${remainingKm.toFixed(1).replace('.', ',')} km` : ''}
                    {remainingMin !== null ? ` · ${remainingMin >= 60 ? `${Math.floor(remainingMin / 60)} h ${remainingMin % 60} min` : `${remainingMin} min`}` : ''}
                </span>
                <div className="active-stop-head-right">
                    {hasValidCoords(currentItem) && onFocusStopOnMap && (
                        <button
                            type="button"
                            className="chip-btn"
                            onClick={() => onFocusStopOnMap(currentItem)}
                            title="Ver esta parada no mapa"
                            aria-label="Ver esta parada no mapa"
                        >
                            <MapPin size={11} aria-hidden="true" /> Ver no mapa
                        </button>
                    )}
                    {canUndo && onUndo && (
                        <button type="button" className="chip-btn chip-btn-undo" onClick={onUndo} aria-label="Desfazer última marcação">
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
                            onClick={() => onCopyText(currentItem.trackingCode, 'Código de rastreio copiado.')}
                            title={`Copiar código de rastreio ${currentItem.trackingCode}`}
                            aria-label={`Copiar código de rastreio ${currentItem.trackingCode}`}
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
                        <span className="meta-chip meta-chip-warning" title="Confira o endereço: o ponto pode não estar no lugar exato">Ponto aproximado no mapa</span>
                    )}
                </div>
            )}

            <h2 className="next-stop-address">
                {currentItem.displayAddress || currentItem.address}
            </h2>

            {currentItem.observation && (
                <p className="stop-reference-box">
                    <span>Referência:</span> {currentItem.observation}
                </p>
            )}

            {isMultiPackageStop && (
                <div className="stop-packages-box">
                    <div className="stop-packages-head">
                        <span className="field-label tabular-nums">
                            {currentStopItems.length} pacotes nesta parada · {pendingInCurrentStop} {pendingInCurrentStop === 1 ? 'pendente' : 'pendentes'}
                        </span>
                        {pendingInCurrentStop > 1 && onMarkStopDone && (
                            <button
                                type="button"
                                className="chip-btn"
                                onClick={() => onMarkStopDone(currentStopInfo.itemIds)}
                            >
                                Marcar todos entregues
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
                    <span>1º</span> Abra a navegação → <span>2º</span> Marque como foi a entrega
                </p>
                <Button variant="primary" size="lg" fullWidth onClick={onOpenNavigation}>
                    <Navigation size={17} /> {primaryNavLabel}
                </Button>

                {confirmMode === 'swipe' ? (
                    <>
                        <SwipeConfirmButton
                            key={`swipe-${currentItem.id}`}
                            label="Deslize para marcar entregue"
                            confirmedLabel="Entregue!"
                            onConfirm={completeCurrentDelivery}
                        />
                        <div className="delivery-footer-row">
                            <Button
                                variant="danger-soft"
                                size="sm"
                                onClick={() => onRequestFail(currentIdx)}
                            >
                                <X size={15} aria-hidden="true" /> Não entreguei
                            </Button>

                            <div className="delivery-footer-more">
                                <Button
                                    variant={showMoreActions ? 'primary' : 'outline'}
                                    size="sm"
                                    onClick={() => setShowMoreActions((prev) => !prev)}
                                    aria-expanded={showMoreActions}
                                >
                                    <MoreHorizontal size={15} aria-hidden="true" /> Mais opções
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
                                {isConfirmingDone ? 'Entregue!' : 'Marcar entregue'}
                            </Button>
                            <Button
                                variant="danger-soft"
                                size="lg"
                                fullWidth
                                className="outcome-btn-fail"
                                onClick={() => onRequestFail(currentIdx)}
                            >
                                <X size={18} strokeWidth={2.4} aria-hidden="true" /> Não consegui entregar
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
                            <span className="field-label">Quem recebeu (opcional)</span>
                            <input
                                type="text"
                                className="field-control"
                                value={recipientName}
                                onChange={(e) => setRecipientName(e.target.value)}
                                placeholder="Ex.: portaria ou João"
                                maxLength={100}
                            />
                        </label>
                        <div className="delivery-more-grid">
                            {onOpenAllPoints && (
                                <Button variant="outline" size="sm" fullWidth onClick={onOpenAllPoints}>
                                    <Navigation size={14} /> Todos os pontos no Google Maps
                                </Button>
                            )}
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
                                    <SkipForward size={14} aria-hidden="true" /> Deixar para depois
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
                                    <Crosshair size={14} aria-hidden="true" /> {isLocatingGps ? 'Buscando sua localização...' : 'Ajustar o ponto pelo meu GPS'}
                                </Button>
                            )}
                        </div>
                    </div>
                )}

                {nextStopPreview && (
                    <p className="next-preview-line">
                        <span>A seguir:</span> {nextStopPreview}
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
                        <RotateCcw size={16} aria-hidden="true" /> Começar nova rota
                    </Button>
                    <div className="field-grid-2">
                        {onShareDaySummary && (
                            <Button variant="success-soft" size="sm" fullWidth onClick={onShareDaySummary}>
                                <Share2 size={14} aria-hidden="true" /> Compartilhar resumo no WhatsApp
                            </Button>
                        )}
                        <Button variant="outline" size="sm" fullWidth onClick={onExportExcel}>
                            <Download size={14} aria-hidden="true" /> Baixar planilha Excel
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
