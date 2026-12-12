import React from 'react';
import {
    AlertCircle, ChevronDown, ChevronUp, Crosshair,
    SlidersHorizontal, Upload, Zap
} from 'lucide-react';
import Button from '../ui/Button';

const PlannerPanel = ({
    items,
    routeCountLabel,
    importStats,
    detectedCity,
    showAdvancedConfig,
    onToggleAdvancedConfig,
    onResetWorkspace,
    onUseGpsStart,
    isLocatingGps,
    canMapColumns,
    onOpenColumnMapper,
    optimizeBy,
    onChangeOptimizeBy,
    roundTrip,
    onChangeRoundTrip,
    startPointId,
    onChangeStartPointId,
    routeProfile,
    onChangeRouteProfile,
    autoReoptimize,
    onChangeAutoReoptimize,
    onStartOptimization,
    geocodeIssues,
    geocodeIssueEdits,
    onChangeIssueEdit,
    onApplyGeocodeIssueEdits,
    onClearGeocodeIssues,
    onExportDiagnosticExcel
}) => {
    const hasGpsOrigin = items.some((item) => String(item.id) === 'gps-origin');

    return (
        <div className="animate-fade-in panel-stack">
            <section className="card planner-card">
                <div className="card-head-row">
                    <div>
                        <span className="eyebrow-tag eyebrow-tag-success">
                            {importStats.isSpx ? 'Planilha Shopee (SPX) detectada' : 'Planilha pronta'}
                        </span>
                        <h2 className="panel-heading">Configurar rota</h2>
                        {detectedCity && (
                            <p className="clean-muted">Região principal: {detectedCity}</p>
                        )}
                    </div>
                    <Button variant="ghost" size="sm" onClick={onResetWorkspace} title="Trocar planilha">
                        <Upload size={14} /> Trocar
                    </Button>
                </div>

                <div className="metric-strip metric-strip-3" aria-label="Resumo da importação">
                    <div className="metric-cell">
                        <span className="metric-value tabular-nums">{routeCountLabel.split(' ')[0]}</span>
                        <span className="metric-label">{routeCountLabel.split(' ').slice(1).join(' ') || 'itens'}</span>
                    </div>
                    <div className="metric-cell">
                        <span className="metric-value tabular-nums">{importStats.withCoords}</span>
                        <span className="metric-label">Com GPS</span>
                    </div>
                    <div className="metric-cell">
                        <span className="metric-value tabular-nums">{importStats.pendingGeocode}</span>
                        <span className="metric-label">A localizar</span>
                    </div>
                </div>

                {importStats.withoutNumber > 0 && (
                    <div className="inline-notice inline-notice-warning">
                        <AlertCircle size={15} className="inline-notice-icon" aria-hidden="true" />
                        <p className="tabular-nums">
                            {importStats.withoutNumber} sem número (localização por rua ou CEP)
                            {importStats.specialZips > 0 ? ` · ${importStats.specialZips} CEP(s) especial(is)` : ''}.
                        </p>
                    </div>
                )}

                <Button
                    variant="outline"
                    size="sm"
                    fullWidth
                    className={`gps-origin-btn ${hasGpsOrigin ? 'gps-origin-btn-active' : ''}`}
                    onClick={onUseGpsStart}
                    disabled={isLocatingGps}
                >
                    <Crosshair size={15} />
                    {isLocatingGps
                        ? 'Obtendo localização...'
                        : hasGpsOrigin
                            ? 'Atualizar partida pelo meu GPS'
                            : 'Usar meu GPS como partida'}
                </Button>

                <div className="planner-form-grid">
                    <label className="field-group">
                        <span className="field-label">Priorizar</span>
                        <select
                            className="field-control"
                            value={optimizeBy}
                            onChange={(e) => onChangeOptimizeBy(e.target.value)}
                        >
                            <option value="distance">Menor distância</option>
                            <option value="duration">Menor tempo</option>
                        </select>
                    </label>

                    <label className="field-group">
                        <span className="field-label">Final da rota</span>
                        <select
                            className="field-control"
                            value={roundTrip ? 'roundtrip' : 'oneway'}
                            onChange={(e) => onChangeRoundTrip(e.target.value === 'roundtrip')}
                        >
                            <option value="oneway">Terminar na última entrega</option>
                            <option value="roundtrip">Voltar ao ponto de partida (ida e volta)</option>
                        </select>
                    </label>

                    <button
                        type="button"
                        className="disclosure-row"
                        onClick={onToggleAdvancedConfig}
                        aria-expanded={showAdvancedConfig}
                    >
                        <span>Opções avançadas</span>
                        {showAdvancedConfig ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>

                    {showAdvancedConfig && (
                        <div className="advanced-box">
                            <label className="field-group">
                                <span className="field-label">Iniciar em</span>
                                <select
                                    className="field-control"
                                    value={startPointId ?? ''}
                                    onChange={(e) => onChangeStartPointId(e.target.value)}
                                >
                                    <option value="">Automático (mais eficiente)</option>
                                    {items.map((it, i) => (
                                        <option key={it.id} value={it.id}>
                                            {i + 1}. {it.displayAddress || it.address}
                                        </option>
                                    ))}
                                </select>
                            </label>

                            <label className="field-group">
                                <span className="field-label">Perfil de operação</span>
                                <select
                                    className="field-control"
                                    value={routeProfile}
                                    onChange={(e) => onChangeRouteProfile(e.target.value)}
                                >
                                    <option value="neutral">Padrão</option>
                                    <option value="shopee">Shopee</option>
                                    <option value="mercado_livre">Mercado Livre</option>
                                </select>
                            </label>

                            <label className="field-group">
                                <span className="field-label">Reotimização automática</span>
                                <select
                                    className="field-control"
                                    value={autoReoptimize ? 'on' : 'off'}
                                    onChange={(e) => onChangeAutoReoptimize(e.target.value === 'on')}
                                >
                                    <option value="on">Ativada</option>
                                    <option value="off">Desativada</option>
                                </select>
                            </label>

                            {canMapColumns && (
                                <Button variant="outline" size="sm" fullWidth onClick={onOpenColumnMapper}>
                                    <SlidersHorizontal size={14} /> Mapear colunas manualmente
                                </Button>
                            )}
                        </div>
                    )}

                    <div className="sticky-cta-bar">
                        <Button variant="primary" fullWidth size="lg" onClick={onStartOptimization}>
                            <Zap size={17} /> Otimizar rota
                        </Button>
                    </div>
                </div>

                {geocodeIssues.length > 0 && (
                    <div className="geocode-issues-card">
                        <div className="geocode-issues-head">
                            <p className="field-label">Não localizados ({geocodeIssues.length})</p>
                            <p className="field-hint">
                                Corrija o texto abaixo e toque em Otimizar rota novamente.
                            </p>
                        </div>
                        <div className="geocode-issues-list">
                            {geocodeIssues.map((issue) => (
                                <div key={`issue-${issue.id}`} className="geocode-issue-item">
                                    {issue.trackingCode && (
                                        <span className="code-tag tabular-nums">{issue.trackingCode}</span>
                                    )}
                                    <input
                                        className="field-control"
                                        value={geocodeIssueEdits[String(issue.id)] ?? issue.address}
                                        onChange={(e) => onChangeIssueEdit(String(issue.id), e.target.value)}
                                        placeholder="Corrija o endereço"
                                    />
                                    {issue.observation && <p className="field-hint">Ref.: {issue.observation}</p>}
                                </div>
                            ))}
                        </div>
                        <div className="field-grid-2">
                            <Button variant="outline" size="sm" fullWidth onClick={onApplyGeocodeIssueEdits}>
                                Aplicar correções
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
