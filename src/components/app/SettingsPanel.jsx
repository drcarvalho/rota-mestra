import React, { useState } from 'react';
import {
    Trash2, History, Moon, Sun, Download, CheckCircle2, ArrowLeft, Navigation, Hand, ChevronDown, ChevronUp, Bell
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
    onCreateDailyReminder,
    onClearGeocodeCache,
    fuelPrice,
    autonomy,
    onChangeFuelPrice,
    onChangeAutonomy,
    navApp = 'maps',
    onChangeNavApp,
    mapsNavMode = 'single',
    onChangeMapsNavMode,
    confirmMode = 'tap',
    onChangeConfirmMode,
    keepScreenAwake = true,
    onChangeKeepScreenAwake,
    geocodeMode = 'fast',
    onChangeGeocodeMode,
    serviceMinutesPerStop = 2,
    onChangeServiceMinutesPerStop,
    teamCode = '',
    onChangeTeamCode
}) => {
    const [showAdvanced, setShowAdvanced] = useState(false);

    return (
        <Card className="animate-fade-in settings-card">
            <SectionHeader
                title="Configurações"
                subtitle="Personalize do seu jeito."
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
                                className={`segmented-btn ${confirmMode === 'tap' ? 'segmented-btn-active' : ''}`}
                                onClick={() => onChangeConfirmMode?.('tap')}
                                aria-pressed={confirmMode === 'tap'}
                            >
                                <Hand size={14} aria-hidden="true" /> Botão (padrão)
                            </button>
                            <button
                                type="button"
                                className={`segmented-btn ${confirmMode === 'swipe' ? 'segmented-btn-active' : ''}`}
                                onClick={() => onChangeConfirmMode?.('swipe')}
                                aria-pressed={confirmMode === 'swipe'}
                            >
                                Deslizar
                            </button>
                        </div>
                        <span className="field-hint">
                            {confirmMode === 'tap'
                                ? 'Toque direto nos botões Entregue ou Não entregue.'
                                : 'Arraste o botão para confirmar e evitar toques acidentais.'}
                        </span>
                    </div>

                    <div className="field-group">
                        <span className="field-label">Tela no mapa</span>
                        <div className="segmented-control" role="group" aria-label="Manter tela acesa no mapa">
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
                        <span className="field-hint">Impede que o celular apague enquanto você dirige.</span>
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
                                <Download size={14} /> Criar atalho
                            </Button>
                        ) : (
                            <Button variant="outline" size="sm" fullWidth disabled>
                                <CheckCircle2 size={14} /> Instalado
                            </Button>
                        )}
                    </div>
                    {onCreateDailyReminder && (
                        <Button variant="outline" size="sm" fullWidth onClick={onCreateDailyReminder}>
                            <Bell size={14} /> Lembrete diário no calendário (08:00)
                        </Button>
                    )}
                </section>

                <button
                    type="button"
                    className="disclosure-row"
                    onClick={() => setShowAdvanced((v) => !v)}
                    aria-expanded={showAdvanced}
                >
                    <span>Mais ajustes</span>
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
                            <span className="field-label">Busca de endereços</span>
                            <div className="segmented-control" role="group" aria-label="Precisão da busca de endereços">
                                <button
                                    type="button"
                                    className={`segmented-btn ${geocodeMode === 'fast' ? 'segmented-btn-active' : ''}`}
                                    onClick={() => onChangeGeocodeMode?.('fast')}
                                    aria-pressed={geocodeMode === 'fast'}
                                >
                                    Rápida (padrão)
                                </button>
                                <button
                                    type="button"
                                    className={`segmented-btn ${geocodeMode === 'accurate' ? 'segmented-btn-active' : ''}`}
                                    onClick={() => onChangeGeocodeMode?.('accurate')}
                                    aria-pressed={geocodeMode === 'accurate'}
                                >
                                    Precisa
                                </button>
                            </div>
                            <span className="field-hint">
                                {geocodeMode === 'accurate'
                                    ? 'Tenta mais variações de número e bairro quando o endereço não é encontrado.'
                                    : 'Prioriza velocidade e faz segunda tentativa apenas nos endereços que falharem.'}
                            </span>
                        </div>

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

                        <div className="field-grid-2">
                            <label className="field-group">
                                <span className="field-label">Tempo/parada (min)</span>
                                <input
                                    type="number"
                                    step="1"
                                    min="0"
                                    max="20"
                                    value={serviceMinutesPerStop}
                                    onChange={(e) => onChangeServiceMinutesPerStop?.(Math.min(20, Math.max(0, Number.parseInt(e.target.value || '0', 10) || 0)))}
                                    className="field-control tabular-nums"
                                />
                            </label>
                            <label className="field-group">
                                <span className="field-label">Código da equipe</span>
                                <input
                                    type="text"
                                    value={teamCode}
                                    onChange={(e) => onChangeTeamCode?.(e.target.value)}
                                    placeholder="Ex.: equipe-bauru"
                                    maxLength={40}
                                    className="field-control"
                                />
                            </label>
                        </div>

                        <Button variant="outline" size="sm" fullWidth onClick={onClearGeocodeCache}>
                            <Trash2 size={14} /> Limpar cache de endereços
                        </Button>

                        <div className="field-grid-2">
                            <Button variant="danger-soft" size="sm" fullWidth onClick={onClearWorkspace}>
                                <Trash2 size={14} /> Limpar rota
                            </Button>
                            <Button variant="danger-soft" size="sm" fullWidth onClick={onClearHistory}>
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
