import React, { useState } from 'react';
import {
    Bookmark,
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Clock,
    Copy,
    Download,
    List,
    MapPin,
    Maximize2,
    MoreHorizontal,
    Navigation,
    RotateCcw,
    SkipForward,
    X
} from 'lucide-react';
import Button from '../ui/Button';
import SwipeConfirmButton from '../ui/SwipeConfirmButton';
import {
    formatStopAddressParts,
    formatTimeWindow,
    pluralize
} from '../../utils/navigation';

const ActiveDeliveryCard = ({
    currentItem,
    currentIdx,
    deliveryStats,
    deliveryProgressPercent,
    optimizedKm,
    optimizedMin,
    routeObjectiveLabel,
    upcomingStops,
    isMobile,
    navApp = 'maps',
    confirmMode = 'swipe',
    deliveryCountMode = 'packages',
    currentStopInfo = null,
    currentStopProgress = null,
    onMarkDone,
    onRequestFail,
    onMarkStopDone,
    onRequestStopFail,
    onSkipToEnd,
    onCopyText,
    onOpenDriverMode,
    onOpenNavigation,
    onOpenAlternativeNav,
    onOpenSingleStopMaps,
    pendingMapsBlocks = [],
    onOpenMapBlock,
    onOpenStopList,
    onExportExcel,
    onSaveHistory,
    onResetWorkspace
}) => {
    const [showMoreActions, setShowMoreActions] = useState(false);

    const canSkip = deliveryStats.pending > 1 && currentIdx > 0;
    const resolvedCount = deliveryStats.done + deliveryStats.failed;
    const nextQueue = upcomingStops.filter(({ idx }) => idx !== currentIdx).slice(0, 3);
    const primaryMapsStopCount = pendingMapsBlocks[0]?.stopCount || 1;

    const addressParts = formatStopAddressParts(currentItem);
    const timeWindowLabel = formatTimeWindow(currentItem);
    const isMultiPackageStop = deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1;
    const pendingInCurrentStop = currentStopProgress?.pending ?? 0;

    const primaryNavLabel = navApp === 'waze'
        ? 'Navegar · Waze'
        : (primaryMapsStopCount > 1 ? `Navegar · Maps (${primaryMapsStopCount})` : 'Navegar · Maps');
    const altNavLabel = navApp === 'waze' ? 'Abrir no Maps' : 'Abrir no Waze';

    return (
        <>
            <div className="metric-strip metric-strip-3" aria-label="Resumo da rota ativa">
                <div className="metric-cell">
                    <span className="metric-value tabular-nums">
                        {deliveryStats.pending}
                    </span>
                    <span className="metric-label">Restantes</span>
                </div>
                <div className="metric-cell">
                    <span className="metric-value tabular-nums">
                        {optimizedKm !== null ? `${optimizedKm.toFixed(1)} km` : '--'}
                    </span>
                    <span className="metric-label">Distância</span>
                </div>
                <div className="metric-cell">
                    <span className="metric-value tabular-nums">
                        {optimizedMin !== null ? `${optimizedMin} min` : '--'}
                    </span>
                    <span className="metric-label">Estimado</span>
                </div>
            </div>

            {!currentItem ? (
                <section className="card finished-card">
                    <div className="finished-icon" aria-hidden="true">
                        <CheckCircle2 size={24} />
                    </div>
                    <h2 className="panel-heading">Rota concluída</h2>
                    <p className="clean-muted">
                        Todas as entregas foram finalizadas ({routeObjectiveLabel.toLowerCase()}).
                    </p>
                    <div className="metric-strip metric-strip-2">
                        <div className="metric-cell">
                            <span className="metric-value metric-value-success tabular-nums">{deliveryStats.done}</span>
                            <span className="metric-label">Concluídas</span>
                        </div>
                        <div className="metric-cell">
                            <span className="metric-value metric-value-danger tabular-nums">{deliveryStats.failed}</span>
                            <span className="metric-label">Não entregues</span>
                        </div>
                    </div>
                    <div className="finished-actions">
                        <div className="field-grid-2">
                            <Button variant="primary" size="sm" fullWidth onClick={onExportExcel}>
                                <Download size={14} /> Exportar Excel
                            </Button>
                            <Button variant="outline" size="sm" fullWidth onClick={onSaveHistory}>
                                <Bookmark size={14} /> Salvar histórico
                            </Button>
                        </div>
                        <Button variant="ghost" size="sm" fullWidth onClick={onResetWorkspace}>
                            <RotateCcw size={14} /> Iniciar nova rota
                        </Button>
                    </div>
                </section>
            ) : (
                <section className="card active-stop-card" aria-label="Entrega atual">
                    <div className="active-stop-head">
                        <span className="active-stop-eyebrow tabular-nums">
                            {deliveryCountMode === 'stops' && currentStopInfo
                                ? `Parada ${currentStopInfo.stopOrder} · ${resolvedCount + 1}/${deliveryStats.total}`
                                : `Entrega ${resolvedCount + 1} de ${deliveryStats.total}`}
                        </span>
                        <span className="active-stop-pct tabular-nums">
                            {deliveryStats.done}/{deliveryStats.total} · {deliveryProgressPercent}%
                        </span>
                    </div>

                    <div
                        className="progress-track"
                        role="progressbar"
                        aria-valuenow={deliveryProgressPercent}
                        aria-valuemin={0}
                        aria-valuemax={100}
                    >
                        <div className="progress-fill progress-fill-success" style={{ width: `${deliveryProgressPercent}%` }} />
                    </div>

                    {(currentItem.trackingCode || isMultiPackageStop || timeWindowLabel || currentItem.geocodeMeta?.approximate) && (
                        <div className="meta-chip-row">
                            {currentItem.trackingCode && (
                                <button
                                    type="button"
                                    className="code-chip tabular-nums"
                                    onClick={() => onCopyText(currentItem.trackingCode, 'Código copiado.')}
                                    title="Copiar código"
                                >
                                    <span>{currentItem.trackingCode}</span>
                                    <Copy size={11} aria-hidden="true" />
                                </button>
                            )}
                            {isMultiPackageStop && (
                                <span className="meta-chip meta-chip-info tabular-nums">
                                    {pluralize(currentStopInfo.packageCount, 'pacote')}
                                    {currentStopProgress ? ` (${currentStopProgress.done}/${currentStopProgress.total})` : ''}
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

                    <div className="stop-address-block">
                        {addressParts.recipient && (
                            <p className="stop-recipient">{addressParts.recipient}</p>
                        )}
                        <h2 className="next-stop-address">{addressParts.primary}</h2>
                        {(addressParts.secondary || currentItem.zipCode) && (
                            <p className="next-stop-sub tabular-nums">
                                {[addressParts.secondary, currentItem.zipCode ? `CEP ${currentItem.zipCode}` : ''].filter(Boolean).join(' · ')}
                            </p>
                        )}
                    </div>

                    {currentItem.observation && (
                        <p className="stop-reference-box">
                            <MapPin size={14} style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
                            <span>
                                <span>Ref.:</span> {currentItem.observation}
                            </span>
                        </p>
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
                            <Button
                                variant="success"
                                size="lg"
                                fullWidth
                                onClick={() => onMarkDone(currentIdx)}
                            >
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
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        fullWidth
                                        onClick={() => onCopyText(currentItem.address, 'Endereço copiado.')}
                                    >
                                        <Copy size={14} /> Copiar endereço
                                    </Button>
                                    {onOpenAlternativeNav && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            fullWidth
                                            onClick={onOpenAlternativeNav}
                                        >
                                            <Navigation size={14} /> {altNavLabel}
                                        </Button>
                                    )}
                                    {navApp === 'maps' && primaryMapsStopCount > 1 && onOpenSingleStopMaps && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            fullWidth
                                            onClick={onOpenSingleStopMaps}
                                        >
                                            <Navigation size={14} /> Só próxima
                                        </Button>
                                    )}
                                    {canSkip && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            fullWidth
                                            onClick={() => onSkipToEnd(currentIdx)}
                                        >
                                            <SkipForward size={14} /> Pular parada
                                        </Button>
                                    )}
                                </div>

                                {isMultiPackageStop && pendingInCurrentStop > 1 && onMarkStopDone && onRequestStopFail && (
                                    <div className="delivery-more-grid">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            fullWidth
                                            onClick={() => onMarkStopDone(currentStopInfo.itemIds)}
                                        >
                                            <Check size={14} /> Toda parada ({currentStopInfo.packageCount})
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            fullWidth
                                            className="btn-danger-soft"
                                            onClick={() => onRequestStopFail(currentStopInfo.itemIds)}
                                        >
                                            <X size={14} /> Falha parada
                                        </Button>
                                    </div>
                                )}

                                {pendingMapsBlocks.length > 1 && (
                                    <div className="maps-blocks-grid" aria-label="Blocos de rota no Google Maps">
                                        {pendingMapsBlocks.map((block) => (
                                            <Button
                                                key={`active-maps-block-${block.index}`}
                                                variant="outline"
                                                size="sm"
                                                className="maps-block-btn tabular-nums"
                                                onClick={() => onOpenMapBlock?.(block.url)}
                                            >
                                                Maps {block.fromOrder}–{block.toOrder}
                                            </Button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </section>
            )}

            {nextQueue.length > 0 && (
                <section className="card upcoming-card">
                    <div className="upcoming-head">
                        <h3 className="settings-group-label">Na sequência</h3>
                        {onOpenStopList ? (
                            <button type="button" className="chip-btn tabular-nums" onClick={onOpenStopList}>
                                <List size={12} style={{ marginRight: '4px', verticalAlign: '-1px' }} aria-hidden="true" />
                                Ver lista (+{deliveryStats.pending - 1})
                            </button>
                        ) : (
                            <span className="clean-muted tabular-nums">+{deliveryStats.pending - 1} restante(s)</span>
                        )}
                    </div>
                    <ol className="upcoming-list">
                        {nextQueue.map(({ item, idx }) => {
                            const nextParts = formatStopAddressParts(item);
                            const metaLine = [
                                nextParts.secondary,
                                item.trackingCode,
                                item.observation ? `Ref.: ${item.observation}` : ''
                            ].filter(Boolean).join(' · ');
                            return (
                                <li key={`upcoming-${item.id}`} className="upcoming-item">
                                    <span className="upcoming-index tabular-nums">{idx}</span>
                                    <div className="upcoming-copy">
                                        <p className="upcoming-item-address">{nextParts.primary}</p>
                                        {metaLine && (
                                            <p className="upcoming-item-meta tabular-nums">{metaLine}</p>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ol>
                </section>
            )}
        </>
    );
};

export default ActiveDeliveryCard;
