import { useEffect, useRef, useState } from 'react';
import { getIdbItem, setIdbItem } from '../utils/idbStorage';
import { clearErasingLocalDataFlag, isErasingLocalData } from '../utils/localData';

const MAX_LOCALSTORAGE_BYTES = 512 * 1024;

const safeStorageRead = (key) => {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
};

const safeStorageWriteBounded = (key, value) => {
    try {
        if (value.length > MAX_LOCALSTORAGE_BYTES) {
            localStorage.removeItem(key);
            return;
        }
        localStorage.setItem(key, value);
    } catch {
        // Storage can fail in private mode or when quota is exceeded.
    }
};

export const useWorkspacePersistence = ({
    storageKey,
    items,
    routeInfo,
    roundTrip,
    startPointId,
    optimizeBy,
    routeProfile,
    stopStatuses,
    failureReasons,
    deliveryProofs,
    status,
    deliveryCountMode,
    setItems,
    setRouteInfo,
    setRoundTrip,
    setStartPointId,
    setOptimizeBy,
    setRouteProfile,
    setStopStatuses,
    setFailureReasons,
    setDeliveryProofs,
    setStatus,
    setDeliveryCountMode
}) => {
    const hasHydratedRef = useRef(false);

    useEffect(() => {
        let active = true;

        const applyParsedWorkspace = (parsed) => {
            if (!parsed || typeof parsed !== 'object') return;
            if (Array.isArray(parsed.items)) setItems(parsed.items);
            if (parsed.routeInfo && typeof parsed.routeInfo === 'object') setRouteInfo(parsed.routeInfo);
            if (typeof parsed.roundTrip === 'boolean') setRoundTrip(parsed.roundTrip);
            if (parsed.startPointId !== undefined && parsed.startPointId !== null) setStartPointId(parsed.startPointId);
            if (parsed.optimizeBy === 'distance' || parsed.optimizeBy === 'duration') setOptimizeBy(parsed.optimizeBy);
            if (parsed.routeProfile === 'neutral' || parsed.routeProfile === 'shopee' || parsed.routeProfile === 'mercado_livre') setRouteProfile(parsed.routeProfile);
            if (parsed.stopStatuses && typeof parsed.stopStatuses === 'object') setStopStatuses(parsed.stopStatuses);
            if (parsed.failureReasons && typeof parsed.failureReasons === 'object') setFailureReasons(parsed.failureReasons);
            if (parsed.deliveryProofs && typeof parsed.deliveryProofs === 'object') setDeliveryProofs(parsed.deliveryProofs);
            if (parsed.deliveryCountMode === 'stops' || parsed.deliveryCountMode === 'packages') setDeliveryCountMode(parsed.deliveryCountMode);
            if (parsed.status === 'ready' && parsed.routeInfo && Array.isArray(parsed.items) && parsed.items.length > 0) {
                setStatus('ready');
            }
        };

        const hydrate = async () => {
            if (isErasingLocalData()) {
                // Acabou de apagar tudo: não restaura nada e solta a trava.
                clearErasingLocalDataFlag();
                hasHydratedRef.current = true;
                return;
            }
            const idbWorkspace = await getIdbItem(storageKey);
            if (!active) return;

            if (idbWorkspace && typeof idbWorkspace === 'object') {
                applyParsedWorkspace(idbWorkspace);
                hasHydratedRef.current = true;
                return;
            }

            const savedWorkspace = safeStorageRead(storageKey);
            if (savedWorkspace) {
                try {
                    const parsed = JSON.parse(savedWorkspace);
                    applyParsedWorkspace(parsed);
                    void setIdbItem(storageKey, parsed);
                } catch (workspaceError) {
                    console.error('Falha ao restaurar dados locais:', workspaceError);
                }
            }
            hasHydratedRef.current = true;
        };

        void hydrate();
        return () => {
            active = false;
        };
    }, [
        storageKey,
        setItems,
        setRouteInfo,
        setRoundTrip,
        setStartPointId,
        setOptimizeBy,
        setRouteProfile,
        setStopStatuses,
        setFailureReasons,
        setDeliveryProofs,
        setStatus,
        setDeliveryCountMode
    ]);

    useEffect(() => {
        if (!hasHydratedRef.current) return undefined;
        if (status === 'uploading' || status === 'geocoding' || status === 'optimizing') return undefined;

        const payload = {
            items,
            routeInfo,
            roundTrip,
            startPointId,
            optimizeBy,
            routeProfile,
            stopStatuses,
            failureReasons,
            deliveryProofs,
            deliveryCountMode,
            status: status === 'ready' ? 'ready' : 'idle'
        };

        let flushed = false;
        const flush = () => {
            if (flushed || isErasingLocalData()) return;
            flushed = true;
            void setIdbItem(storageKey, payload);
            safeStorageWriteBounded(storageKey, JSON.stringify(payload));
        };

        const timer = setTimeout(flush, 400);
        if (typeof window !== 'undefined') {
            window.addEventListener('pagehide', flush);
        }
        return () => {
            clearTimeout(timer);
            if (typeof window !== 'undefined') {
                window.removeEventListener('pagehide', flush);
            }
        };
    }, [
        storageKey,
        items,
        routeInfo,
        roundTrip,
        startPointId,
        optimizeBy,
        routeProfile,
        stopStatuses,
        failureReasons,
        deliveryProofs,
        deliveryCountMode,
        status
    ]);
};

export const useRouteHistory = (historyKey) => {
    const hasMutatedRef = useRef(false);
    const [routeHistory, setRouteHistory] = useState(() => {
        const savedHistory = safeStorageRead(historyKey);
        if (!savedHistory) return [];
        try {
            const parsed = JSON.parse(savedHistory);
            if (Array.isArray(parsed)) return parsed;
        } catch (historyError) {
            console.error('Falha ao restaurar histórico:', historyError);
        }
        return [];
    });

    const persistHistory = (nextOrUpdater) => {
        if (isErasingLocalData()) return;
        hasMutatedRef.current = true;
        setRouteHistory((prev) => {
            const nextHistory = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
            void setIdbItem(historyKey, nextHistory);
            safeStorageWriteBounded(historyKey, JSON.stringify(nextHistory));
            return nextHistory;
        });
    };

    useEffect(() => {
        let active = true;
        getIdbItem(historyKey).then((stored) => {
            if (active && !hasMutatedRef.current && Array.isArray(stored) && stored.length > 0) {
                setRouteHistory(stored);
            }
        });
        return () => {
            active = false;
        };
    }, [historyKey]);

    return { routeHistory, persistHistory };
};
