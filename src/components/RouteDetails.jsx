import React, { useMemo, useState } from 'react';
import {
    Navigation,
    MapPin,
    Download,
    ExternalLink,
    CheckCircle2,
    XCircle,
    Copy,
    Search,
    Share2
} from 'lucide-react';
import Card from './ui/Card';
import Button from './ui/Button';
import SectionHeader from './ui/SectionHeader';
import StatusBadge from './ui/StatusBadge';
import { buildStopGroups } from '../utils/stopGrouping';
import { exportEnrichedExcel, formatPrecisionLabel } from '../utils/cacheExport';
import {
    buildGoogleMapsBlocks,
    buildSingleStopGoogleMapsUrl,
    buildSingleStopWazeUrl
} from '../utils/navigation';

const pluralize = (count, singular, plural = `${singular}s`) => `${count} ${count === 1 ? singular : plural}`;

const RouteDetails = ({
    items,
    unresolvedItems = [],
    stopStatuses = {},
    failureReasons = {},
    deliveryCountMode = 'packages',
    onMarkDone,
    onMarkFailed,
    onCopyAddress,
    onActionFeedback
}) => {
    const [searchTerm, setSearchTerm] = useState('');
    const [blocksOnlyPending, setBlocksOnlyPending] = useState(true);
    const routeItems = useMemo(() => (Array.isArray(items) ? items : []), [items]);

    const mapsBlocks = useMemo(
        () => buildGoogleMapsBlocks(routeItems, { onlyPending: blocksOnlyPending, stopStatuses }),
        [routeItems, blocksOnlyPending, stopStatuses]
    );

    const openUrl = (url) => {
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    const openNextStopGoogleMaps = () => {
        const next = routeItems.find((item, idx) => idx > 0 && (stopStatuses[String(item.id)] || 'pending') === 'pending');
        if (!next) {
            onActionFeedback?.('Nenhuma entrega pendente para navegação.', 'info');
            return;
        }
        openUrl(buildSingleStopGoogleMapsUrl(next));
    };

    const openNextStopWaze = () => {
        const next = routeItems.find((item, idx) => idx > 0 && (stopStatuses[String(item.id)] || 'pending') === 'pending');
        if (!next) {
            onActionFeedback?.('Nenhuma entrega pendente para navegação.', 'info');
            return;
        }
        openUrl(buildSingleStopWazeUrl(next));
    };

    const shareWhatsApp = () => {
        if (routeItems.length < 2) {
            onActionFeedback?.('Adicione entregas antes de compartilhar a rota.', 'info');
            return;
        }
        const lines = routeItems.slice(1, 26).map((item, i) => {
            const st = stopStatuses[String(item.id)] || 'pending';
            const badge = st === 'done' ? '[OK]' : st === 'failed' ? '[FALHA]' : '[PEND]';
            const reason = st === 'failed' && failureReasons[String(item.id)] ? ` (${failureReasons[String(item.id)]})` : '';
            const tn = item.trackingCode ? `${item.trackingCode} - ` : '';
            return `${i + 1}. ${badge} ${tn}${item.displayAddress || item.address}${reason}`;
        });
        if (routeItems.length > 26) {
            lines.push(`... e mais ${routeItems.length - 26} entrega(s).`);
        }
        const text = `*RotaBoa - Lista de Entregas*\nPartida: ${routeItems[0].displayAddress || routeItems[0].address}\n\n${lines.join('\n')}`;
        openUrl(`https://wa.me/?text=${encodeURIComponent(text)}`);
    };

    const exportCSV = () => {
        const esc = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
        const headers = ['Ordem', 'SPX TN', 'AT ID', 'Status', 'Motivo Falha', 'Endereço', 'Bairro', 'CEP', 'Observação', 'Lat', 'Lon', 'Cache Status', 'Precisão'];
        const rows = routeItems.map((item, idx) => {
            const st = idx === 0 ? 'partida' : (stopStatuses[String(item.id)] || 'pending');
            return [
                idx + 1,
                esc(item.trackingCode || ''),
                esc(item.taskId || ''),
                st,
                esc(st === 'failed' ? (failureReasons[String(item.id)] || '') : ''),
                esc(item.address || ''),
                esc(item.neighborhood || ''),
                esc(item.zipCode || ''),
                esc(item.observation || ''),
                item.coords?.lat ?? '',
                item.coords?.lon ?? '',
                esc(item.cacheStatus || ''),
                esc(formatPrecisionLabel(item))
            ];
        });

        const csvContent = [
            headers.join(','),
            ...rows.map((row) => row.join(','))
        ].join('\n');

        const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);
        link.setAttribute('href', url);
        link.setAttribute('download', 'rota_profissional_mestra.csv');
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        onActionFeedback?.('Arquivo CSV salvo.', 'success');
    };

    const handleExportExcel = async () => {
        try {
            const count = await exportEnrichedExcel(routeItems, stopStatuses, { unresolvedItems, failureReasons });
            onActionFeedback?.(`Excel com cache salvo (${count} registros).`, 'success');
        } catch {
            onActionFeedback?.('Não foi possível exportar o Excel.', 'error');
        }
    };

    const statusMeta = (item, idx) => {
        if (idx === 0) return { label: 'Partida', color: '#10b981', background: 'rgba(16, 185, 129, 0.06)' };
        const value = stopStatuses[String(item.id)] || 'pending';
        if (value === 'done') return { label: 'Entregue', color: '#10b981', background: 'rgba(16, 185, 129, 0.06)' };
        if (value === 'failed') return { label: 'Não entregue', color: '#ef4444', background: 'rgba(239, 68, 68, 0.06)' };
        return { label: 'Pendente', color: '#2563eb', background: 'var(--bg)' };
    };

    const normalizedSearch = searchTerm.trim().toLowerCase();
    const filteredItems = useMemo(() => {
        return routeItems
            .map((item, idx) => ({ item, idx }))
            .filter(({ item, idx }) => {
                if (!normalizedSearch) return true;
                return [
                    item.address,
                    item.neighborhood,
                    item.zipCode,
                    item.trackingCode,
                    item.taskId,
                    item.externalStop,
                    item.label,
                    failureReasons[String(item.id)],
                    idx + 1
                ].some((field) => String(field ?? '').toLowerCase().includes(normalizedSearch));
            });
    }, [routeItems, normalizedSearch, failureReasons]);

    const showSearch = routeItems.length > 8;
    const hasPendingStop = routeItems.some((item, idx) => idx > 0 && (stopStatuses[String(item.id)] || 'pending') === 'pending');
    const hasRouteToOpen = routeItems.length >= 2;
    const stopGroups = useMemo(() => buildStopGroups(routeItems), [routeItems]);
    const itemIndexById = useMemo(() => {
        const map = new Map();
        routeItems.forEach((item, idx) => map.set(String(item.id), idx));
        return map;
    }, [routeItems]);

    if (routeItems.length === 0) return null;

    return (
        <div className="route-details-wrap">
            <Card style={{ padding: '1rem' }}>
                <SectionHeader
                    title={(
                        <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 800 }}>
                            <MapPin size={17} color="var(--primary)" /> Lista operacional
                        </span>
                    )}
                    actions={(
                        <Button variant="outline" className="btn-icon" onClick={exportCSV} title="Baixar CSV" aria-label="Baixar CSV">
                            <Download size={17} />
                        </Button>
                    )}
                />

                {showSearch && (
                    <div className="route-search-wrap">
                        <Search size={14} className="route-search-icon" />
                        <input
                            type="text"
                            placeholder="Buscar endereço, bairro, CEP, SPX TN ou motivo..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="route-search-input"
                        />
                    </div>
                )}

                {deliveryCountMode === 'stops' && stopGroups.length > 0 && (
                    <div style={{ marginBottom: '0.8rem', display: 'grid', gap: '0.55rem' }}>
                        <p className="config-label">Visão por paradas</p>
                        {stopGroups.map((group) => {
                            const stats = group.items.reduce((acc, packageItem) => {
                                const statusValue = stopStatuses[String(packageItem.id)] || 'pending';
                                if (statusValue === 'done') acc.done += 1;
                                else if (statusValue === 'failed') acc.failed += 1;
                                else acc.pending += 1;
                                return acc;
                            }, { done: 0, failed: 0, pending: 0 });
                            const groupAddress = group.items[0]?.displayAddress || group.items[0]?.address || '-';
                            return (
                                <details key={group.key} className="route-stop-item" style={{ padding: '0.7rem', borderRadius: '12px' }}>
                                    <summary style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem' }}>
                                        <span style={{ fontWeight: 800 }}>Parada {group.stopOrder}</span>
                                        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 700 }}>
                                            {pluralize(group.items.length, 'pacote')} · {stats.pending} pendente(s)
                                        </span>
                                    </summary>
                                    <p style={{ marginTop: '0.4rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{groupAddress}</p>
                                    <div style={{ marginTop: '0.45rem', display: 'grid', gap: '0.35rem' }}>
                                        {group.items.map((packageItem, packageLocalIndex) => {
                                            const packageIndex = group.indices[packageLocalIndex] ?? itemIndexById.get(String(packageItem.id)) ?? 0;
                                            const statusValue = stopStatuses[String(packageItem.id)] || 'pending';
                                            const statusLabel = statusValue === 'done' ? 'Entregue' : statusValue === 'failed' ? 'Não entregue' : 'Pendente';
                                            const reason = statusValue === 'failed' ? failureReasons[String(packageItem.id)] : '';
                                            return (
                                                <div key={packageItem.id} style={{ border: '1px solid var(--border)', borderRadius: '10px', padding: '0.48rem 0.55rem', background: 'rgba(var(--card-bg-rgb),0.75)' }}>
                                                    <p style={{ fontWeight: 700, fontSize: '0.78rem' }}>
                                                        Pacote #{packageIndex + 1} {packageItem.trackingCode ? `· ${packageItem.trackingCode}` : (packageItem.label ? `· ${packageItem.label}` : '')}
                                                    </p>
                                                    <p style={{ fontSize: '0.76rem', marginTop: '0.18rem' }}>{packageItem.displayAddress || packageItem.address}</p>
                                                    {packageItem.observation && (
                                                        <p style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.08rem' }}>
                                                            Ref.: {packageItem.observation}
                                                        </p>
                                                    )}
                                                    <p style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                                                        Status: {statusLabel}{reason ? ` · ${reason}` : ''}
                                                    </p>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </details>
                            );
                        })}
                    </div>
                )}

                <div className="route-stops-scroll custom-scroll">
                    {filteredItems.map(({ item, idx }) => {
                        const meta = statusMeta(item, idx);
                        const badgeTone = meta.label === 'Entregue' ? 'success' : meta.label === 'Não entregue' ? 'error' : meta.label === 'Pendente' ? 'warning' : 'info';
                        const reason = stopStatuses[String(item.id)] === 'failed' ? failureReasons[String(item.id)] : '';
                        return (
                            <div key={item.id} className="route-stop-item" style={{ background: meta.background, borderColor: idx === 0 ? 'var(--success)' : undefined }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
                                    <div className="route-stop-number" style={{ background: meta.color }}>
                                        {idx + 1}
                                    </div>
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                        <p style={{ fontSize: '0.82rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                            {idx === 0 ? `Partida: ${item.displayAddress || item.address}` : (item.displayAddress || item.address)}
                                        </p>
                                        {(item.trackingCode || item.zipCode) && (
                                            <p style={{ fontSize: '0.71rem', color: 'var(--text-muted)', marginTop: '0.06rem' }}>
                                                {[item.trackingCode, item.zipCode].filter(Boolean).join(' · ')}
                                            </p>
                                        )}
                                        {idx > 0 && item.observation && (
                                            <p style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.08rem' }}>
                                                Ref.: {item.observation}
                                            </p>
                                        )}
                                        {reason && (
                                            <p style={{ fontSize: '0.72rem', color: '#dc2626', fontWeight: 700, marginTop: '0.1rem' }}>
                                                Motivo: {reason}
                                            </p>
                                        )}
                                        <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap', marginTop: '0.2rem' }}>
                                            <StatusBadge tone={badgeTone} label={meta.label} />
                                            {item.geocodeMeta?.approximate && <StatusBadge tone="warning" label="Aprox." />}
                                            {item.geocodeMeta?.precision === 'manual' && <StatusBadge tone="info" label="Manual" />}
                                        </div>
                                    </div>
                                </div>
                                {idx > 0 && (
                                    <div className="route-stop-actions">
                                        <Button variant="success" size="sm" className="route-stop-mini-btn" onClick={() => onMarkDone?.(idx)}>
                                            <CheckCircle2 size={13} /> Concluir
                                        </Button>
                                        <Button variant="danger" size="sm" className="route-stop-mini-btn" onClick={() => onMarkFailed?.(idx)}>
                                            <XCircle size={13} /> Falha
                                        </Button>
                                        <Button variant="outline" size="sm" className="route-stop-mini-btn" onClick={() => onCopyAddress?.(item.address)}>
                                            <Copy size={13} /> Copiar
                                        </Button>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            </Card>

            <Card style={{ padding: '0.9rem' }}>
                <SectionHeader title="Navegação e exportação" subtitle="Abra a próxima parada ou a rota em blocos no Google Maps." />
                <div className="route-external-actions">
                    <Button variant="primary" onClick={openNextStopGoogleMaps} disabled={!hasPendingStop}>
                        <Navigation size={16} /> Google Maps (próxima)
                    </Button>
                    <Button variant="outline" onClick={openNextStopWaze} disabled={!hasPendingStop}>
                        <Navigation size={16} /> Waze (próxima)
                    </Button>
                </div>

                {hasRouteToOpen && (
                    <div className="maps-blocks-wrap">
                        <div className="maps-blocks-head">
                            <span className="config-label">Google Maps em blocos (até 9 paradas)</span>
                            <button
                                type="button"
                                className="maps-blocks-toggle"
                                onClick={() => setBlocksOnlyPending((prev) => !prev)}
                            >
                                {blocksOnlyPending ? 'Mostrando pendentes' : 'Mostrando todos'}
                            </button>
                        </div>
                        {mapsBlocks.length === 0 ? (
                            <p className="clean-muted">Nenhuma entrega pendente para montar bloco.</p>
                        ) : (
                            <div className="maps-blocks-grid">
                                {mapsBlocks.map((block) => (
                                    <Button
                                        key={`maps-block-${block.index}`}
                                        variant="outline"
                                        size="sm"
                                        className="maps-block-btn"
                                        onClick={() => openUrl(block.url)}
                                    >
                                        <ExternalLink size={13} /> Bloco {block.index} ({block.fromOrder}–{block.toOrder})
                                    </Button>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                <div className="route-external-actions" style={{ marginTop: '0.65rem' }}>
                    <Button variant="outline" onClick={shareWhatsApp} disabled={!hasRouteToOpen}>
                        <Share2 size={15} /> WhatsApp
                    </Button>
                    <Button variant="outline" onClick={handleExportExcel} disabled={routeItems.length === 0}>
                        <Download size={15} /> Excel (.xlsx)
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => window.print()}
                        style={{ gridColumn: '1 / -1' }}
                        disabled={routeItems.length === 0}
                    >
                        Imprimir lista operacional
                    </Button>
                </div>
            </Card>
        </div>
    );
};

export default RouteDetails;
