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
    deliveryCountMode,
    onChangeDeliveryCountMode,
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
    const summaryParts = [
        deliveryCountMode === 'stops' ? 'Por paradas' : 'Por pacotes',
        optimizeBy === 'duration' ? 'Menor tempo' : 'Menor distância',
        roundTrip ? 'Ida e volta' : 'Só ida'
    ];

    return (
        <div className="animate-fade-in panel-stack">
            <section className="card planner-card">
                <div className="card-head-row">
                    <div>
                        <span className="eyebrow-tag eyebrow-tag-success">
                            {importStats.isSpx ? 'Shopee (SPX) · Passo 2 de 3' : 'Planilha pronta · Passo 2 de 3'}
                        </span>
                        <h2 className="panel-heading">Pronto para otimizar</h2>
                        <p className="clean-muted">
                            {detectedCity
                                ? `Região: ${detectedCity}. Confirme a partida e toque em Otimizar.`
                                : 'Se quiser, use seu GPS como partida e toque em Otimizar rota.'}
                        </p>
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

                <div className="planner-form-grid">
                    <Button
                        variant="outline"
                        size="md"
                        fullWidth
                        className={`gps-origin-btn ${hasGpsOrigin ? 'gps-origin-btn-active' : ''}`}
                        onClick={onUseGpsStart}
                        disabled={isLocatingGps}
                    >
                        <Crosshair size={15} />
                        {isLocatingGps
                            ? 'Obtendo localização...'
                            : hasGpsOrigin
                                ? 'Partida pelo GPS ativa (atualizar)'
                                : 'Usar meu GPS como partida (opcional)'}
                    </Button>

                    <div className="sticky-cta-bar">
                        <Button variant="primary" fullWidth size="lg" onClick={onStartOptimization}>
                            <Zap size={17} /> Otimizar rota
                        </Button>
                    </div>

                    <button
                        type="button"
                        className="disclosure-row"
                        onClick={onToggleAdvancedConfig}
                        aria-expanded={showAdvancedConfig}
                    >
                        <span className="disclosure-summary-wrap">
                            <span>Personalizar ajustes</span>
                            <span className="disclosure-summary-hint">{summaryParts.join(' · ')}</span>
                        </span>
                        {showAdvancedConfig ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>

                    {showAdvancedConfig && (
                        <div className="advanced-box">
                            <label className="field-group">
                                <span className="field-label">Agrupamento</span>
                                <select
                                    className="field-control"
                                    value={deliveryCountMode}
                                    onChange={(e) => onChangeDeliveryCountMode(e.target.value)}
                                >
                                    <option value="stops">Por paradas (quadra)</option>
                                    <option value="packages">Por pacotes individuais</option>
                                </select>
                            </label>

                            <div className="field-grid-2">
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
                                        <option value="oneway">Última entrega</option>
                                        <option value="roundtrip">Ida e volta</option>
                                    </select>
                                </label>
                            </div>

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

                            <div className="field-grid-2">
                                <label className="field-group">
                                    <span className="field-label">Perfil</span>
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
                                    <span className="field-label">Reotimização auto</span>
                                    <select
                                        className="field-control"
                                        value={autoReoptimize ? 'on' : 'off'}
                                        onChange={(e) => onChangeAutoReoptimize(e.target.value === 'on')}
                                    >
                                        <option value="on">Ativada</option>
                                        <option value="off">Desativada</option>
                                    </select>
                                </label>
                            </div>

                            {canMapColumns && (
                                <Button variant="outline" size="sm" fullWidth onClick={onOpenColumnMapper}>
                                    <SlidersHorizontal size={14} /> Mapear colunas manualmente
                                </Button>
                            )}
                        </div>
                    )}
                </div>

                {geocodeIssues.length > 0 && (
                    <div className="geocode-issues-card">
                        <div className="geocode-issues-head">
                            <p className="field-label">Não localizados ({geocodeIssues.length})</p>
                            <p className="field-hint">
                                Edite o endereço abaixo e toque em Salvar e reotimizar.
                            </p>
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
                                                    title="Preencher busca apenas pelo CEP"
                                                >
                                                    Só CEP
                                                </button>
                                            )}
                                            {onRemoveGeocodeIssue && (
                                                <button
                                                    type="button"
                                                    className="chip-btn"
                                                    onClick={() => onRemoveGeocodeIssue(issue.id)}
                                                    title="Remover esta entrega da rota"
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
                                    {issue.observation && <p className="field-hint">Ref.: {issue.observation}</p>}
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
