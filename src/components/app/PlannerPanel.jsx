import React, { useState } from 'react';
import {
    ArrowRight,
    Check,
    ChevronDown,
    ChevronUp,
    Crosshair,
    Flag,
    MapPin,
    Pencil,
    Plus,
    SlidersHorizontal,
    Trash2,
    Upload,
    X,
    Zap
} from 'lucide-react';
import Button from '../ui/Button';
import StatusBadge from '../ui/StatusBadge';
import { formatStopAddressParts, hasValidCoords } from '../../utils/navigation';
import GeocodeIssuesCard from './GeocodeIssuesCard';

const PlannerPanel = ({
    items = [],
    routeCountLabel,
    importStats,
    detectedCity,
    onResetWorkspace,
    onUseGpsStartAndOptimize,
    isLocatingGps,
    roundTrip,
    startPointId,
    onChangeStartPointId,
    deliveryCountMode,
    onOpenOptions,
    onOpenAddStop,
    onEditStop,
    onRemoveStop,
    onFocusStopOnMap,
    onStartOptimization,
    geocodeIssues,
    geocodeIssueEdits,
    onChangeIssueEdit,
    onApplyGeocodeIssueEdits,
    onRemoveGeocodeIssue,
    onClearGeocodeIssues,
    onExportDiagnosticExcel
}) => {
    const [showStopsPreview, setShowStopsPreview] = useState(() => items.length <= 5);
    const [editingId, setEditingId] = useState(null);
    const [editingAddress, setEditingAddress] = useState('');
    const [editingObs, setEditingObs] = useState('');

    const hasGpsOrigin = items.some((item) => String(item.id) === 'gps-origin');

    const activeOptionTags = [];
    if (deliveryCountMode === 'packages') activeOptionTags.push('Contando pacotes');
    if (roundTrip) activeOptionTags.push('Ida e volta');
    if (startPointId && !hasGpsOrigin) activeOptionTags.push('Ponto de partida escolhido');

    const subtitleParts = [
        detectedCity || (importStats.isSpx ? 'Shopee' : null),
        importStats.isSpx && detectedCity ? 'Shopee' : null,
        ...activeOptionTags
    ].filter(Boolean);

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

    return (
        <div className="animate-fade-in panel-stack">
            <section className="card planner-card">
                <div className="card-head-row">
                    <div>
                        <span className="eyebrow-tag eyebrow-tag-info">Confira as paradas e monte a rota</span>
                        <h2 className="panel-heading tabular-nums">{routeCountLabel}</h2>
                        <p className="clean-muted">
                            {subtitleParts.length > 0 ? subtitleParts.join(' · ') : 'Pronta para montar a rota na melhor ordem'}
                        </p>
                    </div>
                    <Button variant="outline" size="sm" onClick={onResetWorkspace} title="Enviar outra planilha">
                        <Upload size={14} /> Trocar planilha
                    </Button>
                </div>

                <p className="clean-muted tabular-nums">
                    {importStats.total} {importStats.total === 1 ? 'endereço' : 'endereços'}
                    {importStats.withCoords > 0 && ` · ${importStats.withCoords} já no mapa`}
                    {importStats.pendingGeocode > 0 && ` · ${importStats.pendingGeocode} para achar no mapa`}
                </p>

                {hasGpsOrigin ? (
                    <div className="planner-origin-hint planner-origin-hint-ok">
                        <Crosshair size={14} aria-hidden="true" />
                        <span>Ponto de partida: sua localização atual ✓</span>
                    </div>
                ) : !startPointId ? (
                    <p className="clean-muted">
                        Sem ponto de partida escolhido, a rota começa na primeira parada da lista.
                    </p>
                ) : null}

                <div className="planner-form-grid">
                    <div className="sticky-cta-bar">
                        {!startPointId && !hasGpsOrigin && onUseGpsStartAndOptimize ? (
                            <>
                                <Button
                                    variant="primary"
                                    fullWidth
                                    size="lg"
                                    onClick={onUseGpsStartAndOptimize}
                                    disabled={items.length < 1 || isLocatingGps}
                                >
                                    <Crosshair size={18} /> {isLocatingGps ? 'Buscando seu GPS...' : 'Sair daqui e montar a rota'} <ArrowRight size={17} aria-hidden="true" />
                                </Button>
                                <Button
                                    variant="ghost"
                                    fullWidth
                                    size="sm"
                                    onClick={onStartOptimization}
                                    disabled={items.length < 2}
                                >
                                    Montar a partir da primeira parada
                                </Button>
                            </>
                        ) : (
                            <Button
                                variant="primary"
                                fullWidth
                                size="lg"
                                onClick={onStartOptimization}
                                disabled={items.length < 2}
                            >
                                <Zap size={18} /> Montar a rota na melhor ordem <ArrowRight size={17} aria-hidden="true" />
                            </Button>
                        )}
                    </div>

                    <div className="field-grid-2">
                        <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            onClick={onOpenOptions}
                        >
                            <SlidersHorizontal size={14} /> Ajustar a rota
                        </Button>
                        {onOpenAddStop && (
                            <Button
                                variant="outline"
                                size="sm"
                                fullWidth
                                onClick={onOpenAddStop}
                            >
                                <Plus size={14} /> Adicionar uma parada
                            </Button>
                        )}
                    </div>
                </div>

                {items.length > 0 && (
                    <div className="planner-stops-section">
                        <button
                            type="button"
                            className="disclosure-row"
                            onClick={() => setShowStopsPreview((v) => !v)}
                            aria-expanded={showStopsPreview}
                        >
                            <span>Paradas da planilha ({items.length})</span>
                            {showStopsPreview ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                        </button>

                        {showStopsPreview && (
                            <div className="planner-stops-list">
                                {items.map((item, idx) => {
                                    const idStr = String(item.id);
                                    const isStart = startPointId ? String(startPointId) === idStr : idx === 0;
                                    const isEditing = editingId === idStr;
                                    const parts = formatStopAddressParts(item);
                                    const hasCoords = hasValidCoords(item);

                                    if (isEditing) {
                                        return (
                                            <div key={`plan-edit-${idStr}`} className="planner-stop-edit-box">
                                                <input
                                                    type="text"
                                                    className="field-control"
                                                    value={editingAddress}
                                                    onChange={(e) => setEditingAddress(e.target.value)}
                                                    placeholder="Ex.: Rua das Flores, 120, Centro, Campinas"
                                                    aria-label="Editar endereço da parada"
                                                />
                                                <input
                                                    type="text"
                                                    className="field-control"
                                                    value={editingObs}
                                                    onChange={(e) => setEditingObs(e.target.value)}
                                                    placeholder="Referência: portão azul, deixar na portaria (opcional)"
                                                    aria-label="Editar referência ou observação da parada"
                                                />
                                                <div className="field-grid-2">
                                                    <Button variant="outline" size="sm" fullWidth onClick={cancelEdit}>
                                                        <X size={13} /> Cancelar edição
                                                    </Button>
                                                    <Button variant="primary" size="sm" fullWidth onClick={() => saveEdit(item.id)}>
                                                        <Check size={13} /> Salvar endereço
                                                    </Button>
                                                </div>
                                            </div>
                                        );
                                    }

                                    return (
                                        <div key={`plan-item-${idStr}`} className={`planner-stop-row ${isStart ? 'planner-stop-row-start' : ''}`}>
                                            <span className={`planner-stop-index tabular-nums ${isStart ? 'planner-stop-index-start' : ''}`}>
                                                {isStart ? 'P' : idx + 1}
                                            </span>
                                            <div className="planner-stop-copy">
                                                <p className="planner-stop-addr">{parts.primary || item.address}</p>
                                                <div className="planner-stop-meta">
                                                    {parts.secondary && <span>{parts.secondary}</span>}
                                                    {item.trackingCode && <span className="tabular-nums">{item.trackingCode}</span>}
                                                    {isStart && <StatusBadge tone="success" label="Ponto de partida" />}
                                                    {hasCoords && !isStart && <StatusBadge tone="info" label="Já no mapa" />}
                                                </div>
                                            </div>
                                            <div className="planner-stop-actions">
                                                {hasCoords && onFocusStopOnMap && (
                                                    <button
                                                        type="button"
                                                        className="stop-icon-btn"
                                                        onClick={() => onFocusStopOnMap(item)}
                                                        title="Ver no mapa"
                                                        aria-label={`Ver parada ${idx + 1} no mapa`}
                                                    >
                                                        <MapPin size={13} />
                                                    </button>
                                                )}
                                                {onChangeStartPointId && !isStart && (
                                                    <button
                                                        type="button"
                                                        className="stop-icon-btn"
                                                        onClick={() => onChangeStartPointId(idStr)}
                                                        title="Definir como ponto de partida"
                                                        aria-label={`Definir parada ${idx + 1} como ponto de partida`}
                                                    >
                                                        <Flag size={13} />
                                                    </button>
                                                )}
                                                {onEditStop && idStr !== 'gps-origin' && (
                                                    <button
                                                        type="button"
                                                        className="stop-icon-btn"
                                                        onClick={() => beginEdit(item)}
                                                        title="Editar endereço"
                                                        aria-label={`Editar endereço da parada ${idx + 1}`}
                                                    >
                                                        <Pencil size={13} />
                                                    </button>
                                                )}
                                                {onRemoveStop && items.length > 1 && (
                                                    <button
                                                        type="button"
                                                        className="stop-icon-btn stop-icon-btn-danger"
                                                        onClick={() => onRemoveStop(item.id)}
                                                        title="Remover parada"
                                                        aria-label={`Remover parada ${idx + 1} da rota`}
                                                    >
                                                        <Trash2 size={13} />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                <GeocodeIssuesCard
                    issues={geocodeIssues}
                    edits={geocodeIssueEdits}
                    onChangeEdit={onChangeIssueEdit}
                    onApply={onApplyGeocodeIssueEdits}
                    onRemoveIssue={onRemoveGeocodeIssue}
                    onDismiss={onClearGeocodeIssues}
                    onExportDiagnosticExcel={onExportDiagnosticExcel}
                />
            </section>
        </div>
    );
};

export default PlannerPanel;
