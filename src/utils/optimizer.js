// Haversine distance in KM
export const getDistance = (c1, c2) => {
    if (!c1 || !c2) return Infinity;
    const R = 6371;
    const dLat = (c2.lat - c1.lat) * Math.PI / 180;
    const dLon = (c2.lon - c1.lon) * Math.PI / 180;
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(c1.lat * Math.PI / 180) * Math.cos(c2.lat * Math.PI / 180) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
};

const buildDistanceMatrix = (items) => {
    const n = items.length;
    const matrix = Array.from({ length: n }, () => new Array(n).fill(0));

    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            const d = getDistance(items[i].coords, items[j].coords);
            matrix[i][j] = d;
            matrix[j][i] = d;
        }
    }

    return matrix;
};

const routeDistance = (route, matrix, roundTrip = false) => {
    if (route.length < 2) return 0;

    let total = 0;
    for (let i = 0; i < route.length - 1; i++) {
        total += matrix[route[i]][route[i + 1]];
    }

    if (roundTrip) {
        total += matrix[route[route.length - 1]][route[0]];
    }

    return total;
};

const buildBaselineOrder = (length, startIndex) => {
    const baseline = [startIndex];
    for (let i = 0; i < length; i++) {
        if (i !== startIndex) baseline.push(i);
    }
    return baseline;
};

const PROFILE_RETURN_PENALTY = {
    neutral: 0.0,
    shopee: 0.09,
    mercado_livre: 0.15
};

const safeMatrixValue = (matrix, from, to) => {
    if (!matrix || !Array.isArray(matrix[from])) return 0;
    const value = matrix[from][to];
    return Number.isFinite(value) ? value : 0;
};

const averagePositiveCost = (matrix) => {
    if (!Array.isArray(matrix) || matrix.length === 0) return 1000;
    let total = 0;
    let count = 0;
    for (let i = 0; i < matrix.length; i++) {
        for (let j = 0; j < matrix[i].length; j++) {
            const value = matrix[i][j];
            if (i !== j && Number.isFinite(value) && value > 0) {
                total += value;
                count += 1;
            }
        }
    }
    return count > 0 ? total / count : 1000;
};

const hasAdvancedConstraints = (items) => {
    return items.some((item) => (
        (Number.isFinite(item.priorityWeight) && item.priorityWeight > 1) ||
        Number.isFinite(item.timeWindowStartMin) ||
        Number.isFinite(item.timeWindowEndMin)
    ));
};

const resolveProfile = (items, explicitProfile = 'neutral') => {
    if (explicitProfile && explicitProfile !== 'neutral') return explicitProfile;
    const platformHints = items.map((item) => item.platform).filter(Boolean);
    if (platformHints.includes('mercado_livre')) return 'mercado_livre';
    if (platformHints.includes('shopee')) return 'shopee';
    return 'neutral';
};

const routeScoreWithConstraints = (indexRoute, {
    costMatrix,
    durationMatrix,
    items,
    roundTrip,
    startIndex,
    profile,
    avgCost: precomputedAvgCost
}) => {
    const travelCost = routeDistance(indexRoute, costMatrix, roundTrip);
    const avgCost = Number.isFinite(precomputedAvgCost) ? precomputedAvgCost : averagePositiveCost(costMatrix);
    let penalty = 0;
    let cumulativeDurationSec = 0;

    for (let pos = 1; pos < indexRoute.length; pos++) {
        const prevIdx = indexRoute[pos - 1];
        const currIdx = indexRoute[pos];
        cumulativeDurationSec += safeMatrixValue(durationMatrix, prevIdx, currIdx);
        const item = items[currIdx];
        const priorityWeight = Number.isFinite(item?.priorityWeight) ? item.priorityWeight : 1;

        if (priorityWeight > 1) {
            // Prioridade alta em posições tardias aumenta o custo.
            penalty += (priorityWeight - 1) * pos * avgCost * 0.18;
        }

        const etaMin = cumulativeDurationSec / 60;
        if (Number.isFinite(item?.timeWindowEndMin) && etaMin > item.timeWindowEndMin) {
            // Atraso recebe penalidade forte.
            penalty += (etaMin - item.timeWindowEndMin) * avgCost * 0.07;
        }
        if (Number.isFinite(item?.timeWindowStartMin) && etaMin < item.timeWindowStartMin) {
            // Chegada muito cedo também penaliza (tempo ocioso).
            penalty += (item.timeWindowStartMin - etaMin) * avgCost * 0.02;
        }
    }

    if (!roundTrip) {
        const returnPenaltyFactor = PROFILE_RETURN_PENALTY[profile] ?? 0;
        if (returnPenaltyFactor > 0 && indexRoute.length > 1) {
            const endIdx = indexRoute[indexRoute.length - 1];
            const returnCost = safeMatrixValue(costMatrix, endIdx, startIndex);
            penalty += returnCost * returnPenaltyFactor;
        }
    }

    return travelCost + penalty;
};

const nearestNeighborRoute = (matrix, startIndex, firstChoiceRank = 0) => {
    const n = matrix.length;
    const unvisited = new Set();
    for (let i = 0; i < n; i++) {
        if (i !== startIndex) unvisited.add(i);
    }

    const route = [startIndex];
    let current = startIndex;

    // Try a few deterministic alternatives for the first hop.
    if (unvisited.size > 0 && firstChoiceRank > 0) {
        const ranked = [...unvisited].sort((a, b) => matrix[current][a] - matrix[current][b]);
        const pick = ranked[Math.min(firstChoiceRank, ranked.length - 1)];
        route.push(pick);
        unvisited.delete(pick);
        current = pick;
    }

    while (unvisited.size > 0) {
        let best = null;
        let bestDist = Infinity;

        for (const candidate of unvisited) {
            const d = matrix[current][candidate];
            if (d < bestDist) {
                bestDist = d;
                best = candidate;
            }
        }

        route.push(best);
        unvisited.delete(best);
        current = best;
    }

    return route;
};

const twoOptImprove = (baseRoute, matrix, roundTrip = false) => {
    const route = [...baseRoute];
    const n = route.length;
    if (n < 4) return route;

    let improved = true;
    while (improved) {
        improved = false;

        for (let i = 1; i < n - 2; i++) {
            for (let k = i + 1; k < n - 1; k++) {
                const a = route[i - 1];
                const b = route[i];
                const c = route[k];
                const d = route[k + 1];

                const delta = (matrix[a][c] + matrix[b][d]) - (matrix[a][b] + matrix[c][d]);
                if (delta < -1e-9) {
                    const reversed = route.slice(i, k + 1).reverse();
                    route.splice(i, reversed.length, ...reversed);
                    improved = true;
                }
            }
        }

        // For round-trip, also optimize edge touching route end -> route start.
        if (roundTrip) {
            const lastIdx = n - 1;
            for (let i = 1; i < n - 1; i++) {
                const a = route[i - 1];
                const b = route[i];
                const c = route[lastIdx];
                const d = route[0];

                const delta = (matrix[a][c] + matrix[b][d]) - (matrix[a][b] + matrix[c][d]);
                if (delta < -1e-9) {
                    const reversed = route.slice(i).reverse();
                    route.splice(i, reversed.length, ...reversed);
                    improved = true;
                }
            }
        }
    }

    return route;
};

const reverseSegmentInPlace = (arr, start, end) => {
    let left = start;
    let right = end;
    while (left < right) {
        const tmp = arr[left];
        arr[left] = arr[right];
        arr[right] = tmp;
        left += 1;
        right -= 1;
    }
};

const twoOptImproveWithConstraints = (baseRoute, costMatrix, durationMatrix, items, roundTrip, startIndex, profile, avgCost = averagePositiveCost(costMatrix)) => {
    const route = [...baseRoute];
    const n = route.length;
    if (n < 4) return route;

    let currentScore = routeScoreWithConstraints(route, {
        costMatrix,
        durationMatrix,
        items,
        roundTrip,
        startIndex,
        profile,
        avgCost
    });

    let maxPasses = 4;
    if (n > 60) maxPasses = 1;
    else if (n > 30) maxPasses = 2;

    let improved = true;
    let passes = 0;

    while (improved && passes < maxPasses) {
        improved = false;
        passes++;

        for (let i = 1; i < n - 2; i++) {
            for (let k = i + 1; k < n - 1; k++) {
                reverseSegmentInPlace(route, i, k);

                const candidateScore = routeScoreWithConstraints(route, {
                    costMatrix,
                    durationMatrix,
                    items,
                    roundTrip,
                    startIndex,
                    profile,
                    avgCost
                });

                if (candidateScore < currentScore - 1e-9) {
                    currentScore = candidateScore;
                    improved = true;
                } else {
                    reverseSegmentInPlace(route, i, k);
                }
            }
        }

        if (roundTrip) {
            const lastIdx = n - 1;
            for (let i = 1; i < n - 1; i++) {
                reverseSegmentInPlace(route, i, lastIdx);

                const candidateScore = routeScoreWithConstraints(route, {
                    costMatrix,
                    durationMatrix,
                    items,
                    roundTrip,
                    startIndex,
                    profile,
                    avgCost
                });

                if (candidateScore < currentScore - 1e-9) {
                    currentScore = candidateScore;
                    improved = true;
                } else {
                    reverseSegmentInPlace(route, i, lastIdx);
                }
            }
        }
    }

    return route;
};

const heldKarp = (matrix, startIndex, roundTrip = false) => {
    const n = matrix.length;
    const size = 1 << n;
    const startMask = 1 << startIndex;

    const dp = Array.from({ length: size }, () => new Array(n).fill(Infinity));
    const parent = Array.from({ length: size }, () => new Array(n).fill(-1));

    dp[startMask][startIndex] = 0;

    for (let mask = 0; mask < size; mask++) {
        if ((mask & startMask) === 0) continue;

        for (let last = 0; last < n; last++) {
            const currentCost = dp[mask][last];
            if (!Number.isFinite(currentCost)) continue;

            for (let next = 0; next < n; next++) {
                const nextBit = 1 << next;
                if (mask & nextBit) continue;

                const nextMask = mask | nextBit;
                const nextCost = currentCost + matrix[last][next];
                if (nextCost < dp[nextMask][next]) {
                    dp[nextMask][next] = nextCost;
                    parent[nextMask][next] = last;
                }
            }
        }
    }

    const fullMask = size - 1;
    let bestEnd = -1;
    let bestCost = Infinity;

    for (let end = 0; end < n; end++) {
        if (end === startIndex && n > 1) continue;
        let total = dp[fullMask][end];
        if (!Number.isFinite(total)) continue;
        if (roundTrip) total += matrix[end][startIndex];

        if (total < bestCost) {
            bestCost = total;
            bestEnd = end;
        }
    }

    if (bestEnd === -1) {
        return [startIndex];
    }

    const route = [];
    let mask = fullMask;
    let current = bestEnd;

    while (current !== -1) {
        route.push(current);
        const prev = parent[mask][current];
        mask ^= 1 << current;
        current = prev;
    }

    route.reverse();
    return route;
};

const getBestSequence = (items, startIndex, roundTrip) => {
    const matrix = buildDistanceMatrix(items);
    const n = items.length;

    // Exact solver for smaller inputs, robust and truly minimal.
    if (n <= 14) {
        return heldKarp(matrix, startIndex, roundTrip);
    }

    // Heuristic solver for bigger inputs: multi-start nearest + 2-opt.
    let bestRoute = null;
    let bestDistance = Infinity;
    const firstHopVariants = Math.min(5, n - 1);

    for (let variant = 0; variant < firstHopVariants; variant++) {
        const seed = nearestNeighborRoute(matrix, startIndex, variant);
        const improved = twoOptImprove(seed, matrix, roundTrip);
        const score = routeDistance(improved, matrix, roundTrip);

        if (score < bestDistance) {
            bestDistance = score;
            bestRoute = improved;
        }
    }

    return bestRoute || nearestNeighborRoute(matrix, startIndex, 0);
};

// Reliable optimizer: exact TSP for small N, strong heuristic for large N + OSRM geometry.
export const optimizeRoute = async (items, options = { roundTrip: false, startIndex: 0, optimizeBy: 'distance', routeProfile: 'neutral' }) => {
    if (items.length < 2) return { orderedItems: items, geometry: null, distance: 0, duration: 0 };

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
    const estimateOrFetchCandidate = async (indexRoute, orderedItems, meta) => {
        if (roadTable?.distanceMatrix && roadTable?.durationMatrix) {
            return {
                orderedItems,
                geometry: null,
                distance: routeDistance(indexRoute, roadTable.distanceMatrix, options.roundTrip),
                duration: routeDistance(indexRoute, roadTable.durationMatrix, options.roundTrip),
                meta
            };
        }
        const pathData = await getCachedOSRMRoute(orderedItems, options.roundTrip);
        return {
            orderedItems,
            geometry: pathData.geometry,
            distance: pathData.distance,
            duration: pathData.duration,
            meta
        };
    };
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
    const candidates = [];

    // Exact best route on real road costs for smaller inputs.
    // With <=14 points, this is still practical and guarantees optimality.
    if (items.length <= 14 && !advancedConstraints && roadTable) {
        const exactRoad = await getExactRoadOptimized(items, startIdx, options.roundTrip, optimizeBy, roadTable, estimateOrFetchCandidate);
        if (exactRoad) {
            candidates.push(attachBaseline(exactRoad));
        }
    }

    // Better road heuristic for larger inputs using OSRM matrix + 2-opt.
    const roadHeuristic = await getRoadHeuristicOptimized(items, startIdx, options.roundTrip, optimizeBy, routeProfile, roadTable, estimateOrFetchCandidate);
    if (roadHeuristic) {
        candidates.push(attachBaseline(roadHeuristic));
    }

    // Cluster-aware candidate for larger inputs, then select by objective.
    if (items.length >= 18) {
        const clustered = await getClusterHybridOptimized(items, startIdx, options.roundTrip, estimateOrFetchCandidate);
        if (clustered) {
            candidates.push(attachBaseline(clustered));
        }
    }

    // Fallback road optimizer when roadTable is unavailable or for larger inputs.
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

    // Guaranteed fallback: local optimizer + OSRM route geometry.
    const indexRoute = getBestSequence(items, startIdx, options.roundTrip);
    const route = indexRoute.map((idx) => items[idx]);
    candidates.push(attachBaseline(await estimateOrFetchCandidate(indexRoute, route, {
        solver: 'local-haversine',
        exact: false,
        costBasis: optimizeBy,
        profile: routeProfile
    })));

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

const getExactRoadOptimized = async (items, startIndex, roundTrip = false, optimizeBy = 'distance', table = null, candidateBuilder = null) => {
    if (!table) return null;

    const costMatrix = selectCostMatrix(table, optimizeBy);
    if (!costMatrix) return null;

    const indexRoute = heldKarp(costMatrix, startIndex, roundTrip);
    if (!indexRoute || indexRoute.length !== items.length) return null;

    const route = indexRoute.map((idx) => items[idx]);
    const baselineRoute = buildBaselineOrder(items.length, startIndex);
    const meta = {
        solver: 'osrm-table-held-karp',
        exact: true,
        costBasis: optimizeBy,
        selectedCost: routeDistance(indexRoute, costMatrix, roundTrip),
        baselineCost: routeDistance(baselineRoute, costMatrix, roundTrip)
    };
    if (candidateBuilder) {
        return candidateBuilder(indexRoute, route, meta);
    }
    const pathData = await getOSRMRoute(route, roundTrip);
    return {
        orderedItems: route,
        geometry: pathData.geometry,
        distance: pathData.distance,
        duration: pathData.duration,
        meta
    };
};

const getRoadHeuristicOptimized = async (items, startIndex, roundTrip = false, optimizeBy = 'distance', routeProfile = 'neutral', table = null, candidateBuilder = null) => {
    if (!table) return null;

    const costMatrix = selectCostMatrix(table, optimizeBy);
    if (!costMatrix) return null;
    const durationMatrix = table.durationMatrix || table.distanceMatrix;
    const avgCost = averagePositiveCost(costMatrix);

    const n = items.length;
    const firstHopVariants = Math.min(12, n - 1);
    let bestIndexRoute = null;
    let bestScore = Infinity;
    const advancedConstraints = hasAdvancedConstraints(items);

    for (let variant = 0; variant < firstHopVariants; variant++) {
        const seed = nearestNeighborRoute(costMatrix, startIndex, variant);
        const improved = advancedConstraints
            ? twoOptImproveWithConstraints(seed, costMatrix, durationMatrix, items, roundTrip, startIndex, routeProfile, avgCost)
            : twoOptImprove(seed, costMatrix, roundTrip);

        const score = routeScoreWithConstraints(improved, {
            costMatrix,
            durationMatrix,
            items,
            roundTrip,
            startIndex,
            profile: routeProfile,
            avgCost
        });

        if (score < bestScore) {
            bestScore = score;
            bestIndexRoute = improved;
        }
    }

    // Randomized perturbation passes over current best route to escape local minima.
    if (bestIndexRoute) {
        const perturbationPasses = advancedConstraints ? 24 : 40;
        for (let i = 0; i < perturbationPasses; i++) {
            const perturbed = randomRoutePerturbation(bestIndexRoute);
            const improved = advancedConstraints
                ? twoOptImproveWithConstraints(perturbed, costMatrix, durationMatrix, items, roundTrip, startIndex, routeProfile, avgCost)
                : twoOptImprove(perturbed, costMatrix, roundTrip);

            const score = routeScoreWithConstraints(improved, {
                costMatrix,
                durationMatrix,
                items,
                roundTrip,
                startIndex,
                profile: routeProfile,
                avgCost
            });
            if (score < bestScore) {
                bestScore = score;
                bestIndexRoute = improved;
            }
        }
    }

    if (!bestIndexRoute) return null;

    const route = bestIndexRoute.map((idx) => items[idx]);
    const baselineRoute = buildBaselineOrder(items.length, startIndex);
    const meta = {
        solver: 'osrm-table-2opt',
        exact: false,
        costBasis: optimizeBy,
        profile: routeProfile,
        selectedCost: routeDistance(bestIndexRoute, costMatrix, roundTrip),
        baselineCost: routeDistance(baselineRoute, costMatrix, roundTrip)
    };
    if (candidateBuilder) {
        return candidateBuilder(bestIndexRoute, route, meta);
    }
    const pathData = await getOSRMRoute(route, roundTrip);

    return {
        orderedItems: route,
        geometry: pathData.geometry,
        distance: pathData.distance,
        duration: pathData.duration,
        meta
    };
};

const randomRoutePerturbation = (route) => {
    if (!Array.isArray(route) || route.length < 6) return [...(route || [])];
    const next = [...route];
    const n = next.length;
    const swapA = 1 + Math.floor(Math.random() * (n - 1));
    const swapB = 1 + Math.floor(Math.random() * (n - 1));
    [next[swapA], next[swapB]] = [next[swapB], next[swapA]];
    const cutStart = 1 + Math.floor(Math.random() * Math.max(1, n - 3));
    const cutEnd = Math.min(n - 1, cutStart + 1 + Math.floor(Math.random() * 3));
    const chunk = next.slice(cutStart, cutEnd).reverse();
    next.splice(cutStart, chunk.length, ...chunk);
    return next;
};

const getClusterHybridOptimized = async (items, startIndex, roundTrip = false, candidateBuilder = null) => {
    if (items.length < 8) return null;
    const startItem = items[startIndex];
    const nonStart = items.map((item, idx) => ({ item, idx })).filter(({ idx }) => idx !== startIndex);
    if (nonStart.length === 0) return null;

    // Determine optimal number of clusters K (e.g. groups of ~5-6 deliveries)
    const k = Math.max(2, Math.ceil(nonStart.length / 5));

    // K-Means clustering algorithm for geographic grouping
    let centroids = [];
    const nNonStart = nonStart.length;
    const initialIndices = new Set();
    while (centroids.length < Math.min(k, nNonStart)) {
        const randIdx = Math.floor(Math.random() * nNonStart);
        if (!initialIndices.has(randIdx)) {
            initialIndices.add(randIdx);
            centroids.push({ ...nonStart[randIdx].item.coords });
        }
    }

    let assignments = new Array(nNonStart).fill(-1);
    let changed = true;
    let maxIterations = 30;

    while (changed && maxIterations > 0) {
        changed = false;
        maxIterations--;

        for (let i = 0; i < nNonStart; i++) {
            const p = nonStart[i].item.coords;
            let bestIdx = -1;
            let bestDist = Infinity;
            for (let j = 0; j < centroids.length; j++) {
                const d = getDistance(p, centroids[j]);
                if (d < bestDist) {
                    bestDist = d;
                    bestIdx = j;
                }
            }
            if (assignments[i] !== bestIdx) {
                assignments[i] = bestIdx;
                changed = true;
            }
        }

        const sums = Array.from({ length: centroids.length }, () => ({ lat: 0, lon: 0, count: 0 }));
        for (let i = 0; i < nNonStart; i++) {
            const cIdx = assignments[i];
            if (cIdx >= 0) {
                sums[cIdx].lat += nonStart[i].item.coords.lat;
                sums[cIdx].lon += nonStart[i].item.coords.lon;
                sums[cIdx].count++;
            }
        }

        for (let j = 0; j < centroids.length; j++) {
            if (sums[j].count > 0) {
                centroids[j] = {
                    lat: sums[j].lat / sums[j].count,
                    lon: sums[j].lon / sums[j].count
                };
            }
        }
    }

    const clusters = Array.from({ length: centroids.length }, () => []);
    for (let i = 0; i < nNonStart; i++) {
        const cIdx = assignments[i];
        if (cIdx >= 0) {
            clusters[cIdx].push(nonStart[i]);
        }
    }

    const activeClusters = clusters.filter(c => c.length > 0);
    const activeCentroids = activeClusters.map(cluster => {
        const lat = cluster.reduce((acc, entry) => acc + entry.item.coords.lat, 0) / cluster.length;
        const lon = cluster.reduce((acc, entry) => acc + entry.item.coords.lon, 0) / cluster.length;
        return { lat, lon };
    });

    const remainingClusterIdx = new Set(activeClusters.map((_, idx) => idx));
    let currentPoint = startItem.coords;
    const clusterVisitOrder = [];
    while (remainingClusterIdx.size > 0) {
        let best = null;
        let bestDist = Infinity;
        remainingClusterIdx.forEach((clusterIdx) => {
            const d = getDistance(currentPoint, activeCentroids[clusterIdx]);
            if (d < bestDist) {
                bestDist = d;
                best = clusterIdx;
            }
        });
        clusterVisitOrder.push(best);
        remainingClusterIdx.delete(best);
        currentPoint = activeCentroids[best];
    }

    const orderedIndices = [startIndex];
    let currentIdx = startIndex;
    clusterVisitOrder.forEach((clusterIdx) => {
        const unvisited = [...activeClusters[clusterIdx]];
        while (unvisited.length > 0) {
            let bestPos = -1;
            let bestDist = Infinity;
            for (let i = 0; i < unvisited.length; i++) {
                const d = getDistance(items[currentIdx].coords, unvisited[i].item.coords);
                if (d < bestDist) {
                    bestDist = d;
                    bestPos = i;
                }
            }
            const [nextEntry] = unvisited.splice(bestPos, 1);
            orderedIndices.push(nextEntry.idx);
            currentIdx = nextEntry.idx;
        }
    });

    const matrix = buildDistanceMatrix(items);
    const improvedIndexRoute = twoOptImprove(orderedIndices, matrix, roundTrip);
    const route = improvedIndexRoute.map((idx) => items[idx]);
    const meta = {
        solver: 'cluster-hybrid-kmeans',
        exact: false
    };
    if (candidateBuilder) {
        return candidateBuilder(improvedIndexRoute, route, meta);
    }
    const pathData = await getOSRMRoute(route, roundTrip);
    return {
        orderedItems: route,
        geometry: pathData.geometry,
        distance: pathData.distance,
        duration: pathData.duration,
        meta
    };
};

const selectCostMatrix = (table, optimizeBy) => {
    if (optimizeBy === 'duration') {
        return table.durationMatrix || table.distanceMatrix;
    }
    return table.distanceMatrix || table.durationMatrix;
};

const selectAdaptiveStartIndex = (items, optimizeBy, table = null) => {
    if (!Array.isArray(items) || items.length === 0) return 0;
    const costMatrix = table ? selectCostMatrix(table, optimizeBy) : null;
    const matrix = costMatrix || buildDistanceMatrix(items);
    let bestIdx = 0;
    let bestScore = Infinity;
    for (let i = 0; i < matrix.length; i++) {
        const row = matrix[i] || [];
        const score = row.reduce((acc, value, j) => (i === j ? acc : acc + (Number.isFinite(value) ? value : 0)), 0);
        if (score < bestScore) {
            bestScore = score;
            bestIdx = i;
        }
    }
    return bestIdx;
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
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(body),
            signal
        })
        : await fetch(
            `${ROUTE_PROXY_ENDPOINT}?service=${encodeURIComponent(service)}&coords=${encodeURIComponent(coords)}&roundtrip=${roundTrip ? 'true' : 'false'}`,
            { headers: { Accept: 'application/json' }, signal }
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

    // Keep the selected start as the first input point.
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

        // waypoints are returned in input order, waypoint_index tells optimized visit order.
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

    // Construct coordinates for OSRM Route API
    let pts = route.map(item => `${item.coords.lon},${item.coords.lat}`);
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

    // Hard fallback to straight lines if API fails
    let d = 0;
    for (let i = 0; i < route.length - 1; i++) d += getDistance(route[i].coords, route[i + 1].coords);
    if (roundTrip) d += getDistance(route[route.length - 1].coords, route[0].coords);

    const straightLineCoords = route.map(item => [item.coords.lon, item.coords.lat]);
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
