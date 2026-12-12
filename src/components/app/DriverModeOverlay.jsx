import React, { useState } from 'react';
import { Check, Copy, MoreHorizontal, Navigation, SkipForward, X } from 'lucide-react';
import SwipeConfirmButton from '../ui/SwipeConfirmButton';
import { formatStopAddressParts, pluralize } from '../../utils/navigation';

const DriverModeOverlay = ({
    activeFiltersLabel,
    driverDetailMode,
    onToggleDetailMode,
    onClose,
    currentItem,
    currentIdx,
    canSkip,
    navApp = 'maps',
    confirmMode = 'swipe',
    deliveryCountMode,
    deliveryStats,
    deliveryProgressPercent,
    currentStopInfo,
    currentStopProgress,
    onMarkDone,
    onRequestFail,
    onSkipToEnd,
    onOpenNavigation,
    onMarkStopDone,
    onRequestStopFail,
    onCopyText
}) => {
    const [showExtra, setShowExtra] = useState(false);

    const addressParts = formatStopAddressParts(currentItem);
    const isMultiPackageStop = deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1;
    const hasExtraActions = canSkip || isMultiPackageStop;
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
                        {currentItem.trackingCode && (
                            <button
                                type="button"
                                className="code-chip tabular-nums"
                                onClick={() => onCopyText?.(currentItem.trackingCode, 'Código copiado.')}
                                title="Copiar código"
                            >
                                <span>{currentItem.trackingCode}</span>
                                <Copy size={10} aria-hidden="true" />
                            </button>
                        )}
                    </div>

                    {isMultiPackageStop && (
                        <p className="operation-sublabel tabular-nums">
                            {pluralize(currentStopInfo.packageCount, 'pacote')}
                            {currentStopProgress ? ` · ${currentStopProgress.done}/${currentStopProgress.total} entregues` : ''}
                        </p>
                    )}

                    {driverDetailMode === 'detailed' && (
                        <div className="hud-address-wrap">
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

                    {currentItem.geocodeMeta?.approximate && (
                        <span className="meta-chip meta-chip-warning">Pino aproximado (CEP/bairro)</span>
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

                    {((confirmMode === 'tap' && hasExtraActions) || (confirmMode === 'swipe' && showExtra)) && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                            {canSkip && (
                                <button
                                    type="button"
                                    className="btn btn-ghost btn-sm btn-full"
                                    onClick={() => onSkipToEnd(currentIdx)}
                                >
                                    <SkipForward size={15} /> Pular para o fim da rota
                                </button>
                            )}

                            {isMultiPackageStop && (
                                <div className="field-grid-2">
                                    <button
                                        type="button"
                                        className="btn btn-outline btn-sm btn-full"
                                        onClick={() => onMarkStopDone(currentStopInfo.itemIds)}
                                    >
                                        Entregue parada ({currentStopInfo.packageCount})
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-outline btn-sm btn-full btn-danger-soft"
                                        onClick={() => onRequestStopFail(currentStopInfo.itemIds)}
                                    >
                                        Falha parada
                                    </button>
                                </div>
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
