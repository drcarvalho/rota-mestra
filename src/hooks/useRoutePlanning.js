import { useCallback, useEffect, useRef, useState } from 'react';
import { parseFile, inspectFileColumns } from '../utils/fileParser';
import { geocodeBatch, saveManualPin } from '../utils/geocoding';
import { optimizeRoute } from '../utils/optimizer';
import { cleanOptimizationItems } from '../utils/routeCleanup';
import { buildStopGroups } from '../utils/stopGrouping';
import { hasValidCoords } from '../utils/navigation';
import { buildInitialStopStatuses } from './useDeliveryExecution';
import { loadSavedStart, normalizeAddressKey } from '../utils/growth';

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
        reject(new Error('Este navegador não mostra sua localização. Digite o ponto de partida na mão.'));
        return;
    }
    navigator.geolocation.getCurrentPosition(
        (position) => resolve({
            lat: Number(position.coords.latitude.toFixed(6)),
            lon: Number(position.coords.longitude.toFixed(6))
        }),
        (error) => {
            if (error.code === error.PERMISSION_DENIED) {
                reject(new Error('Você não liberou a localização. Libere nas permissões do navegador ou digite o ponto de partida.'));
            } else if (error.code === error.TIMEOUT) {
                reject(new Error('Demorou para achar seu GPS. Tente de novo num lugar aberto ou digite o ponto de partida.'));
            } else {
                reject(new Error('Não consegui achar sua localização. Tente de novo ou digite o ponto de partida.'));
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
    const startOptimizationRef = useRef(null);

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

    // Ponto de partida salvo entra antes de montar (não depois): se ele já
    // é uma parada da lista, vira o início; se tem coordenadas salvas, entra
    // como origem. Assim o fluxo direto Enviar → Rota pronta não o perde.
    const prepareImportedItems = useCallback((data) => {
        const safeData = Array.isArray(data) ? data : [];
        const savedStart = loadSavedStart();
        if (!savedStart?.address || safeData.length < 1) {
            return { items: safeData, startPointId: null };
        }
        if (safeData.some((item) => ['gps-origin', 'saved-origin'].includes(String(item.id)))) {
            return { items: safeData, startPointId: null };
        }
        const savedKey = normalizeAddressKey(savedStart.address);
        const match = safeData.find((item) => (
            normalizeAddressKey(item.streetAddress || item.address) === savedKey
            || normalizeAddressKey(item.address) === savedKey
        ));
        if (match) return { items: safeData, startPointId: String(match.id) };
        if (savedStart.coords
            && Number.isFinite(savedStart.coords.lat) && Number.isFinite(savedStart.coords.lon)) {
            return {
                items: [{
                    id: 'saved-origin',
                    label: 'Ponto de partida salvo',
                    address: savedStart.address,
                    displayAddress: savedStart.address,
                    streetAddress: savedStart.address,
                    coords: savedStart.coords,
                    status: 'success',
                    cacheStatus: 'SAVED_START',
                    geocodeMeta: { strategy: 'saved-start', precision: 'saved', approximate: false },
                    hasStreetNumber: true,
                    priorityWeight: 1
                }, ...safeData],
                startPointId: 'saved-origin'
            };
        }
        return { items: safeData, startPointId: null };
    }, []);

    // Fluxo enxuto: enviar/colar já monta a rota. A tela de conferência só
    // aparece se a pessoa cancelar a busca ou se algo der errado — aí ela
    // resolve inline no PlannerPanel, sem recomeçar do zero.
    const applyParsedItems = useCallback((data, message = 'Planilha recebida.', { autoStart = false } = {}) => {
        const prepared = prepareImportedItems(data);
        const profile = prepared.items.some((item) => item.platform === 'shopee')
            ? 'shopee'
            : prepared.items.some((item) => item.platform === 'mercado_livre')
                ? 'mercado_livre'
                : null;
        clearUndoSnapshot();
        setItems(prepared.items);
        if (profile) setRouteProfile(profile);
        setStartPointId(prepared.startPointId);
        resetExecutionState();
        setRouteInfo(null);
        setShowStopList(false);
        setShowReadyMore(false);
        setShowPackageFinder(false);
        setShowAddStopModal(false);
        setShowRouteOptions(false);
        setShowPasteModal(false);
        setActiveTab('optimizer');
        setMobileView('panel');
        setGeocodeIssues([]);
        setGeocodeIssueEdits({});
        if (autoStart && prepared.items.length >= 2) {
            showToast(`${message} Montando a rota na melhor ordem...`, 'success');
            void startOptimizationRef.current?.(prepared.items, {
                force: true,
                startPointIdOverride: prepared.startPointId,
                routeProfileOverride: profile || undefined
            });
            return;
        }
        setStatus('idle');
        showToast(message, 'success');
    }, [
        clearUndoSnapshot, prepareImportedItems, setItems, setRouteProfile, setStartPointId,
        resetExecutionState, setRouteInfo, setShowStopList, setShowReadyMore,
        setShowPackageFinder, setShowAddStopModal, setShowRouteOptions, setShowPasteModal,
        setActiveTab, setMobileView, setStatus, showToast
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
                    showToast('Escolha qual coluna tem o endereço de entrega.', 'info');
                    return;
                }
                throw new Error('Não achei entregas nesse arquivo. Confira se enviou a planilha certa e tente de novo.');
            }
            applyParsedItems(data, 'Planilha recebida.', { autoStart: true });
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
                showToast('Não achei colunas nessa planilha. Envie a planilha de novo.', 'info');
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
                throw new Error('Com essas colunas, não achei nenhum endereço válido. Confira a coluna do endereço e tente de novo.');
            }
            applyParsedItems(data, `Pronto: ${data.length} ${data.length === 1 ? 'entrega' : 'entregas'} na lista.`, { autoStart: true });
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
                label: 'Meu ponto de partida (GPS)',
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
            showToast('Ponto de partida definido pelo seu GPS.', 'success');
            return gpsItem;
        } catch (err) {
            showToast(err.message, 'error');
            return null;
        } finally {
            setIsLocatingGps(false);
        }
    };

    // Um toque só: pega o GPS e já monta a rota saindo daqui.
    const handleUseGpsStartAndOptimize = async () => {
        const gpsItem = await handleUseGpsStart();
        if (!gpsItem) return;
        const nextItems = [gpsItem, ...items.filter((item) => String(item.id) !== 'gps-origin')];
        if (nextItems.length < 2) return;
        void startOptimization(nextItems, { force: true, startPointIdOverride: 'gps-origin' });
    };

    const handleReoptimizeFromGps = async () => {
        if (isLocatingGps || status !== 'ready') return;
        const pendingItems = items.filter((item, idx) => idx > 0 && (stopStatuses[String(item.id)] || 'pending') === 'pending' && hasValidCoords(item));
        if (pendingItems.length < 2) {
            showToast('Precisa de pelo menos 2 entregas pendentes para reordenar a rota.', 'info');
            return;
        }
        setIsLocatingGps(true);
        const seq = ++reoptSeqRef.current;
        try {
            const coords = await requestCurrentPosition();
            const gpsAnchor = {
                id: 'gps-reopt-anchor',
                label: 'Onde estou agora (GPS)',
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
            showToast('Paradas que faltam reordenadas pelo seu GPS.', 'success');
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
                            ? 'Ponto salvo e compartilhado com a equipe.'
                            : 'Ponto ajustado neste aparelho.',
                        'info'
                    );
                })
                .catch(() => {
                    showToast('Ponto ajustado no mapa.', 'info');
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

    const startOptimization = async (itemsOverride = null, options = {}) => {
        const sourceItems = Array.isArray(itemsOverride) ? itemsOverride : items;
        if (!sourceItems.length) return;
        if (!options.force && (status === 'geocoding' || status === 'optimizing' || status === 'uploading')) return;
        const effectiveStartPointId = options.startPointIdOverride !== undefined
            ? options.startPointIdOverride
            : startPointId;
        const effectiveRouteProfile = options.routeProfileOverride || routeProfile;

        geocodeAbortRef.current?.abort();
        const abortController = new AbortController();
        geocodeAbortRef.current = abortController;

        reoptSeqRef.current += 1;
        clearUndoSnapshot();
        setProgress(0);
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
                notices.push(`${unresolvedItems.length} ${unresolvedItems.length === 1 ? 'endereço não achado' : 'endereços não achados'}`);
            } else if (approximateCount > 0) {
                notices.push(`${approximateCount} ${approximateCount === 1 ? 'ponto aproximado no mapa' : 'pontos aproximados no mapa'}`);
            }
            const validItemsRaw = geo.filter((item) => item.status === 'success' && hasValidCoords(item));
            if (!validItemsRaw.length) throw new Error('Não achei nenhum endereço da planilha no mapa. Confira rua, número, bairro e cidade e tente de novo.');
            const cleaned = cleanOptimizationItems(validItemsRaw);
            const validItems = cleaned.items;
            if (cleaned.removedDuplicates > 0) notices.push(`${cleaned.removedDuplicates} ${cleaned.removedDuplicates === 1 ? 'endereço repetido removido' : 'endereços repetidos removidos'}`);
            if (cleaned.removedOutliers > 0) notices.push(`${cleaned.removedOutliers} ${cleaned.removedOutliers === 1 ? 'endereço muito distante removido' : 'endereços muito distantes removidos'}`);
            if (validItems.length < 2) throw new Error('Sobrou menos de 2 paradas válidas para montar a rota. Confira os endereços e tente de novo.');

            setStatus('optimizing');
            setProgress((prev) => Math.max(prev, 82));
            optimizeProgressTimer = setInterval(() => {
                setProgress((prev) => (prev < 97 ? prev + 1 : prev));
            }, 120);

            let res;
            let orderedItems;
            if (deliveryCountMode === 'stops') {
                const chosenStartIdx = effectiveStartPointId
                    ? validItems.findIndex((item) => String(item.id) === String(effectiveStartPointId))
                    : -1;
                const stopSourceItems = chosenStartIdx > 0
                    ? [validItems[chosenStartIdx], ...validItems.filter((_, i) => i !== chosenStartIdx)]
                    : validItems;
                const startItem = stopSourceItems[0];
                const groups = buildStopGroups(stopSourceItems);
                const stopItems = [
                    { ...startItem, id: 'stop-origin', label: 'Ponto de partida', isOrigin: true },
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
                const stopResult = await optimizeRoute(stopItems, { roundTrip, startIndex: 0, optimizeBy, routeProfile: effectiveRouteProfile });
                const groupsByKey = new Map(groups.map((group) => [group.key, group]));
                orderedItems = stopResult.orderedItems.flatMap((stop) => {
                    if (stop.isOrigin) return [startItem];
                    return [...(groupsByKey.get(stop.groupKey)?.items || [])];
                });
                res = { ...stopResult, orderedItems };
            } else {
                const sIdx = validItems.findIndex((i) => String(i.id) === String(effectiveStartPointId));
                res = await optimizeRoute(validItems, { roundTrip, startIndex: sIdx >= 0 ? sIdx : -1, optimizeBy, routeProfile: effectiveRouteProfile });
                orderedItems = res.orderedItems;
            }

            if (notices.length > 0) {
                res = { ...res, meta: { ...(res.meta || {}), notices } };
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
                // Rota pronta abre direto no mapa; com endereço para
                // corrigir, fica no painel onde o aviso está visível.
                setMobileView(unresolvedItems.length > 0 ? 'panel' : 'map');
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
                routeProfile: effectiveRouteProfile,
                startPointId: effectiveStartPointId,
                deliveryCountMode,
                stopStatuses: initialStatuses,
                failureReasons: {},
                deliveryProofs: {}
            };
            persistHistory([autoHistoryEntry, ...routeHistory].slice(0, 30));
            const km = Number.isFinite(res?.distance) ? res.distance / 1000 : null;
            const min = Number.isFinite(res?.duration) ? Math.round(res.duration / 60) : null;
            if (km !== null && min !== null) {
                const summaryPrefix = `Rota pronta: ${km.toFixed(1).replace('.', ',')} km · ${min} min`;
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

    startOptimizationRef.current = startOptimization;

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
                showToast('Corrija pelo menos um endereço para continuar.', 'info');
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
            showToast(`${updates.size} ${updates.size === 1 ? 'endereço corrigido' : 'endereços corrigidos'}. Monte a rota de novo para usar.`, 'success');
        }
    };

    // Rota pronta: corrige os endereços que faltaram e coloca os achados no
    // fim da rota como pendentes, sem remontar tudo e sem zerar o que já
    // foi entregue. Quem não achar continua na lista para tentar de novo.
    const applyGeocodeIssueFixes = async () => {
        if (!geocodeIssues.length) return;
        const resolved = [];
        const remaining = [];
        for (const issue of geocodeIssues) {
            const nextAddress = String(geocodeIssueEdits[String(issue.id)] ?? issue.address).trim();
            if (!nextAddress) {
                remaining.push(issue);
                continue;
            }
            const candidate = {
                ...issue,
                address: nextAddress,
                displayAddress: nextAddress,
                streetAddress: null,
                neighborhood: null,
                city: null,
                state: null,
                zipCode: issue.zipCode || null,
                coords: null,
                status: 'pending'
            };
            try {
                const geo = await geocodeBatch([candidate], () => {}, { mode: geocodeMode, teamCode });
                const found = geo?.[0];
                if (found && found.status === 'success' && hasValidCoords(found)) {
                    resolved.push(found);
                } else {
                    remaining.push({ ...issue, address: nextAddress });
                }
            } catch {
                remaining.push({ ...issue, address: nextAddress });
            }
        }
        if (resolved.length > 0) {
            setItems((prev) => [...prev, ...resolved]);
            setStopStatuses((prev) => {
                const next = { ...prev };
                resolved.forEach((item) => { next[String(item.id)] = 'pending'; });
                return next;
            });
        }
        setGeocodeIssues(remaining);
        setGeocodeIssueEdits(Object.fromEntries(
            remaining.map((issue) => [String(issue.id), issue.address])
        ));
        if (resolved.length > 0 && remaining.length === 0) {
            showToast(`${resolved.length} ${resolved.length === 1 ? 'endereço corrigido entrou' : 'endereços corrigidos entraram'} no fim da rota.`, 'success');
        } else if (resolved.length > 0) {
            showToast(`${resolved.length} ${resolved.length === 1 ? 'endereço entrou' : 'endereços entraram'} na rota. Ainda ${remaining.length === 1 ? 'falta 1' : `faltam ${remaining.length}`}.`, 'info');
        } else {
            showToast('Ainda não achei esses endereços. Confira rua, número, bairro e cidade e tente de novo.', 'error');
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
            showToast('Parada adicionada à rota.', 'success');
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
        handleUseGpsStartAndOptimize,
        handleReoptimizeFromGps,
        handleUpdateStopCoords,
        handleSnapStopToCurrentGps,
        handleRemoveGeocodeIssue,
        applyGeocodeIssueEdits,
        applyGeocodeIssueFixes,
        startOptimization,
        cancelGeocoding,
        handleAddManualStop
    };
};
