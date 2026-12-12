import React from 'react';

const RouteSummaryCard = ({
    optimizedKm,
    optimizedMin,
    baselineKm,
    baselineMin,
    savedKm,
    savedMin,
    estimatedFuelCost,
    routeQuality
}) => {
    return (
        <section className="card summary-card no-print">
            <h3 className="settings-group-label">Resumo operacional</h3>
            <div className="metric-strip metric-strip-2">
                <div className="metric-cell">
                    <span className="metric-value tabular-nums">
                        {optimizedKm !== null ? `${optimizedKm.toFixed(1)} km` : '--'}
                    </span>
                    <span className="metric-label">Distância total</span>
                </div>
                <div className="metric-cell">
                    <span className="metric-value tabular-nums">
                        {estimatedFuelCost !== null ? `R$ ${estimatedFuelCost.toFixed(2)}` : '--'}
                    </span>
                    <span className="metric-label">Combustível est.</span>
                </div>
            </div>
            {baselineKm !== null && baselineMin !== null && optimizedMin !== null && (
                <div className="summary-compare-box tabular-nums">
                    <p>
                        Antes: <strong>{baselineKm.toFixed(1)} km · {baselineMin} min</strong>
                    </p>
                    <p>
                        Depois: <strong>{optimizedKm?.toFixed(1)} km · {optimizedMin} min</strong>
                    </p>
                    <p className="summary-saving">
                        Economia: {savedKm !== null ? `${savedKm.toFixed(1)} km` : '--'} e {savedMin !== null ? `${savedMin} min` : '--'}
                    </p>
                    {routeQuality && (
                        <p className="clean-muted">Resultado: {routeQuality.label}</p>
                    )}
                </div>
            )}
        </section>
    );
};

export default RouteSummaryCard;
