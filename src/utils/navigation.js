export const MAX_GOOGLE_MAPS_WAYPOINTS = 9;

export const CARGO_ZONES = ['Banco', 'Frente', 'Meio', 'Fundo'];

export const FAILURE_REASONS = [
    'Ninguém atendeu',
    'Não achei o endereço',
    'Estava fechado',
    'A pessoa recusou',
    'Não consegui entrar no local'
];

export const hasValidCoords = (item) =>
    Boolean(item?.coords && Number.isFinite(item.coords.lat) && Number.isFinite(item.coords.lon));

export const pluralize = (count, singular, plural = `${singular}s`) => `${count} ${count === 1 ? singular : plural}`;

const formatMinutesAsClock = (minutes) => {
    if (!Number.isFinite(minutes) || minutes < 0) return null;
    const h = Math.floor(minutes / 60) % 24;
    const m = Math.floor(minutes % 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

export const formatTimeWindow = (item) => {
    const start = formatMinutesAsClock(item?.timeWindowStartMin);
    const end = formatMinutesAsClock(item?.timeWindowEndMin);
    if (start && end) return `${start}–${end}`;
    if (start) return `A partir de ${start}`;
    if (end) return `Até ${end}`;
    return null;
};

export const formatStopAddressParts = (item) => {
    if (!item) return { primary: '', secondary: '', recipient: null };
    const street = String(item.streetAddress || '').trim();
    const fallback = String(item.displayAddress || item.address || '').trim();
    const primary = street || fallback;
    const secondary = street
        ? [item.neighborhood, item.city].map((part) => String(part || '').trim()).filter(Boolean).join(' · ')
        : '';

    const rawLabel = String(item.label || '').trim();
    const tracking = String(item.trackingCode || '').trim();
    const isGenericLabel = !rawLabel
        || rawLabel === tracking
        || /^entrega\s*#?\d*$/i.test(rawLabel)
        || /^parada\s+\d+$/i.test(rawLabel)
        || rawLabel.toLowerCase().includes('minha localização');

    return {
        primary,
        secondary,
        recipient: isGenericLabel ? null : rawLabel
    };
};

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

/**
 * @deprecated Prefer buildAllPointsGoogleMapsBlocks em src/utils/routeExport.js
 * (respeita teto de 2.048 caracteres, agrupamento por parada e contagem 1..N
 * só de entregas). Mantida para compatibilidade com test-free-upgrades.cjs.
 */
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

export const buildPendingGoogleMapsBlocks = (routeItems, {
    stopStatuses = {},
    dedupeByPoint = true,
    maxWaypoints = MAX_GOOGLE_MAPS_WAYPOINTS,
    omitOrigin = false
} = {}) => {
    const safeItems = Array.isArray(routeItems) ? routeItems : [];
    if (safeItems.length < 2) return [];

    let lastResolvedIdx = 0;
    const pendingEntries = [];
    const seenPoints = new Set();

    safeItems.forEach((item, idx) => {
        if (idx === 0) return;
        const st = stopStatuses[String(item.id)] || 'pending';
        if (st !== 'pending') {
            lastResolvedIdx = idx;
            return;
        }
        const pointKey = formatMapsPoint(item).trim().toLowerCase();
        if (!pointKey) return;
        if (dedupeByPoint && seenPoints.has(pointKey)) return;
        seenPoints.add(pointKey);
        pendingEntries.push({
            item,
            order: pendingEntries.length + 1
        });
    });

    if (pendingEntries.length === 0) return [];
    if (pendingEntries.length === 1) {
        return [{
            index: 1,
            fromOrder: 1,
            toOrder: 1,
            stopCount: 1,
            url: buildSingleStopGoogleMapsUrl(pendingEntries[0].item)
        }];
    }

    const originItem = safeItems[lastResolvedIdx] || safeItems[0];
    const maxStopsPerBlock = Math.max(2, maxWaypoints + 1); // up to 9 waypoints + 1 destination = 10 pending stops
    const blocks = [];
    let cursor = 0;
    let currentOrigin = originItem;

    while (cursor < pendingEntries.length) {
        const slice = pendingEntries.slice(cursor, cursor + maxStopsPerBlock);
        const origin = formatMapsPoint(currentOrigin);
        const destination = formatMapsPoint(slice[slice.length - 1].item);
        const waypointsList = slice.slice(0, -1).map(({ item }) => formatMapsPoint(item));
        const waypointsParam = waypointsList.length > 0 ? `&waypoints=${encodeURIComponent(waypointsList.join('|'))}` : '';
        const shouldOmitOrigin = omitOrigin && blocks.length === 0;
        const originParam = shouldOmitOrigin ? '' : `&origin=${encodeURIComponent(origin)}`;
        const url = `https://www.google.com/maps/dir/?api=1${originParam}&destination=${encodeURIComponent(destination)}${waypointsParam}&travelmode=driving`;

        blocks.push({
            index: blocks.length + 1,
            fromOrder: slice[0].order,
            toOrder: slice[slice.length - 1].order,
            stopCount: slice.length,
            url
        });

        currentOrigin = slice[slice.length - 1].item;
        cursor += maxStopsPerBlock;
    }

    return blocks;
};

export const splitTrackingCode = (code) => {
    const text = String(code ?? '').trim();
    if (!text) return { prefix: '', highlight: '' };
    if (text.length <= 5) return { prefix: '', highlight: text };
    return {
        prefix: text.slice(0, -4),
        highlight: text.slice(-4)
    };
};

export const parsePhoneBr = (value) => {
    const raw = String(value ?? '').replace(/\D/g, '');
    if (!raw) return null;
    let local = raw;
    if ((raw.length === 12 || raw.length === 13) && raw.startsWith('55')) {
        local = raw.slice(2);
    }
    if (local.length !== 10 && local.length !== 11) return null;
    if (/^(\d)\1+$/.test(local)) return null;
    const ddd = local.slice(0, 2);
    const num = local.slice(2);
    const display = local.length === 11
        ? `(${ddd}) ${num.slice(0, 5)}-${num.slice(5)}`
        : `(${ddd}) ${num.slice(0, 4)}-${num.slice(4)}`;
    return {
        digits: local,
        e164: `55${local}`,
        display
    };
};

export const buildWhatsAppDeliveryUrl = (item) => {
    const phone = parsePhoneBr(item?.phone);
    if (!phone) return null;
    const codePart = item?.trackingCode ? ` (${item.trackingCode})` : '';
    const message = `Olá! Sou o entregador e estou a caminho com sua encomenda${codePart}.`;
    return `https://wa.me/${phone.e164}?text=${encodeURIComponent(message)}`;
};

export const buildDaySummaryWhatsAppUrl = ({
    deliveryStats = { total: 0, done: 0, failed: 0 },
    items = [],
    stopStatuses = {},
    failureReasons = {}
} = {}) => {
    const failedLines = (Array.isArray(items) ? items : [])
        .filter((item, idx) => idx > 0 && stopStatuses[String(item.id)] === 'failed')
        .slice(0, 15)
        .map((item) => {
            const code = item.trackingCode ? `${item.trackingCode} - ` : '';
            const addr = item.displayAddress || item.address || 'Endereço';
            const reason = failureReasons[String(item.id)] ? ` (${failureReasons[String(item.id)]})` : '';
            return `• ${code}${addr}${reason}`;
        });

    const lines = [
        '*RotaBoa — Fechamento da Rota*',
        `Entregues: ${deliveryStats.done}/${deliveryStats.total}`,
        `Não entregues: ${deliveryStats.failed}`
    ];

    if (failedLines.length > 0) {
        lines.push('', '*Ocorrências:*', ...failedLines);
        if (deliveryStats.failed > failedLines.length) {
            lines.push(`... e mais ${deliveryStats.failed - failedLines.length} ocorrência(s).`);
        }
    }

    return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
};

export const buildDailyReminderIcs = ({ hour = 8, minute = 0, appUrl = '' } = {}) => {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0);
    if (start.getTime() <= now.getTime()) {
        start.setDate(start.getDate() + 1);
    }
    const pad = (n) => String(n).padStart(2, '0');
    const formatLocal = (d) => (
        `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`
    );
    const end = new Date(start.getTime() + 15 * 60 * 1000);
    const uid = `rotaboa-reminder-${now.getTime()}@rotaboa.app`;
    const safeUrl = String(appUrl || '').replace(/[\r\n]/g, '');
    const description = safeUrl
        ? `Hora de enviar sua planilha e montar sua rota no RotaBoa. ${safeUrl}`
        : 'Hora de enviar sua planilha e montar sua rota no RotaBoa.';

    return [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//RotaBoa//Daily Reminder//PT-BR',
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${formatLocal(now)}`,
        `DTSTART:${formatLocal(start)}`,
        `DTEND:${formatLocal(end)}`,
        'RRULE:FREQ=DAILY',
        'SUMMARY:RotaBoa — Montar rota de entregas',
        `DESCRIPTION:${description}`,
        ...(safeUrl ? [`URL:${safeUrl}`] : []),
        'BEGIN:VALARM',
        'TRIGGER:-PT0M',
        'ACTION:DISPLAY',
        'DESCRIPTION:Hora de montar sua rota no RotaBoa',
        'END:VALARM',
        'END:VEVENT',
        'END:VCALENDAR'
    ].join('\r\n');
};

export const parsePastedAddressLines = (rawText) => {
    const lines = String(rawText ?? '')
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*(?:[-*•]+|\d+[.)-])\s*/, '').trim())
        .filter((line) => line.length >= 4);

    return lines.slice(0, 150).map((line, index) => {
        const zipMatch = line.match(/\b(\d{5})-?(\d{3})\b/);
        const zipCode = zipMatch ? `${zipMatch[1]}-${zipMatch[2]}` : null;
        return {
            id: `paste-${Date.now()}-${index + 1}`,
            label: `Entrega ${index + 1}`,
            address: line,
            displayAddress: line,
            zipCode,
            status: 'pending',
            priorityWeight: 1
        };
    });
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
