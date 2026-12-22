import React, { useMemo, useState } from 'react';
import {
    Navigation,
    Download,
    Check,
    CheckSquare,
    GripVertical,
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
    buildSingleStopGoogleMapsUrl,
    buildSingleStopWazeUrl,
    formatStopAddressParts,
    hasValidCoords,
    pluralize,
    splitTrackingCode
} from '../utils/navigation';
import { handleTabListKeyDown } from '../utils/a11y';
import GoogleMapsAllPointsCard from './app/GoogleMapsAllPointsCard';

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
    onMarkStopsDone,
    onRequestFailStops,
    onPostponeStops,
    onMakeStopNext,
    onMoveStop,
    onReorderStop,
    onRecalculatePath,
    routeOrderDirty = false,
    isRecalculatingPath = false,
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
    const [cargoZoneFilter, setCargoZoneFilter] = useState('all');
    const [loadingOrder, setLoadingOrder] = useState(false);
    const [visibleCount, setVisibleCount] = useState(40);
    const [editingId, setEditingId] = useState(null);
    const [editingAddress, setEditingAddress] = useState('');
    const [editingObs, setEditingObs] = useState('');
    const [selectionMode, setSelectionMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState(() => new Set());
    const [dragFromIdx, setDragFromIdx] = useState(null);
    const [dragOverIdx, setDragOverIdx] = useState(null);

    const routeItems = useMemo(() => (Array.isArray(items) ? items : []), [items]);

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
            onActionFeedback?.('Nenhuma entrega pendente para navegar. Todas já foram marcadas.', 'info');
            return;
        }
        openUrl(buildSingleStopGoogleMapsUrl(next));
    };

    const openNextStopWaze = () => {
        const next = routeItems.find((item, idx) => idx > 0 && (stopStatuses[String(item.id)] || 'pending') === 'pending');
        if (!next) {
            onActionFeedback?.('Nenhuma entrega pendente para navegar. Todas já foram marcadas.', 'info');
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
            const badge = st === 'done' ? '[Entregue]' : st === 'failed' ? '[Não entregue]' : '[Pendente]';
            const reason = st === 'failed' && failureReasons[String(item.id)] ? ` (${failureReasons[String(item.id)]})` : '';
            const tn = item.trackingCode ? `${item.trackingCode} - ` : '';
            return `${i + 1}. ${badge} ${tn}${item.displayAddress || item.address}${reason}`;
        });
        if (routeItems.length > 26) {
            lines.push(`... e mais ${pluralize(routeItems.length - 26, 'entrega')}.`);
        }
        const text = `*RotaBoa — lista de entregas*\nPonto de partida: ${routeItems[0].displayAddress || routeItems[0].address}\n\n${lines.join('\n')}`;
        openUrl(`https://wa.me/?text=${encodeURIComponent(text)}`);
    };

    const exportCSV = () => {
        const esc = (val) => `"${String(sanitizeSpreadsheetCell(val ?? '')).replace(/"/g, '""')}"`;
        const headers = ['Ordem', 'SPX TN', 'AT ID', 'Status', 'Motivo Falha', 'Horário Conclusão', 'Comprovante', 'Endereço', 'Bairro', 'CEP', 'Observação', 'Lat', 'Lon', 'Origem do pino', 'Precisão'];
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
        onActionFeedback?.('Planilha CSV baixada.', 'success');
    };

    const handleExportExcel = async () => {
        try {
            const count = await exportEnrichedExcel(routeItems, stopStatuses, { unresolvedItems, failureReasons, deliveryProofs });
            onActionFeedback?.(`Planilha baixada com ${pluralize(count, 'entrega')}.`, 'success');
        } catch {
            onActionFeedback?.('Não foi possível baixar a planilha Excel. Tente de novo.', 'error');
        }
    };

    const statusMeta = (item, idx) => {
        if (idx === 0) return { label: 'Ponto de partida', tone: 'success', dotClass: 'stop-num-start', rowClass: 'stop-row-start' };
        const value = stopStatuses[String(item.id)] || 'pending';
        if (value === 'done') return { label: 'Entregue', tone: 'success', dotClass: 'stop-num-done', rowClass: 'stop-row-done' };
        if (value === 'failed') return { label: 'Não entregue', tone: 'error', dotClass: 'stop-num-failed', rowClass: 'stop-row-failed' };
        if (idx === nextStopIndex) return { label: 'Próxima parada', tone: 'warning', dotClass: 'stop-num-next', rowClass: 'stop-row-next' };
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
                if (loadingOrder && cargoZoneFilter !== 'all') {
                    const zone = String(item.cargoZone || '');
                    if (cargoZoneFilter === '__none__' ? Boolean(zone) : zone !== cargoZoneFilter) return false;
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
    }, [routeItems, statusFilter, cargoZoneFilter, stopStatuses, normalizedSearch, failureReasons, loadingOrder]);

    const showSearch = routeItems.length > 6;
    const hasPendingStop = filterCounts.pending > 0;
    const hasRouteToOpen = routeItems.length >= 2;
    const canDragReorder = Boolean(onReorderStop) && !loadingOrder && !selectionMode && !normalizedSearch && statusFilter === 'all';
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

    const toggleSelectId = (id) => {
        const idStr = String(id);
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(idStr)) next.delete(idStr);
            else next.add(idStr);
            return next;
        });
    };

    const exitSelectionMode = () => {
        setSelectionMode(false);
        setSelectedIds(new Set());
    };

    const selectVisiblePending = () => {
        const next = new Set();
        visibleItems.forEach(({ item, idx }) => {
            if (idx > 0 && (stopStatuses[String(item.id)] || 'pending') === 'pending') {
                next.add(String(item.id));
            }
        });
        setSelectedIds(next);
    };

    const selectedOrderedIds = () => routeItems
        .filter((item, idx) => idx > 0 && selectedIds.has(String(item.id)))
        .map((item) => item.id);

    const confirmBulkDone = () => {
        if (!onMarkStopsDone || selectedIds.size === 0) return;
        const ids = selectedOrderedIds();
        if (ids.length > 0) onMarkStopsDone(ids);
        exitSelectionMode();
    };

    const confirmBulkFail = () => {
        if (!onRequestFailStops || selectedIds.size === 0) return;
        const ids = selectedOrderedIds();
        if (ids.length > 0) onRequestFailStops(ids);
        exitSelectionMode();
    };

    const confirmBulkPostpone = () => {
        if (!onPostponeStops || selectedIds.size === 0) return;
        const ids = selectedOrderedIds();
        if (ids.length > 0) onPostponeStops(ids);
        exitSelectionMode();
    };

    const startTouchDrag = (idx, e) => {
        if (!canDragReorder || idx <= 0 || e.pointerType === 'mouse') return;
        e.preventDefault();
        setDragFromIdx(idx);
        setDragOverIdx(idx);
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
    };

    const moveTouchDrag = (e) => {
        if (dragFromIdx === null || e.pointerType === 'mouse') return;
        const el = typeof document !== 'undefined' ? document.elementFromPoint(e.clientX, e.clientY) : null;
        const row = el?.closest?.('[data-stop-idx]');
        const targetIdx = row ? Number(row.getAttribute('data-stop-idx')) : NaN;
        if (Number.isInteger(targetIdx) && targetIdx > 0 && targetIdx !== dragOverIdx) {
            setDragOverIdx(targetIdx);
        }
    };

    const endTouchDrag = (e) => {
        if (dragFromIdx === null || e.pointerType === 'mouse') return;
        const from = dragFromIdx;
        const to = dragOverIdx;
        setDragFromIdx(null);
        setDragOverIdx(null);
        if (Number.isInteger(from) && Number.isInteger(to) && from > 0 && to > 0 && from !== to) {
            onReorderStop(from, to);
        }
    };

    if (routeItems.length === 0) return null;

    const filterOptions = [
        { key: 'all', label: 'Todas', count: filterCounts.all },
        { key: 'pending', label: 'Pendentes', count: filterCounts.pending },
        { key: 'done', label: 'Entregues', count: filterCounts.done },
        { key: 'failed', label: 'Não entregues', count: filterCounts.failed }
    ];

    return (
        <div className="route-details-wrap">
            <Card>
                <SectionHeader
                    title={loadingOrder ? 'Ordem de carregamento' : 'Sequência de paradas'}
                    subtitle={loadingOrder
                        ? 'A lista está invertida para carregar o veículo: comece pelo topo.'
                        : [
                            pluralize(filterCounts.pending, 'pendente'),
                            pluralize(filterCounts.done, 'entregue'),
                            ...(filterCounts.failed > 0
                                ? [pluralize(filterCounts.failed, 'não entregue', 'não entregues')]
                                : [])
                        ].join(' · ')}
                    actions={(
                        <div className="route-header-actions">
                            {onMarkStopsDone && hasPendingStop && !loadingOrder && (
                                <Button
                                    variant={selectionMode ? 'primary' : 'outline'}
                                    size="sm"
                                    onClick={() => (selectionMode ? exitSelectionMode() : setSelectionMode(true))}
                                    aria-pressed={selectionMode}
                                >
                                    <CheckSquare size={14} aria-hidden="true" /> {selectionMode ? 'Cancelar seleção' : 'Marcar várias'}
                                </Button>
                            )}
                            <Button
                                variant={loadingOrder ? 'primary' : 'outline'}
                                size="sm"
                                onClick={() => {
                                    exitSelectionMode();
                                    setCargoZoneFilter('all');
                                    setLoadingOrder((prev) => !prev);
                                }}
                                title={loadingOrder ? 'Ver a lista na ordem da rota' : 'Inverter a lista para carregar o veículo'}
                                aria-pressed={loadingOrder}
                            >
                                <ArrowUpDown size={14} aria-hidden="true" /> {loadingOrder ? 'Ordem da rota' : 'Carregar veículo'}
                            </Button>
                            <Button variant="outline" size="sm" onClick={exportCSV} title="Baixar CSV" aria-label="Baixar CSV">
                                <Download size={14} aria-hidden="true" /> Baixar CSV
                            </Button>
                        </div>
                    )}
                />

                {showSearch && (
                    <div className="route-search-wrap">
                        <Search size={14} className="route-search-icon" aria-hidden="true" />
                        <input
                            type="text"
                            aria-label="Buscar entrega na lista por rua, bairro, CEP ou código de rastreio"
                            placeholder="Buscar por rua, bairro, CEP, código de rastreio ou motivo"
                            value={searchTerm}
                            onChange={(e) => {
                                setSearchTerm(e.target.value);
                                setVisibleCount(40);
                            }}
                            className="field-control route-search-input"
                        />
                    </div>
                )}

                <div className="filter-pill-row" role="tablist" aria-label="Filtrar entregas pela situação">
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
                            Paradas da rota ({stopGroups.length})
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
                                                {pluralize(group.items.length, 'pacote')} · {pluralize(pendingInGroup, 'pendente')}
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
                                                            Entrega {packageIndex} {packageItem.trackingCode ? `· ${packageItem.trackingCode}` : (packageItem.label ? `· ${packageItem.label}` : '')}
                                                        </p>
                                                        <p className="stop-group-pkg-addr">{packageItem.displayAddress || packageItem.address}</p>
                                                        {packageItem.observation && (
                                                            <p className="field-hint">Referência: {packageItem.observation}</p>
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

                {routeOrderDirty && onRecalculatePath && (
                    <div className="order-dirty-banner" role="note">
                        <span>Ordem alterada manualmente. Distância, tempo e linha no mapa ainda mostram a ordem anterior.</span>
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={isRecalculatingPath}
                            onClick={onRecalculatePath}
                        >
                            {isRecalculatingPath ? 'Atualizando...' : 'Atualizar traçado'}
                        </Button>
                    </div>
                )}

                {loadingOrder && (
                    <div className="filter-pill-row" role="group" aria-label="Filtrar por posição no veículo">
                        {[
                            { key: 'all', label: 'Todas as posições' },
                            ...CARGO_ZONES.map((zone) => ({ key: zone, label: zone })),
                            { key: '__none__', label: 'Sem posição' }
                        ].map((opt) => (
                            <button
                                key={opt.key}
                                type="button"
                                className={`filter-pill ${cargoZoneFilter === opt.key ? 'filter-pill-active' : ''}`}
                                onClick={() => { setCargoZoneFilter(opt.key); setVisibleCount(40); }}
                                aria-pressed={cargoZoneFilter === opt.key}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>
                )}

                {selectionMode && (
                    <div className="bulk-select-bar" role="region" aria-label="Marcar várias entregas">
                        <span className="bulk-select-count tabular-nums">
                            {selectedIds.size === 0
                                ? 'Toque nas entregas que você quer atualizar.'
                                : `${pluralize(selectedIds.size, 'entrega selecionada', 'entregas selecionadas')}`}
                        </span>
                        <div className="bulk-select-actions">
                            <Button variant="ghost" size="sm" onClick={selectVisiblePending}>
                                Selecionar pendentes
                            </Button>
                            {onPostponeStops && (
                                <Button variant="outline" size="sm" onClick={confirmBulkPostpone} disabled={selectedIds.size === 0}>
                                    Adiar
                                </Button>
                            )}
                            {onRequestFailStops && (
                                <Button variant="danger-soft" size="sm" onClick={confirmBulkFail} disabled={selectedIds.size === 0}>
                                    Não entregues
                                </Button>
                            )}
                            <Button variant="primary" size="sm" onClick={confirmBulkDone} disabled={selectedIds.size === 0}>
                                <Check size={13} aria-hidden="true" /> Marcar entregues
                            </Button>
                        </div>
                    </div>
                )}

                <div className="route-stops-scroll">
                    {filteredItems.length === 0 ? (
                        <p className="clean-muted route-empty-filter">
                            Nenhuma entrega com esse filtro. Toque em “Todas” ou apague a busca para ver a lista inteira.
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
                                const isSelected = selectedIds.has(String(item.id));
                                const isDragSource = dragFromIdx === idx;
                                const isDragOver = dragOverIdx === idx && dragFromIdx !== null && dragFromIdx !== idx;
                                const canPinOnMap = hasValidCoords(item) && Boolean(onFocusStopOnMap);
                                const rowDraggable = canDragReorder && idx > 0 && !isEditing;

                                return (
                                    <div
                                        key={item.id}
                                        data-stop-idx={idx}
                                        draggable={rowDraggable}
                                        onClick={selectionMode && idx > 0 ? () => toggleSelectId(item.id) : undefined}
                                        onDragStart={rowDraggable ? (e) => {
                                            setDragFromIdx(idx);
                                            e.dataTransfer.effectAllowed = 'move';
                                            e.dataTransfer.setData('text/plain', String(idx));
                                        } : undefined}
                                        onDragOver={rowDraggable ? (e) => {
                                            if (dragFromIdx === null || dragFromIdx === idx) return;
                                            e.preventDefault();
                                            e.dataTransfer.dropEffect = 'move';
                                            if (dragOverIdx !== idx) setDragOverIdx(idx);
                                        } : undefined}
                                        onDrop={rowDraggable ? (e) => {
                                            e.preventDefault();
                                            const rawFrom = dragFromIdx ?? Number(e.dataTransfer.getData('text/plain'));
                                            setDragFromIdx(null);
                                            setDragOverIdx(null);
                                            if (Number.isInteger(rawFrom) && rawFrom > 0 && rawFrom !== idx) {
                                                onReorderStop(rawFrom, idx);
                                            }
                                        } : undefined}
                                        onDragEnd={() => {
                                            setDragFromIdx(null);
                                            setDragOverIdx(null);
                                        }}
                                        className={[
                                            'route-stop-item',
                                            meta.rowClass,
                                            isFocused ? 'stop-row-focused' : '',
                                            isSelected ? 'stop-row-selected' : '',
                                            isDragSource ? 'stop-row-dragging' : '',
                                            isDragOver ? 'stop-row-drag-over' : '',
                                            selectionMode && idx > 0 ? 'stop-row-selectable' : ''
                                        ].filter(Boolean).join(' ')}
                                    >
                                        <div className="route-stop-top">
                                            {selectionMode && idx > 0 && (
                                                <label
                                                    className="stop-select-check"
                                                    aria-label={`Selecionar entrega ${idx}`}
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={isSelected}
                                                        onChange={() => toggleSelectId(item.id)}
                                                    />
                                                </label>
                                            )}
                                            {rowDraggable && (
                                                <span
                                                    className="stop-drag-handle"
                                                    aria-hidden="true"
                                                    title="Arraste para mudar a ordem"
                                                    onPointerDown={(e) => startTouchDrag(idx, e)}
                                                    onPointerMove={moveTouchDrag}
                                                    onPointerUp={endTouchDrag}
                                                    onPointerCancel={endTouchDrag}
                                                >
                                                    <GripVertical size={15} />
                                                </span>
                                            )}
                                            <span className={`route-stop-number tabular-nums ${meta.dotClass}`}>
                                                {idx === 0 ? 'P' : idx}
                                            </span>
                                            <div className="route-stop-copy">
                                                <p className="route-stop-addr">
                                                    {idx === 0 ? `Ponto de partida · ${parts.primary}` : parts.primary}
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
                                                    <p className="route-stop-sub">Referência: {item.observation}</p>
                                                )}
                                                {reason && (
                                                    <p className="route-stop-reason">Motivo: {reason}</p>
                                                )}
                                                <div className="badge-row">
                                                    <StatusBadge tone={meta.tone} label={meta.label} />
                                                    {idx === routeItems.length - 1 && idx > 0 && itemStatus === 'pending' && (
                                                        <StatusBadge tone="neutral" label="Última parada" />
                                                    )}
                                                    {item.cargoZone && <StatusBadge tone="info" label={item.cargoZone} />}
                                                    {item.geocodeMeta?.approximate && <StatusBadge tone="warning" label="Ponto aproximado no mapa" />}
                                                    {item.geocodeMeta?.precision === 'manual' && <StatusBadge tone="info" label="Pino ajustado" />}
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
                                                            title="Ver no mapa"
                                                            aria-label={`Ver entrega ${idx} no mapa`}
                                                        >
                                                            <MapPin size={13} aria-hidden="true" />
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
                                                            <Pencil size={13} aria-hidden="true" />
                                                        </button>
                                                    )}
                                                    {onRemoveStop && routeItems.length > 2 && (
                                                        <button
                                                            type="button"
                                                            className="stop-icon-btn stop-icon-btn-danger"
                                                            onClick={() => onRemoveStop(item.id)}
                                                            title="Apagar esta parada"
                                                            aria-label={`Apagar parada ${idx} da rota`}
                                                        >
                                                            <Trash2 size={13} aria-hidden="true" />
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
                                                    placeholder="Rua, número, bairro e cidade"
                                                    aria-label="Editar endereço da parada"
                                                />
                                                <input
                                                    type="text"
                                                    className="field-control"
                                                    value={editingObs}
                                                    onChange={(e) => setEditingObs(e.target.value)}
                                                    placeholder="Referência (opcional) — ex.: portão azul"
                                                    aria-label="Editar referência da parada"
                                                />
                                                <div className="field-grid-2">
                                                    <Button variant="outline" size="sm" fullWidth onClick={cancelEdit}>
                                                        <X size={13} aria-hidden="true" /> Cancelar
                                                    </Button>
                                                    <Button variant="primary" size="sm" fullWidth onClick={() => saveEdit(item.id)}>
                                                        <Check size={13} aria-hidden="true" /> Salvar alterações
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
                                                        title="Navegar até esta entrega"
                                                    >
                                                        <Navigation size={13} aria-hidden="true" /> Navegar até aqui
                                                    </button>
                                                )}
                                                {onMakeStopNext && idx !== nextStopIndex && (
                                                    <button
                                                        type="button"
                                                        className="mini-action-btn"
                                                        onClick={() => onMakeStopNext(idx)}
                                                        title="Colocar como próxima parada"
                                                    >
                                                        <Play size={13} aria-hidden="true" /> Fazer agora
                                                    </button>
                                                )}
                                                {onMoveStop && itemStatus === 'pending' && !loadingOrder && (
                                                    <>
                                                        {idx > 1 && (
                                                            <button
                                                                type="button"
                                                                className="mini-action-btn"
                                                                onClick={() => onMoveStop(idx, 'up')}
                                                                aria-label={`Subir a entrega ${idx} na ordem`}
                                                                title="Subir na ordem"
                                                            >
                                                                <ArrowUp size={13} aria-hidden="true" />
                                                            </button>
                                                        )}
                                                        {idx < routeItems.length - 1 && (
                                                            <button
                                                                type="button"
                                                                className="mini-action-btn"
                                                                onClick={() => onMoveStop(idx, 'down')}
                                                                aria-label={`Descer a entrega ${idx} na ordem`}
                                                                title="Descer na ordem"
                                                            >
                                                                <ArrowDown size={13} aria-hidden="true" />
                                                            </button>
                                                        )}
                                                    </>
                                                )}
                                                <button
                                                    type="button"
                                                    className={`mini-action-btn mini-action-success ${itemStatus === 'done' ? 'mini-action-success-active' : ''}`}
                                                    onClick={() => onMarkDone?.(idx)}
                                                    aria-pressed={itemStatus === 'done'}
                                                >
                                                    <Check size={13} aria-hidden="true" /> {itemStatus === 'done' ? 'Entregue' : 'Marcar entregue'}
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
                                        Mostrar mais {pluralize(filteredItems.length - visibleItems.length, 'entrega')}
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        fullWidth
                                        onClick={() => setVisibleCount(filteredItems.length)}
                                    >
                                        Ver todas as {pluralize(filteredItems.length, 'entrega')}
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
                        <span>Compartilhar, baixar e abrir no Google Maps</span>
                    </summary>
                    <div className="stack-top-lg">
                        <div className="field-grid-2">
                            <Button variant="primary" size="sm" fullWidth onClick={openNextStopGoogleMaps} disabled={!hasPendingStop}>
                                <Navigation size={14} aria-hidden="true" /> Abrir próxima no Google Maps
                            </Button>
                            <Button variant="outline" size="sm" fullWidth onClick={openNextStopWaze} disabled={!hasPendingStop}>
                                <Navigation size={14} aria-hidden="true" /> Abrir próxima no Waze
                            </Button>
                        </div>

                        {hasRouteToOpen && (
                            <GoogleMapsAllPointsCard
                                items={routeItems}
                                stopStatuses={stopStatuses}
                                deliveryCountMode={deliveryCountMode}
                                onFeedback={onActionFeedback}
                            />
                        )}

                        <div className="export-action-row">
                            <Button variant="outline" size="sm" fullWidth onClick={shareWhatsApp} disabled={!hasRouteToOpen}>
                                <Share2 size={14} aria-hidden="true" /> Compartilhar lista no WhatsApp
                            </Button>
                            <Button variant="outline" size="sm" fullWidth onClick={handleExportExcel} disabled={routeItems.length === 0}>
                                <Download size={14} aria-hidden="true" /> Baixar planilha Excel
                            </Button>
                        </div>
                        {onShareRouteLink && hasRouteToOpen && (
                            <Button
                                variant="outline"
                                size="sm"
                                fullWidth
                                onClick={onShareRouteLink}
                                className="stack-top"
                            >
                                <Smartphone size={14} aria-hidden="true" /> Enviar a rota para outro celular
                            </Button>
                        )}
                        <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            onClick={() => window.print()}
                            disabled={routeItems.length === 0}
                            className="stack-top"
                        >
                            <Printer size={14} aria-hidden="true" /> Imprimir lista de entregas
                        </Button>
                    </div>
                </details>
            </Card>
        </div>
    );
};

export default RouteDetails;
