import React, { useMemo, useState } from 'react';
import {
    Bookmark,
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Clock,
    Copy,
    Crosshair,
    Download,
    List,
    MapPin,
    Maximize2,
    MessageCircle,
    MoreHorizontal,
    Navigation,
    Phone,
    Play,
    RotateCcw,
    Search,
    SkipForward,
    X
} from 'lucide-react';
import Button from '../ui/Button';
import SwipeConfirmButton from '../ui/SwipeConfirmButton';
import TrackingCodeChip from './TrackingCodeChip';
import StopPackagesPreview from './StopPackagesPreview';
import {
    buildWhatsAppDeliveryUrl,
    formatStopAddressParts,
    formatTimeWindow,
    parsePhoneBr,
    pluralize,
    splitTrackingCode
} from '../../utils/navigation';

const ActiveDeliveryCard = ({
    allItems = [],
    stopStatuses = {},
    currentItem,
    currentIdx,
    deliveryStats,
    deliveryProgressPercent,
    optimizedKm,
    optimizedMin,
    remainingKm = null,
    remainingMin = null,
    routeObjectiveLabel,
    upcomingStops,
    isMobile,
    navApp = 'maps',
    mapsNavMode = 'single',
    confirmMode = 'swipe',
    deliveryCountMode = 'packages',
    currentStopInfo = null,
    currentStopProgress = null,
    currentStopItems = [],
    canUndo = false,
    isLocatingGps = false,
    onUndo,
    onMarkDone,
    onRequestFail,
    onMarkItemByIdDone,
    onRequestItemByIdFail,
    onMarkStopDone,
    onRequestStopFail,
    onSkipToEnd,
    onPostponeStop,
    onMakeStopNext,
    onSnapStopToGps,
    onCopyText,
    onOpenDriverMode,
    onOpenNavigation,
    onOpenAlternativeNav,
    onOpenSingleStopMaps,
    onOpenBlockMaps,
    pendingMapsBlocks = [],
    onOpenMapBlock,
    onOpenStopList,
    onExportExcel,
    onSaveHistory,
    onResetWorkspace
}) => {
    const [showMoreActions, setShowMoreActions] = useState(false);
    const [showQuickFind, setShowQuickFind] = useState(false);
    const [quickFindQuery, setQuickFindQuery] = useState('');

    const canSkip = deliveryStats.pending > 1 && currentIdx > 0;
    const resolvedCount = deliveryStats.done + deliveryStats.failed;
    const nextQueue = upcomingStops.filter(({ idx }) => idx !== currentIdx).slice(0, 3);
    const primaryMapsStopCount = pendingMapsBlocks[0]?.stopCount || 1;

    const addressParts = formatStopAddressParts(currentItem);
    const timeWindowLabel = formatTimeWindow(currentItem);
    const isMultiPackageStop = deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1;
    const pendingInCurrentStop = currentStopProgress?.pending ?? 0;
    const displayKm = remainingKm !== null ? remainingKm : optimizedKm;
    const displayMin = remainingMin !== null ? remainingMin : optimizedMin;
    const phoneInfo = parsePhoneBr(currentItem?.phone);
    const whatsappUrl = buildWhatsAppDeliveryUrl(currentItem);

    const primaryNavLabel = navApp === 'waze'
        ? 'Navegar · Waze'
        : (mapsNavMode === 'block' && primaryMapsStopCount > 1
            ? `Navegar · Maps (${primaryMapsStopCount})`
            : 'Navegar · Maps');
    const altNavLabel = navApp === 'waze' ? 'Abrir no Maps' : 'Abrir no Waze';

    const quickFindMatches = useMemo(() => {
        const needle = quickFindQuery.trim().toLowerCase();
        if (!needle || !Array.isArray(allItems)) return [];
        return allItems
            .map((item, idx) => ({ item, idx }))
            .filter(({ item, idx }) => {
                if (idx === 0) return false;
                if ((stopStatuses[String(item.id)] || 'pending') !== 'pending') return false;
                return [
                    item.trackingCode,
                    item.label,
                    item.displayAddress,
                    item.address,
                    item.neighborhood,
                    item.observation,
                    idx
                ].some((val) => String(val ?? '').toLowerCase().includes(needle));
            })
            .slice(0, 5);
    }, [allItems, stopStatuses, quickFindQuery]);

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
                        {displayKm !== null ? `${displayKm.toFixed(1)} km` : '--'}
                    </span>
                    <span className="metric-label">{remainingKm !== null ? 'Falta (est.)' : 'Distância'}</span>
                </div>
                <div className="metric-cell">
                    <span className="metric-value tabular-nums">
                        {displayMin !== null ? `${displayMin} min` : '--'}
                    </span>
                    <span className="metric-label">{remainingMin !== null ? 'Tempo est.' : 'Estimado'}</span>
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
                        {canUndo && onUndo && (
                            <Button variant="outline" size="sm" fullWidth onClick={onUndo}>
                                <RotateCcw size={14} /> Desfazer última ação
                            </Button>
                        )}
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
                        <div className="active-stop-head-right">
                            {canUndo && onUndo && (
                                <button type="button" className="chip-btn chip-btn-undo" onClick={onUndo} title="Desfazer última ação">
                                    <RotateCcw size={11} aria-hidden="true" /> Desfazer
                                </button>
                            )}
                            <span className="active-stop-pct tabular-nums">
                                {deliveryStats.done}/{deliveryStats.total} · {deliveryProgressPercent}%
                            </span>
                        </div>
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
                            <TrackingCodeChip code={currentItem.trackingCode} onCopy={onCopyText} />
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

                    {(whatsappUrl || phoneInfo) && (
                        <div className="contact-quick-row">
                            {whatsappUrl && (
                                <a
                                    href={whatsappUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="chip-btn chip-btn-contact"
                                >
                                    <MessageCircle size={12} aria-hidden="true" /> WhatsApp cliente
                                </a>
                            )}
                            {phoneInfo && (
                                <a href={`tel:${phoneInfo.digits}`} className="chip-btn chip-btn-contact tabular-nums">
                                    <Phone size={12} aria-hidden="true" /> {phoneInfo.display}
                                </a>
                            )}
                        </div>
                    )}

                    {currentItem.geocodeMeta?.approximate && onSnapStopToGps && (
                        <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            className="gps-fix-pin-btn"
                            disabled={isLocatingGps}
                            onClick={() => onSnapStopToGps(isMultiPackageStop ? currentStopInfo.itemIds : [currentItem.id])}
                        >
                            <Crosshair size={14} />
                            {isLocatingGps ? 'Obtendo GPS...' : 'Estou aqui · corrigir pino pelo meu GPS'}
                        </Button>
                    )}

                    {isMultiPackageStop && (
                        <StopPackagesPreview
                            items={currentStopItems}
                            stopStatuses={stopStatuses}
                            onMarkItemDone={onMarkItemByIdDone}
                            onRequestItemFail={onRequestItemByIdFail}
                        />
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

                        {isMultiPackageStop && pendingInCurrentStop > 1 && onMarkStopDone && (
                            <Button
                                variant="outline"
                                size="sm"
                                fullWidth
                                className="btn-success-soft"
                                onClick={() => onMarkStopDone(currentStopInfo.itemIds)}
                            >
                                <Check size={15} /> Entregar toda a parada ({pendingInCurrentStop} pendentes)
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
                                {canSkip && onPostponeStop && (
                                    <Button variant="ghost" size="sm" onClick={() => onPostponeStop(currentIdx, 2)} title="Tentar mais tarde">
                                        <SkipForward size={14} /> Depois
                                    </Button>
                                )}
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
                                    {navApp === 'maps' && mapsNavMode === 'block' && primaryMapsStopCount > 1 && onOpenSingleStopMaps && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            fullWidth
                                            onClick={onOpenSingleStopMaps}
                                        >
                                            <Navigation size={14} /> Só próxima
                                        </Button>
                                    )}
                                    {navApp === 'maps' && mapsNavMode === 'single' && primaryMapsStopCount > 1 && onOpenBlockMaps && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            fullWidth
                                            onClick={onOpenBlockMaps}
                                        >
                                            <Navigation size={14} /> Bloco ({primaryMapsStopCount})
                                        </Button>
                                    )}
                                    {canSkip && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            fullWidth
                                            onClick={() => onSkipToEnd(currentIdx)}
                                        >
                                            <SkipForward size={14} /> Ir pro fim
                                        </Button>
                                    )}
                                    {!currentItem.geocodeMeta?.approximate && onSnapStopToGps && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            fullWidth
                                            disabled={isLocatingGps}
                                            onClick={() => onSnapStopToGps(isMultiPackageStop ? currentStopInfo.itemIds : [currentItem.id])}
                                        >
                                            <Crosshair size={14} /> Ajustar pino GPS
                                        </Button>
                                    )}
                                </div>

                                {isMultiPackageStop && pendingInCurrentStop > 1 && onRequestStopFail && (
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        fullWidth
                                        className="btn-danger-soft"
                                        onClick={() => onRequestStopFail(currentStopInfo.itemIds)}
                                    >
                                        <X size={14} /> Marcar falha em toda parada ({pendingInCurrentStop})
                                    </Button>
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

            {(nextQueue.length > 0 || deliveryStats.pending > 1) && (
                <section className="card upcoming-card">
                    <div className="upcoming-head">
                        <h3 className="settings-group-label">Na sequência</h3>
                        <div className="upcoming-head-actions">
                            {deliveryStats.pending > 1 && (
                                <button
                                    type="button"
                                    className={`chip-btn ${showQuickFind ? 'chip-btn-active' : ''}`}
                                    onClick={() => setShowQuickFind((v) => !v)}
                                >
                                    <Search size={11} style={{ marginRight: '3px', verticalAlign: '-1px' }} aria-hidden="true" />
                                    Peguei outro
                                </button>
                            )}
                            {onOpenStopList ? (
                                <button type="button" className="chip-btn tabular-nums" onClick={onOpenStopList}>
                                    <List size={12} style={{ marginRight: '4px', verticalAlign: '-1px' }} aria-hidden="true" />
                                    Lista (+{Math.max(0, deliveryStats.pending - 1)})
                                </button>
                            ) : (
                                <span className="clean-muted tabular-nums">+{Math.max(0, deliveryStats.pending - 1)} restante(s)</span>
                            )}
                        </div>
                    </div>

                    {showQuickFind && (
                        <div className="quick-find-box">
                            <div className="route-search-wrap" style={{ marginBottom: 0 }}>
                                <Search size={14} className="route-search-icon" aria-hidden="true" />
                                <input
                                    type="text"
                                    className="field-control route-search-input"
                                    placeholder="Digite últimos 4 dígitos da etiqueta ou rua..."
                                    value={quickFindQuery}
                                    onChange={(e) => setQuickFindQuery(e.target.value)}
                                />
                            </div>
                            {quickFindQuery.trim() && (
                                quickFindMatches.length === 0 ? (
                                    <p className="field-hint">Nenhuma entrega pendente encontrada.</p>
                                ) : (
                                    <div className="quick-find-results">
                                        {quickFindMatches.map(({ item, idx }) => {
                                            const parts = formatStopAddressParts(item);
                                            const { prefix, highlight } = splitTrackingCode(item.trackingCode);
                                            return (
                                                <div key={`qf-${item.id}`} className="quick-find-row">
                                                    <div className="quick-find-copy">
                                                        <p className="upcoming-item-address">
                                                            #{idx} · {parts.primary}
                                                        </p>
                                                        <p className="upcoming-item-meta tabular-nums">
                                                            {item.trackingCode ? `${prefix}${highlight}` : parts.secondary}
                                                        </p>
                                                    </div>
                                                    <div className="quick-find-actions">
                                                        <button
                                                            type="button"
                                                            className="chip-btn chip-btn-primary"
                                                            onClick={() => {
                                                                onMakeStopNext?.(idx);
                                                                setQuickFindQuery('');
                                                                setShowQuickFind(false);
                                                            }}
                                                        >
                                                            <Play size={11} /> Ir agora
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="chip-btn"
                                                            onClick={() => onMarkItemByIdDone?.(item.id)}
                                                            title="Marcar entregue"
                                                        >
                                                            <Check size={11} />
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )
                            )}
                        </div>
                    )}

                    {nextQueue.length > 0 && (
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
                                        {onMakeStopNext && (
                                            <button
                                                type="button"
                                                className="chip-btn upcoming-jump-btn"
                                                onClick={() => onMakeStopNext(idx)}
                                                title="Entregar esta agora"
                                            >
                                                Ir agora
                                            </button>
                                        )}
                                    </li>
                                );
                            })}
                        </ol>
                    )}
                </section>
            )}
        </>
    );
};

export default ActiveDeliveryCard;
