import { getDistance } from './optimizer';

export const normalizeAddressKey = (value) => String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

export const cleanOptimizationItems = (routeItems) => {
    if (!Array.isArray(routeItems) || routeItems.length <= 2) {
        return { items: routeItems || [], removedDuplicates: 0, removedOutliers: 0 };
    }

    const uniqueMap = new Map();
    routeItems.forEach((item, idx) => {
        const lat = Number(item?.coords?.lat);
        const lon = Number(item?.coords?.lon);
        const coordsKey = Number.isFinite(lat) && Number.isFinite(lon)
            ? `${lat.toFixed(5)}:${lon.toFixed(5)}`
            : 'noc';
        const key = `${normalizeAddressKey(item?.address)}|${coordsKey}`;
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

    const center = {
        lat: latList.reduce((acc, value) => acc + value, 0) / latList.length,
        lon: lonList.reduce((acc, value) => acc + value, 0) / lonList.length
    };
    const dists = deduped
        .slice(1)
        .map((item) => getDistance(center, item.coords))
        .filter(Number.isFinite)
        .sort((a, b) => a - b);
    const p90 = dists[Math.floor(dists.length * 0.9)] || 0;
    const maxAllowed = Math.max(45, p90 * 3);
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
