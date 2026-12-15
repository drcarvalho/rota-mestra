// Pure CPU-bound optimization core (safe for Web Worker and Node/browser main thread).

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

export const buildDistanceMatrix = (items) => {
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

export const routeDistance = (route, matrix, roundTrip = false) => {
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

export const buildBaselineOrder = (length, startIndex) => {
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

export const hasAdvancedConstraints = (items) => {
    return items.some((item) => (
        (Number.isFinite(item.priorityWeight) && item.priorityWeight > 1) ||
        Number.isFinite(item.timeWindowStartMin) ||
        Number.isFinite(item.timeWindowEndMin)
    ));
};

export const resolveProfile = (items, explicitProfile = 'neutral') => {
    if (explicitProfile && explicitProfile !== 'neutral') return explicitProfile;
    const platformHints = items.map((item) => item.platform).filter(Boolean);
    if (platformHints.includes('mercado_livre')) return 'mercado_livre';
    if (platformHints.includes('shopee')) return 'shopee';
    return 'neutral';
};

export const selectCostMatrix = (table, optimizeBy) => {
    if (!table) return null;
    if (optimizeBy === 'duration') {
        return table.durationMatrix || table.distanceMatrix;
    }
    return table.distanceMatrix || table.durationMatrix;
};

export const selectAdaptiveStartIndex = (items, optimizeBy, table = null) => {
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
            penalty += (priorityWeight - 1) * pos * avgCost * 0.18;
        }

        const etaMin = cumulativeDurationSec / 60;
        if (Number.isFinite(item?.timeWindowEndMin) && etaMin > item.timeWindowEndMin) {
            penalty += (etaMin - item.timeWindowEndMin) * avgCost * 0.07;
        }
        if (Number.isFinite(item?.timeWindowStartMin) && etaMin < item.timeWindowStartMin) {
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

const twoOptImprove = (baseRoute, matrix, roundTrip = false) => {
    const route = [...baseRoute];
    const n = route.length;
    if (n < 4) return route;

    const maxPasses = n > 80 ? 6 : 20;
    let improved = true;
    let passes = 0;

    while (improved && passes < maxPasses) {
        improved = false;
        passes += 1;

        for (let i = 1; i < n - 2; i++) {
            for (let k = i + 1; k < n - 1; k++) {
                const a = route[i - 1];
                const b = route[i];
                const c = route[k];
                const d = route[k + 1];

                const delta = (matrix[a][c] + matrix[b][d]) - (matrix[a][b] + matrix[c][d]);
                if (delta < -1e-9) {
                    reverseSegmentInPlace(route, i, k);
                    improved = true;
                }
            }
        }

        if (roundTrip) {
            const lastIdx = n - 1;
            for (let i = 1; i < n - 1; i++) {
                const a = route[i - 1];
                const b = route[i];
                const c = route[lastIdx];
                const d = route[0];

                const delta = (matrix[a][c] + matrix[b][d]) - (matrix[a][b] + matrix[c][d]);
                if (delta < -1e-9) {
                    reverseSegmentInPlace(route, i, lastIdx);
                    improved = true;
                }
            }
        }
    }

    return route;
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
        passes += 1;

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

// Flat Float64Array / Int32Array Held-Karp solver for low memory overhead and cache locality.
export const heldKarp = (matrix, startIndex, roundTrip = false) => {
    const n = matrix.length;
    const size = 1 << n;
    const startMask = 1 << startIndex;

    const dp = new Float64Array(size * n);
    dp.fill(Infinity);
    const parent = new Int32Array(size * n);
    parent.fill(-1);

    dp[startMask * n + startIndex] = 0;

    for (let mask = 0; mask < size; mask++) {
        if ((mask & startMask) === 0) continue;
        const maskOffset = mask * n;

        for (let last = 0; last < n; last++) {
            const currentCost = dp[maskOffset + last];
            if (!Number.isFinite(currentCost)) continue;
            const costRow = matrix[last];

            for (let next = 0; next < n; next++) {
                const nextBit = 1 << next;
                if (mask & nextBit) continue;

                const nextIdx = (mask | nextBit) * n + next;
                const nextCost = currentCost + costRow[next];
                if (nextCost < dp[nextIdx]) {
                    dp[nextIdx] = nextCost;
                    parent[nextIdx] = last;
                }
            }
        }
    }

    const fullMask = size - 1;
    const fullOffset = fullMask * n;
    let bestEnd = -1;
    let bestCost = Infinity;

    for (let end = 0; end < n; end++) {
        if (end === startIndex && n > 1) continue;
        let total = dp[fullOffset + end];
        if (!Number.isFinite(total)) continue;
        if (roundTrip) total += matrix[end][startIndex];

        if (total < bestCost) {
            bestCost = total;
            bestEnd = end;
        }
    }

    if (bestEnd === -1) return [startIndex];

    const route = [];
    let mask = fullMask;
    let current = bestEnd;
    while (current !== -1) {
        route.push(current);
        const prev = parent[mask * n + current];
        mask ^= 1 << current;
        current = prev;
    }
    route.reverse();
    return route;
};

const getBestSequence = (items, startIndex, roundTrip) => {
    const matrix = buildDistanceMatrix(items);
    const n = items.length;
    if (n <= 14) {
        return heldKarp(matrix, startIndex, roundTrip);
    }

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

const solveClusterHybridIndices = (items, startIndex, roundTrip = false) => {
    if (items.length < 8) return null;
    const startItem = items[startIndex];
    const nonStart = items.map((item, idx) => ({ item, idx })).filter(({ idx }) => idx !== startIndex);
    if (nonStart.length === 0) return null;

    const k = Math.max(2, Math.ceil(nonStart.length / 5));
    const centroids = [];
    const nNonStart = nonStart.length;
    const initialIndices = new Set();
    while (centroids.length < Math.min(k, nNonStart)) {
        const randIdx = Math.floor(Math.random() * nNonStart);
        if (!initialIndices.has(randIdx)) {
            initialIndices.add(randIdx);
            centroids.push({ ...nonStart[randIdx].item.coords });
        }
    }

    const assignments = new Array(nNonStart).fill(-1);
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
        if (cIdx >= 0) clusters[cIdx].push(nonStart[i]);
    }

    const activeClusters = clusters.filter((c) => c.length > 0);
    const activeCentroids = activeClusters.map((cluster) => ({
        lat: cluster.reduce((acc, entry) => acc + entry.item.coords.lat, 0) / cluster.length,
        lon: cluster.reduce((acc, entry) => acc + entry.item.coords.lon, 0) / cluster.length
    }));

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
    return {
        indexRoute: improvedIndexRoute,
        meta: { solver: 'cluster-hybrid-kmeans', exact: false }
    };
};

export const solveOptimizationCore = ({
    items,
    roadTable,
    startIdx,
    roundTrip,
    optimizeBy,
    routeProfile,
    advancedConstraints
}) => {
    const candidates = [];
    const baselineOrder = buildBaselineOrder(items.length, startIdx);
    let hasExactRoadSolution = false;

    if (items.length <= 14 && !advancedConstraints && roadTable) {
        const costMatrix = selectCostMatrix(roadTable, optimizeBy);
        if (costMatrix) {
            const exactRoute = heldKarp(costMatrix, startIdx, roundTrip);
            if (exactRoute && exactRoute.length === items.length) {
                hasExactRoadSolution = true;
                candidates.push({
                    indexRoute: exactRoute,
                    meta: {
                        solver: 'osrm-table-held-karp',
                        exact: true,
                        costBasis: optimizeBy,
                        selectedCost: routeDistance(exactRoute, costMatrix, roundTrip),
                        baselineCost: routeDistance(baselineOrder, costMatrix, roundTrip)
                    }
                });
            }
        }
    }

    if (roadTable) {
        const costMatrix = selectCostMatrix(roadTable, optimizeBy);
        if (costMatrix) {
            const durationMatrix = roadTable.durationMatrix || roadTable.distanceMatrix;
            const avgCost = averagePositiveCost(costMatrix);
            const firstHopVariants = Math.min(12, items.length - 1);
            let bestIndexRoute = null;
            let bestScore = Infinity;

            for (let variant = 0; variant < firstHopVariants; variant++) {
                const seed = nearestNeighborRoute(costMatrix, startIdx, variant);
                const improved = advancedConstraints
                    ? twoOptImproveWithConstraints(seed, costMatrix, durationMatrix, items, roundTrip, startIdx, routeProfile, avgCost)
                    : twoOptImprove(seed, costMatrix, roundTrip);
                const score = routeScoreWithConstraints(improved, {
                    costMatrix,
                    durationMatrix,
                    items,
                    roundTrip,
                    startIndex: startIdx,
                    profile: routeProfile,
                    avgCost
                });
                if (score < bestScore) {
                    bestScore = score;
                    bestIndexRoute = improved;
                }
            }

            if (bestIndexRoute) {
                const perturbationPasses = advancedConstraints ? 24 : 40;
                for (let i = 0; i < perturbationPasses; i++) {
                    const perturbed = randomRoutePerturbation(bestIndexRoute);
                    const improved = advancedConstraints
                        ? twoOptImproveWithConstraints(perturbed, costMatrix, durationMatrix, items, roundTrip, startIdx, routeProfile, avgCost)
                        : twoOptImprove(perturbed, costMatrix, roundTrip);
                    const score = routeScoreWithConstraints(improved, {
                        costMatrix,
                        durationMatrix,
                        items,
                        roundTrip,
                        startIndex: startIdx,
                        profile: routeProfile,
                        avgCost
                    });
                    if (score < bestScore) {
                        bestScore = score;
                        bestIndexRoute = improved;
                    }
                }
                candidates.push({
                    indexRoute: bestIndexRoute,
                    meta: {
                        solver: 'osrm-table-2opt',
                        exact: false,
                        costBasis: optimizeBy,
                        profile: routeProfile,
                        selectedCost: routeDistance(bestIndexRoute, costMatrix, roundTrip),
                        baselineCost: routeDistance(baselineOrder, costMatrix, roundTrip)
                    }
                });
            }
        }
    }

    if (!hasExactRoadSolution && items.length >= 18) {
        const clustered = solveClusterHybridIndices(items, startIdx, roundTrip);
        if (clustered) candidates.push(clustered);
    }

    if (!hasExactRoadSolution) {
        const fallbackRoute = getBestSequence(items, startIdx, roundTrip);
        candidates.push({
            indexRoute: fallbackRoute,
            meta: {
                solver: 'local-haversine',
                exact: false,
                costBasis: optimizeBy,
                profile: routeProfile
            }
        });
    }

    return candidates;
};
