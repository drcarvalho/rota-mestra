import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { optimizeRoute, recalculateRoutePath } from '../utils/optimizer';
import { hasValidCoords } from '../utils/navigation';

const ACTION_QUEUE_KEY = 'rota_mestra_action_queue_v1';

export const isStopResolved = (statusValue) => statusValue === 'done' || statusValue === 'failed';

export const buildInitialStopStatuses = (routeItems) =>
    (Array.isArray(routeItems) ? routeItems : []).reduce((acc, item, idx) => {
        acc[String(item.id)] = idx === 0 ? 'done' : 'pending';
        return acc;
    }, {});

export const useDeliveryExecution = ({
    items,
    setItems,
    routeInfo,
    setRouteInfo,
    status,
    isOnline,
    autoReoptimize,
    optimizeBy,
    routeProfile,
    reoptSeqRef,
    showToast
}) => {
    const undoSnapshotRef = useRef(null);
    const reoptTimerRef = useRef(null);
    const [canUndo, setCanUndo] = useState(false);
    const [routeOrderDirty, setRouteOrderDirty] = useState(false);
    const [isRecalculatingPath, setIsRecalculatingPath] = useState(false);
    const [stopStatuses, setStopStatuses] = useState({});
    const [failureReasons, setFailureReasons] = useState({});
    const [deliveryProofs, setDeliveryProofs] = useState({});
    const [failureTarget, setFailureTarget] = useState(null);
    const [pendingActions, setPendingActions] = useState(() => {
        if (typeof window === 'undefined') return [];
        try {
            const raw = localStorage.getItem(ACTION_QUEUE_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    });

    useEffect(() => {
        try {
            localStorage.setItem(ACTION_QUEUE_KEY, JSON.stringify(pendingActions));
        } catch {
            // noop
        }
    }, [pendingActions]);

    useEffect(() => () => {
        if (reoptTimerRef.current) clearTimeout(reoptTimerRef.current);
    }, []);

    const triggerLiveReoptimize = useCallback((anchorIdx, nextStatuses) => {
        if (!autoReoptimize || status !== 'ready' || anchorIdx < 0 || !isOnline) return false;
        const currentAnchor = items[anchorIdx];
        if (!hasValidCoords(currentAnchor)) return false;
        const anchorId = String(currentAnchor.id);
        const fixedPart = items.filter((item, itemIdx) => (
            itemIdx === 0
            || String(item.id) === anchorId
            || (nextStatuses[String(item.id)] || 'pending') !== 'pending'
        ));
        const pendingTail = items.filter((item, itemIdx) => (
            itemIdx > 0
            && String(item.id) !== anchorId
            && (nextStatuses[String(item.id)] || 'pending') === 'pending'
            && hasValidCoords(item)
        ));
        const pendingWithoutCoords = items.filter((item, itemIdx) => (
            itemIdx > 0
            && String(item.id) !== anchorId
            && (nextStatuses[String(item.id)] || 'pending') === 'pending'
            && !hasValidCoords(item)
        ));
        if (pendingTail.length < 2) return false;

        if (reoptTimerRef.current) clearTimeout(reoptTimerRef.current);
        const seq = ++reoptSeqRef.current;
        reoptTimerRef.current = setTimeout(async () => {
            reoptTimerRef.current = null;
            try {
                const optimizedTail = await optimizeRoute([currentAnchor, ...pendingTail], {
                    roundTrip: false,
                    startIndex: 0,
                    optimizeBy,
                    routeProfile
                });
                if (seq !== reoptSeqRef.current) return;
                setItems([...fixedPart, ...optimizedTail.orderedItems.slice(1), ...pendingWithoutCoords]);
                setRouteInfo((prev) => ({
                    ...prev,
                    geometry: optimizedTail.geometry || prev?.geometry || null,
                    distance: Number.isFinite(optimizedTail.distance) ? optimizedTail.distance : prev?.distance,
                    duration: Number.isFinite(optimizedTail.duration) ? optimizedTail.duration : prev?.duration,
                    meta: { ...(prev?.meta || {}), liveReoptimized: true }
                }));
                setRouteOrderDirty(false);
            } catch {
                // noop
            }
        }, 150);
        return true;
    }, [autoReoptimize, status, isOnline, items, reoptSeqRef, optimizeBy, routeProfile, setItems, setRouteInfo]);

    useEffect(() => {
        if (!isOnline || pendingActions.length === 0 || status !== 'ready' || items.length === 0) return undefined;
        let anchorIdx = 0;
        for (let i = items.length - 1; i > 0; i -= 1) {
            if (isStopResolved(stopStatuses[String(items[i].id)]) && hasValidCoords(items[i])) {
                anchorIdx = i;
                break;
            }
        }
        const didReoptimize = triggerLiveReoptimize(anchorIdx, stopStatuses);
        const timer = setTimeout(() => {
            setPendingActions([]);
            showToast(
                didReoptimize
                    ? 'Conexão voltou. Reordenei as paradas que faltam.'
                    : 'Conexão voltou. Suas marcações foram mantidas neste aparelho.',
                'success'
            );
        }, 0);
        return () => clearTimeout(timer);
    }, [isOnline, pendingActions.length, status, items, stopStatuses, triggerLiveReoptimize, showToast]);

    const clearUndoSnapshot = () => {
        undoSnapshotRef.current = null;
        setCanUndo(false);
    };

    const captureUndoSnapshot = () => {
        undoSnapshotRef.current = {
            items,
            stopStatuses,
            failureReasons,
            deliveryProofs,
            routeInfo,
            pendingActions
        };
        setCanUndo(true);
    };

    const handleUndoLastAction = () => {
        const snap = undoSnapshotRef.current;
        if (!snap) return;
        if (reoptTimerRef.current) {
            clearTimeout(reoptTimerRef.current);
            reoptTimerRef.current = null;
        }
        reoptSeqRef.current += 1;
        undoSnapshotRef.current = null;
        setCanUndo(false);
        setItems(snap.items);
        setStopStatuses(snap.stopStatuses);
        setFailureReasons(snap.failureReasons);
        setDeliveryProofs(snap.deliveryProofs || {});
        setRouteInfo(snap.routeInfo);
        setPendingActions(snap.pendingActions || []);
        setRouteOrderDirty(false);
        showToast('Alteração desfeita.', 'info');
    };

    const resetExecutionState = (nextStatuses = {}, nextFailureReasons = {}, nextDeliveryProofs = {}) => {
        if (reoptTimerRef.current) {
            clearTimeout(reoptTimerRef.current);
            reoptTimerRef.current = null;
        }
        undoSnapshotRef.current = null;
        setCanUndo(false);
        setRouteOrderDirty(false);
        setStopStatuses(nextStatuses);
        setFailureReasons(nextFailureReasons);
        setDeliveryProofs(nextDeliveryProofs);
        setFailureTarget(null);
        setPendingActions([]);
        try {
            localStorage.removeItem(ACTION_QUEUE_KEY);
        } catch {
            // noop
        }
    };

    const markStatus = (idx, nextStatus, reasonOrProof = '') => {
        if (!items[idx]) return;
        captureUndoSnapshot();
        const stopId = String(items[idx].id);
        const nextStatuses = { ...stopStatuses, [stopId]: nextStatus };
        const reason = typeof reasonOrProof === 'string' ? reasonOrProof : '';
        const proof = typeof reasonOrProof === 'object' && reasonOrProof !== null ? reasonOrProof : null;
        setStopStatuses(nextStatuses);
        setFailureReasons((prev) => {
            const next = { ...prev };
            if (nextStatus === 'failed' && reason) next[stopId] = reason;
            else delete next[stopId];
            return next;
        });
        setDeliveryProofs((prev) => {
            const next = { ...prev };
            if (nextStatus === 'done') {
                next[stopId] = {
                    resolvedAt: new Date().toISOString(),
                    ...(proof?.recipient ? { recipient: String(proof.recipient).trim().slice(0, 100) } : {}),
                    ...(proof?.note ? { note: String(proof.note).trim().slice(0, 180) } : {})
                };
            } else {
                delete next[stopId];
            }
            return next;
        });
        if (!isOnline) {
            reoptSeqRef.current += 1;
            setPendingActions((current) => [...current, { stopId, status: nextStatus, reason, timestamp: Date.now() }]);
            showToast('Salvo neste aparelho, sem internet.', 'info', { canUndo: true });
            return;
        }
        showToast(
            nextStatus === 'done' ? 'Entrega concluída.' : (reason ? `Falha: ${reason}` : 'Marcado como não entregue.'),
            nextStatus === 'done' ? 'success' : 'error',
            { canUndo: true }
        );
        triggerLiveReoptimize(idx, nextStatuses);
    };

    const markStopByItemIds = (itemIds, nextStatus, reasonOrProof = '') => {
        if (!Array.isArray(itemIds) || itemIds.length === 0) return;
        captureUndoSnapshot();
        const nextStatuses = { ...stopStatuses };
        const reason = typeof reasonOrProof === 'string' ? reasonOrProof : '';
        const proof = typeof reasonOrProof === 'object' && reasonOrProof !== null ? reasonOrProof : null;
        itemIds.forEach((id) => { nextStatuses[String(id)] = nextStatus; });
        setStopStatuses(nextStatuses);
        setFailureReasons((prev) => {
            const next = { ...prev };
            itemIds.forEach((id) => {
                if (nextStatus === 'failed' && reason) next[String(id)] = reason;
                else delete next[String(id)];
            });
            return next;
        });
        setDeliveryProofs((prev) => {
            const next = { ...prev };
            const resolvedAt = new Date().toISOString();
            itemIds.forEach((id) => {
                if (nextStatus === 'done') {
                    next[String(id)] = {
                        resolvedAt,
                        ...(proof?.recipient ? { recipient: String(proof.recipient).trim().slice(0, 100) } : {}),
                        ...(proof?.note ? { note: String(proof.note).trim().slice(0, 180) } : {})
                    };
                } else {
                    delete next[String(id)];
                }
            });
            return next;
        });
        if (!isOnline) {
            reoptSeqRef.current += 1;
            setPendingActions((current) => [...current, ...itemIds.map((id) => ({ stopId: String(id), status: nextStatus, reason, timestamp: Date.now() }))]);
            showToast('Parada salva neste aparelho, sem internet.', 'info', { canUndo: true });
            return;
        }
        showToast(
            nextStatus === 'done' ? 'Parada concluída.' : 'Parada marcada como falha.',
            nextStatus === 'done' ? 'success' : 'error',
            { canUndo: true }
        );
        const lastId = String(itemIds[itemIds.length - 1]);
        const anchorIdx = items.findIndex((item) => String(item.id) === lastId);
        if (anchorIdx > 0) {
            triggerLiveReoptimize(anchorIdx, nextStatuses);
        }
    };

    const requestFailItem = (idx) => {
        const target = items[idx];
        if (!target) return;
        setFailureTarget({
            key: `item-${target.id}-${Date.now()}`,
            type: 'item',
            idx,
            address: target.displayAddress || target.address
        });
    };

    const requestFailStop = (itemIds) => {
        if (!Array.isArray(itemIds) || itemIds.length === 0) return;
        const first = items.find((item) => String(item.id) === String(itemIds[0]));
        setFailureTarget({
            key: `stop-${itemIds.join(',')}-${Date.now()}`,
            type: 'stop',
            itemIds,
            address: `${itemIds.length} ${itemIds.length === 1 ? 'pacote' : 'pacotes'} · ${first?.displayAddress || first?.address || ''}`
        });
    };

    const confirmFailureReason = (reason) => {
        if (!failureTarget) return;
        const target = failureTarget;
        setFailureTarget(null);
        if (target.type === 'stop') markStopByItemIds(target.itemIds, 'failed', reason);
        else markStatus(target.idx, 'failed', reason);
    };

    const handleSkipToEnd = (idx) => {
        if (idx <= 0 || idx >= items.length - 1) return;
        captureUndoSnapshot();
        reoptSeqRef.current += 1;
            setItems((prev) => {
            if (idx <= 0 || idx >= prev.length - 1) return prev;
            const next = [...prev];
            const [skipped] = next.splice(idx, 1);
            next.push(skipped);
            return next;
        });
        setRouteOrderDirty(true);
        showToast('Parada movida para o fim da rota.', 'info', { canUndo: true });
    };

    const handlePostponeStop = (target, stepsAhead = 2) => {
        const targetIdSet = Array.isArray(target)
            ? new Set(target.map((id) => String(id)))
            : (items[target] ? new Set([String(items[target].id)]) : new Set());
        if (targetIdSet.size === 0 || items.length < 3) return;

        captureUndoSnapshot();
        reoptSeqRef.current += 1;
        setItems((prev) => {
            const moving = [];
            const remaining = [];
            let firstRemovedIdx = -1;
            prev.forEach((item, i) => {
                if (i > 0 && targetIdSet.has(String(item.id))) {
                    if (firstRemovedIdx === -1) firstRemovedIdx = i;
                    moving.push(item);
                } else {
                    remaining.push(item);
                }
            });
            if (moving.length === 0 || firstRemovedIdx === -1) return prev;

            let skippedPending = 0;
            let insertAt = remaining.length;
            for (let i = Math.max(1, firstRemovedIdx); i < remaining.length; i += 1) {
                if (!isStopResolved(stopStatuses[String(remaining[i].id)])) {
                    skippedPending += 1;
                    if (skippedPending >= stepsAhead) {
                        insertAt = i + 1;
                        break;
                    }
                }
            }
            const next = [...remaining];
            next.splice(insertAt, 0, ...moving);
            return next;
        });
        setRouteOrderDirty(true);
        showToast('Parada adiada para mais tarde.', 'info', { canUndo: true });
    };

    const handleMakeStopNext = (target) => {
        const targetIdSet = Array.isArray(target)
            ? new Set(target.map((id) => String(id)))
            : (items[target] ? new Set([String(items[target].id)]) : new Set());
        if (targetIdSet.size === 0 || items.length < 2) return;

        captureUndoSnapshot();
        reoptSeqRef.current += 1;
        setItems((prev) => {
            const moving = [];
            const remaining = [];
            prev.forEach((item, i) => {
                if (i > 0 && targetIdSet.has(String(item.id))) {
                    moving.push(item);
                } else {
                    remaining.push(item);
                }
            });
            if (moving.length === 0) return prev;
            const firstPendingInRemaining = remaining.findIndex(
                (it, i) => i > 0 && !isStopResolved(stopStatuses[String(it.id)])
            );
            const insertAt = firstPendingInRemaining > 0 ? firstPendingInRemaining : remaining.length;
            const next = [...remaining];
            next.splice(insertAt, 0, ...moving);
            return next;
        });
        setStopStatuses((prev) => {
            const next = { ...prev };
            targetIdSet.forEach((id) => { next[id] = 'pending'; });
            return next;
        });
        setFailureReasons((prev) => {
            const next = { ...prev };
            targetIdSet.forEach((id) => { delete next[id]; });
            return next;
        });
        setDeliveryProofs((prev) => {
            const next = { ...prev };
            targetIdSet.forEach((id) => { delete next[id]; });
            return next;
        });
        setRouteOrderDirty(true);
        showToast('Esta é a próxima entrega.', 'success', { canUndo: true });
    };

    const handleMoveStop = (idx, direction) => {
        const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (idx <= 0 || targetIdx <= 0 || idx >= items.length || targetIdx >= items.length) return;
        captureUndoSnapshot();
        reoptSeqRef.current += 1;
        setItems((prev) => {
            if (idx <= 0 || targetIdx <= 0 || idx >= prev.length || targetIdx >= prev.length) return prev;
            const next = [...prev];
            [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
            return next;
        });
        setRouteOrderDirty(true);
        showToast('Ordem atualizada.', 'info', { canUndo: true });
    };

    const handleReorderStop = (fromIdx, toIdx) => {
        if (fromIdx === toIdx || fromIdx <= 0 || toIdx <= 0 || fromIdx >= items.length || toIdx >= items.length) return;
        captureUndoSnapshot();
        reoptSeqRef.current += 1;
        setItems((prev) => {
            if (fromIdx <= 0 || toIdx <= 0 || fromIdx >= prev.length || toIdx >= prev.length) return prev;
            const next = [...prev];
            const [moved] = next.splice(fromIdx, 1);
            next.splice(toIdx, 0, moved);
            return next;
        });
        setRouteOrderDirty(true);
        showToast('Ordem atualizada.', 'info', { canUndo: true });
    };

    const handleRecalculateRoutePath = async (roundTrip = false) => {
        if (isRecalculatingPath) return;
        const pathItems = items.filter(hasValidCoords);
        if (pathItems.length < 2) {
            setRouteOrderDirty(false);
            return;
        }
        setIsRecalculatingPath(true);
        const seq = ++reoptSeqRef.current;
        try {
            const nextPath = await recalculateRoutePath(pathItems, Boolean(roundTrip));
            if (seq !== reoptSeqRef.current) return;
            setRouteInfo((prev) => ({
                ...prev,
                geometry: nextPath.geometry || prev?.geometry || null,
                distance: Number.isFinite(nextPath.distance) ? nextPath.distance : prev?.distance,
                duration: Number.isFinite(nextPath.duration) ? nextPath.duration : prev?.duration,
                meta: { ...(prev?.meta || {}), liveReoptimized: false, manualOrderUpdated: true }
            }));
            setRouteOrderDirty(false);
            showToast('Traçado e tempo atualizados para a nova ordem.', 'success');
        } catch {
            if (seq === reoptSeqRef.current) {
                showToast('Não consegui atualizar o traçado agora. Tente de novo.', 'error');
            }
        } finally {
            setIsRecalculatingPath(false);
        }
    };

    const postponeFailureTarget = () => {
        if (!failureTarget) return;
        const target = failureTarget;
        setFailureTarget(null);
        if (target.type === 'stop') handlePostponeStop(target.itemIds, 2);
        else handlePostponeStop(target.idx, 2);
    };

    const currentIdx = useMemo(
        () => items.findIndex((it, i) => i > 0 && !isStopResolved(stopStatuses[String(it.id)])),
        [items, stopStatuses]
    );
    const currentItem = currentIdx > 0 ? items[currentIdx] : null;
    const upcomingStops = useMemo(() => (
        items
            .map((item, idx) => ({ item, idx }))
            .filter(({ item, idx }) => idx > 0 && (stopStatuses[String(item.id)] || 'pending') === 'pending')
            .slice(0, 5)
    ), [items, stopStatuses]);

    const deliveryStats = useMemo(() => items.reduce((acc, item, idx) => {
        if (idx === 0) return acc;
        acc.total += 1;
        const statusValue = stopStatuses[String(item.id)] || 'pending';
        if (statusValue === 'done') acc.done += 1;
        else if (statusValue === 'failed') acc.failed += 1;
        else acc.pending += 1;
        return acc;
    }, { total: 0, done: 0, failed: 0, pending: 0 }), [items, stopStatuses]);

    const deliveryProgressPercent = deliveryStats.total > 0
        ? Math.round((deliveryStats.done / deliveryStats.total) * 100)
        : 0;
    const canSkipCurrent = deliveryStats.pending > 1 && currentIdx > 0 && currentIdx < items.length - 1;

    return {
        stopStatuses,
        setStopStatuses,
        failureReasons,
        setFailureReasons,
        deliveryProofs,
        setDeliveryProofs,
        failureTarget,
        setFailureTarget,
        pendingActions,
        canUndo,
        routeOrderDirty,
        isRecalculatingPath,
        clearUndoSnapshot,
        handleUndoLastAction,
        resetExecutionState,
        markStatus,
        markStopByItemIds,
        requestFailItem,
        requestFailStop,
        confirmFailureReason,
        postponeFailureTarget,
        handleSkipToEnd,
        handlePostponeStop,
        handleMakeStopNext,
        handleMoveStop,
        handleReorderStop,
        handleRecalculateRoutePath,
        currentIdx,
        currentItem,
        upcomingStops,
        deliveryStats,
        deliveryProgressPercent,
        canSkipCurrent
    };
};
