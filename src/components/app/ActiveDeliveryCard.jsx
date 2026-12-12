import React from 'react';
import { Navigation, SkipForward } from 'lucide-react';
import Button from '../ui/Button';

const ActiveDeliveryCard = ({
    currentItem,
    currentIdx,
    deliveryStats,
    deliveryProgressPercent,
    routeObjectiveLabel,
    upcomingStops,
    isMobile,
    onMarkDone,
    onRequestFail,
    onSkipToEnd,
    onOpenDriverMode,
    onOpenNavigation
}) => {
    const canSkip = deliveryStats.pending > 1 && currentIdx > 0;

    return (
        <>
            {!currentItem && (
                <div className="bento-card clean-next-stop-card">
                    <p className="finished-title">Operação concluída</p>
                    <p className="finished-subtitle">Todas as entregas foram finalizadas.</p>
                    <div className="quick-overview-grid finished-grid">
                        <span>Prioridade: <b>{routeObjectiveLabel}</b></span>
                        <span>Concluídas: <b>{deliveryStats.done}</b></span>
                        <span>Não concluídas: <b>{deliveryStats.failed}</b></span>
                    </div>
                </div>
            )}

            {currentItem && (
                <div className="bento-card clean-next-stop-card">
                    <div className="next-stop-head">
                        <p className="config-label">
                            Próxima entrega · {deliveryStats.done + deliveryStats.failed + 1}/{deliveryStats.total}
                        </p>
                        <p className="next-stop-percent">{deliveryProgressPercent}%</p>
                    </div>
                    <div className="progress-bar-track next-stop-track">
                        <div className="progress-bar-fill next-stop-fill" style={{ width: `${deliveryProgressPercent}%` }} />
                    </div>
                    {(currentItem.trackingCode || currentItem.geocodeMeta?.approximate) && (
                        <p className="clean-muted next-stop-tracking">
                            {[
                                currentItem.trackingCode,
                                currentItem.zipCode ? `CEP ${currentItem.zipCode}` : '',
                                currentItem.geocodeMeta?.approximate ? 'Pino aproximado' : ''
                            ].filter(Boolean).join(' · ')}
                        </p>
                    )}
                    <p className="next-stop-address">{currentItem.displayAddress || currentItem.address}</p>
                    {currentItem.observation && (
                        <p className="clean-muted next-stop-ref">
                            Referência: {currentItem.observation}
                        </p>
                    )}
                    <div className="delivery-action-grid next-stop-actions">
                        <div className="secondary-actions-row secondary-actions-row-strong">
                            <Button
                                variant="success"
                                className="action-btn action-btn-success action-btn-status"
                                onClick={() => onMarkDone(currentIdx)}
                            >
                                Entregue
                            </Button>
                            <Button
                                variant="danger"
                                className="action-btn action-btn-danger action-btn-status"
                                onClick={() => onRequestFail(currentIdx)}
                            >
                                Não entregue
                            </Button>
                        </div>
                        <div className={canSkip ? 'secondary-actions-row' : ''}>
                            {isMobile ? (
                                <Button
                                    variant="primary"
                                    size="sm"
                                    fullWidth
                                    className="action-btn action-btn-driver"
                                    onClick={onOpenDriverMode}
                                >
                                    <Navigation size={15} /> Modo motorista
                                </Button>
                            ) : (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    fullWidth
                                    className="action-btn action-btn-maps action-btn-maps-secondary"
                                    onClick={onOpenNavigation}
                                >
                                    <Navigation size={15} /> Google Maps
                                </Button>
                            )}
                            {canSkip && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    fullWidth
                                    className="btn-skip"
                                    onClick={() => onSkipToEnd(currentIdx)}
                                >
                                    <SkipForward size={14} /> Pular para o fim
                                </Button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {upcomingStops.length > 0 && (
                <div className="bento-card upcoming-card">
                    <p className="config-label upcoming-title">Próximas etapas</p>
                    <div className="upcoming-list">
                        {upcomingStops.map(({ item, idx }, position) => (
                            <div key={`upcoming-${item.id}`} className="upcoming-item">
                                <p className="upcoming-item-label">
                                    {position === 0 ? `Agora · Entrega ${idx + 1}` : `Depois · Entrega ${idx + 1}`}
                                    {item.trackingCode ? ` · ${item.trackingCode}` : ''}
                                </p>
                                <p className="upcoming-item-address">{item.displayAddress || item.address}</p>
                                {item.observation && (
                                    <p className="clean-muted upcoming-item-ref">Ref.: {item.observation}</p>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </>
    );
};

export default ActiveDeliveryCard;
