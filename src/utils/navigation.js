export const MAX_GOOGLE_MAPS_WAYPOINTS = 9;

export const FAILURE_REASONS = [
    'Ausente / Ninguém atendeu',
    'Endereço não encontrado',
    'Estabelecimento fechado',
    'Recusado pelo destinatário',
    'Área de risco / Acesso bloqueado'
];

export const hasValidCoords = (item) =>
    Boolean(item?.coords && Number.isFinite(item.coords.lat) && Number.isFinite(item.coords.lon));

export const formatMapsPoint = (item) =>
    (hasValidCoords(item) ? `${item.coords.lat},${item.coords.lon}` : String(item?.address || ''));

export const buildSingleStopGoogleMapsUrl = (item) => {
    const destination = formatMapsPoint(item);
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving`;
};

export const buildSingleStopWazeUrl = (item) => {
    if (hasValidCoords(item)) {
        return `https://waze.com/ul?ll=${item.coords.lat},${item.coords.lon}&navigate=yes`;
    }
    return `https://waze.com/ul?q=${encodeURIComponent(String(item?.address || ''))}&navigate=yes`;
};

export const buildGoogleMapsBlocks = (routeItems, {
    onlyPending = false,
    stopStatuses = {},
    maxWaypoints = MAX_GOOGLE_MAPS_WAYPOINTS
} = {}) => {
    const safeItems = Array.isArray(routeItems) ? routeItems : [];
    const indexed = safeItems
        .map((item, idx) => ({ item, order: idx + 1 }))
        .filter(({ item, order }) => {
            if (!onlyPending || order === 1) return true;
            return (stopStatuses[String(item.id)] || 'pending') === 'pending';
        });

    if (indexed.length < 2) return [];

    const stepSize = Math.max(1, maxWaypoints) + 1;
    const blocks = [];
    let cursor = 0;

    while (cursor < indexed.length - 1) {
        const end = Math.min(indexed.length - 1, cursor + stepSize);
        const slice = indexed.slice(cursor, end + 1);
        const origin = formatMapsPoint(slice[0].item);
        const destination = formatMapsPoint(slice[slice.length - 1].item);
        const waypoints = slice.slice(1, -1).map(({ item }) => formatMapsPoint(item)).join('|');
        const waypointsParam = waypoints ? `&waypoints=${encodeURIComponent(waypoints)}` : '';
        const url = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}${waypointsParam}&travelmode=driving`;

        blocks.push({
            index: blocks.length + 1,
            fromOrder: slice[0].order,
            toOrder: slice[slice.length - 1].order,
            count: slice.length,
            url
        });

        cursor = end;
    }

    return blocks;
};

const normalizePinPart = (value) =>
    String(value ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');

export const buildPinKey = (item) => {
    if (!item || typeof item !== 'object') return '';
    const baseAddress = normalizePinPart(item.streetAddress || item.address || '');
    if (!baseAddress) return '';
    const cityPart = normalizePinPart(item.city || '');
    const zipPart = String(item.zipCode || '').replace(/\D/g, '');
    return [baseAddress.slice(0, 120), cityPart.slice(0, 32), zipPart.slice(0, 8)]
        .filter(Boolean)
        .join('|')
        .slice(0, 180);
};
