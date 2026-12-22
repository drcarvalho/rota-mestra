import { planTokenHeaders } from './planToken.js';
import {
    buildBaselineOrder,
    getDistance,
    hasAdvancedConstraints,
    resolveProfile,
    routeDistance,
    selectAdaptiveStartIndex,
    solveOptimizationCore
} from './optimizerCore.js';

export { getDistance };

let sharedWorker = null;
let workerJobSeq = 0;

const runCoreInWorker = (payload, timeoutMs = 15000) => new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') {
        reject(new Error('Web Worker unavailable'));
        return;
    }
    try {
        if (!sharedWorker) {
            sharedWorker = new Worker(new URL('./optimizer.worker.js', import.meta.url), { type: 'module' });
        }
        const jobId = ++workerJobSeq;
        let settled = false;
        const cleanup = () => {
            clearTimeout(timer);
            sharedWorker?.removeEventListener('message', onMessage);
            sharedWorker?.removeEventListener('error', onError);
        };
        const onMessage = (event) => {
            if (event.data?.id !== jobId || settled) return;
            settled = true;
            cleanup();
            if (event.data?.ok) resolve(event.data.candidates);
            else reject(new Error(event.data?.error || 'Worker optimization failed'));
        };
        const onError = () => {
            if (settled) return;
            settled = true;
            cleanup();
            sharedWorker = null;
            reject(new Error('Worker execution error'));
        };
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            sharedWorker?.terminate();
            sharedWorker = null;
            reject(new Error('Worker timeout'));
        }, timeoutMs);

        sharedWorker.addEventListener('message', onMessage);
        sharedWorker.addEventListener('error', onError);
        sharedWorker.postMessage({ id: jobId, payload });
    } catch (err) {
        reject(err);
    }
});

const runOptimizationCore = async (payload) => {
    if (typeof window !== 'undefined' && typeof Worker !== 'undefined' && payload.items.length >= 10) {
        try {
            // Strip bulky spreadsheet originalData before structured cloning to the worker
            const slimItems = payload.items.map((item) => ({
                coords: item.coords,
                platform: item.platform,
                priorityWeight: item.priorityWeight,
                timeWindowStartMin: item.timeWindowStartMin,
                timeWindowEndMin: item.timeWindowEndMin
            }));
            return await runCoreInWorker({ ...payload, items: slimItems });
        } catch {
            // Fall back seamlessly to main-thread execution
        }
    }
    return solveOptimizationCore(payload);
};

const partitionIntoGeoClusters = (items, startIdx, maxClusterSize = 70) => {
    const startItem = items[startIdx];
    const nonStart = items.filter((_, idx) => idx !== startIdx);
    const k = Math.max(2, Math.ceil(nonStart.length / maxClusterSize));

    // Deterministic farthest-first seeding for reproducible clusters.
    // The start point only seeds diversity: it must NOT count toward the k
    // cluster centroids. Counting it (and shifting it out afterwards) left
    // k-1 centroids — for 101-140 stops that is a single cluster holding
    // every stop, so optimizeRoute recursed on the same >100 items forever
    // and exhausted memory. Seed k real centroids instead.
    const centroids = [{ lat: startItem.coords.lat, lon: startItem.coords.lon }];
    const picked = new Set();
    while (centroids.length < k + 1 && picked.size < nonStart.length) {
        let bestIdx = 0;
        let bestMinDist = -1;
        for (let i = 0; i < nonStart.length; i += 1) {
            if (picked.has(i)) continue;
            let minD = Infinity;
            for (const c of centroids) {
                const d = getDistance(nonStart[i].coords, c);
                if (d < minD) minD = d;
            }
            if (minD > bestMinDist) {
                bestMinDist = minD;
                bestIdx = i;
            }
        }
        picked.add(bestIdx);
        centroids.push({ lat: nonStart[bestIdx].coords.lat, lon: nonStart[bestIdx].coords.lon });
    }
    centroids.shift();

    const assignments = new Array(nonStart.length).fill(0);
    for (let iter = 0; iter < 15; iter += 1) {
        let changed = false;
        for (let i = 0; i < nonStart.length; i += 1) {
            let bestC = 0;
            let bestDist = Infinity;
            for (let c = 0; c < centroids.length; c += 1) {
                const d = getDistance(nonStart[i].coords, centroids[c]);
                if (d < bestDist) {
                    bestDist = d;
                    bestC = c;
                }
            }
            if (assignments[i] !== bestC) {
                assignments[i] = bestC;
                changed = true;
            }
        }
        if (!changed) break;
        const sums = Array.from({ length: centroids.length }, () => ({ lat: 0, lon: 0, count: 0 }));
        for (let i = 0; i < nonStart.length; i += 1) {
            const c = assignments[i];
            sums[c].lat += nonStart[i].coords.lat;
            sums[c].lon += nonStart[i].coords.lon;
            sums[c].count += 1;
        }
        for (let c = 0; c < centroids.length; c += 1) {
            if (sums[c].count > 0) {
                centroids[c] = { lat: sums[c].lat / sums[c].count, lon: sums[c].lon / sums[c].count };
            }
        }
    }

    const clusters = Array.from({ length: centroids.length }, () => []);
    nonStart.forEach((item, i) => clusters[assignments[i]].push(item));

    // Guarantee progress: k-means can still pile (almost) everything into one
    // cluster — e.g. many stops at identical coordinates all tie-break to
    // cluster 0. A cluster larger than maxClusterSize would make the caller
    // recurse on >100 items again, so split oversized clusters into bounded
    // chunks (sorted by position to keep neighbours together).
    const bounded = [];
    for (const cluster of clusters) {
        if (cluster.length === 0) continue;
        if (cluster.length <= maxClusterSize) {
            bounded.push(cluster);
            continue;
        }
        const sorted = [...cluster].sort((a, b) => (a.coords.lat - b.coords.lat) || (a.coords.lon - b.coords.lon));
        for (let i = 0; i < sorted.length; i += maxClusterSize) {
            bounded.push(sorted.slice(i, i + maxClusterSize));
        }
    }
    return bounded;
};

const fetchChunkedOSRMRoute = async (orderedItems, roundTrip = false) => {
    if (orderedItems.length <= 95) {
        return getOSRMRoute(orderedItems, roundTrip);
    }
    const routePoints = roundTrip ? [...orderedItems, orderedItems[0]] : [...orderedItems];
    const chunkSize = 90;
    const allCoords = [];
    let totalDistance = 0;
    let totalDuration = 0;

    for (let start = 0; start < routePoints.length - 1; start += chunkSize - 1) {
        const slice = routePoints.slice(start, Math.min(routePoints.length, start + chunkSize));
        if (slice.length < 2) break;
        const leg = await getOSRMRoute(slice, false);
        totalDistance += Number(leg.distance || 0);
        totalDuration += Number(leg.duration || 0);
        const legCoords = leg.geometry?.coordinates || [];
        if (allCoords.length > 0 && legCoords.length > 0) {
            allCoords.push(...legCoords.slice(1));
        } else {
            allCoords.push(...legCoords);
        }
    }

    return {
        geometry: allCoords.length >= 2 ? { type: 'LineString', coordinates: allCoords } : null,
        distance: totalDistance,
        duration: totalDuration
    };
};

const optimizeLargeRouteInClusters = async (items, options) => {
    const requestedStartIdx = Number.isInteger(options.startIndex) && options.startIndex >= 0 && options.startIndex < items.length
        ? options.startIndex
        : selectAdaptiveStartIndex(items, options.optimizeBy || 'distance', null);
    const optimizeBy = options.optimizeBy === 'duration' ? 'duration' : 'distance';
    const routeProfile = resolveProfile(items, options.routeProfile || 'neutral');
    const clusters = partitionIntoGeoClusters(items, requestedStartIdx, 70);

    const centroidItems = [
        { id: 'cluster-origin', coords: items[requestedStartIdx].coords },
        ...clusters.map((cluster, idx) => ({
            id: `cluster-${idx}`,
            clusterIdx: idx,
            coords: {
                lat: cluster.reduce((sum, it) => sum + it.coords.lat, 0) / cluster.length,
                lon: cluster.reduce((sum, it) => sum + it.coords.lon, 0) / cluster.length
            }
        }))
    ];

    const clusterOrderRes = await optimizeRoute(centroidItems, {
        roundTrip: Boolean(options.roundTrip),
        startIndex: 0,
        optimizeBy,
        routeProfile: 'neutral'
    });
    const orderedClusters = clusterOrderRes.orderedItems
        .filter((entry) => Number.isInteger(entry.clusterIdx))
        .map((entry) => clusters[entry.clusterIdx]);

    const orderedItems = [items[requestedStartIdx]];
    for (const cluster of orderedClusters) {
        const anchor = orderedItems[orderedItems.length - 1];
        const subResult = await optimizeRoute([anchor, ...cluster], {
            roundTrip: false,
            startIndex: 0,
            optimizeBy,
            routeProfile
        });
        orderedItems.push(...subResult.orderedItems.slice(1));
    }

    const [baselineMetrics, finalPath] = await Promise.all([
        fetchChunkedOSRMRoute(items, Boolean(options.roundTrip)),
        fetchChunkedOSRMRoute(orderedItems, Boolean(options.roundTrip))
    ]);

    return {
        orderedItems,
        geometry: finalPath.geometry,
        distance: finalPath.distance,
        duration: finalPath.duration,
        optimizeBy,
        routeProfile,
        advancedConstraints: hasAdvancedConstraints(items),
        baseline: {
            distance: baselineMetrics.distance,
            duration: baselineMetrics.duration
        },
        meta: {
            solver: 'osrm-clustered-sectors',
            exact: false,
            costBasis: optimizeBy,
            profile: routeProfile,
            clusterCount: orderedClusters.length
        }
    };
};

// Reliable optimizer: exact TSP for small N, strong heuristic for large N + OSRM geometry.
export const optimizeRoute = async (items, options = { roundTrip: false, startIndex: 0, optimizeBy: 'distance', routeProfile: 'neutral' }) => {
    if (items.length < 2) return { orderedItems: items, geometry: null, distance: 0, duration: 0 };
    if (items.length > 100) {
        return optimizeLargeRouteInClusters(items, options);
    }

    const requestedStartIdx = Number.isInteger(options.startIndex) && options.startIndex >= 0 && options.startIndex < items.length
        ? options.startIndex
        : -1;
    const optimizeBy = options.optimizeBy === 'duration' ? 'duration' : 'distance';
    const routeProfile = resolveProfile(items, options.routeProfile || 'neutral');
    const advancedConstraints = hasAdvancedConstraints(items);
    const roadTable = await getOSRMTableMatrix(items);
    const startIdx = requestedStartIdx >= 0
        ? requestedStartIdx
        : selectAdaptiveStartIndex(items, optimizeBy, roadTable);
    const baselineOrder = buildBaselineOrder(items.length, startIdx);
    const routeCallCache = new Map();
    const getCachedOSRMRoute = async (candidateRoute, isRoundTrip) => {
        const key = `${isRoundTrip ? '1' : '0'}:${candidateRoute.map((item) => item.id).join(',')}`;
        if (routeCallCache.has(key)) return routeCallCache.get(key);
        const promise = getOSRMRoute(candidateRoute, isRoundTrip);
        routeCallCache.set(key, promise);
        return promise;
    };

    const baselineRoute = baselineOrder.map((idx) => items[idx]);
    const baselineMetrics = roadTable?.distanceMatrix && roadTable?.durationMatrix
        ? {
            distance: routeDistance(baselineOrder, roadTable.distanceMatrix, options.roundTrip),
            duration: routeDistance(baselineOrder, roadTable.durationMatrix, options.roundTrip)
        }
        : await getCachedOSRMRoute(baselineRoute, options.roundTrip);

    const attachBaseline = (result) => ({
        ...result,
        optimizeBy,
        routeProfile,
        advancedConstraints,
        baseline: {
            distance: baselineMetrics.distance,
            duration: baselineMetrics.duration
        }
    });

    const coreResults = await runOptimizationCore({
        items,
        roadTable,
        startIdx,
        roundTrip: Boolean(options.roundTrip),
        optimizeBy,
        routeProfile,
        advancedConstraints
    });

    const candidates = [];
    for (const entry of coreResults) {
        const orderedItems = entry.indexRoute.map((idx) => items[idx]);
        if (roadTable?.distanceMatrix && roadTable?.durationMatrix) {
            candidates.push(attachBaseline({
                orderedItems,
                geometry: null,
                distance: routeDistance(entry.indexRoute, roadTable.distanceMatrix, options.roundTrip),
                duration: routeDistance(entry.indexRoute, roadTable.durationMatrix, options.roundTrip),
                meta: entry.meta
            }));
        } else {
            const pathData = await getCachedOSRMRoute(orderedItems, options.roundTrip);
            candidates.push(attachBaseline({
                orderedItems,
                geometry: pathData.geometry,
                distance: pathData.distance,
                duration: pathData.duration,
                meta: entry.meta
            }));
        }
    }

    if (!roadTable || items.length > 14) {
        const tripOptimized = await getOSRMTripOptimized(items, startIdx, options.roundTrip);
        if (tripOptimized) {
            candidates.push(attachBaseline({
                ...tripOptimized,
                meta: {
                    solver: 'osrm-trip',
                    exact: false,
                    costBasis: optimizeBy,
                    profile: routeProfile
                }
            }));
        }
    }

    const winner = chooseBestRouteCandidate(candidates, optimizeBy, advancedConstraints);
    if (winner && !winner.geometry && winner.orderedItems?.length >= 2) {
        const pathData = await getCachedOSRMRoute(winner.orderedItems, options.roundTrip);
        return {
            ...winner,
            geometry: pathData.geometry,
            distance: pathData.distance,
            duration: pathData.duration
        };
    }
    return winner;
};

const chooseBestRouteCandidate = (candidates, optimizeBy, advancedConstraints = false) => {
    const valid = (candidates || []).filter((candidate) => (
        candidate
        && Array.isArray(candidate.orderedItems)
        && candidate.orderedItems.length > 0
        && Number.isFinite(candidate.distance)
        && Number.isFinite(candidate.duration)
    ));
    if (!valid.length) return candidates?.[0] || null;
    if (advancedConstraints) {
        const constrained = valid.find((candidate) => candidate.meta?.solver === 'osrm-table-2opt');
        if (constrained) return constrained;
    }
    valid.sort((a, b) => {
        const primaryA = optimizeBy === 'duration' ? a.duration : a.distance;
        const primaryB = optimizeBy === 'duration' ? b.duration : b.distance;
        if (primaryA !== primaryB) return primaryA - primaryB;
        const secondaryA = optimizeBy === 'duration' ? a.distance : a.duration;
        const secondaryB = optimizeBy === 'duration' ? b.distance : b.duration;
        return secondaryA - secondaryB;
    });
    return valid[0];
};

const OSRM_MEM_CACHE = new Map();
const OSRM_MEM_CACHE_LIMIT = 80;
const ROUTE_PROXY_ENDPOINT = (import.meta?.env?.VITE_ROUTE_API_URL || '/api/route').trim();
const USE_ROUTE_PROXY = typeof window !== 'undefined' && import.meta?.env?.VITE_USE_ROUTE_PROXY !== 'false';
// Em produção, não furar o proxy /api/route direto para o OSRM público.
// Se o proxy falhar, o otimizador degrada honestamente para distância linear.
const ALLOW_DIRECT_OSRM_FALLBACK = typeof window === 'undefined'
    || Boolean(import.meta?.env?.DEV)
    || String(import.meta?.env?.VITE_ALLOW_DIRECT_MAP_FALLBACK ?? '').trim().toLowerCase() === 'true';

const saveOsrmCache = (key, data) => {
    if (!data || data.code !== 'Ok') return;
    if (OSRM_MEM_CACHE.size >= OSRM_MEM_CACHE_LIMIT) {
        const oldestKey = OSRM_MEM_CACHE.keys().next().value;
        OSRM_MEM_CACHE.delete(oldestKey);
    }
    OSRM_MEM_CACHE.set(key, data);
};

const fetchViaRouteProxy = async (service, coords, roundTrip, signal) => {
    const body = { service, coords, roundtrip: Boolean(roundTrip) };
    const usePost = coords.length > 1400;
    const response = usePost
        ? await fetch(ROUTE_PROXY_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...planTokenHeaders() },
            body: JSON.stringify(body),
            signal
        })
        : await fetch(
            `${ROUTE_PROXY_ENDPOINT}?service=${encodeURIComponent(service)}&coords=${encodeURIComponent(coords)}&roundtrip=${roundTrip ? 'true' : 'false'}`,
            { headers: { Accept: 'application/json', ...planTokenHeaders() }, signal }
        );
    if (!response.ok) return null;
    const payload = await response.json().catch(() => null);
    return payload?.ok && payload.data?.code === 'Ok' ? payload.data : null;
};

const parseDirectOsrmUrl = (url) => {
    const match = String(url).match(/\/(route|table|trip)\/v1\/driving\/([^?]+)/);
    if (!match) return null;
    return {
        service: match[1],
        coords: match[2],
        roundTrip: String(url).includes('roundtrip=true')
    };
};

const fetchOSRMJson = async (url, timeoutMs = 12000) => {
    if (OSRM_MEM_CACHE.has(url)) {
        return OSRM_MEM_CACHE.get(url);
    }
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), timeoutMs);
    try {
        if (USE_ROUTE_PROXY) {
            const parsed = parseDirectOsrmUrl(url);
            if (parsed) {
                try {
                    const proxied = await fetchViaRouteProxy(parsed.service, parsed.coords, parsed.roundTrip, controller.signal);
                    if (proxied) {
                        saveOsrmCache(url, proxied);
                        return proxied;
                    }
                } catch {
                    // Fall back to direct OSRM if proxy is unavailable
                }
            }
        }
        if (!ALLOW_DIRECT_OSRM_FALLBACK) return null;
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) return null;
        const data = await res.json();
        saveOsrmCache(url, data);
        return data;
    } finally {
        clearTimeout(timerId);
    }
};

const getOSRMTableMatrix = async (items) => {
    if (items.length < 2 || items.length > 100) return null;
    const coords = items.map((item) => `${item.coords.lon},${item.coords.lat}`).join(';');
    const url = `https://router.project-osrm.org/table/v1/driving/${coords}?annotations=distance,duration`;

    try {
        const data = await fetchOSRMJson(url);
        if (!data || data.code !== 'Ok') return null;

        const distanceMatrix = sanitizeNumericMatrix(data.distances);
        const durationMatrix = sanitizeNumericMatrix(data.durations);

        return { distanceMatrix, durationMatrix };
    } catch (e) {
        console.error('OSRM Table error:', e);
        return null;
    }
};

const sanitizeNumericMatrix = (matrix) => {
    if (!Array.isArray(matrix) || matrix.length === 0) return null;
    const n = matrix.length;
    for (let i = 0; i < n; i++) {
        if (!Array.isArray(matrix[i]) || matrix[i].length !== n) return null;
        for (let j = 0; j < n; j++) {
            if (!Number.isFinite(matrix[i][j])) return null;
        }
    }
    return matrix;
};

const getOSRMTripOptimized = async (items, startIndex, roundTrip = false) => {
    if (items.length < 2) return null;

    const reorderedInputIndices = [
        startIndex,
        ...items.map((_, idx) => idx).filter((idx) => idx !== startIndex)
    ];
    const reorderedItems = reorderedInputIndices.map((idx) => items[idx]);
    const coords = reorderedItems.map((item) => `${item.coords.lon},${item.coords.lat}`).join(';');

    const url = `https://router.project-osrm.org/trip/v1/driving/${coords}?source=first&roundtrip=${roundTrip ? 'true' : 'false'}&overview=full&geometries=geojson`;

    try {
        const data = await fetchOSRMJson(url);
        if (!data || data.code !== 'Ok' || !data.trips?.[0] || !Array.isArray(data.waypoints)) {
            return null;
        }

        const orderedInputPositions = data.waypoints
            .map((waypoint, inputPos) => ({ inputPos, waypointIndex: waypoint.waypoint_index }))
            .sort((a, b) => a.waypointIndex - b.waypointIndex)
            .map((item) => item.inputPos);

        const orderedItems = orderedInputPositions.map((inputPos) => reorderedItems[inputPos]);

        return {
            orderedItems,
            geometry: data.trips[0].geometry,
            distance: data.trips[0].distance,
            duration: data.trips[0].duration
        };
    } catch (e) {
        console.error('OSRM Trip error:', e);
        return null;
    }
};

const getOSRMRoute = async (route, roundTrip = false) => {
    if (route.length < 2) return { geometry: null, distance: 0, duration: 0 };

    let pts = route.map((item) => `${item.coords.lon},${item.coords.lat}`);
    if (roundTrip) {
        pts.push(`${route[0].coords.lon},${route[0].coords.lat}`);
    }

    const coords = pts.join(';');
    const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`;

    try {
        const data = await fetchOSRMJson(url);
        if (data && data.code === 'Ok') {
            return {
                geometry: data.routes[0].geometry,
                distance: data.routes[0].distance,
                duration: data.routes[0].duration
            };
        }
    } catch (e) {
        console.error('OSRM Route error:', e);
    }

    let d = 0;
    for (let i = 0; i < route.length - 1; i++) d += getDistance(route[i].coords, route[i + 1].coords);
    if (roundTrip) d += getDistance(route[route.length - 1].coords, route[0].coords);

    const straightLineCoords = route.map((item) => [item.coords.lon, item.coords.lat]);
    if (roundTrip) {
        straightLineCoords.push([route[0].coords.lon, route[0].coords.lat]);
    }

    return {
        geometry: {
            type: 'LineString',
            coordinates: straightLineCoords
        },
        distance: d * 1000,
        duration: (d / 35) * 3600
    };
};

// Recalcula distância, tempo e traçado mantendo a ordem exata informada.
export const recalculateRoutePath = getOSRMRoute;
