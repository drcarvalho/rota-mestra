import React, { useMemo, useRef, useState } from 'react';
import {
    ChevronRight, ClipboardList, Download, Flag, Play, Star, X
} from 'lucide-react';
import FileUploader from '../FileUploader';
import Button from '../ui/Button';
import ShareAppCard from './ShareAppCard';
import {
    FREE_BETA, downloadCsvTemplate, frequentAddresses, loadFavorites,
    loadSavedStart, normalizeAddressKey, saveSavedStart, summarizeHistory,
    toggleFavorite, trackEvent
} from '../../utils/growth';

const formatRouteMeta = (entry) => {
    const items = Array.isArray(entry?.items) ? entry.items : [];
    const total = Math.max(0, items.length - 1);
    const statuses = entry?.stopStatuses || {};
    let done = 0;
    items.forEach((item, idx) => {
        if (idx > 0 && statuses[String(item.id)] === 'done') done += 1;
    });
    const km = Number.isFinite(entry?.routeInfo?.distance) && entry.routeInfo.distance > 0
        ? (entry.routeInfo.distance / 1000).toFixed(1).replace('.', ',') : null;
    return { total, done, km };
};

const summaryLine = (label, stats) => {
    if (!stats || stats.routes === 0) return null;
    const parts = [`${stats.done} de ${stats.total} ${stats.total === 1 ? 'entrega' : 'entregas'}`];
    if (stats.km > 0) parts.push(`${stats.km.toFixed(1).replace('.', ',')} km`);
    if (stats.min > 0) {
        const totalMin = Math.round(stats.min);
        parts.push(totalMin >= 60
            ? `cerca de ${Math.floor(totalMin / 60)} h ${totalMin % 60} min de trajeto`
            : `cerca de ${totalMin} min de trajeto`);
    }
    return `${label}: ${parts.join(' · ')}`;
};

// Tela inicial enxuta: um CTA primário (importar), continuar a última rota,
// exemplo em 1 toque e só o resumo que ajuda a começar o dia. O resto mora
// em Histórico/Configurações.
const OperationalDashboard = ({
    routeHistory = [], onUpload, onValidationError, uploadError, onDismissUploadError,
    onOpenPasteModal, onLoadHistoryEntry, onOpenHistoryTab, onStartDemo, onFeedback
}) => {
    const uploaderRef = useRef(null);
    const [favorites, setFavorites] = useState(loadFavorites);
    const [savedStart, setSavedStart] = useState(loadSavedStart);
    const latestRoute = routeHistory[0] || null;
    const latestMeta = useMemo(
        () => (latestRoute ? formatRouteMeta(latestRoute) : null), [latestRoute]
    );
    const summary = useMemo(() => summarizeHistory(routeHistory), [routeHistory]);
    const todayLine = summaryLine('Hoje', summary?.today);
    const weekLine = summaryLine('Últimos 7 dias', summary?.week);
    const frequent = useMemo(() => frequentAddresses(routeHistory), [routeHistory]);
    const favoriteKeys = useMemo(
        () => new Set(favorites.map((fav) => normalizeAddressKey(fav.address))), [favorites]
    );
    const latestStart = latestRoute?.items?.[0] || null;
    const canSaveLatestStart = Boolean(
        latestStart && !latestStart.isDemo
        && String(latestStart.id) !== 'gps-origin'
        && normalizeAddressKey(latestStart.address) !== normalizeAddressKey(savedStart?.address)
    );

    return (
        <section className="animate-fade-in onboarding-stack" aria-label="Começar uma rota">
            <div className="dashboard-hero-head">
                <h1 className="onboarding-title">Sua rota do dia, na melhor ordem</h1>
                <p className="onboarding-subtitle">
                    Para quem entrega de Shopee, Mercado Livre ou por conta própria:
                    envie a planilha e a rota monta sozinha, na melhor ordem. Aí é só entregar.
                    {FREE_BETA && <strong> Grátis no beta, sem cartão.</strong>}
                </p>
            </div>

            {latestRoute && latestMeta && (
                <button type="button" className="last-route-shortcut"
                    onClick={() => onLoadHistoryEntry(latestRoute)}>
                    <span className="last-route-copy">
                        <span className="last-route-icon-pill" aria-hidden="true">
                            <Play size={15} />
                        </span>
                        <span className="last-route-text-group">
                            <span className="last-route-title">
                                Continuar: <strong>{latestRoute.title}</strong>
                            </span>
                            <span className="last-route-meta tabular-nums">
                                {latestMeta.done > 0
                                    ? `${latestMeta.done} de ${latestMeta.total} ${latestMeta.total === 1 ? 'entrega feita' : 'entregas feitas'}`
                                    : `${latestMeta.total} ${latestMeta.total === 1 ? 'entrega' : 'entregas'}`}
                                {latestMeta.km ? ` · ${latestMeta.km} km` : ''}
                            </span>
                        </span>
                    </span>
                    <ChevronRight size={16} aria-hidden="true" className="icon-shrink-0" />
                </button>
            )}

            <FileUploader ref={uploaderRef} onUpload={onUpload} onValidationError={onValidationError} />

            {uploadError && (
                <div className="upload-error-card" role="alert">
                    <div className="upload-error-head">
                        <p className="upload-error-text">{uploadError}</p>
                        {onDismissUploadError && (
                            <button
                                type="button"
                                className="upload-error-close"
                                aria-label="Fechar aviso de erro"
                                onClick={onDismissUploadError}
                            >
                                <X size={14} aria-hidden="true" />
                            </button>
                        )}
                    </div>
                    <div className="upload-error-actions">
                        <Button
                            variant="primary"
                            size="sm"
                            onClick={() => {
                                onDismissUploadError?.();
                                uploaderRef.current?.openPicker?.();
                            }}
                        >
                            Tentar outra planilha
                        </Button>
                        <Button variant="outline" size="sm" onClick={onOpenPasteModal}>
                            <ClipboardList size={13} aria-hidden="true" /> Colar endereços
                        </Button>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                                trackEvent('template_downloaded');
                                downloadCsvTemplate();
                                onFeedback?.('Modelo baixado. Preencha, apague as linhas de exemplo e envie aqui.', 'success');
                            }}
                        >
                            <Download size={13} aria-hidden="true" /> Baixar modelo
                        </Button>
                    </div>
                </div>
            )}

            <div className="dashboard-quick-actions">
                <Button variant="outline" size="sm" fullWidth onClick={onOpenPasteModal}>
                    <ClipboardList size={14} /> Colar endereços
                </Button>
                <Button variant="outline" size="sm" fullWidth onClick={onStartDemo}>
                    <Play size={14} /> Ver rota de exemplo
                </Button>
            </div>

            <div className="home-help-row">
                <button type="button" className="text-link-btn"
                    onClick={() => {
                        trackEvent('template_downloaded');
                        downloadCsvTemplate();
                        onFeedback?.('Modelo baixado. Preencha, apague as linhas de exemplo e envie aqui.', 'success');
                    }}>
                    <Download size={13} aria-hidden="true" /> Baixar modelo de planilha
                </button>
                <details className="home-help-details">
                    <summary>Planilha não entrou?</summary>
                    <ul className="home-help-list">
                        <li>Use arquivo <strong>CSV ou XLSX</strong> (PDF e foto não funcionam).</li>
                        <li>Precisa ter uma coluna de <strong>endereço</strong> com rua e número.</li>
                        <li>Bairro, cidade e CEP ajudam a achar cada parada.</li>
                        <li>Sem planilha? Cole os endereços, um por linha, ou baixe o modelo acima.</li>
                    </ul>
                </details>
            </div>

            {(todayLine || weekLine) && (
                <p className="home-summary-line tabular-nums">
                    {todayLine || weekLine}
                    {onOpenHistoryTab && routeHistory.length > 1 && (
                        <>
                            {' · '}
                            <button type="button" className="text-link-btn" onClick={onOpenHistoryTab}>
                                Ver histórico
                            </button>
                        </>
                    )}
                </p>
            )}

            {(savedStart || canSaveLatestStart || frequent.length > 0) && (
                <div className="home-frequent">
                    {savedStart && (
                        <p className="home-saved-start">
                            <Flag size={13} aria-hidden="true" />
                            <span>
                                Ponto de partida salvo: <strong>{savedStart.address}</strong>
                                {' '}— ele entra sozinho nas próximas rotas.
                            </span>
                            <button type="button" className="chip-btn"
                                onClick={() => setSavedStart(saveSavedStart(null))}
                                aria-label="Apagar ponto de partida salvo">
                                <X size={12} aria-hidden="true" /> Apagar
                            </button>
                        </p>
                    )}
                    {canSaveLatestStart && (
                        <button type="button" className="text-link-btn home-save-start"
                            onClick={() => {
                                setSavedStart(saveSavedStart({
                                    address: latestStart.streetAddress || latestStart.address,
                                    coords: latestStart.coords || null
                                }));
                                onFeedback?.('Ponto de partida salvo. Ele entra sozinho nas próximas rotas.', 'success');
                            }}>
                            <Flag size={13} aria-hidden="true" /> Salvar o ponto de partida da última rota
                        </button>
                    )}
                    {frequent.length > 0 && (
                        <>
                            <span className="settings-group-label">Endereços frequentes</span>
                            <ul className="frequent-list">
                                {frequent.map((entry) => {
                                    const isFavorite = favoriteKeys.has(normalizeAddressKey(entry.address));
                                    return (
                                        <li key={entry.address} className="frequent-row">
                                            <button type="button" className="frequent-address frequent-copy"
                                                aria-label={`Copiar endereço ${entry.address}`}
                                                onClick={async () => {
                                                    try {
                                                        await navigator.clipboard.writeText(entry.address);
                                                        onFeedback?.('Endereço copiado.', 'success');
                                                    } catch {
                                                        onFeedback?.('Não foi possível copiar o endereço. Tente de novo.', 'error');
                                                    }
                                                }}>
                                                {entry.address}
                                                <span className="frequent-count tabular-nums"> · {entry.count} {entry.count === 1 ? 'vez' : 'vezes'}</span>
                                            </button>
                                            <button type="button"
                                                className={`chip-btn ${isFavorite ? 'chip-btn-active' : ''}`}
                                                aria-pressed={isFavorite}
                                                aria-label={isFavorite
                                                    ? `Tirar ${entry.address} dos favoritos`
                                                    : `Salvar ${entry.address} nos favoritos`}
                                                onClick={() => setFavorites(toggleFavorite(entry))}>
                                                <Star size={12} aria-hidden="true" />
                                                {isFavorite ? 'Salvo' : 'Salvar'}
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        </>
                    )}
                </div>
            )}

            <ShareAppCard compact onFeedback={onFeedback} />
        </section>
    );
};

export default OperationalDashboard;
