import React from 'react';
import { Crosshair, SlidersHorizontal, Zap } from 'lucide-react';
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
        <div className="animate-slide-up panel-stack">
            <div className="bento-card">
                <h3 className="planner-title">Montar rota</h3>
                <div className="import-ready-pill">
                    {importStats.isSpx ? 'Planilha Shopee (SPX) detectada' : 'Planilha validada e pronta para otimização'}
                </div>
                <p className="clean-muted planner-meta">
                    {routeCountLabel} · {importStats.withCoords} com coordenadas · {importStats.pendingGeocode} para geocodificar
                </p>
                {importStats.withoutNumber > 0 && (
                    <p className="clean-muted planner-meta">
                        {importStats.withoutNumber} sem número (precisão por rua/CEP)
                        {importStats.specialZips > 0 ? ` · ${importStats.specialZips} CEP(s) especial(is)` : ''}
                    </p>
                )}
                {detectedCity && <p className="clean-muted planner-city">Região principal: {detectedCity}</p>}

                <Button
                    variant="outline"
                    size="sm"
                    fullWidth
                    className="gps-origin-btn"
                    onClick={onUseGpsStart}
                    disabled={isLocatingGps}
                >
                    <Crosshair size={15} />
                    {isLocatingGps
                        ? 'Obtendo localização GPS...'
                        : hasGpsOrigin
                            ? 'Atualizar partida pelo meu GPS'
                            : 'Usar meu GPS como partida'}
                </Button>

                <div className="planner-quick-actions">
                    <Button variant="outline" size="sm" fullWidth onClick={onToggleAdvancedConfig}>
                        {showAdvancedConfig ? 'Ocultar avançado' : 'Avançado'}
                    </Button>
                    <Button variant="outline" size="sm" fullWidth onClick={onResetWorkspace}>
                        Trocar planilha
                    </Button>
                </div>

                {canMapColumns && (
                    <Button
                        variant="outline"
                        size="sm"
                        fullWidth
                        className="mapper-trigger-btn"
                        onClick={onOpenColumnMapper}
                    >
                        <SlidersHorizontal size={14} /> Mapear colunas manualmente
                    </Button>
                )}

                <div className="planner-form-grid">
                    <div className="config-option">
                        <span className="config-label">Priorizar</span>
                        <select value={optimizeBy} onChange={(e) => onChangeOptimizeBy(e.target.value)}>
                            <option value="distance">Menor distância</option>
                            <option value="duration">Menor tempo</option>
                        </select>
                    </div>
                    <div className="config-option">
                        <span className="config-label">Final da rota</span>
                        <select
                            value={roundTrip ? 'roundtrip' : 'oneway'}
                            onChange={(e) => onChangeRoundTrip(e.target.value === 'roundtrip')}
                        >
                            <option value="oneway">Terminar na última entrega</option>
                            <option value="roundtrip">Voltar ao ponto de partida (ida e volta)</option>
                        </select>
                    </div>
                    {showAdvancedConfig && (
                        <>
                            <div className="config-option">
                                <span className="config-label">Iniciar em</span>
                                <select value={startPointId ?? ''} onChange={(e) => onChangeStartPointId(e.target.value)}>
                                    <option value="">Automático (mais eficiente)</option>
                                    {items.map((it, i) => (
                                        <option key={it.id} value={it.id}>
                                            {i + 1}. {it.displayAddress || it.address}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="config-option">
                                <span className="config-label">Perfil</span>
                                <select value={routeProfile} onChange={(e) => onChangeRouteProfile(e.target.value)}>
                                    <option value="neutral">Padrão</option>
                                    <option value="shopee">Shopee</option>
                                    <option value="mercado_livre">Mercado Livre</option>
                                </select>
                            </div>
                            <div className="config-option">
                                <span className="config-label">Reotimização contínua</span>
                                <select
                                    value={autoReoptimize ? 'on' : 'off'}
                                    onChange={(e) => onChangeAutoReoptimize(e.target.value === 'on')}
                                >
                                    <option value="on">Ativada (recomendada)</option>
                                    <option value="off">Desativada</option>
                                </select>
                            </div>
                        </>
                    )}
                    <Button variant="p" fullWidth size="lg" className="sticky-optimize-btn" onClick={onStartOptimization}>
                        <Zap size={19} fill="white" /> Otimizar rota
                    </Button>
                </div>

                {geocodeIssues.length > 0 && (
                    <div className="geocode-issues-card">
                        <p className="config-label">Endereços não localizados ({geocodeIssues.length})</p>
                        <p className="clean-muted geocode-issues-subtitle">
                            Ajuste os campos abaixo e execute a otimização novamente.
                        </p>
                        <div className="geocode-issues-list">
                            {geocodeIssues.map((issue) => (
                                <div key={`issue-${issue.id}`} className="geocode-issue-item">
                                    {issue.trackingCode && (
                                        <span className="clean-muted issue-tracking-code">{issue.trackingCode}</span>
                                    )}
                                    <input
                                        value={geocodeIssueEdits[String(issue.id)] ?? issue.address}
                                        onChange={(e) => onChangeIssueEdit(String(issue.id), e.target.value)}
                                        placeholder="Corrija o endereço"
                                    />
                                    {issue.observation && <p className="clean-muted">Ref.: {issue.observation}</p>}
                                </div>
                            ))}
                        </div>
                        <div className="geocode-issues-actions">
                            <Button variant="outline" size="sm" fullWidth onClick={onApplyGeocodeIssueEdits}>
                                Aplicar correções
                            </Button>
                            <Button variant="outline" size="sm" fullWidth onClick={onClearGeocodeIssues}>
                                Limpar pendências
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                fullWidth
                                style={{ gridColumn: '1 / -1' }}
                                onClick={onExportDiagnosticExcel}
                            >
                                Exportar Excel (.xlsx)
                            </Button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default PlannerPanel;
