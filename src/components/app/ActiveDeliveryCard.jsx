import React from 'react';
import {
    Bookmark,
    Check,
    CheckCircle2,
    Clock,
    Copy,
    Download,
    List,
    MapPin,
    Maximize2,
    Navigation,
    RotateCcw,
    SkipForward,
    X
} from 'lucide-react';
import Button from '../ui/Button';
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
    onOpenSingleStopMaps,
    onOpenWaze,
    pendingMapsBlocks = [],
    onOpenMapBlock,
    onOpenStopList,
    onExportExcel,
    onSaveHistory,
    onResetWorkspace
}) => {
    const canSkip = deliveryStats.pending > 1 && currentIdx > 0;
    const resolvedCount = deliveryStats.done + deliveryStats.failed;
    const nextQueue = upcomingStops.filter(({ idx }) => idx !== currentIdx).slice(0, 3);
    const primaryMapsStopCount = pendingMapsBlocks[0]?.stopCount || 1;

    const addressParts = formatStopAddressParts(currentItem);
    const timeWindowLabel = formatTimeWindow(currentItem);
    const isMultiPackageStop = deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1;
    const pendingInCurrentStop = currentStopProgress?.pending ?? 0;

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

                    {(currentItem.trackingCode || currentItem.zipCode || isMultiPackageStop || timeWindowLabel || currentItem.geocodeMeta?.approximate) && (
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
                            {currentItem.zipCode && (
                                <span className="meta-chip tabular-nums">CEP {currentItem.zipCode}</span>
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
                        {addressParts.secondary && (
                            <p className="next-stop-sub">{addressParts.secondary}</p>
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
                        <div className="field-grid-2">
                            <Button variant="primary" size="lg" fullWidth onClick={onOpenNavigation}>
                                <Navigation size={16} />
                                {primaryMapsStopCount > 1 ? `Rota Maps (${primaryMapsStopCount})` : 'Google Maps'}
                            </Button>
                            {onOpenWaze && (
                                <Button
                                    variant="outline"
                                    size="lg"
                                    fullWidth
                                    onClick={onOpenWaze}
                                    title="Waze abre apenas a próxima parada (limite do aplicativo Waze)"
                                >
                                    <Navigation size={16} />
                                    {primaryMapsStopCount > 1 ? 'Waze (1ª)' : 'Waze'}
                                </Button>
                            )}
                        </div>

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

                        {isMobile && (
                            <Button variant="outline" size="md" fullWidth onClick={onOpenDriverMode}>
                                <Maximize2 size={15} /> Modo mapa
                            </Button>
                        )}

                        <div className="action-divider" aria-hidden="true" />

                        <div className="field-grid-2">
                            <Button
                                variant="success"
                                size="lg"
                                fullWidth
                                onClick={() => onMarkDone(currentIdx)}
                            >
                                <Check size={17} /> Entregue
                            </Button>
                            <Button
                                variant="danger-soft"
                                size="lg"
                                fullWidth
                                onClick={() => onRequestFail(currentIdx)}
                            >
                                <X size={17} /> Não entregue
                            </Button>
                        </div>

                        {isMultiPackageStop && pendingInCurrentStop > 1 && onMarkStopDone && onRequestStopFail && (
                            <div className="field-grid-2">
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

                        <div className="utility-action-row">
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => onCopyText(currentItem.address, 'Endereço copiado.')}
                            >
                                <Copy size={14} /> Copiar
                            </Button>
                            {primaryMapsStopCount > 1 && onOpenSingleStopMaps && (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={onOpenSingleStopMaps}
                                    title="Abrir apenas esta entrega no Google Maps"
                                >
                                    <Navigation size={14} /> Só próxima
                                </Button>
                            )}
                            {canSkip && (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="btn-skip"
                                    onClick={() => onSkipToEnd(currentIdx)}
                                >
                                    <SkipForward size={14} /> Pular
                                </Button>
                            )}
                        </div>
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
