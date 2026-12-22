import React, { useState } from 'react';
import {
    Trash2, History, Moon, Sun, Download, CheckCircle2, Navigation, Hand, ChevronDown, ChevronUp, Bell, Crown, FileText, Database
} from 'lucide-react';
import Card from '../ui/Card';
import SectionHeader from '../ui/SectionHeader';
import Button from '../ui/Button';
import { getPlanToken, setPlanToken } from '../../utils/planToken.js';
import ShareAppCard from './ShareAppCard';
import { FEEDBACK_URL, FREE_BETA } from '../../utils/growth';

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
    onChangeTeamCode,
    onOpenPlans,
    onOpenLegal,
    onExportLocalData,
    onEraseLocalData,
    onFeedback
}) => {
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [confirmErase, setConfirmErase] = useState(false);
    const [planToken, setPlanTokenState] = useState(() => getPlanToken());

    return (
        <Card className="animate-fade-in settings-card">
            <SectionHeader
                title="Configurações"
            />

            <div className="settings-body">
                <section className="settings-group">
                    <h4 className="settings-group-label">Na entrega</h4>

                    <div className="field-group">
                        <span className="field-label">Navegação padrão</span>
                        <div className="segmented-control" role="group" aria-label="Navegação padrão">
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
                                <Hand size={14} aria-hidden="true" /> Botão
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
                        {confirmMode === 'swipe' && (
                            <span className="field-hint">Evita toque acidental.</span>
                        )}
                    </div>

                    <div className="field-group">
                        <span className="field-label">Tela durante a rota</span>
                        <div className="segmented-control" role="group" aria-label="Tela durante a rota">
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
                                Automática
                            </button>
                        </div>
                        <span className="field-hint">Gasta mais bateria.</span>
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
                                <Download size={14} /> Atalho na tela inicial
                            </Button>
                        ) : (
                            <Button variant="outline" size="sm" fullWidth disabled>
                                <CheckCircle2 size={14} /> Atalho criado
                            </Button>
                        )}
                    </div>
                    {onCreateDailyReminder && (
                        <Button variant="outline" size="sm" fullWidth onClick={onCreateDailyReminder}>
                            <Bell size={14} /> Baixar lembrete das 8h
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
                                <span className="field-label">Abrir no Google Maps</span>
                                <div className="segmented-control" role="group" aria-label="Como abrir no Google Maps">
                                    <button
                                        type="button"
                                        className={`segmented-btn ${mapsNavMode === 'single' ? 'segmented-btn-active' : ''}`}
                                        onClick={() => onChangeMapsNavMode?.('single')}
                                        aria-pressed={mapsNavMode === 'single'}
                                    >
                                        Só a próxima
                                    </button>
                                    <button
                                        type="button"
                                        className={`segmented-btn ${mapsNavMode === 'block' ? 'segmented-btn-active' : ''}`}
                                        onClick={() => onChangeMapsNavMode?.('block')}
                                        aria-pressed={mapsNavMode === 'block'}
                                    >
                                        10 de uma vez
                                    </button>
                                </div>
                            </div>
                        )}

                        <div className="field-group">
                            <span className="field-label">Achar endereços</span>
                            <div className="segmented-control" role="group" aria-label="Como achar os endereços">
                                <button
                                    type="button"
                                    className={`segmented-btn ${geocodeMode === 'fast' ? 'segmented-btn-active' : ''}`}
                                    onClick={() => onChangeGeocodeMode?.('fast')}
                                    aria-pressed={geocodeMode === 'fast'}
                                >
                                    Rápida
                                </button>
                                <button
                                    type="button"
                                    className={`segmented-btn ${geocodeMode === 'accurate' ? 'segmented-btn-active' : ''}`}
                                    onClick={() => onChangeGeocodeMode?.('accurate')}
                                    aria-pressed={geocodeMode === 'accurate'}
                                >
                                    Mais precisa
                                </button>
                            </div>
                            <span className="field-hint">
                                {geocodeMode === 'accurate'
                                    ? 'Tenta mais jeitos quando não acha.'
                                    : 'Mais rápido; repete só as que faltam.'}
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
                                    placeholder="Ex.: 5,80"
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
                                    placeholder="Ex.: 12"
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
                                    placeholder="Ex.: 2"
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
                        <span className="field-hint">
                            Quem usa o mesmo código compartilha os pontos conferidos.
                        </span>

                        <Button variant="outline" size="sm" fullWidth onClick={onClearGeocodeCache}>
                            <Trash2 size={14} /> Apagar endereços guardados
                        </Button>

                        <div className="field-grid-2">
                            <Button variant="danger-soft" size="sm" fullWidth onClick={onClearWorkspace}>
                                <Trash2 size={14} /> Apagar a rota atual
                            </Button>
                            <Button variant="danger-soft" size="sm" fullWidth onClick={onClearHistory}>
                                <History size={14} /> Apagar o histórico
                            </Button>
                        </div>
                    </div>
                )}

                <section className="settings-group">
                    <h4 className="settings-group-label">{FREE_BETA ? 'Beta gratuito e meus dados' : 'Plano e meus dados'}</h4>
                    <div className="field-grid-2">
                        <Button variant="outline" size="sm" fullWidth onClick={onOpenPlans}>
                            <Crown size={14} /> {FREE_BETA ? 'O que o beta libera' : 'Planos Free e Pro'}
                        </Button>
                        <Button variant="outline" size="sm" fullWidth onClick={onOpenLegal}>
                            <FileText size={14} /> Termos e privacidade
                        </Button>
                    </div>
                    {!FREE_BETA && (
                    <div className="field-group">
                        <label className="field-label" htmlFor="plan-token-input">Código do plano Pro</label>
                        <input
                            id="plan-token-input"
                            className="field-control"
                            type="password"
                            autoComplete="off"
                            placeholder="Cole o código recebido"
                            value={planToken}
                            onChange={(e) => { setPlanTokenState(e.target.value); setPlanToken(e.target.value); }}
                        />
                        <span className="field-hint">
                            Fica neste aparelho e libera o Pro.
                        </span>
                    </div>
                    )}
                    {FREE_BETA && (
                        <span className="field-hint">
                            Tudo liberado no beta: sem código, cartão ou cadastro.
                        </span>
                    )}
                    <ShareAppCard teamCode={teamCode} onFeedback={onFeedback} />
                    {FEEDBACK_URL && (
                        <a className="btn btn-outline btn-sm btn-full" href={FEEDBACK_URL}
                            target="_blank" rel="noopener noreferrer">
                            Dar opinião
                        </a>
                    )}
                    <span className="field-hint">
                        Tudo fica neste aparelho.
                    </span>
                    <div className="field-grid-2">
                        <Button variant="outline" size="sm" fullWidth onClick={onExportLocalData}>
                            <Database size={14} /> Baixar meus dados
                        </Button>
                        {!confirmErase ? (
                            <Button variant="danger-soft" size="sm" fullWidth onClick={() => setConfirmErase(true)}>
                                <Trash2 size={14} /> Apagar meus dados
                            </Button>
                        ) : (
                            <Button variant="danger" size="sm" fullWidth onClick={onEraseLocalData}>
                                Apagar tudo agora
                            </Button>
                        )}
                    </div>
                    {confirmErase && (
                        <span className="field-error">
                            Apaga rota, histórico, ajustes e pontos salvos. Sem volta.
                        </span>
                    )}
                    <Button
                        variant="ghost"
                        size="sm"
                        fullWidth
                        onClick={onBackToOptimizer}
                    >
                        Voltar ao início
                    </Button>
                </section>

            </div>
        </Card>
    );
};

export default SettingsPanel;
