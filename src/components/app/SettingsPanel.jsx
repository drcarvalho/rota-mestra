import React, { useState } from 'react';
import {
    Trash2, History, Moon, Sun, Download, CheckCircle2, ArrowLeft, Navigation, Hand, ChevronDown, ChevronUp
} from 'lucide-react';
import Card from '../ui/Card';
import SectionHeader from '../ui/SectionHeader';
import Button from '../ui/Button';

const SettingsPanel = ({
    onClearWorkspace,
    onClearHistory,
    onBackToOptimizer,
    onToggleTheme,
    isDarkMode,
    onInstallApp,
    isAppInstalled,
    geocodeMode,
    onChangeGeocodeMode,
    geocodeMetrics,
    onClearGeocodeCache,
    fuelPrice,
    autonomy,
    onChangeFuelPrice,
    onChangeAutonomy,
    navApp = 'maps',
    onChangeNavApp,
    mapsNavMode = 'single',
    onChangeMapsNavMode,
    confirmMode = 'swipe',
    onChangeConfirmMode,
    keepScreenAwake = true,
    onChangeKeepScreenAwake
}) => {
    const [showAdvanced, setShowAdvanced] = useState(false);

    return (
        <Card className="animate-fade-in settings-card">
            <SectionHeader
                title="Configurações"
                subtitle="Ajustes rápidos para suas entregas."
            />

            <div className="settings-body">
                <section className="settings-group">
                    <h4 className="settings-group-label">Na entrega</h4>

                    <div className="field-group">
                        <span className="field-label">GPS padrão</span>
                        <div className="segmented-control" role="group" aria-label="GPS padrão">
                            <button
                                type="button"
                                className={`segmented-btn ${navApp === 'maps' ? 'segmented-btn-active' : ''}`}
                                onClick={() => onChangeNavApp?.('maps')}
                                aria-pressed={navApp === 'maps'}
                            >
                                <Navigation size={14} aria-hidden="true" /> Google Maps
                            </button>
                            <button
                                type="button"
                                className={`segmented-btn ${navApp === 'waze' ? 'segmented-btn-active' : ''}`}
                                onClick={() => onChangeNavApp?.('waze')}
                                aria-pressed={navApp === 'waze'}
                            >
                                <Navigation size={14} aria-hidden="true" /> Waze
                            </button>
                        </div>
                    </div>

                    <div className="field-group">
                        <span className="field-label">Confirmar entrega</span>
                        <div className="segmented-control" role="group" aria-label="Modo de confirmação da entrega">
                            <button
                                type="button"
                                className={`segmented-btn ${confirmMode === 'swipe' ? 'segmented-btn-active' : ''}`}
                                onClick={() => onChangeConfirmMode?.('swipe')}
                                aria-pressed={confirmMode === 'swipe'}
                            >
                                Deslizar
                            </button>
                            <button
                                type="button"
                                className={`segmented-btn ${confirmMode === 'tap' ? 'segmented-btn-active' : ''}`}
                                onClick={() => onChangeConfirmMode?.('tap')}
                                aria-pressed={confirmMode === 'tap'}
                            >
                                <Hand size={14} aria-hidden="true" /> 1 toque
                            </button>
                        </div>
                    </div>
                </section>

                <section className="settings-group">
                    <h4 className="settings-group-label">Aplicativo</h4>
                    <div className="field-grid-2">
                        <Button variant="outline" size="sm" fullWidth onClick={onToggleTheme}>
                            {isDarkMode ? <Sun size={14} /> : <Moon size={14} />}
                            {isDarkMode ? 'Tema claro' : 'Tema escuro'}
                        </Button>
                        {!isAppInstalled ? (
                            <Button variant="outline" size="sm" fullWidth onClick={onInstallApp}>
                                <Download size={14} /> Instalar app
                            </Button>
                        ) : (
                            <Button variant="outline" size="sm" fullWidth disabled>
                                <CheckCircle2 size={14} /> Instalado
                            </Button>
                        )}
                    </div>
                </section>

                <button
                    type="button"
                    className="disclosure-row"
                    onClick={() => setShowAdvanced((v) => !v)}
                    aria-expanded={showAdvanced}
                >
                    <span>Ajustes avançados</span>
                    {showAdvanced ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>

                {showAdvanced && (
                    <div className="advanced-box">
                        {navApp === 'maps' && (
                            <div className="field-group">
                                <span className="field-label">Abertura no Google Maps</span>
                                <div className="segmented-control" role="group" aria-label="Modo de navegação no Google Maps">
                                    <button
                                        type="button"
                                        className={`segmented-btn ${mapsNavMode === 'single' ? 'segmented-btn-active' : ''}`}
                                        onClick={() => onChangeMapsNavMode?.('single')}
                                        aria-pressed={mapsNavMode === 'single'}
                                    >
                                        Só próxima
                                    </button>
                                    <button
                                        type="button"
                                        className={`segmented-btn ${mapsNavMode === 'block' ? 'segmented-btn-active' : ''}`}
                                        onClick={() => onChangeMapsNavMode?.('block')}
                                        aria-pressed={mapsNavMode === 'block'}
                                    >
                                        Bloco (10 paradas)
                                    </button>
                                </div>
                            </div>
                        )}

                        <div className="field-group">
                            <span className="field-label">Tela no modo mapa</span>
                            <div className="segmented-control" role="group" aria-label="Manter tela acesa no modo motorista">
                                <button
                                    type="button"
                                    className={`segmented-btn ${keepScreenAwake ? 'segmented-btn-active' : ''}`}
                                    onClick={() => onChangeKeepScreenAwake?.(true)}
                                    aria-pressed={keepScreenAwake}
                                >
                                    Manter acesa
                                </button>
                                <button
                                    type="button"
                                    className={`segmented-btn ${!keepScreenAwake ? 'segmented-btn-active' : ''}`}
                                    onClick={() => onChangeKeepScreenAwake?.(false)}
                                    aria-pressed={!keepScreenAwake}
                                >
                                    Padrão
                                </button>
                            </div>
                        </div>

                        <label className="field-group">
                            <span className="field-label">Modo de busca de endereços</span>
                            <select
                                value={geocodeMode}
                                onChange={(e) => onChangeGeocodeMode(e.target.value)}
                                className="field-control"
                            >
                                <option value="fast">Rápido (OSM / CEP / HERE)</option>
                                <option value="accurate">Preciso (mais tentativas)</option>
                            </select>
                        </label>

                        <div className="field-grid-2">
                            <label className="field-group">
                                <span className="field-label">Combustível (R$/L)</span>
                                <input
                                    type="number"
                                    step="0.10"
                                    min="0.50"
                                    max="30"
                                    value={fuelPrice}
                                    onChange={(e) => onChangeFuelPrice(e.target.value)}
                                    className="field-control tabular-nums"
                                />
                            </label>
                            <label className="field-group">
                                <span className="field-label">Consumo (km/L)</span>
                                <input
                                    type="number"
                                    step="0.5"
                                    min="1"
                                    max="100"
                                    value={autonomy}
                                    onChange={(e) => onChangeAutonomy(e.target.value)}
                                    className="field-control tabular-nums"
                                />
                            </label>
                        </div>

                        <div className="metric-strip metric-strip-4">
                            <div className="metric-cell">
                                <span className="metric-value tabular-nums">
                                    {Math.round((geocodeMetrics?.durationMs || 0) / 1000)}s
                                </span>
                                <span className="metric-label">Tempo</span>
                            </div>
                            <div className="metric-cell">
                                <span className="metric-value tabular-nums">
                                    {geocodeMetrics?.uniqueAddresses || 0}
                                </span>
                                <span className="metric-label">Únicos</span>
                            </div>
                            <div className="metric-cell">
                                <span className="metric-value tabular-nums">
                                    {geocodeMetrics?.cacheHits || 0}
                                </span>
                                <span className="metric-label">Cache</span>
                            </div>
                            <div className="metric-cell">
                                <span className="metric-value metric-value-success tabular-nums">
                                    {geocodeMetrics?.successCount || 0}
                                </span>
                                <span className="metric-label">OK</span>
                            </div>
                        </div>

                        <Button variant="outline" size="sm" fullWidth onClick={onClearGeocodeCache}>
                            <Trash2 size={14} /> Limpar cache de endereços
                        </Button>

                        <div className="field-grid-2">
                            <Button variant="outline" size="sm" fullWidth className="btn-danger-soft" onClick={onClearWorkspace}>
                                <Trash2 size={14} /> Limpar rota
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                fullWidth
                                className="btn-danger-soft"
                                onClick={onClearHistory}
                            >
                                <History size={14} /> Limpar histórico
                            </Button>
                        </div>
                    </div>
                )}

                <Button variant="outline" fullWidth onClick={onBackToOptimizer}>
                    <ArrowLeft size={15} /> Voltar
                </Button>
            </div>
        </Card>
    );
};

export default SettingsPanel;
