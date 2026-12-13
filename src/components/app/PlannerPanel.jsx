import React from 'react';
import { ArrowRight, Crosshair, SlidersHorizontal, Upload, Zap } from 'lucide-react';
import Button from '../ui/Button';

const PlannerPanel = ({
    items,
    routeCountLabel,
    importStats,
    detectedCity,
    onResetWorkspace,
    onUseGpsStart,
    isLocatingGps,
    roundTrip,
    startPointId,
    deliveryCountMode,
    onOpenOptions,
    onStartOptimization,
    geocodeIssues,
    geocodeIssueEdits,
    onChangeIssueEdit,
    onApplyGeocodeIssueEdits,
    onRemoveGeocodeIssue,
    onClearGeocodeIssues,
    onExportDiagnosticExcel
}) => {
    const hasGpsOrigin = items.some((item) => String(item.id) === 'gps-origin');

    const activeOptionTags = [];
    if (deliveryCountMode === 'packages') activeOptionTags.push('Por pacotes');
    if (roundTrip) activeOptionTags.push('Ida e volta');
    if (startPointId && !hasGpsOrigin) activeOptionTags.push('Início manual');

    const subtitleParts = [
        detectedCity || (importStats.isSpx ? 'Shopee (SPX)' : null),
        importStats.isSpx && detectedCity ? 'Shopee' : null,
        ...activeOptionTags
    ].filter(Boolean);

    return (
        <div className="animate-fade-in panel-stack">
            <section className="card planner-card">
                <div className="card-head-row">
                    <div>
                        <h2 className="panel-heading tabular-nums">{routeCountLabel}</h2>
                        <p className="clean-muted">
                            {subtitleParts.length > 0 ? subtitleParts.join(' · ') : 'Pronta para calcular o trajeto'}
                        </p>
                    </div>
                    <Button variant="outline" size="sm" onClick={onResetWorkspace} title="Trocar planilha">
                        <Upload size={14} /> Trocar
                    </Button>
                </div>

                {hasGpsOrigin ? (
                    <div className="planner-origin-hint planner-origin-hint-ok">
                        Saída definida pelo seu GPS atual ✓
                    </div>
                ) : !startPointId ? (
                    <button
                        type="button"
                        className="planner-origin-hint"
                        onClick={onUseGpsStart}
                        disabled={isLocatingGps}
                    >
                        Quer sair de onde você está? Toque para usar <strong>Partida GPS</strong>
                    </button>
                ) : null}

                <div className="planner-form-grid">
                    <div className="sticky-cta-bar">
                        <Button variant="primary" fullWidth size="lg" className="btn-guided-cta" onClick={onStartOptimization}>
                            <Zap size={18} /> Otimizar rota <ArrowRight size={17} aria-hidden="true" />
                        </Button>
                    </div>

                    <div className="field-grid-2">
                        <Button
                            variant={hasGpsOrigin ? 'success-soft' : 'outline'}
                            size="sm"
                            fullWidth
                            onClick={onUseGpsStart}
                            disabled={isLocatingGps}
                        >
                            <Crosshair size={14} />
                            {isLocatingGps ? 'GPS...' : hasGpsOrigin ? 'GPS ativo' : 'Partida GPS'}
                        </Button>

                        <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            onClick={onOpenOptions}
                        >
                            <SlidersHorizontal size={14} /> Editar opções
                        </Button>
                    </div>
                </div>

                {geocodeIssues.length > 0 && (
                    <div className="geocode-issues-card">
                        <div className="geocode-issues-head">
                            <p className="field-label">Endereços não encontrados ({geocodeIssues.length})</p>
                            <p className="field-hint">Ajuste o endereço ou toque em Só CEP para tentar novamente.</p>
                        </div>
                        <div className="geocode-issues-list">
                            {geocodeIssues.map((issue) => (
                                <div key={`issue-${issue.id}`} className="geocode-issue-item">
                                    <div className="geocode-issue-top">
                                        {issue.trackingCode && (
                                            <span className="code-tag tabular-nums">{issue.trackingCode}</span>
                                        )}
                                        <div className="geocode-issue-btns">
                                            {issue.zipCode && (
                                                <button
                                                    type="button"
                                                    className="chip-btn"
                                                    onClick={() => {
                                                        const zipOnly = [issue.zipCode, issue.city, issue.state, 'Brasil'].filter(Boolean).join(', ');
                                                        onChangeIssueEdit(String(issue.id), zipOnly);
                                                    }}
                                                >
                                                    Só CEP
                                                </button>
                                            )}
                                            {onRemoveGeocodeIssue && (
                                                <button
                                                    type="button"
                                                    className="chip-btn"
                                                    onClick={() => onRemoveGeocodeIssue(issue.id)}
                                                >
                                                    Remover
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    <input
                                        className="field-control"
                                        value={geocodeIssueEdits[String(issue.id)] ?? issue.address}
                                        onChange={(e) => onChangeIssueEdit(String(issue.id), e.target.value)}
                                        placeholder="Corrija o endereço"
                                    />
                                </div>
                            ))}
                        </div>
                        <div className="field-grid-2">
                            <Button variant="primary" size="sm" fullWidth onClick={onApplyGeocodeIssueEdits}>
                                Salvar e reotimizar
                            </Button>
                            <Button variant="ghost" size="sm" fullWidth onClick={onClearGeocodeIssues}>
                                Dispensar
                            </Button>
                        </div>
                        <Button variant="outline" size="sm" fullWidth onClick={onExportDiagnosticExcel}>
                            Exportar Excel (.xlsx)
                        </Button>
                    </div>
                )}
            </section>
        </div>
    );
};

export default PlannerPanel;
