import React from 'react';
import {
    Trash2, History, Moon, Sun, Download, CheckCircle2, ArrowLeft, Navigation, Hand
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
    return (
        <Card className="animate-fade-in settings-card">
            <SectionHeader
                title="Configurações"
                subtitle="Preferências do aplicativo e cálculo operacional."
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
                                Deslizar (Uber/iFood)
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
                        <span className="field-hint">
                            No modo deslizar, arraste a barra verde para evitar toques acidentais no suporte ou bolso.
                        </span>
                    </div>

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
                                    Só próxima (direto)
                                </button>
                                <button
                                    type="button"
                                    className={`segmented-btn ${mapsNavMode === 'block' ? 'segmented-btn-active' : ''}`}
                                    onClick={() => onChangeMapsNavMode?.('block')}
                                    aria-pressed={mapsNavMode === 'block'}
                                >
                                    Bloco (até 10 paradas)
                                </button>
                            </div>
                            <span className="field-hint">
                                Só próxima inicia a navegação por voz na hora. O modo bloco envia até 10 paradas de uma vez.
                            </span>
                        </div>
                    )}

                    <div className="field-group">
                        <span className="field-label">Tela no modo motorista</span>
                        <div className="segmented-control" role="group" aria-label="Manter tela acesa no modo motorista">
                            <button
                                type="button"
                                className={`segmented-btn ${keepScreenAwake ? 'segmented-btn-active' : ''}`}
                                onClick={() => onChangeKeepScreenAwake?.(true)}
                                aria-pressed={keepScreenAwake}
                            >
                                Manter tela acesa
                            </button>
                            <button
                                type="button"
                                className={`segmented-btn ${!keepScreenAwake ? 'segmented-btn-active' : ''}`}
                                onClick={() => onChangeKeepScreenAwake?.(false)}
                                aria-pressed={!keepScreenAwake}
                            >
                                Padrão do aparelho
                            </button>
                        </div>
                    </div>
                </section>

                <section className="settings-group">
                    <h4 className="settings-group-label">Geocodificação</h4>
                    <label className="field-group">
                        <span className="field-label">Modo de busca</span>
                        <select
                            value={geocodeMode}
                            onChange={(e) => onChangeGeocodeMode(e.target.value)}
                            className="field-control"
                        >
                            <option value="fast">Rápido (OSM / CEP / HERE)</option>
                            <option value="accurate">Preciso (mais tentativas por endereço)</option>
                        </select>
                        <span className="field-hint">
                            Endereços já encontrados ficam salvos em cache para acelerar as próximas rotas.
                        </span>
                    </label>
                    <Button variant="outline" size="sm" fullWidth onClick={onClearGeocodeCache}>
                        <Trash2 size={14} /> Limpar cache local de endereços
                    </Button>
                </section>

                <section className="settings-group">
                    <h4 className="settings-group-label">Estimativa de combustível</h4>
                    <div className="field-grid-2">
                        <label className="field-group">
                            <span className="field-label">Preço (R$/L)</span>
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
                </section>

                <section className="settings-group">
                    <h4 className="settings-group-label">Aparência e aplicativo</h4>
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

                <section className="settings-group">
                    <h4 className="settings-group-label">Última busca</h4>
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
                    {(geocodeMetrics?.approximateCount > 0 || geocodeMetrics?.errorCount > 0) && (
                        <p className="field-hint tabular-nums">
                            Aproximados: {geocodeMetrics?.approximateCount || 0} · Não localizados: {geocodeMetrics?.errorCount || 0}
                        </p>
                    )}
                </section>

                <section className="settings-group">
                    <h4 className="settings-group-label">Dados locais</h4>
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
                </section>

                <Button variant="outline" fullWidth onClick={onBackToOptimizer}>
                    <ArrowLeft size={15} /> Voltar ao início
                </Button>
            </div>
        </Card>
    );
};

export default SettingsPanel;
