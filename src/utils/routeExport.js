// Todos os pontos da rota no Google Maps, sem inventar coordenada.
//
// Limite real da URL de rotas do Google Maps (api=1): até 9 pontos no meio
// (waypoints) entre a origem e o destino — ou seja, 10 paradas por link,
// além do ponto de partida. No navegador do celular o Google documenta só
// 3 pontos no meio; no aplicativo e no computador, 9. Por isso a rota grande
// vai em blocos encadeados (paradas 1–10, 11–20, ...) e também como arquivo
// KML/GPX com todos os pontos de uma vez (Google My Maps e afins).
// A URL também tem teto de 2.048 caracteres: bloco com endereços longos
// encolhe até caber. Tudo é gerado no aparelho; nada vai para servidor novo
// e telefone/código do cliente nunca entram no arquivo nem no link.
import { hasValidCoords } from './navigation.js';

export const GOOGLE_MAPS_MAX_WAYPOINTS = 9;
export const GOOGLE_MAPS_MAX_URL_LENGTH = 2048;

export const escapeXml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const pointValue = (item) => {
    if (hasValidCoords(item)) return `${item.coords.lat},${item.coords.lon}`;
    const address = String(item?.displayAddress || item?.address || '').trim();
    return address || null;
};

const stopAddress = (item) => String(item?.displayAddress || item?.address || '').trim();

// items[0] é o ponto de partida; as entregas são items[1..], numeradas como
// na lista da rota (1, 2, 3...). Com onlyPending, paradas já resolvidas
// saem dos blocos e a origem vira o último ponto resolvido (ou a partida).
export const buildAllPointsGoogleMapsBlocks = (items, {
    onlyPending = false,
    stopStatuses = {},
    maxWaypoints = GOOGLE_MAPS_MAX_WAYPOINTS,
    maxUrlLength = GOOGLE_MAPS_MAX_URL_LENGTH
} = {}) => {
    const safeItems = Array.isArray(items) ? items : [];
    if (safeItems.length < 2) return { blocks: [], totalStops: 0, skipped: 0 };

    let originItem = safeItems[0];
    const deliveries = [];
    let skipped = 0;

    safeItems.forEach((item, idx) => {
        if (idx === 0) return;
        const status = stopStatuses[String(item.id)] || 'pending';
        if (onlyPending && status !== 'pending') {
            originItem = item;
            return;
        }
        if (!pointValue(item)) {
            skipped += 1;
            return;
        }
        deliveries.push({ item, order: idx });
    });

    if (deliveries.length === 0) return { blocks: [], totalStops: 0, skipped };

    const maxStopsPerBlock = Math.max(1, Math.min(maxWaypoints, GOOGLE_MAPS_MAX_WAYPOINTS) + 1);
    const blocks = [];
    let cursor = 0;
    let currentOrigin = originItem;

    while (cursor < deliveries.length) {
        let take = Math.min(maxStopsPerBlock, deliveries.length - cursor);
        let url = '';
        // Encolhe o bloco até a URL caber no teto do Google (endereço longo).
        while (take >= 1) {
            const slice = deliveries.slice(cursor, cursor + take);
            const origin = pointValue(currentOrigin);
            const destination = pointValue(slice[slice.length - 1].item);
            const waypoints = slice.slice(0, -1).map(({ item }) => pointValue(item)).join('|');
            const originParam = origin ? `&origin=${encodeURIComponent(origin)}` : '';
            const waypointsParam = waypoints ? `&waypoints=${encodeURIComponent(waypoints)}` : '';
            url = `https://www.google.com/maps/dir/?api=1${originParam}&destination=${encodeURIComponent(destination)}${waypointsParam}&travelmode=driving`;
            if (url.length <= maxUrlLength || take === 1) break;
            take -= 1;
        }
        const slice = deliveries.slice(cursor, cursor + take);
        blocks.push({
            index: blocks.length + 1,
            fromOrder: slice[0].order,
            toOrder: slice[slice.length - 1].order,
            stopCount: slice.length,
            url
        });
        currentOrigin = slice[slice.length - 1].item;
        cursor += take;
    }

    return { blocks, totalStops: deliveries.length, skipped };
};

const exportPoints = (items) => {
    const safeItems = Array.isArray(items) ? items : [];
    const points = [];
    let skipped = 0;
    safeItems.forEach((item, idx) => {
        if (!hasValidCoords(item)) {
            if (idx > 0) skipped += 1;
            return;
        }
        points.push({
            item,
            order: idx,
            name: idx === 0 ? 'Ponto de partida' : `Parada ${idx}`,
            address: stopAddress(item),
            lat: item.coords.lat,
            lon: item.coords.lon
        });
    });
    return { points, skipped };
};

// KML para o Google My Maps: todos os pontos numerados, na ordem da rota,
// mais a linha ligando os pontos. Só nome da parada + endereço.
export const buildRouteKml = (items, { title = 'RotaBoa — rota do dia' } = {}) => {
    const { points, skipped } = exportPoints(items);
    const placemarks = points.map((point) => [
        '    <Placemark>',
        `      <name>${escapeXml(point.name)}</name>`,
        point.address ? `      <description>${escapeXml(point.address)}</description>` : '',
        '      <Point>',
        `        <coordinates>${point.lon},${point.lat},0</coordinates>`,
        '      </Point>',
        '    </Placemark>'
    ].filter(Boolean).join('\n'));
    const line = points.length > 1 ? [
        '    <Placemark>',
        '      <name>Ordem da rota</name>',
        '      <LineString>',
        '        <tessellate>1</tessellate>',
        `        <coordinates>${points.map((p) => `${p.lon},${p.lat},0`).join(' ')}</coordinates>`,
        '      </LineString>',
        '    </Placemark>'
    ].join('\n') : '';
    const content = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<kml xmlns="http://www.opengis.net/kml/2.2">',
        '  <Document>',
        `    <name>${escapeXml(title)}</name>`,
        ...placemarks,
        line,
        '  </Document>',
        '</kml>',
        ''
    ].filter(Boolean).join('\n');
    return { content, pointCount: points.length, skipped };
};

// GPX com os mesmos pontos (waypoints + rota), para outros aplicativos.
export const buildRouteGpx = (items, { title = 'RotaBoa — rota do dia' } = {}) => {
    const { points, skipped } = exportPoints(items);
    const waypoints = points.map((point) => [
        `  <wpt lat="${point.lat}" lon="${point.lon}">`,
        `    <name>${escapeXml(point.name)}</name>`,
        point.address ? `    <desc>${escapeXml(point.address)}</desc>` : '',
        '  </wpt>'
    ].filter(Boolean).join('\n'));
    const routePoints = points.map((point) => (
        `    <rtept lat="${point.lat}" lon="${point.lon}"><name>${escapeXml(point.name)}</name></rtept>`
    ));
    const content = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<gpx version="1.1" creator="RotaBoa" xmlns="http://www.topografix.com/GPX/1/1">',
        '  <metadata>',
        `    <name>${escapeXml(title)}</name>`,
        '  </metadata>',
        ...waypoints,
        '  <rte>',
        `    <name>${escapeXml(title)}</name>`,
        ...routePoints,
        '  </rte>',
        '</gpx>',
        ''
    ].join('\n');
    return { content, pointCount: points.length, skipped };
};
