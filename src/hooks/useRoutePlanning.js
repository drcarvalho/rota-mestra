import { useCallback, useEffect, useRef, useState } from 'react';
import { parseFile, inspectFileColumns } from '../utils/fileParser';
import { geocodeBatch, saveManualPin } from '../utils/geocoding';
import { optimizeRoute } from '../utils/optimizer';
import { cleanOptimizationItems } from '../utils/routeCleanup';
import { buildStopGroups } from '../utils/stopGrouping';
import { hasValidCoords } from '../utils/navigation';
import { buildInitialStopStatuses } from './useDeliveryExecution';

export const EMPTY_GEOCODE_METRICS = {
    mode: 'fast',
    total: 0,
    processed: 0,
    successCount: 0,
    approximateCount: 0,
    errorCount: 0,
    cacheHits: 0,
    cacheMisses: 0,
    uniqueAddresses: 0,
    secondPassLookups: 0,
    networkRequests: 0,
    durationMs: 0
};

const requestCurrentPosition = () => new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
        reject(new Error('GPS indisponível neste navegador.'));
        return;
    }
    navigator.geolocation.getCurrentPosition(
        (position) => resolve({
            lat: Number(position.coords.latitude.toFixed(6)),
            lon: Number(position.coords.longitude.toFixed(6))
        }),
        (error) => {
            if (error.code === error.PERMISSION_DENIED) {
                reject(new Error('Permissão de localização negada.'));
            } else if (error.code === error.TIMEOUT) {
                reject(new Error('Tempo esgotado ao buscar o GPS.'));
            } else {
                reject(new Error('Não foi possível obter sua localização atual.'));
            }
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
});

export const useRoutePlanning = ({
    items,
    setItems,
    status,
    setStatus,
    setProgress,
    setRouteInfo,
    roundTrip,
    startPointId,
    setStartPointId,
    optimizeBy,
    routeProfile,
    setRouteProfile,
    deliveryCountMode,
    geocodeMode,
    teamCode,
    isOnline,
    isMobile,
    setMobileView,
    setActiveTab,
    setShowMapGuideAlert,
    setShowStopList,
    setShowReadyMore,
    setShowPackageFinder,
    setShowAddStopModal,
    setShowRouteOptions,
    setShowPasteModal,
    stopStatuses,
    setStopStatuses,
    clearUndoSnapshot,
    resetExecutionState,
    reoptSeqRef,
    routeHistory,
    persistHistory,
    showToast
}) => {
    const itemsRef = useRef([]);
    const geocodeAbortRef = useRef(null);

    const [lastUploadedFile, setLastUploadedFile] = useState(null);
    const [columnInspection, setColumnInspection] = useState(null);
    const [isLocatingGps, setIsLocatingGps] = useState(false);
    const [isAddingStop, setIsAddingStop] = useState(false);
    const [geocodeMetrics, setGeocodeMetrics] = useState(EMPTY_GEOCODE_METRICS);
    const [geocodeIssues, setGeocodeIssues] = useState([]);
    const [geocodeIssueEdits, setGeocodeIssueEdits] = useState({});

    useEffect(() => {
        itemsRef.current = items;
    }, [items]);

    useEffect(() => () => {
        geocodeAbortRef.current?.abort();
    }, []);

    const clearPlanningAuxState = useCallback(() => {
        setLastUploadedFile(null);
        setColumnInspection(null);
        setGeocodeIssues([]);
        setGeocodeIssueEdits({});
    }, []);

    const applyParsedItems = useCallback((data, message = 'Planilha carregada.') => {
        clearUndoSnapshot();
        setItems(data);
        if (data.some((item) => item.platform === 'shopee')) setRouteProfile('shopee');
        setStartPointId(null);
        resetExecutionState();
        setRouteInfo(null);
        setShowStopList(false);
        setShowReadyMore(false);
        setShowPackageFinder(false);
        setShowAddStopModal(false);
        setShowRouteOptions(false);
        setShowPasteModal(false);
        setShowMapGuideAlert(false);
        setActiveTab('optimizer');
        setMobileView('panel');
        setGeocodeIssues([]);
        setGeocodeIssueEdits({});
        setStatus('idle');
        showToast(message, 'success');
    }, [
        clearUndoSnapshot, setItems, setRouteProfile, setStartPointId, resetExecutionState,
        setRouteInfo, setShowStopList, setShowReadyMore, setShowPackageFinder, setShowAddStopModal,
        setShowRouteOptions, setShowPasteModal, setShowMapGuideAlert, setActiveTab, setMobileView,
        setStatus, showToast
    ]);

    const handleUpload = async (file) => {
        try {
            setStatus('uploading');
            setProgress(0);
            setLastUploadedFile(file);
            const data = await parseFile(file);
            if (!Array.isArray(data) || data.length === 0) {
                const inspection = await inspectFileColumns(file);
                setStatus('idle');
                if (inspection.headers.length > 0) {
                    setColumnInspection({ ...inspection, fileName: file.name, openedAt: Date.now() });
                    showToast('Selecione qual coluna contém o endereço.', 'info');
                    return;
                }
                throw new Error('Arquivo sem dados válidos.');
            }
            applyParsedItems(data);
        } catch (err) {
            showToast(err.message, 'error');
            setStatus('idle');
        }
    };

    const handleOpenColumnMapper = async () => {
        if (!lastUploadedFile) return;
        try {
            const inspection = await inspectFileColumns(lastUploadedFile);
            if (inspection.headers.length === 0) {
                showToast('Não há colunas disponíveis para mapear.', 'info');
                return;
            }
            setColumnInspection({ ...inspection, fileName: lastUploadedFile.name, openedAt: Date.now() });
        } catch (err) {
            showToast(err.message, 'error');
        }
    };

    const handleApplyColumnMapping = async (mapping) => {
        if (!lastUploadedFile) {
            setColumnInspection(null);
            return;
        }
        try {
            setColumnInspection(null);
            setStatus('uploading');
            const data = await parseFile(lastUploadedFile, mapping);
            if (!Array.isArray(data) || data.length === 0) {
                throw new Error('Nenhum endereço válido encontrado com esse mapeamento.');
            }
            applyParsedItems(data, `Colunas aplicadas (${data.length} registros).`);
        } catch (err) {
            showToast(err.message, 'error');
            setStatus('idle');
        }
    };

    const handleUseGpsStart = async () => {
        if (isLocatingGps) return;
        setIsLocatingGps(true);
        try {
            const coords = await requestCurrentPosition();
            const gpsItem = {
                id: 'gps-origin',
                label: 'Minha localização (GPS)',
                address: `Minha localização atual (${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)})`,
                displayAddress: 'Minha localização atual (GPS)',
                coords,
                status: 'success',
                cacheStatus: 'GPS',
                geocodeMeta: { strategy: 'gps', precision: 'exact', approximate: false },
                hasStreetNumber: true,
                priorityWeight: 1
            };
            setItems((prev) => [gpsItem, ...prev.filter((item) => String(item.id) !== 'gps-origin')]);
            setStartPointId('gps-origin');
            showToast('Partida definida pela sua localização GPS.', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            setIsLocatingGps(false);
        }
    };

    const handleReoptimizeFromGps = async () => {
        if (isLocatingGps || status !== 'ready') return;
        const pendingItems = items.filter((item, idx) => idx > 0 && (stopStatuses[String(item.id)] || 'pending') === 'pending' && hasValidCoords(item));
        if (pendingItems.length < 2) {
            showToast('É preciso ter pelo menos 2 entregas pendentes para reotimizar.', 'info');
            return;
        }
        setIsLocatingGps(true);
        const seq = ++reoptSeqRef.current;
        try {
            const coords = await requestCurrentPosition();
            const gpsAnchor = {
                id: 'gps-reopt-anchor',
                label: 'GPS atual',
                address: `GPS (${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)})`,
                displayAddress: 'Minha localização atual (GPS)',
                coords
            };
            const resolvedItems = items.filter((item, idx) => idx === 0 || (stopStatuses[String(item.id)] || 'pending') !== 'pending');
            const pendingWithoutCoords = items.filter((item, idx) => idx > 0 && (stopStatuses[String(item.id)] || 'pending') === 'pending' && !hasValidCoords(item));
            const optimized = await optimizeRoute([gpsAnchor, ...pendingItems], {
                roundTrip,
                startIndex: 0,
                optimizeBy,
                routeProfile
            });
            if (seq !== reoptSeqRef.current) return;
            setItems([...resolvedItems, ...optimized.orderedItems.slice(1), ...pendingWithoutCoords]);
            setRouteInfo((prev) => ({
                ...prev,
                geometry: optimized.geometry || prev?.geometry || null,
                distance: optimized.distance,
                duration: optimized.duration,
                meta: { ...(prev?.meta || {}), liveReoptimized: true, reoptimizedFromGps: true }
            }));
            showToast('Restantes reotimizadas a partir do seu GPS.', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            setIsLocatingGps(false);
        }
    };

    const handleUpdateStopCoords = useCallback((itemIds, nextCoords) => {
        const idSet = new Set((itemIds || []).map((id) => String(id)));
        if (idSet.size === 0 || !nextCoords) return;
        const affectedItems = itemsRef.current.filter((item) => idSet.has(String(item.id)));
        setItems((prev) => prev.map((item) => (
            idSet.has(String(item.id))
                ? {
                    ...item,
                    coords: { lat: nextCoords.lat, lon: nextCoords.lon },
                    cacheStatus: 'MANUAL',
                    geocodeMeta: { ...(item.geocodeMeta || {}), strategy: 'manual', precision: 'manual', approximate: false },
                    status: 'success'
                }
                : item
        )));
        if (affectedItems.length > 0) {
            Promise.all(affectedItems.map((item) => saveManualPin(item, nextCoords, { teamCode })))
                .then((results) => {
                    showToast(
                        results.some(Boolean)
                            ? 'Pino salvo e compartilhado no cache da equipe.'
                            : 'Posição ajustada neste aparelho.',
                        'info'
                    );
                })
                .catch(() => {
                    showToast('Posição do marcador ajustada.', 'info');
                });
        }
    }, [setItems, showToast, teamCode]);

    const handleSnapStopToCurrentGps = useCallback(async (itemIds) => {
        if (isLocatingGps || !Array.isArray(itemIds) || itemIds.length === 0) return;
        setIsLocatingGps(true);
        try {
            const coords = await requestCurrentPosition();
            handleUpdateStopCoords(itemIds, coords);
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            setIsLocatingGps(false);
        }
    }, [isLocatingGps, handleUpdateStopCoords, showToast]);

    const handleRemoveGeocodeIssue = (issueId) => {
        const idStr = String(issueId);
        setItems((prev) => prev.filter((item) => String(item.id) !== idStr));
        setGeocodeIssues((prev) => prev.filter((issue) => String(issue.id) !== idStr));
        setGeocodeIssueEdits((prev) => {
            const next = { ...prev };
            delete next[idStr];
            return next;
        });
        showToast('Entrega removida da rota.', 'info');
    };

    const cancelGeocoding = useCallback(() => {
        geocodeAbortRef.current?.abort();
    }, []);

    const startOptimization = async (itemsOverride = null) => {
        const sourceItems = Array.isArray(itemsOverride) ? itemsOverride : items;
        if (!sourceItems.length) return;
        if (status === 'geocoding' || status === 'optimizing' || status === 'uploading') return;

        geocodeAbortRef.current?.abort();
        const abortController = new AbortController();
        geocodeAbortRef.current = abortController;

        reoptSeqRef.current += 1;
        clearUndoSnapshot();
        setProgress(0);
        setShowMapGuideAlert(false);
        setStatus('geocoding');
        setGeocodeMetrics({ ...EMPTY_GEOCODE_METRICS, mode: geocodeMode, total: sourceItems.length });
        let optimizeProgressTimer = null;

        try {
            const geo = await geocodeBatch(sourceItems, (c, t) => {
                const geocodeProgress = t > 0 ? Math.round((c / t) * 80) : 0;
                setProgress(Math.max(0, Math.min(80, geocodeProgress)));
            }, {
                mode: geocodeMode,
                teamCode,
                signal: abortController.signal,
                onMetrics: (metrics) => setGeocodeMetrics(metrics)
            });

            const unresolvedItems = geo.filter((item) => item.status === 'error').map((item) => ({
                ...item,
                observation: item.observation || ''
            }));
            setGeocodeIssues(unresolvedItems);
            setGeocodeIssueEdits(Object.fromEntries(unresolvedItems.map((issue) => [String(issue.id), issue.address])));
            const approximateCount = geo.filter((item) => item.status === 'success' && item.geocodeMeta?.approximate).length;
            const notices = [];
            if (unresolvedItems.length > 0) {
                notices.push(`${unresolvedItems.length} não localizado(s)`);
            } else if (approximateCount > 0) {
                notices.push(`${approximateCount} pino(s) aproximado(s)`);
            }
            const validItemsRaw = geo.filter((item) => item.status === 'success' && hasValidCoords(item));
            if (!validItemsRaw.length) throw new Error('Não foi possível localizar os endereços da planilha.');
            const cleaned = cleanOptimizationItems(validItemsRaw);
            const validItems = cleaned.items;
            if (cleaned.removedDuplicates > 0) notices.push(`${cleaned.removedDuplicates} duplicidade(s) removida(s)`);
            if (cleaned.removedOutliers > 0) notices.push(`${cleaned.removedOutliers} ponto(s) distante(s) removido(s)`);
            if (validItems.length < 2) throw new Error('Não há pontos suficientes para otimizar após validação.');

            setStatus('optimizing');
            setProgress((prev) => Math.max(prev, 82));
            optimizeProgressTimer = setInterval(() => {
                setProgress((prev) => (prev < 97 ? prev + 1 : prev));
            }, 120);

            let res;
            let orderedItems;
            if (deliveryCountMode === 'stops') {
                const chosenStartIdx = startPointId
                    ? validItems.findIndex((item) => String(item.id) === String(startPointId))
                    : -1;
                const stopSourceItems = chosenStartIdx > 0
                    ? [validItems[chosenStartIdx], ...validItems.filter((_, i) => i !== chosenStartIdx)]
                    : validItems;
                const startItem = stopSourceItems[0];
                const groups = buildStopGroups(stopSourceItems);
                const stopItems = [
                    { ...startItem, id: 'stop-origin', label: 'Início', isOrigin: true },
                    ...groups.map((group) => {
                        const markerItem = group.items.find(hasValidCoords) || group.items[0];
                        const priorityWeight = group.items.reduce(
                            (max, pkg) => Math.max(max, Number.isFinite(pkg.priorityWeight) ? pkg.priorityWeight : 1),
                            1
                        );
                        const windowStarts = group.items.map((pkg) => pkg.timeWindowStartMin).filter(Number.isFinite);
                        const windowEnds = group.items.map((pkg) => pkg.timeWindowEndMin).filter(Number.isFinite);
                        const platform = group.items.find((pkg) => pkg.platform)?.platform || markerItem.platform || null;
                        return {
                            ...markerItem,
                            id: `stop-${group.key}`,
                            label: `Parada ${group.stopOrder}`,
                            groupKey: group.key,
                            priorityWeight,
                            timeWindowStartMin: windowStarts.length > 0 ? Math.max(...windowStarts) : null,
                            timeWindowEndMin: windowEnds.length > 0 ? Math.min(...windowEnds) : null,
                            platform
                        };
                    })
                ];
                const stopResult = await optimizeRoute(stopItems, { roundTrip, startIndex: 0, optimizeBy, routeProfile });
                const groupsByKey = new Map(groups.map((group) => [group.key, group]));
                orderedItems = stopResult.orderedItems.flatMap((stop) => {
                    if (stop.isOrigin) return [startItem];
                    return [...(groupsByKey.get(stop.groupKey)?.items || [])];
                });
                res = { ...stopResult, orderedItems };
            } else {
                const sIdx = validItems.findIndex((i) => String(i.id) === String(startPointId));
                res = await optimizeRoute(validItems, { roundTrip, startIndex: sIdx >= 0 ? sIdx : -1, optimizeBy, routeProfile });
                orderedItems = res.orderedItems;
            }

            const initialStatuses = buildInitialStopStatuses(orderedItems);
            setProgress(100);
            setItems(orderedItems);
            setRouteInfo(res);
            resetExecutionState(initialStatuses);
            setShowStopList(false);
            setShowReadyMore(false);
            setShowRouteOptions(false);
            setStatus('ready');
            if (isMobile) {
                setMobileView('panel');
                setShowMapGuideAlert(true);
            }
            const now = new Date();
            const autoHistoryEntry = {
                id: `route_${now.getTime()}`,
                createdAt: now.toISOString(),
                title: `Rota ${now.toLocaleDateString('pt-BR')} ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`,
                items: orderedItems,
                routeInfo: res,
                roundTrip,
                optimizeBy,
                routeProfile,
                startPointId,
                deliveryCountMode,
                stopStatuses: initialStatuses,
                failureReasons: {},
                deliveryProofs: {}
            };
            persistHistory([autoHistoryEntry, ...routeHistory].slice(0, 30));
            const km = Number.isFinite(res?.distance) ? res.distance / 1000 : null;
            const min = Number.isFinite(res?.duration) ? Math.round(res.duration / 60) : null;
            if (km !== null && min !== null) {
                const summaryPrefix = `Rota pronta: ${km.toFixed(1)} km · ${min} min`;
                showToast(notices.length > 0 ? `${summaryPrefix} (${notices.join(', ')})` : summaryPrefix, 'success');
            } else if (notices.length > 0) {
                showToast(notices.join(' · '), 'info');
            }
            void import('canvas-confetti')
                .then(({ default: confetti }) => confetti({ particleCount: 90, spread: 60, origin: { y: 0.72 } }))
                .catch(() => {});
        } catch (err) {
            if (err?.name === 'AbortError') {
                showToast('Busca de endereços cancelada.', 'info');
            } else {
                showToast(err.message, 'error');
            }
            setStatus('idle');
        } finally {
            if (geocodeAbortRef.current === abortController) {
                geocodeAbortRef.current = null;
            }
            if (optimizeProgressTimer) clearInterval(optimizeProgressTimer);
        }
    };

    const applyGeocodeIssueEdits = (shouldReoptimize = false) => {
        if (!geocodeIssues.length) return;
        const updates = new Map();
        geocodeIssues.forEach((issue) => {
            const nextAddress = String(geocodeIssueEdits[String(issue.id)] ?? issue.address).trim();
            if (nextAddress && nextAddress !== issue.address) {
                updates.set(String(issue.id), nextAddress);
            }
        });
        if (updates.size === 0) {
            if (shouldReoptimize) {
                void startOptimization();
            } else {
                showToast('Edite ao menos um endereço para atualizar.', 'info');
            }
            return;
        }
        const nextItems = items.map((item) => (
            updates.has(String(item.id))
                ? {
                    ...item,
                    address: updates.get(String(item.id)),
                    displayAddress: updates.get(String(item.id)),
                    streetAddress: null,
                    neighborhood: null,
                    city: null,
                    state: null,
                    zipCode: null,
                    hasStreetNumber: undefined,
                    isSpecialZip: false,
                    isGenericZip: false,
                    coords: null,
                    status: 'pending'
                }
                : item
        ));
        setItems(nextItems);
        setGeocodeIssues((prev) => prev.map((issue) => (
            updates.has(String(issue.id))
                ? { ...issue, address: updates.get(String(issue.id)) }
                : issue
        )));
        if (shouldReoptimize) {
            void startOptimization(nextItems);
        } else {
            showToast(`${updates.size} endereço(s) atualizado(s). Otimize novamente.`, 'success');
        }
    };

    const handleAddManualStop = async ({ address, observation, trackingCode }) => {
        if (!address || isAddingStop) return false;
        setIsAddingStop(true);
        try {
            const candidate = {
                id: `manual-${Date.now()}`,
                label: trackingCode || address,
                address,
                displayAddress: address,
                observation: observation || '',
                trackingCode: trackingCode || '',
                status: 'pending',
                priorityWeight: 1
            };
            const geo = await geocodeBatch([candidate], () => {}, { mode: geocodeMode, teamCode });
            const resolved = geo?.[0];
            if (!resolved || resolved.status !== 'success' || !hasValidCoords(resolved)) {
                return false;
            }

            if (status === 'ready' && isOnline && items.length > 0) {
                const fixedPart = items.filter((item, idx) => (
                    idx === 0 || (stopStatuses[String(item.id)] || 'pending') !== 'pending'
                ));
                const pendingTail = items.filter((item, idx) => (
                    idx > 0 && (stopStatuses[String(item.id)] || 'pending') === 'pending' && hasValidCoords(item)
                ));
                const pendingWithoutCoords = items.filter((item, idx) => (
                    idx > 0 && (stopStatuses[String(item.id)] || 'pending') === 'pending' && !hasValidCoords(item)
                ));
                const anchor = fixedPart[fixedPart.length - 1] || items[0];
                if (hasValidCoords(anchor)) {
                    const optimized = await optimizeRoute([anchor, ...pendingTail, resolved], {
                        roundTrip: false,
                        startIndex: 0,
                        optimizeBy,
                        routeProfile
                    });
                    setItems([...fixedPart, ...optimized.orderedItems.slice(1), ...pendingWithoutCoords]);
                    setRouteInfo((prev) => ({
                        ...prev,
                        geometry: optimized.geometry || prev?.geometry || null,
                        distance: Number.isFinite(optimized.distance) ? optimized.distance : prev?.distance,
                        duration: Number.isFinite(optimized.duration) ? optimized.duration : prev?.duration,
                        meta: { ...(prev?.meta || {}), liveReoptimized: true }
                    }));
                } else {
                    setItems((prev) => [...prev, resolved]);
                }
            } else {
                setItems((prev) => [...prev, resolved]);
            }

            setStopStatuses((prev) => ({ ...prev, [String(resolved.id)]: 'pending' }));
            setShowAddStopModal(false);
            showToast('Parada adicionada na rota.', 'success');
            return true;
        } catch {
            return false;
        } finally {
            setIsAddingStop(false);
        }
    };

    return {
        lastUploadedFile,
        columnInspection,
        setColumnInspection,
        isLocatingGps,
        isAddingStop,
        geocodeMetrics,
        geocodeIssues,
        setGeocodeIssues,
        geocodeIssueEdits,
        setGeocodeIssueEdits,
        clearPlanningAuxState,
        applyParsedItems,
        handleUpload,
        handleOpenColumnMapper,
        handleApplyColumnMapping,
        handleUseGpsStart,
        handleReoptimizeFromGps,
        handleUpdateStopCoords,
        handleSnapStopToCurrentGps,
        handleRemoveGeocodeIssue,
        applyGeocodeIssueEdits,
        startOptimization,
        cancelGeocoding,
        handleAddManualStop
    };
};
