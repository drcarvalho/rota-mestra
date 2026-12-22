import React from 'react';
import {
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
            : null;

    const timeDisplay = remainingMin !== null
        ? minutes(remainingMin)
        : totalWithServiceMin !== null
            ? minutes(totalWithServiceMin)
            : '--';

    const timeSub = etaClock
        ? `Termina ~${etaClock}`
        : estimatedFuelCost !== null
            ? `Combustível ~R$ ${estimatedFuelCost.toFixed(2).replace('.', ',')}`
            : null;

    return (
        <section className="card route-kpi-dashboard" aria-label="Resumo da rota">
            <div className="route-kpi-header">
                <div className="route-kpi-title-wrap">
                    <div className="route-kpi-headline tabular-nums">
                        <strong>{deliveryStats.done + deliveryStats.failed}</strong>
                        <span>de {deliveryStats.total} finalizadas</span>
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
                    icon={<CheckCircle2 size={13} />}
                    tone="success"
                    subtle
                />
                <StatCard
                    label="Pendentes"
                    value={deliveryStats.pending}
                    subtext={deliveryStats.failed > 0
                        ? `${deliveryStats.failed} ${deliveryStats.failed === 1 ? 'não entregue' : 'não entregues'}`
                        : null}
                    icon={<MapPin size={13} />}
                    tone={deliveryStats.pending > 0 ? 'primary' : 'neutral'}
                    subtle
                />
                <StatCard
                    label={remainingKm !== null ? 'Km que faltam' : 'Distância total'}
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
