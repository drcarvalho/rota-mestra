import React from 'react';
import { Clock, Trash2, ChevronRight, X } from 'lucide-react';
import Card from '../ui/Card';
import SectionHeader from '../ui/SectionHeader';
import Button from '../ui/Button';

const formatRouteMeta = (entry) => {
    const count = Math.max(0, (entry.items?.length || 0) - 1);
    const parts = [`${count || entry.items?.length || 0} entrega${count === 1 ? '' : 's'}`];
    if (Number.isFinite(entry.routeInfo?.distance) && entry.routeInfo.distance > 0) {
        parts.push(`${(entry.routeInfo.distance / 1000).toFixed(1)} km`);
    }
    if (Number.isFinite(entry.routeInfo?.duration) && entry.routeInfo.duration > 0) {
        parts.push(`${Math.round(entry.routeInfo.duration / 60)} min`);
    }
    return parts.join(' · ');
};

const HistoryPanel = ({ routeHistory, onClear, onDeleteEntry, onLoad }) => {
    const handleClearAll = () => {
        if (routeHistory.length === 0) return;
        if (!window.confirm('Apagar todo o histórico de rotas salvas?')) return;
        onClear();
    };

    return (
        <Card className="animate-fade-in">
            <SectionHeader
                title="Histórico"
                subtitle="Reabra uma rota salva anteriormente."
                actions={routeHistory.length > 0 ? (
                    <Button variant="ghost" size="sm" className="btn-text-danger" onClick={handleClearAll}>
                        <Trash2 size={14} /> Limpar
                    </Button>
                ) : null}
            />

            {routeHistory.length === 0 ? (
                <div className="empty-inline-state">
                    <Clock size={26} aria-hidden="true" />
                    <p className="empty-inline-title">Nenhuma rota salva</p>
                    <p className="clean-muted">
                        Depois de otimizar, salve a rota em Ferramentas para consultá-la aqui.
                    </p>
                </div>
            ) : (
                <div className="history-list">
                    {routeHistory.map((entry) => (
                        <div key={entry.id} className="history-row">
                            <button
                                type="button"
                                className="history-item-btn"
                                onClick={() => onLoad(entry)}
                            >
                                <span className="history-item-copy">
                                    <span className="history-item-title">{entry.title}</span>
                                    <span className="history-item-meta tabular-nums">{formatRouteMeta(entry)}</span>
                                </span>
                                <ChevronRight size={16} className="history-item-arrow" aria-hidden="true" />
                            </button>
                            {onDeleteEntry && (
                                <button
                                    type="button"
                                    className="history-delete-btn"
                                    onClick={() => onDeleteEntry(entry.id)}
                                    aria-label={`Remover ${entry.title}`}
                                    title="Remover do histórico"
                                >
                                    <X size={14} />
                                </button>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </Card>
    );
};

export default HistoryPanel;
