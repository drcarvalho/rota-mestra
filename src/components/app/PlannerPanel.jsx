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
import StatCard from '../ui/StatCard';
import StatusBadge from '../ui/StatusBadge';
import { formatStopAddressParts, hasValidCoords } from '../../utils/navigation';

const PlannerPanel = ({
    items = [],
    routeCountLabel,
    importStats,
    detectedCity,
    onResetWorkspace,
    onUseGpsStart,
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
    const [showStopsPreview, setShowStopsPreview] = useState(() => items.length <= 15);
    const [editingId, setEditingId] = useState(null);
    const [editingAddress, setEditingAddress] = useState('');
    const [editingObs, setEditingObs] = useState('');

    const hasGpsOrigin = items.some((item) => String(item.id) === 'gps-origin');

    const activeOptionTags = [];
    if (deliveryCountMode === 'packages') activeOptionTags.push('Por pacotes');
    if (roundTrip) activeOptionTags.push('Ida e volta');
    if (startPointId && !hasGpsOrigin) activeOptionTags.push('Início manual');

    const subtitleParts = [
        detectedCity || (importStats.isSpx ? 'Shopee (SPX)' : null),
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
                        <span className="eyebrow-tag eyebrow-tag-info">Confira e monte a rota</span>
                        <h2 className="panel-heading tabular-nums">{routeCountLabel}</h2>
                        <p className="clean-muted">
                            {subtitleParts.length > 0 ? subtitleParts.join(' · ') : 'Pronta para montar a melhor ordem'}
                        </p>
                    </div>
                    <Button variant="outline" size="sm" onClick={onResetWorkspace} title="Enviar outra planilha">
                        <Upload size={14} /> Trocar
                    </Button>
                </div>

                <div className="kpi-grid kpi-grid-3">
                    <StatCard
                        label="Registros"
                        value={importStats.total}
                        subtle
                    />
                    <StatCard
                        label="Com GPS"
                        value={importStats.withCoords}
                        tone={importStats.withCoords > 0 ? 'success' : 'neutral'}
                        subtle
                    />
                    <StatCard
                        label="A localizar"
                        value={importStats.pendingGeocode}
                        tone={importStats.pendingGeocode > 0 ? 'primary' : 'neutral'}
                        subtle
                    />
                </div>

                {hasGpsOrigin ? (
                    <div className="planner-origin-hint planner-origin-hint-ok">
                        <Crosshair size={14} aria-hidden="true" />
                        <span>Saída definida pelo seu GPS atual ✓</span>
                    </div>
                ) : !startPointId ? (
                    <button
                        type="button"
                        className="planner-origin-hint"
                        onClick={onUseGpsStart}
                        disabled={isLocatingGps}
                    >
                        <Crosshair size={14} aria-hidden="true" />
                        <span>Vai sair de onde você está? Toque para usar <strong>minha localização</strong></span>
                    </button>
                ) : null}

                <div className="planner-form-grid">
                    <div className="sticky-cta-bar">
                        <Button
                            variant="primary"
                            fullWidth
                            size="lg"
                            onClick={onStartOptimization}
                            disabled={items.length < 2}
                        >
                            <Zap size={18} /> Montar rota na melhor ordem <ArrowRight size={17} aria-hidden="true" />
                        </Button>
                    </div>

                    <div className="field-grid-2">
                        <Button
                            variant={hasGpsOrigin ? 'success-soft' : 'outline'}
                            size="sm"
                            fullWidth
                            onClick={onUseGpsStart}
                            disabled={isLocatingGps}
                        >
                            <Crosshair size={14} />
                            {isLocatingGps ? 'GPS...' : hasGpsOrigin ? 'GPS ativo' : 'Partida GPS'}
                        </Button>

                        <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            onClick={onOpenOptions}
                        >
                            <SlidersHorizontal size={14} /> Editar opções
                        </Button>
                    </div>

                    {onOpenAddStop && (
                        <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            onClick={onOpenAddStop}
                        >
                            <Plus size={14} /> Adicionar endereço na lista
                        </Button>
                    )}
                </div>

                {items.length > 0 && (
                    <div className="planner-stops-section">
                        <button
                            type="button"
                            className="disclosure-row"
                            onClick={() => setShowStopsPreview((v) => !v)}
                            aria-expanded={showStopsPreview}
                        >
                            <span>Entregas da planilha ({items.length})</span>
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
                                                    placeholder="Endereço completo"
                                                    aria-label="Editar endereço"
                                                />
                                                <input
                                                    type="text"
                                                    className="field-control"
                                                    value={editingObs}
                                                    onChange={(e) => setEditingObs(e.target.value)}
                                                    placeholder="Referência / observação (opcional)"
                                                    aria-label="Editar referência"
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
                                                    {isStart && <StatusBadge tone="success" label="Partida" />}
                                                    {hasCoords && !isStart && <StatusBadge tone="info" label="Localizado" />}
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
                                                        title="Definir como partida"
                                                        aria-label={`Definir parada ${idx + 1} como partida`}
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
                                                        aria-label={`Editar parada ${idx + 1}`}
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
                                                        aria-label={`Remover parada ${idx + 1}`}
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

                {geocodeIssues.length > 0 && (
                    <div className="geocode-issues-card">
                        <div className="geocode-issues-head">
                            <p className="field-label">Não achei estes endereços ({geocodeIssues.length})</p>
                            <p className="field-hint">
                                Confira rua e número, escreva o bairro e a cidade por extenso
                                (sem abreviar) ou toque em <strong>Só CEP</strong> para tentar pelo CEP.
                                Depois toque em Salvar e montar de novo.
                            </p>
                        </div>
                        <div className="geocode-issues-list">
                            {geocodeIssues.map((issue) => (
                                <div key={`issue-${issue.id}`} className="geocode-issue-item">
                                    <div className="geocode-issue-top">
                                        {issue.trackingCode && (
                                            <span className="code-tag tabular-nums">{issue.trackingCode}</span>
                                        )}
                                        <div className="geocode-issue-btns">
                                            {issue.zipCode && (
                                                <button
                                                    type="button"
                                                    className="chip-btn"
                                                    onClick={() => {
                                                        const zipOnly = [issue.zipCode, issue.city, issue.state, 'Brasil'].filter(Boolean).join(', ');
                                                        onChangeIssueEdit(String(issue.id), zipOnly);
                                                    }}
                                                >
                                                    Só CEP
                                                </button>
                                            )}
                                            {onRemoveGeocodeIssue && (
                                                <button
                                                    type="button"
                                                    className="chip-btn"
                                                    onClick={() => onRemoveGeocodeIssue(issue.id)}
                                                >
                                                    Remover
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    <input
                                        className="field-control"
                                        value={geocodeIssueEdits[String(issue.id)] ?? issue.address}
                                        onChange={(e) => onChangeIssueEdit(String(issue.id), e.target.value)}
                                        placeholder="Corrija o endereço"
                                    />
                                </div>
                            ))}
                        </div>
                        <div className="field-grid-2">
                            <Button variant="primary" size="sm" fullWidth onClick={onApplyGeocodeIssueEdits}>
                                Salvar e montar de novo
                            </Button>
                            <Button variant="ghost" size="sm" fullWidth onClick={onClearGeocodeIssues}>
                                Dispensar
                            </Button>
                        </div>
                        <Button variant="outline" size="sm" fullWidth onClick={onExportDiagnosticExcel}>
                            Baixar planilha com o que faltou (.xlsx)
                        </Button>
                    </div>
                )}
            </section>
        </div>
    );
};

export default PlannerPanel;
