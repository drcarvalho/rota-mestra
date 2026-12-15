import React, { useMemo, useState } from 'react';
import {
    Navigation,
    Download,
    ExternalLink,
    Check,
    Search,
    Share2,
    Printer,
    Play,
    ArrowUpDown,
    ArrowUp,
    ArrowDown,
    Smartphone,
    MapPin,
    Pencil,
    Trash2,
    X
} from 'lucide-react';
import Card from './ui/Card';
import Button from './ui/Button';
import SectionHeader from './ui/SectionHeader';
import StatusBadge from './ui/StatusBadge';
import { buildStopGroups } from '../utils/stopGrouping';
import { exportEnrichedExcel, formatPrecisionLabel, sanitizeSpreadsheetCell } from '../utils/cacheExport';
import {
    CARGO_ZONES,
    buildGoogleMapsBlocks,
    buildSingleStopGoogleMapsUrl,
    buildSingleStopWazeUrl,
    formatStopAddressParts,
    hasValidCoords,
    pluralize,
    splitTrackingCode
} from '../utils/navigation';
import { handleTabListKeyDown } from '../utils/a11y';

const RouteDetails = ({
    items,
    unresolvedItems = [],
    stopStatuses = {},
    failureReasons = {},
    deliveryProofs = {},
    nextStopIndex = -1,
    deliveryCountMode = 'packages',
    focusedStopId = null,
    onMarkDone,
    onMakeStopNext,
    onMoveStop,
    onEditStop,
    onRemoveStop,
    onFocusStopOnMap,
    onNavigateStop,
    onSetCargoZone,
    onShareRouteLink,
    onActionFeedback,
    defaultExportOpen = false
}) => {
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [loadingOrder, setLoadingOrder] = useState(false);
    const [blocksOnlyPending, setBlocksOnlyPending] = useState(true);
    const [visibleCount, setVisibleCount] = useState(40);
    const [editingId, setEditingId] = useState(null);
    const [editingAddress, setEditingAddress] = useState('');
    const [editingObs, setEditingObs] = useState('');

    const routeItems = useMemo(() => (Array.isArray(items) ? items : []), [items]);

    const mapsBlocks = useMemo(
        () => buildGoogleMapsBlocks(routeItems, { onlyPending: blocksOnlyPending, stopStatuses }),
        [routeItems, blocksOnlyPending, stopStatuses]
    );

    const filterCounts = useMemo(() => {
        const counts = { all: routeItems.length, pending: 0, done: 0, failed: 0 };
        routeItems.forEach((item, idx) => {
            if (idx === 0) return;
            const st = stopStatuses[String(item.id)] || 'pending';
            if (st === 'done') counts.done += 1;
            else if (st === 'failed') counts.failed += 1;
            else counts.pending += 1;
        });
        return counts;
    }, [routeItems, stopStatuses]);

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
        const esc = (val) => `"${String(sanitizeSpreadsheetCell(val ?? '')).replace(/"/g, '""')}"`;
        const headers = ['Ordem', 'SPX TN', 'AT ID', 'Status', 'Motivo Falha', 'Horário Conclusão', 'Comprovante', 'Endereço', 'Bairro', 'CEP', 'Observação', 'Lat', 'Lon', 'Cache Status', 'Precisão'];
        const rows = routeItems.map((item, idx) => {
            const st = idx === 0 ? 'partida' : (stopStatuses[String(item.id)] || 'pending');
            const proof = deliveryProofs[String(item.id)];
            const proofText = [proof?.recipient, proof?.note].filter(Boolean).join(' · ');
            return [
                idx + 1,
                esc(item.trackingCode || ''),
                esc(item.taskId || ''),
                st,
                esc(st === 'failed' ? (failureReasons[String(item.id)] || '') : ''),
                esc(proof?.resolvedAt || ''),
                esc(proofText),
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
            const count = await exportEnrichedExcel(routeItems, stopStatuses, { unresolvedItems, failureReasons, deliveryProofs });
            onActionFeedback?.(`Excel com cache salvo (${count} registros).`, 'success');
        } catch {
            onActionFeedback?.('Não foi possível exportar o Excel.', 'error');
        }
    };

    const statusMeta = (item, idx) => {
        if (idx === 0) return { label: 'Partida', tone: 'success', dotClass: 'stop-num-start', rowClass: 'stop-row-start' };
        const value = stopStatuses[String(item.id)] || 'pending';
        if (value === 'done') return { label: 'Entregue', tone: 'success', dotClass: 'stop-num-done', rowClass: 'stop-row-done' };
        if (value === 'failed') return { label: 'Não entregue', tone: 'error', dotClass: 'stop-num-failed', rowClass: 'stop-row-failed' };
        if (idx === nextStopIndex) return { label: 'Próxima', tone: 'warning', dotClass: 'stop-num-next', rowClass: 'stop-row-next' };
        return { label: 'Pendente', tone: 'neutral', dotClass: 'stop-num-pending', rowClass: '' };
    };

    const beginEdit = (item) => {
        setEditingId(String(item.id));
        setEditingAddress(item.address || item.displayAddress || '');
        setEditingObs(item.observation || '');
    };

    const cancelEdit = () => {
        setEditingId(null);
        setEditingAddress('');
        setEditingObs('');
    };

    const saveEdit = (itemId) => {
        const trimmed = editingAddress.trim();
        if (trimmed.length < 3) return;
        onEditStop?.(itemId, {
            address: trimmed,
            observation: editingObs.trim()
        });
        cancelEdit();
    };

    const normalizedSearch = searchTerm.trim().toLowerCase();
    const filteredItems = useMemo(() => {
        const list = routeItems
            .map((item, idx) => ({ item, idx }))
            .filter(({ item, idx }) => {
                if (loadingOrder && idx === 0) return false;
                if (statusFilter !== 'all') {
                    if (idx === 0) return false;
                    const st = stopStatuses[String(item.id)] || 'pending';
                    if (st !== statusFilter) return false;
                }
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
        return loadingOrder ? [...list].reverse() : list;
    }, [routeItems, statusFilter, stopStatuses, normalizedSearch, failureReasons, loadingOrder]);

    const showSearch = routeItems.length > 6;
    const hasPendingStop = filterCounts.pending > 0;
    const hasRouteToOpen = routeItems.length >= 2;
    const visibleItems = useMemo(
        () => filteredItems.slice(0, visibleCount),
        [filteredItems, visibleCount]
    );
    const hasMoreItems = filteredItems.length > visibleItems.length;
    const stopGroups = useMemo(() => buildStopGroups(routeItems), [routeItems]);
    const itemIndexById = useMemo(() => {
        const map = new Map();
        routeItems.forEach((item, idx) => map.set(String(item.id), idx));
        return map;
    }, [routeItems]);

    if (routeItems.length === 0) return null;

    const filterOptions = [
        { key: 'all', label: 'Todas', count: filterCounts.all },
        { key: 'pending', label: 'Pendentes', count: filterCounts.pending },
        { key: 'done', label: 'Entregues', count: filterCounts.done },
        { key: 'failed', label: 'Falhas', count: filterCounts.failed }
    ];

    return (
        <div className="route-details-wrap">
            <Card>
                <SectionHeader
                    title={loadingOrder ? 'Ordem de carregamento' : 'Sequência de paradas'}
                    subtitle={loadingOrder
                        ? 'Do último ao 1º para organizar os últimos no fundo do veículo.'
                        : `${filterCounts.pending} pendente(s) · ${filterCounts.done} concluída(s)`}
                    actions={(
                        <div className="route-header-actions">
                            <Button
                                variant={loadingOrder ? 'primary' : 'outline'}
                                size="sm"
                                onClick={() => setLoadingOrder((prev) => !prev)}
                                title="Inverter lista para carregar o veículo"
                            >
                                <ArrowUpDown size={14} /> {loadingOrder ? 'Carregando' : 'Carregar'}
                            </Button>
                            <Button variant="outline" size="sm" onClick={exportCSV} title="Baixar CSV" aria-label="Baixar CSV">
                                <Download size={14} /> CSV
                            </Button>
                        </div>
                    )}
                />

                {showSearch && (
                    <div className="route-search-wrap">
                        <Search size={14} className="route-search-icon" aria-hidden="true" />
                        <input
                            type="text"
                            aria-label="Buscar entrega na lista"
                            placeholder="Buscar rua, bairro, CEP, SPX TN ou motivo..."
                            value={searchTerm}
                            onChange={(e) => {
                                setSearchTerm(e.target.value);
                                setVisibleCount(40);
                            }}
                            className="field-control route-search-input"
                        />
                    </div>
                )}

                <div className="filter-pill-row" role="tablist" aria-label="Filtrar entregas por status">
                    {filterOptions.map((opt, tabIndex) => (
                        <button
                            key={opt.key}
                            type="button"
                            role="tab"
                            aria-selected={statusFilter === opt.key}
                            tabIndex={statusFilter === opt.key ? 0 : -1}
                            className={`filter-pill tabular-nums ${statusFilter === opt.key ? 'filter-pill-active' : ''}`}
                            onClick={() => {
                                setStatusFilter(opt.key);
                                setVisibleCount(40);
                            }}
                            onKeyDown={(e) => handleTabListKeyDown(
                                e,
                                filterOptions.map((item) => item.key),
                                tabIndex,
                                (key) => {
                                    setStatusFilter(key);
                                    setVisibleCount(40);
                                }
                            )}
                        >
                            {opt.label} <span>{opt.count}</span>
                        </button>
                    ))}
                </div>

                {deliveryCountMode === 'stops' && stopGroups.length > 0 && statusFilter === 'all' && !normalizedSearch && (
                    <details className="stop-groups-section">
                        <summary className="settings-group-label" style={{ cursor: 'pointer', listStyle: 'none' }}>
                            Paradas agrupadas ({stopGroups.length})
                        </summary>
                        <div className="stop-groups-list">
                            {stopGroups.map((group) => {
                                const pendingInGroup = group.items.filter(
                                    (pkg) => (stopStatuses[String(pkg.id)] || 'pending') === 'pending'
                                ).length;
                                const groupAddress = group.items[0]?.displayAddress || group.items[0]?.address || '-';
                                return (
                                    <details key={group.key} className="stop-group-card">
                                        <summary className="stop-group-summary">
                                            <span className="stop-group-title tabular-nums">Parada {group.stopOrder}</span>
                                            <span className="stop-group-meta tabular-nums">
                                                {pluralize(group.items.length, 'pacote')} · {pendingInGroup} pend.
                                            </span>
                                        </summary>
                                        <p className="stop-group-address">{groupAddress}</p>
                                        <div className="stop-group-items">
                                            {group.items.map((packageItem, packageLocalIndex) => {
                                                const packageIndex = group.indices[packageLocalIndex] ?? itemIndexById.get(String(packageItem.id)) ?? 0;
                                                const statusValue = stopStatuses[String(packageItem.id)] || 'pending';
                                                const statusLabel = statusValue === 'done' ? 'Entregue' : statusValue === 'failed' ? 'Não entregue' : 'Pendente';
                                                const reason = statusValue === 'failed' ? failureReasons[String(packageItem.id)] : '';
                                                return (
                                                    <div key={packageItem.id} className="stop-group-pkg">
                                                        <p className="stop-group-pkg-title tabular-nums">
                                                            #{packageIndex + 1} {packageItem.trackingCode ? `· ${packageItem.trackingCode}` : (packageItem.label ? `· ${packageItem.label}` : '')}
                                                        </p>
                                                        <p className="stop-group-pkg-addr">{packageItem.displayAddress || packageItem.address}</p>
                                                        {packageItem.observation && (
                                                            <p className="field-hint">Ref.: {packageItem.observation}</p>
                                                        )}
                                                        <p className="field-hint">
                                                            {statusLabel}{reason ? ` · ${reason}` : ''}
                                                        </p>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </details>
                                );
                            })}
                        </div>
                    </details>
                )}

                <div className="route-stops-scroll">
                    {filteredItems.length === 0 ? (
                        <p className="clean-muted route-empty-filter">
                            Nenhuma entrega encontrada para esse filtro.
                        </p>
                    ) : (
                        <>
                            {visibleItems.map(({ item, idx }) => {
                                const meta = statusMeta(item, idx);
                                const itemStatus = stopStatuses[String(item.id)] || 'pending';
                                const reason = itemStatus === 'failed' ? failureReasons[String(item.id)] : '';
                                const parts = formatStopAddressParts(item);
                                const codeSplit = splitTrackingCode(item.trackingCode);
                                const isFocused = focusedStopId !== null && String(focusedStopId) === String(item.id);
                                const isEditing = editingId === String(item.id);
                                const canPinOnMap = hasValidCoords(item) && Boolean(onFocusStopOnMap);

                                return (
                                    <div
                                        key={item.id}
                                        className={[
                                            'route-stop-item',
                                            meta.rowClass,
                                            isFocused ? 'stop-row-focused' : ''
                                        ].filter(Boolean).join(' ')}
                                    >
                                        <div className="route-stop-top">
                                            <span className={`route-stop-number tabular-nums ${meta.dotClass}`}>
                                                {idx === 0 ? 'P' : idx}
                                            </span>
                                            <div className="route-stop-copy">
                                                <p className="route-stop-addr">
                                                    {idx === 0 ? `Partida · ${parts.primary}` : parts.primary}
                                                </p>
                                                {(parts.secondary || item.trackingCode || item.zipCode) && (
                                                    <p className="route-stop-sub tabular-nums">
                                                        {[parts.secondary, item.zipCode].filter(Boolean).join(' · ')}
                                                        {item.trackingCode && (
                                                            <>
                                                                {(parts.secondary || item.zipCode) ? ' · ' : ''}
                                                                <span>{codeSplit.prefix}<strong>{codeSplit.highlight}</strong></span>
                                                            </>
                                                        )}
                                                    </p>
                                                )}
                                                {idx > 0 && item.observation && (
                                                    <p className="route-stop-sub">Ref.: {item.observation}</p>
                                                )}
                                                {reason && (
                                                    <p className="route-stop-reason">Motivo: {reason}</p>
                                                )}
                                                <div className="badge-row">
                                                    <StatusBadge tone={meta.tone} label={meta.label} />
                                                    {idx === routeItems.length - 1 && idx > 0 && itemStatus === 'pending' && (
                                                        <StatusBadge tone="neutral" label="Última" />
                                                    )}
                                                    {item.cargoZone && <StatusBadge tone="info" label={item.cargoZone} />}
                                                    {item.geocodeMeta?.approximate && <StatusBadge tone="warning" label="Aprox." />}
                                                    {item.geocodeMeta?.precision === 'manual' && <StatusBadge tone="info" label="Manual" />}
                                                </div>
                                                {loadingOrder && idx > 0 && onSetCargoZone && (
                                                    <div className="cargo-zone-row" role="group" aria-label="Posição no veículo">
                                                        {CARGO_ZONES.map((zone) => (
                                                            <button
                                                                key={zone}
                                                                type="button"
                                                                className={`chip-btn ${item.cargoZone === zone ? 'chip-btn-primary' : ''}`}
                                                                onClick={() => onSetCargoZone(item.id, zone)}
                                                            >
                                                                {zone}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                            {idx > 0 && (
                                                <div className="route-stop-quick-icons">
                                                    {canPinOnMap && (
                                                        <button
                                                            type="button"
                                                            className={`stop-icon-btn ${isFocused ? 'stop-icon-btn-active' : ''}`}
                                                            onClick={() => onFocusStopOnMap(item)}
                                                            title="Localizar no mapa"
                                                            aria-label={`Localizar entrega ${idx} no mapa`}
                                                        >
                                                            <MapPin size={13} />
                                                        </button>
                                                    )}
                                                    {onEditStop && (
                                                        <button
                                                            type="button"
                                                            className="stop-icon-btn"
                                                            onClick={() => (isEditing ? cancelEdit() : beginEdit(item))}
                                                            title="Editar parada"
                                                            aria-label={`Editar parada ${idx}`}
                                                        >
                                                            <Pencil size={13} />
                                                        </button>
                                                    )}
                                                    {onRemoveStop && routeItems.length > 2 && (
                                                        <button
                                                            type="button"
                                                            className="stop-icon-btn stop-icon-btn-danger"
                                                            onClick={() => onRemoveStop(item.id)}
                                                            title="Remover parada"
                                                            aria-label={`Remover parada ${idx}`}
                                                        >
                                                            <Trash2 size={13} />
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        {isEditing && (
                                            <div className="planner-stop-edit-box">
                                                <input
                                                    type="text"
                                                    className="field-control"
                                                    value={editingAddress}
                                                    onChange={(e) => setEditingAddress(e.target.value)}
                                                    placeholder="Endereço completo"
                                                    aria-label="Editar endereço da parada"
                                                />
                                                <input
                                                    type="text"
                                                    className="field-control"
                                                    value={editingObs}
                                                    onChange={(e) => setEditingObs(e.target.value)}
                                                    placeholder="Referência / observação (opcional)"
                                                    aria-label="Editar referência da parada"
                                                />
                                                <div className="field-grid-2">
                                                    <Button variant="outline" size="sm" fullWidth onClick={cancelEdit}>
                                                        <X size={13} /> Cancelar
                                                    </Button>
                                                    <Button variant="primary" size="sm" fullWidth onClick={() => saveEdit(item.id)}>
                                                        <Check size={13} /> Salvar
                                                    </Button>
                                                </div>
                                            </div>
                                        )}

                                        {idx > 0 && !isEditing && (
                                            <div className="route-stop-actions">
                                                {onNavigateStop && (
                                                    <button
                                                        type="button"
                                                        className="mini-action-btn"
                                                        onClick={() => onNavigateStop(item)}
                                                        title="Navegar para esta entrega"
                                                    >
                                                        <Navigation size={13} /> Ir
                                                    </button>
                                                )}
                                                {onMakeStopNext && idx !== nextStopIndex && (
                                                    <button
                                                        type="button"
                                                        className="mini-action-btn"
                                                        onClick={() => onMakeStopNext(idx)}
                                                        title="Definir como próxima entrega"
                                                    >
                                                        <Play size={13} /> Próxima
                                                    </button>
                                                )}
                                                {onMoveStop && itemStatus === 'pending' && !loadingOrder && (
                                                    <>
                                                        {idx > 1 && (
                                                            <button
                                                                type="button"
                                                                className="mini-action-btn"
                                                                onClick={() => onMoveStop(idx, 'up')}
                                                                aria-label={`Subir entrega ${idx} na ordem`}
                                                                title="Subir na ordem"
                                                            >
                                                                <ArrowUp size={13} />
                                                            </button>
                                                        )}
                                                        {idx < routeItems.length - 1 && (
                                                            <button
                                                                type="button"
                                                                className="mini-action-btn"
                                                                onClick={() => onMoveStop(idx, 'down')}
                                                                aria-label={`Descer entrega ${idx} na ordem`}
                                                                title="Descer na ordem"
                                                            >
                                                                <ArrowDown size={13} />
                                                            </button>
                                                        )}
                                                    </>
                                                )}
                                                <button
                                                    type="button"
                                                    className={`mini-action-btn mini-action-success ${itemStatus === 'done' ? 'mini-action-success-active' : ''}`}
                                                    onClick={() => onMarkDone?.(idx)}
                                                >
                                                    <Check size={13} /> {itemStatus === 'done' ? 'Entregue' : 'Concluir'}
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                            {hasMoreItems && (
                                <div className="field-grid-2" style={{ paddingTop: '0.35rem' }}>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        fullWidth
                                        onClick={() => setVisibleCount((prev) => prev + 60)}
                                    >
                                        Mostrar mais ({filteredItems.length - visibleItems.length})
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        fullWidth
                                        onClick={() => setVisibleCount(filteredItems.length)}
                                    >
                                        Ver todos ({filteredItems.length})
                                    </Button>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </Card>

            <Card className="no-print">
                <details open={defaultExportOpen}>
                    <summary className="disclosure-row" style={{ border: 'none', background: 'transparent', padding: '0.2rem 0' }}>
                        <span>Exportar e blocos do Maps</span>
                    </summary>
                    <div style={{ marginTop: '0.75rem' }}>
                        <div className="field-grid-2">
                            <Button variant="primary" size="sm" fullWidth onClick={openNextStopGoogleMaps} disabled={!hasPendingStop}>
                                <Navigation size={14} /> Maps (próxima)
                            </Button>
                            <Button variant="outline" size="sm" fullWidth onClick={openNextStopWaze} disabled={!hasPendingStop}>
                                <Navigation size={14} /> Waze (próxima)
                            </Button>
                        </div>

                        {hasRouteToOpen && (
                            <div className="maps-blocks-wrap">
                                <div className="maps-blocks-head">
                                    <span className="settings-group-label">Blocos no Google Maps</span>
                                    <button
                                        type="button"
                                        className="chip-btn"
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
                                                className="maps-block-btn tabular-nums"
                                                onClick={() => openUrl(block.url)}
                                            >
                                                <ExternalLink size={12} /> Bloco {block.index} ({block.fromOrder}–{block.toOrder})
                                            </Button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="export-action-row">
                            <Button variant="outline" size="sm" fullWidth onClick={shareWhatsApp} disabled={!hasRouteToOpen}>
                                <Share2 size={14} /> WhatsApp
                            </Button>
                            <Button variant="outline" size="sm" fullWidth onClick={handleExportExcel} disabled={routeItems.length === 0}>
                                <Download size={14} /> Excel (.xlsx)
                            </Button>
                        </div>
                        {onShareRouteLink && hasRouteToOpen && (
                            <Button
                                variant="outline"
                                size="sm"
                                fullWidth
                                onClick={onShareRouteLink}
                                style={{ marginTop: '0.45rem' }}
                            >
                                <Smartphone size={14} /> Enviar link para outro celular
                            </Button>
                        )}
                        <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            onClick={() => window.print()}
                            disabled={routeItems.length === 0}
                            style={{ marginTop: '0.45rem' }}
                        >
                            <Printer size={14} /> Imprimir lista operacional
                        </Button>
                    </div>
                </details>
            </Card>
        </div>
    );
};

export default RouteDetails;
