import React from 'react';
import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    Fuel,
    MapPin,
    Navigation,
    TrendingDown
} from 'lucide-react';
import StatCard from '../ui/StatCard';

const RouteSummaryDashboard = ({
    deliveryStats,
    deliveryProgressPercent,
    optimizedKm,
    remainingKm,
    totalWithServiceMin,
    remainingMin,
    etaClock,
    savedKm,
    savedPct,
    estimatedFuelCost,
    routeCountLabel
}) => {
    const distanceDisplay = remainingKm !== null
        ? `${remainingKm.toFixed(1)} km`
        : optimizedKm !== null
            ? `${optimizedKm.toFixed(1)} km`
            : '--';

    const distanceSub = remainingKm !== null && optimizedKm !== null
        ? `de ${optimizedKm.toFixed(1)} km totais`
        : savedKm !== null && savedKm >= 0.3 && savedPct > 0
            ? `−${savedKm.toFixed(1)} km (${savedPct}%)`
            : routeCountLabel;

    const timeDisplay = remainingMin !== null
        ? `${remainingMin} min`
        : totalWithServiceMin !== null
            ? `${totalWithServiceMin} min`
            : '--';

    const timeSub = etaClock
        ? `Previsão fim ~${etaClock}`
        : estimatedFuelCost !== null
            ? `Combustível ~R$ ${estimatedFuelCost.toFixed(2)}`
            : 'Estimativa de percurso';

    return (
        <section className="card route-kpi-dashboard" aria-label="Indicadores da rota">
            <div className="route-kpi-header">
                <div className="route-kpi-title-wrap">
                    <span className="route-kpi-eyebrow">Operação em andamento</span>
                    <div className="route-kpi-headline tabular-nums">
                        <strong>{deliveryStats.done + deliveryStats.failed}</strong>
                        <span>de {deliveryStats.total} finalizadas</span>
                        {deliveryStats.failed > 0 && (
                            <span className="route-kpi-alert-pill">
                                <AlertTriangle size={11} aria-hidden="true" />
                                {deliveryStats.failed} falha(s)
                            </span>
                        )}
                    </div>
                </div>
                <span className="active-stop-pct tabular-nums">{deliveryProgressPercent}%</span>
            </div>

            <div
                className="progress-track"
                role="progressbar"
                aria-label="Progresso da rota"
                aria-valuenow={deliveryProgressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
            >
                <div className="progress-fill progress-fill-success" style={{ width: `${deliveryProgressPercent}%` }} />
            </div>

            <div className="kpi-grid kpi-grid-2">
                <StatCard
                    label="Concluídas"
                    value={deliveryStats.done}
                    subtext={`${deliveryStats.pending} pendente(s)`}
                    icon={<CheckCircle2 size={13} />}
                    tone="success"
                    subtle
                />
                <StatCard
                    label="Pendentes"
                    value={deliveryStats.pending}
                    subtext={deliveryStats.failed > 0 ? `${deliveryStats.failed} não entregue(s)` : 'Em fila de entrega'}
                    icon={<MapPin size={13} />}
                    tone={deliveryStats.pending > 0 ? 'primary' : 'neutral'}
                    subtle
                />
                <StatCard
                    label={remainingKm !== null ? 'Dist. restante' : 'Distância total'}
                    value={distanceDisplay}
                    subtext={distanceSub}
                    icon={savedKm !== null && savedKm >= 0.3 ? <TrendingDown size={13} /> : <Navigation size={13} />}
                    tone={savedKm !== null && savedKm >= 0.3 ? 'success' : 'neutral'}
                    subtle
                />
                <StatCard
                    label={remainingMin !== null ? 'Tempo restante' : 'Tempo estimado'}
                    value={timeDisplay}
                    subtext={timeSub}
                    icon={estimatedFuelCost !== null && !etaClock ? <Fuel size={13} /> : <Clock size={13} />}
                    tone="neutral"
                    subtle
                />
            </div>
        </section>
    );
};

export default RouteSummaryDashboard;
