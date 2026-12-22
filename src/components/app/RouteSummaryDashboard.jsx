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
    const km = (value) => value.toFixed(1).replace('.', ',');
    const minutes = (value) => (value >= 60
        ? `${Math.floor(value / 60)} h ${value % 60} min`
        : `${value} min`);
    const distanceDisplay = remainingKm !== null
        ? `${km(remainingKm)} km`
        : optimizedKm !== null
            ? `${km(optimizedKm)} km`
            : '--';

    const distanceSub = remainingKm !== null && optimizedKm !== null
        ? `de ${km(optimizedKm)} km no total`
        : savedKm !== null && savedKm >= 0.3 && savedPct > 0
            ? `${km(savedKm)} km a menos (${savedPct}%)`
            : routeCountLabel;

    const timeDisplay = remainingMin !== null
        ? minutes(remainingMin)
        : totalWithServiceMin !== null
            ? minutes(totalWithServiceMin)
            : '--';

    const timeSub = etaClock
        ? `Termina por volta das ${etaClock}`
        : estimatedFuelCost !== null
            ? `Combustível: cerca de R$ ${estimatedFuelCost.toFixed(2).replace('.', ',')}`
            : 'Previsão aproximada';

    return (
        <section className="card route-kpi-dashboard" aria-label="Resumo da rota">
            <div className="route-kpi-header">
                <div className="route-kpi-title-wrap">
                    <span className="route-kpi-eyebrow">Sua rota agora</span>
                    <div className="route-kpi-headline tabular-nums">
                        <strong>{deliveryStats.done + deliveryStats.failed}</strong>
                        <span>de {deliveryStats.total} finalizadas</span>
                        {deliveryStats.failed > 0 && (
                            <span className="route-kpi-alert-pill">
                                <AlertTriangle size={11} aria-hidden="true" />
                                {deliveryStats.failed} {deliveryStats.failed === 1 ? 'não entregue' : 'não entregues'}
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
                    label="Entregues"
                    value={deliveryStats.done}
                    subtext={`${deliveryStats.pending} ${deliveryStats.pending === 1 ? 'pendente' : 'pendentes'}`}
                    icon={<CheckCircle2 size={13} />}
                    tone="success"
                    subtle
                />
                <StatCard
                    label="Pendentes"
                    value={deliveryStats.pending}
                    subtext={deliveryStats.failed > 0
                        ? `${deliveryStats.failed} ${deliveryStats.failed === 1 ? 'não entregue' : 'não entregues'}`
                        : deliveryStats.pending > 0 ? 'Faltam entregar' : 'Nada pendente'}
                    icon={<MapPin size={13} />}
                    tone={deliveryStats.pending > 0 ? 'primary' : 'neutral'}
                    subtle
                />
                <StatCard
                    label={remainingKm !== null ? 'Distância que falta' : 'Distância total'}
                    value={distanceDisplay}
                    subtext={distanceSub}
                    icon={savedKm !== null && savedKm >= 0.3 ? <TrendingDown size={13} /> : <Navigation size={13} />}
                    tone={savedKm !== null && savedKm >= 0.3 ? 'success' : 'neutral'}
                    subtle
                />
                <StatCard
                    label={remainingMin !== null ? 'Tempo que falta' : 'Tempo estimado'}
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
