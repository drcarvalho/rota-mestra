import React, { useMemo } from 'react';
import {
    CheckCircle2,
    ChevronRight,
    ClipboardList,
    Clock,
    MapPin,
    Package,
    Plus,
    Route,
    Sparkles
} from 'lucide-react';
import FileUploader from '../FileUploader';
import Button from '../ui/Button';
import Card from '../ui/Card';
import StatCard from '../ui/StatCard';

const formatHistoryProgress = (entry) => {
    const items = Array.isArray(entry?.items) ? entry.items : [];
    const total = Math.max(0, items.length - 1);
    const statuses = entry?.stopStatuses || {};
    let done = 0;
    let failed = 0;
    items.forEach((item, idx) => {
        if (idx === 0) return;
        const st = statuses[String(item.id)] || 'pending';
        if (st === 'done') done += 1;
        if (st === 'failed') failed += 1;
    });
    const pct = total > 0 ? Math.round(((done + failed) / total) * 100) : 0;
    const km = Number.isFinite(entry?.routeInfo?.distance) && entry.routeInfo.distance > 0
        ? (entry.routeInfo.distance / 1000).toFixed(1)
        : null;
    const min = Number.isFinite(entry?.routeInfo?.duration) && entry.routeInfo.duration > 0
        ? Math.round(entry.routeInfo.duration / 60)
        : null;
    return { total, done, failed, pct, km, min };
};

const OperationalDashboard = ({
    routeHistory = [],
    onUpload,
    onValidationError,
    onOpenPasteModal,
    onOpenAddStopModal,
    onLoadHistoryEntry,
    onOpenHistoryTab
}) => {
    const historyStats = useMemo(() => {
        if (!Array.isArray(routeHistory) || routeHistory.length === 0) return null;
        let totalDeliveries = 0;
        let completedDeliveries = 0;
        let totalDistanceMeters = 0;

        routeHistory.forEach((entry) => {
            const items = Array.isArray(entry?.items) ? entry.items : [];
            const statuses = entry?.stopStatuses || {};
            const deliveries = Math.max(0, items.length - 1);
            totalDeliveries += deliveries;
            items.forEach((item, idx) => {
                if (idx === 0) return;
                if (statuses[String(item.id)] === 'done') completedDeliveries += 1;
            });
            if (Number.isFinite(entry?.routeInfo?.distance) && entry.routeInfo.distance > 0) {
                totalDistanceMeters += entry.routeInfo.distance;
            }
        });

        const completionRate = totalDeliveries > 0
            ? Math.round((completedDeliveries / totalDeliveries) * 100)
            : 0;

        return {
            totalRoutes: routeHistory.length,
            totalDeliveries,
            completedDeliveries,
            completionRate,
            totalKm: totalDistanceMeters / 1000
        };
    }, [routeHistory]);

    const latestRoute = routeHistory[0] || null;
    const latestMeta = useMemo(() => (latestRoute ? formatHistoryProgress(latestRoute) : null), [latestRoute]);

    return (
        <section className="animate-fade-in onboarding-stack" aria-label="Central de roteirização">
            <div className="dashboard-hero-head">
                <span className="eyebrow-tag eyebrow-tag-info">
                    <Sparkles size={11} aria-hidden="true" /> Roteirização inteligente
                </span>
                <h1 className="onboarding-title">Planeje e otimize suas entregas</h1>
                <p className="onboarding-subtitle">
                    Importe planilhas, cole endereços ou monte manualmente para calcular a sequência mais eficiente.
                </p>
            </div>

            <FileUploader
                onUpload={onUpload}
                onValidationError={onValidationError}
            />

            <div className="dashboard-quick-actions">
                <Button
                    variant="outline"
                    size="sm"
                    fullWidth
                    onClick={onOpenPasteModal}
                >
                    <ClipboardList size={14} /> Ou colar lista de endereços
                </Button>
                {onOpenAddStopModal && (
                    <Button
                        variant="outline"
                        size="sm"
                        fullWidth
                        onClick={onOpenAddStopModal}
                    >
                        <Plus size={14} /> Adicionar parada
                    </Button>
                )}
            </div>

            {historyStats ? (
                <div className="panel-stack">
                    <div className="dashboard-section-head">
                        <span className="settings-group-label">Resumo operacional</span>
                        {onOpenHistoryTab && routeHistory.length > 1 && (
                            <button type="button" className="text-link-btn" onClick={onOpenHistoryTab}>
                                Ver histórico ({routeHistory.length})
                            </button>
                        )}
                    </div>

                    <div className="kpi-grid kpi-grid-2">
                        <StatCard
                            label="Rotas otimizadas"
                            value={historyStats.totalRoutes}
                            subtext="Salvas neste aparelho"
                            icon={<Route size={13} />}
                            tone="primary"
                        />
                        <StatCard
                            label="Entregas registradas"
                            value={historyStats.totalDeliveries}
                            subtext={`${historyStats.completedDeliveries} concluída(s)`}
                            icon={<Package size={13} />}
                            tone="neutral"
                        />
                        <StatCard
                            label="Taxa de conclusão"
                            value={`${historyStats.completionRate}%`}
                            subtext="Histórico acumulado"
                            icon={<CheckCircle2 size={13} />}
                            tone="success"
                        />
                        <StatCard
                            label="Distância planejada"
                            value={`${historyStats.totalKm.toFixed(1)} km`}
                            subtext="Total das rotas salvas"
                            icon={<MapPin size={13} />}
                            tone="neutral"
                        />
                    </div>

                    {latestRoute && latestMeta && (
                        <button
                            type="button"
                            className="last-route-shortcut"
                            onClick={() => onLoadHistoryEntry(latestRoute)}
                        >
                            <div className="last-route-copy">
                                <span className="last-route-icon-pill" aria-hidden="true">
                                    <Clock size={15} />
                                </span>
                                <div className="last-route-text-group">
                                    <span className="last-route-title">Retomar: <strong>{latestRoute.title}</strong></span>
                                    <span className="last-route-meta tabular-nums">
                                        {latestMeta.total} entrega(s)
                                        {latestMeta.km ? ` · ${latestMeta.km} km` : ''}
                                        {latestMeta.min ? ` · ${latestMeta.min} min` : ''}
                                        {latestMeta.done > 0 ? ` · ${latestMeta.pct}% concluído` : ''}
                                    </span>
                                </div>
                            </div>
                            <ChevronRight size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
                        </button>
                    )}
                </div>
            ) : (
                <Card variant="subtle" className="dashboard-guide-card">
                    <span className="settings-group-label">Fluxo operacional em 3 passos</span>
                    <ol className="guide-list">
                        <li>
                            <span className="guide-num">1</span>
                            <div>
                                <strong>Importe os endereços</strong>
                                <p className="field-hint">Compatível com planilhas Shopee (SPX), Mercado Livre, CSV e Excel.</p>
                            </div>
                        </li>
                        <li>
                            <span className="guide-num">2</span>
                            <div>
                                <strong>Otimize no mapa</strong>
                                <p className="field-hint">Agrupamento inteligente por parada e menor distância ou tempo.</p>
                            </div>
                        </li>
                        <li>
                            <span className="guide-num">3</span>
                            <div>
                                <strong>Execute com GPS</strong>
                                <p className="field-hint">Navegue pelo Maps ou Waze e acompanhe cada entrega em tempo real.</p>
                            </div>
                        </li>
                    </ol>
                </Card>
            )}
        </section>
    );
};

export default OperationalDashboard;
