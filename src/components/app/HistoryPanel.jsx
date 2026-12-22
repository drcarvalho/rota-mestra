import React, { useMemo, useState } from 'react';
import { Clock, Trash2, ChevronRight, X, Search, Download } from 'lucide-react';
import Card from '../ui/Card';
import SectionHeader from '../ui/SectionHeader';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import StatusBadge from '../ui/StatusBadge';
import { exportEnrichedExcel } from '../../utils/cacheExport';
import { buildRouteKml } from '../../utils/routeExport';

const downloadKml = (entry) => {
    const { content, pointCount } = buildRouteKml(entry?.items || [], {
        title: entry?.title || 'RotaBoa — rota salva',
        deliveryCountMode: entry?.deliveryCountMode || 'packages'
    });
    if (pointCount === 0) return 0;
    const blob = new Blob([content], { type: 'application/vnd.google-earth.kml+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'rotaboa-rota-salva.kml';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return pointCount;
};

const formatRouteMeta = (entry) => {
    const items = Array.isArray(entry?.items) ? entry.items : [];
    const count = Math.max(0, items.length - 1);
    const shownCount = count || items.length || 0;
    const parts = [`${shownCount} ${shownCount === 1 ? 'entrega' : 'entregas'}`];
    if (Number.isFinite(entry.routeInfo?.distance) && entry.routeInfo.distance > 0) {
        parts.push(`${(entry.routeInfo.distance / 1000).toFixed(1).replace('.', ',')} km`);
    }
    if (Number.isFinite(entry.routeInfo?.duration) && entry.routeInfo.duration > 0) {
        const totalMin = Math.round(entry.routeInfo.duration / 60);
        parts.push(totalMin >= 60
            ? `${Math.floor(totalMin / 60)} h ${totalMin % 60} min`
            : `${totalMin} min`);
    }

    const statuses = entry?.stopStatuses || {};
    let done = 0;
    let failed = 0;
    items.forEach((item, idx) => {
        if (idx === 0) return;
        const st = statuses[String(item.id)] || 'pending';
        if (st === 'done') done += 1;
        else if (st === 'failed') failed += 1;
    });

    return {
        line: parts.join(' · '),
        total: count,
        done,
        failed
    };
};

const HistoryPanel = ({ routeHistory, onClear, onDeleteEntry, onLoad, onFeedback }) => {
    const [searchQuery, setSearchQuery] = useState('');

    const handleClearAll = () => {
        if (routeHistory.length === 0) return;
        onClear();
    };

    const handleExportEntry = async (entry) => {
        try {
            const count = await exportEnrichedExcel(entry.items || [], entry.stopStatuses || {}, {
                failureReasons: entry.failureReasons || {},
                deliveryProofs: entry.deliveryProofs || {},
                filename: 'rotaboa-historico.xlsx'
            });
            onFeedback?.(`Planilha do histórico baixada com ${count} ${count === 1 ? 'registro' : 'registros'}.`, 'success');
        } catch {
            const kmlPoints = downloadKml(entry);
            if (kmlPoints > 0) {
                onFeedback?.(`Não consegui gerar Excel; baixei em KML (${kmlPoints} pontos).`, 'info');
            } else {
                onFeedback?.('Não consegui baixar essa rota do histórico.', 'error');
            }
        }
    };

    const filteredHistory = useMemo(() => {
        const term = searchQuery.trim().toLowerCase();
        if (!term) return routeHistory;
        return routeHistory.filter((entry) => (
            String(entry.title || '').toLowerCase().includes(term)
            || String(entry.createdAt || '').toLowerCase().includes(term)
            || (entry.items || []).some((it) => (
                String(it.address || '').toLowerCase().includes(term)
                || String(it.city || '').toLowerCase().includes(term)
                || String(it.neighborhood || '').toLowerCase().includes(term)
            ))
        ));
    }, [routeHistory, searchQuery]);

    return (
        <Card className="animate-fade-in">
            <SectionHeader
                title="Histórico"
                subtitle="Suas rotas ficam salvas neste aparelho."
                actions={routeHistory.length > 0 ? (
                    <Button variant="ghost" size="sm" className="btn-text-danger" onClick={handleClearAll}>
                        <Trash2 size={14} aria-hidden="true" /> Apagar todo o histórico
                    </Button>
                ) : null}
            />

            {routeHistory.length > 1 && (
                <div className="route-search-wrap">
                    <Search size={14} className="route-search-icon" aria-hidden="true" />
                    <input
                        type="text"
                        aria-label="Buscar no histórico por data, cidade ou rua"
                        placeholder="Buscar por data, cidade ou rua"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="field-control route-search-input"
                    />
                </div>
            )}

            {routeHistory.length === 0 ? (
                <EmptyState
                    icon={<Clock size={22} />}
                    title="Nenhuma rota por aqui ainda"
                    description="Quando você montar a primeira rota, ela fica salva aqui para continuar de onde parou."
                />
            ) : filteredHistory.length === 0 ? (
                <p className="clean-muted route-empty-filter">
                        Nenhuma rota encontrada para “{searchQuery.trim()}”.
                        Confira a palavra ou apague a busca para ver todas as rotas.
                    </p>
            ) : (
                <div className="history-list">
                    {filteredHistory.map((entry) => {
                        const meta = formatRouteMeta(entry);
                        const isCompleted = meta.total > 0 && meta.done + meta.failed >= meta.total;
                        return (
                            <div key={entry.id} className="history-row">
                                <button
                                    type="button"
                                    className="history-item-btn"
                                    onClick={() => onLoad(entry)}
                                >
                                    <span className="history-item-leading">
                                        <span className="last-route-icon-pill" aria-hidden="true">
                                            <Clock size={14} />
                                        </span>
                                        <span className="history-item-copy">
                                            <span className="history-item-title">{entry.title}</span>
                                            <span className="history-item-meta tabular-nums">{meta.line}</span>
                                        </span>
                                    </span>
                                    <span className="history-item-trailing">
                                        {meta.done > 0 && (
                                            <StatusBadge
                                                tone={isCompleted ? 'success' : 'info'}
                                                label={`${meta.done}/${meta.total} entregues`}
                                            />
                                        )}
                                        <ChevronRight size={16} className="history-item-arrow" aria-hidden="true" />
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    className="history-delete-btn"
                                    onClick={() => void handleExportEntry(entry)}
                                    aria-label={`Baixar planilha de ${entry.title}`}
                                    title="Baixar planilha desta rota"
                                >
                                    <Download size={14} aria-hidden="true" />
                                </button>
                                {onDeleteEntry && (
                                    <button
                                        type="button"
                                        className="history-delete-btn"
                                        onClick={() => onDeleteEntry(entry.id)}
                                        aria-label={`Apagar ${entry.title} do histórico`}
                                        title="Apagar esta rota do histórico"
                                    >
                                        <X size={14} aria-hidden="true" />
                                    </button>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </Card>
    );
};

export default HistoryPanel;
