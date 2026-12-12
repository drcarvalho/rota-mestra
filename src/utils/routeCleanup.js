import { getDistance } from './optimizer.js';

export const normalizeAddressKey = (value) => String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const computeMedian = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0
        ? (sorted[mid - 1] + sorted[mid]) / 2
        : sorted[mid];
};

const buildDedupKey = (item) => {
    const trackingNorm = normalizeAddressKey(item?.trackingCode);
    if (trackingNorm) return `tn:${trackingNorm}`;

    const taskNorm = normalizeAddressKey(item?.taskId);
    const addrNorm = normalizeAddressKey(item?.address);
    if (taskNorm) return `task:${taskNorm}|${addrNorm}`;

    const zipNorm = normalizeAddressKey(item?.zipCode);
    const lat = Number(item?.coords?.lat);
    const lon = Number(item?.coords?.lon);
    const coordsKey = Number.isFinite(lat) && Number.isFinite(lon)
        ? `${lat.toFixed(5)}:${lon.toFixed(5)}`
        : 'noc';
    return `${addrNorm}|${zipNorm}|${coordsKey}`;
};

export const cleanOptimizationItems = (routeItems) => {
    if (!Array.isArray(routeItems) || routeItems.length <= 2) {
        return { items: routeItems || [], removedDuplicates: 0, removedOutliers: 0 };
    }

    const uniqueMap = new Map();
    routeItems.forEach((item, idx) => {
        const key = buildDedupKey(item);
        if (!uniqueMap.has(key) || idx === 0) uniqueMap.set(key, item);
    });

    const deduped = [
        routeItems[0],
        ...Array.from(uniqueMap.values()).filter((item) => String(item.id) !== String(routeItems[0].id))
    ];
    const removedDuplicates = Math.max(0, routeItems.length - deduped.length);

    const latList = deduped.slice(1).map((item) => Number(item?.coords?.lat)).filter(Number.isFinite);
    const lonList = deduped.slice(1).map((item) => Number(item?.coords?.lon)).filter(Number.isFinite);
    if (latList.length < 3 || lonList.length < 3) {
        return { items: deduped, removedDuplicates, removedOutliers: 0 };
    }

    // Use median coordinates and robust upper-quartile distance so a distant outlier
    // cannot inflate the threshold in small routes (<= 10 stops).
    const center = {
        lat: computeMedian(latList),
        lon: computeMedian(lonList)
    };
    const dists = deduped
        .slice(1)
        .map((item) => getDistance(center, item.coords))
        .filter(Number.isFinite)
        .sort((a, b) => a - b);
    const medianDist = computeMedian(dists);
    const q75Index = Math.min(dists.length - 1, Math.floor((dists.length - 1) * 0.75));
    const q75Dist = dists[q75Index] || 0;
    const referenceRadius = Math.max(medianDist, q75Dist);
    const maxAllowed = Math.max(45, referenceRadius * 3);
    const filtered = [
        deduped[0],
        ...deduped.slice(1).filter((item) => getDistance(center, item.coords) <= maxAllowed)
    ];
    const removedOutliers = Math.max(0, deduped.length - filtered.length);

    if (filtered.length < 3) {
        return { items: deduped, removedDuplicates, removedOutliers: 0 };
    }
    return { items: filtered, removedDuplicates, removedOutliers };
};
