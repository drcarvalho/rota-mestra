import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    Check, ChevronDown, ChevronUp, Crosshair, MessageCircle,
    Navigation, Package, RotateCcw, Search, Share2, SkipForward, X
} from 'lucide-react';
import Button from '../ui/Button';
import SwipeConfirmButton from '../ui/SwipeConfirmButton';
import TrackingCodeChip from './TrackingCodeChip';
import StopPackagesPreview from './StopPackagesPreview';
import { buildWhatsAppDeliveryUrl, formatStopAddressParts } from '../../utils/navigation';

/**
 * Bottom sheet da tela Mapa no celular (v6, estilo Circuit/Waze).
 *
 * Dois estados com snap:
 * - recolhido (peek): parada atual, endereço, referência (1 linha) e as três
 *   ações do polegar — Navegar / Entreguei / Não entreguei. Mapa máximo.
 * - expandido: bairro/cidade, destinatário, referência inteira, "a seguir",
 *   pacotes da parada e ações secundárias (achar pacote, adiar, WhatsApp,
 *   ajustar pino pelo GPS...). As ações principais ficam fixas embaixo,
 *   sempre no mesmo lugar do polegar.
 *
 * Gesto: arrastar a alça/cabeçalho/endereço para cima ou para baixo (Pointer
 * Events, sem biblioteca nova); toque na alça ou no chevron alterna. Durante
 * o arrasto só uma CSS var (--sheet-drag) muda via ref — o mapa Leaflet não
 * re-renderiza. Ao trocar de entrega o sheet volta recolhido.
 */
const MobileMapHud = ({
    currentItem,
    currentIdx,
    deliveryStats,
    stopStatuses = {},
    navApp = 'maps',
    confirmMode = 'tap',
    deliveryCountMode,
    currentStopInfo,
    currentStopProgress,
    currentStopItems = [],
    nextStopPreview,
    canSkipCurrent,
    canUndo = false,
    isLocatingGps = false,
    onUndo,
    onOpenNavigation,
    onMarkDone,
    onRequestFail,
    onMarkItemByIdDone,
    onRequestItemByIdFail,
    onPostponeStop,
    onSkipToEnd,
    onMarkStopDone,
    onRequestStopFail,
    onSnapStopToGps,
    onCopyText,
    onOpenPackageFinder,
    onShareDaySummary,
    onResetWorkspace
}) => {
    const [expanded, setExpanded] = useState(false);
    const [dragging, setDragging] = useState(false);
    const [confirmingId, setConfirmingId] = useState(null);
    const confirmTimerRef = useRef(null);
    const sheetRef = useRef(null);
    const detailsRef = useRef(null);
    const toggleRef = useRef(null);
    const dragRef = useRef(null);
    const actionGuardRef = useRef(0);

    useEffect(() => () => {
        if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    }, []);

    // Nova parada = sheet recolhido de novo (mapa máximo a cada parada).
    const currentStopKey = (deliveryCountMode === 'stops' && currentStopInfo?.stopKey)
        ? currentStopInfo.stopKey
        : (currentItem?.id ?? null);
    const [sheetStopKey, setSheetStopKey] = useState(currentStopKey);
    if (sheetStopKey !== currentStopKey) {
        setSheetStopKey(currentStopKey);
        setExpanded(false);
        setDragging(false);
    }

    const setSheetExpanded = useCallback((next) => {
        if (expanded && !next) {
            // Não deixar o foco preso num elemento que vai sumir.
            const active = typeof document !== 'undefined' ? document.activeElement : null;
            if (active && detailsRef.current?.contains(active)) {
                toggleRef.current?.focus();
            }
        }
        setExpanded(next);
    }, [expanded]);

    const clearDragOffset = useCallback(() => {
        sheetRef.current?.style.setProperty('--sheet-drag', '0px');
    }, []);

    const handlePointerDown = (event) => {
        if (event.button !== undefined && event.button !== 0) return;
        if (event.target.closest('button, a')) return;
        dragRef.current = {
            pointerId: event.pointerId,
            startY: event.clientY,
            lastY: event.clientY,
            lastT: event.timeStamp,
            velocity: 0,
            moved: false,
            wasExpanded: expanded
        };
        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            // noop
        }
    };

    const handlePointerMove = (event) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        const dy = event.clientY - drag.startY;
        const dt = Math.max(1, event.timeStamp - drag.lastT);
        drag.velocity = (event.clientY - drag.lastY) / dt;
        drag.lastY = event.clientY;
        drag.lastT = event.timeStamp;
        if (Math.abs(dy) > 6) {
            drag.moved = true;
            if (!dragging) setDragging(true);
        }
        if (!drag.moved) return;
        const clamped = drag.wasExpanded
            ? Math.max(-32, Math.min(180, dy))
            : Math.max(-180, Math.min(32, dy));
        sheetRef.current?.style.setProperty('--sheet-drag', `${clamped}px`);
    };

    const finishDrag = (event, cancelled = false) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        dragRef.current = null;
        setDragging(false);
        clearDragOffset();
        if (cancelled) return;
        const dy = event.clientY - drag.startY;
        if (!drag.moved) {
            // Toque na alça/cabeçalho/endereço alterna o sheet.
            setSheetExpanded(!drag.wasExpanded);
            return;
        }
        const flingUp = drag.velocity < -0.45;
        const flingDown = drag.velocity > 0.45;
        if (dy < -48 || flingUp) setSheetExpanded(true);
        else if (dy > 56 || flingDown) setSheetExpanded(false);
        else setSheetExpanded(drag.wasExpanded);
    };

    const isConfirmingDone = confirmingId !== null && confirmingId === currentItem?.id;

    // Evita clique duplo (rua, pressa): uma ação principal por vez.
    const guardAction = () => {
        const now = Date.now();
        if (now - actionGuardRef.current < 700) return false;
        actionGuardRef.current = now;
        return true;
    };

    const handleInteractiveDone = () => {
        if (!currentItem || isConfirmingDone || !guardAction()) return;
        setConfirmingId(currentItem.id);
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            try {
                navigator.vibrate(18);
            } catch {
                // noop
            }
        }
        if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = setTimeout(() => {
            setConfirmingId(null);
            onMarkDone(currentIdx);
        }, 170);
    };

    const handleOpenNavigation = () => {
        if (!guardAction()) return;
        onOpenNavigation();
    };

    const handleRequestFail = () => {
        if (!guardAction()) return;
        onRequestFail(currentIdx);
    };

    if (!currentItem) {
        return (
            <section className="hud-card hud-sheet hud-sheet-done" role="region" aria-label="Rota concluída">
                <div className="hud-head">
                    <span className="hud-title">Rota concluída</span>
                    {deliveryStats && (
                        <span className="hud-meta tabular-nums">
                            {deliveryStats.done} {deliveryStats.done === 1 ? 'entregue' : 'entregues'} · {deliveryStats.failed} {deliveryStats.failed === 1 ? 'não entregue' : 'não entregues'}
                        </span>
                    )}
                </div>
                <div className={onShareDaySummary ? 'field-grid-2' : 'hud-action-grid'} style={!onShareDaySummary ? { gridTemplateColumns: '1fr' } : undefined}>
                    {onShareDaySummary && (
                        <Button variant="success-soft" size="sm" fullWidth onClick={onShareDaySummary}>
                            <Share2 size={15} aria-hidden="true" /> Resumo no WhatsApp
                        </Button>
                    )}
                    <Button variant="primary" size="sm" fullWidth onClick={onResetWorkspace}>
                        <RotateCcw size={15} aria-hidden="true" /> Começar nova rota
                    </Button>
                </div>
            </section>
        );
    }

    const addressParts = formatStopAddressParts(currentItem);
    const isMultiPackageStop = deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1;
    const pendingStopItemIds = isMultiPackageStop
        ? currentStopItems
            .filter((pkg) => (stopStatuses[String(pkg.id)] || 'pending') === 'pending')
            .map((pkg) => pkg.id)
        : [];
    const pendingInStop = pendingStopItemIds.length;
    const whatsappUrl = buildWhatsAppDeliveryUrl(currentItem);
    const navLabel = navApp === 'waze' ? 'Abrir no Waze' : 'Abrir no Google Maps';
    const navLabelShort = navApp === 'waze' ? 'Navegar · Waze' : 'Navegar · Maps';
    const stopTitle = deliveryCountMode === 'stops' && currentStopInfo
        ? `Parada ${currentStopInfo.stopOrder}`
        : `Entrega ${currentIdx}`;

    return (
        <section
            ref={sheetRef}
            className={`hud-card hud-sheet ${expanded ? 'hud-sheet-expanded' : 'hud-sheet-peek'} ${dragging ? 'hud-sheet-dragging' : ''}`}
            role="region"
            aria-label="Próxima entrega no mapa"
        >
            <div
                className="hud-drag-zone"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={(event) => finishDrag(event)}
                onPointerCancel={(event) => finishDrag(event, true)}
            >
                <span className="hud-grabber" aria-hidden="true" />
                <div className="hud-head">
                    <div className="hud-head-left">
                        <span className="hud-title tabular-nums">{stopTitle}</span>
                        <TrackingCodeChip code={currentItem.trackingCode} onCopy={onCopyText} compact />
                        {currentItem.cargoZone && (
                            <span className="meta-chip meta-chip-info">
                                <Package size={10} aria-hidden="true" /> {currentItem.cargoZone}
                            </span>
                        )}
                    </div>
                    <div className="hud-head-right">
                        {isMultiPackageStop && (
                            <span className="hud-meta tabular-nums">
                                {currentStopProgress
                                    ? `${currentStopProgress.done} de ${currentStopProgress.total} pacotes`
                                    : `${currentStopInfo.packageCount} ${currentStopInfo.packageCount === 1 ? 'pacote' : 'pacotes'}`}
                            </span>
                        )}
                        {canUndo && onUndo && (
                            <button type="button" className="chip-btn chip-btn-undo" onClick={onUndo} aria-label="Desfazer última marcação">
                                <RotateCcw size={12} aria-hidden="true" /> Desfazer
                            </button>
                        )}
                        <button
                            ref={toggleRef}
                            type="button"
                            className="hud-sheet-toggle"
                            onClick={() => setSheetExpanded(!expanded)}
                            onKeyDown={(event) => {
                                if (event.key === 'ArrowUp') {
                                    event.preventDefault();
                                    setSheetExpanded(true);
                                } else if (event.key === 'ArrowDown') {
                                    event.preventDefault();
                                    setSheetExpanded(false);
                                }
                            }}
                            aria-expanded={expanded}
                            aria-controls="hud-sheet-details"
                            aria-label={expanded ? 'Recolher detalhes da entrega' : 'Expandir detalhes da entrega'}
                            title={expanded ? 'Recolher' : 'Detalhes'}
                        >
                            {expanded
                                ? <ChevronDown size={20} aria-hidden="true" />
                                : <ChevronUp size={20} aria-hidden="true" />}
                        </button>
                    </div>
                </div>

                <div className="hud-address-wrap">
                    <h2 className="hud-address">{addressParts.primary}</h2>
                    {expanded && addressParts.secondary && (
                        <p className="hud-subaddress">{addressParts.secondary}</p>
                    )}
                </div>

                {currentItem.observation && (
                    <p className={`hud-ref ${expanded ? 'hud-ref-full' : ''}`}>
                        <strong>Referência:</strong> {currentItem.observation}
                    </p>
                )}
            </div>

            <div
                id="hud-sheet-details"
                ref={detailsRef}
                className="hud-sheet-details"
                aria-hidden={!expanded}
                inert={!expanded}
            >
                <div className="hud-sheet-details-inner">
                    {addressParts.recipient && (
                        <p className="hud-recipient">Para: {addressParts.recipient}</p>
                    )}
                    {nextStopPreview && (
                        <p className="next-preview-line">
                            <span>A seguir:</span> {nextStopPreview}
                        </p>
                    )}
                    {isMultiPackageStop && (
                        <StopPackagesPreview
                            items={currentStopItems}
                            stopStatuses={stopStatuses}
                            onMarkItemDone={onMarkItemByIdDone}
                            onRequestItemFail={onRequestItemByIdFail}
                            compact
                        />
                    )}
                    <div className="field-grid-2 hud-extra-grid">
                        {onOpenPackageFinder && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full"
                                onClick={onOpenPackageFinder}
                            >
                                <Search size={14} aria-hidden="true" /> Achar pacote
                            </button>
                        )}
                        {isMultiPackageStop && pendingInStop > 1 && onMarkStopDone && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full btn-success-soft"
                                onClick={() => onMarkStopDone(pendingStopItemIds)}
                            >
                                <Check size={14} aria-hidden="true" /> Todos entregues ({pendingInStop})
                            </button>
                        )}
                        {canSkipCurrent && onPostponeStop && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full"
                                onClick={() => onPostponeStop(currentIdx, 2)}
                            >
                                <SkipForward size={14} aria-hidden="true" /> Deixar para depois
                            </button>
                        )}
                        {canSkipCurrent && (
                            <button
                                type="button"
                                className="btn btn-ghost btn-sm btn-full"
                                onClick={() => onSkipToEnd(currentIdx)}
                            >
                                <SkipForward size={14} aria-hidden="true" /> Deixar para o fim
                            </button>
                        )}
                        {onSnapStopToGps && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full"
                                disabled={isLocatingGps}
                                onClick={() => onSnapStopToGps(isMultiPackageStop ? currentStopInfo.itemIds : [currentItem.id])}
                            >
                                <Crosshair size={14} aria-hidden="true" /> {isLocatingGps ? 'Buscando GPS...' : 'Ajustar pelo meu GPS'}
                            </button>
                        )}
                        {whatsappUrl && (
                            <a
                                href={whatsappUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn-outline btn-sm btn-full"
                            >
                                <MessageCircle size={14} aria-hidden="true" /> Falar no WhatsApp
                            </a>
                        )}
                        {isMultiPackageStop && pendingInStop > 1 && onRequestStopFail && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm btn-full btn-danger-soft"
                                onClick={() => onRequestStopFail(pendingStopItemIds)}
                            >
                                Não entreguei ({pendingInStop})
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {confirmMode === 'swipe' ? (
                <>
                    <div className="hud-primary-row">
                        <Button variant="primary" size="sm" className="hud-nav-btn" onClick={handleOpenNavigation} aria-label={navLabel}>
                            <Navigation size={16} aria-hidden="true" /> {navLabelShort}
                        </Button>
                        <Button variant="danger-soft" size="sm" className="hud-fail-btn" onClick={handleRequestFail}>
                            <X size={16} aria-hidden="true" /> Não entreguei
                        </Button>
                    </div>
                    <SwipeConfirmButton
                        key={`hud-swipe-${currentItem.id}`}
                        compact
                        label="Deslize: entreguei"
                        confirmedLabel="Entregue!"
                        onConfirm={() => onMarkDone(currentIdx)}
                    />
                </>
            ) : (
                <div className="hud-outcome-row hud-outcome-row-3">
                    <Button variant="primary" size="md" fullWidth className="hud-nav-btn" onClick={handleOpenNavigation} aria-label={navLabel}>
                        <Navigation size={17} aria-hidden="true" /> {navLabelShort}
                    </Button>
                    <Button
                        variant="success"
                        size="md"
                        fullWidth
                        className={`outcome-btn-done ${isConfirmingDone ? 'outcome-btn-confirming' : ''}`}
                        onClick={handleInteractiveDone}
                    >
                        <Check size={18} strokeWidth={2.7} aria-hidden="true" />
                        {isConfirmingDone ? 'Entregue!' : 'Entreguei'}
                    </Button>
                    <Button
                        variant="danger-soft"
                        size="md"
                        fullWidth
                        className="outcome-btn-fail"
                        onClick={handleRequestFail}
                    >
                        <X size={17} strokeWidth={2.4} aria-hidden="true" /> Não entreguei
                    </Button>
                </div>
            )}
        </section>
    );
};

export default MobileMapHud;
