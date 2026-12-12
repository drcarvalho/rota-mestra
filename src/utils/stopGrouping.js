const normalizeCounterText = (value) => String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const normalizeStreetBlockToken = (token) => {
    const value = String(token ?? '').trim();
    if (!/^\d{3,}$/.test(value)) return null;
    const splitAt = value.length - 2;
    return value.slice(0, splitAt);
};

const isZipSegment = (normalizedSegment) => /^\d{5}-?\d{3}$/.test(normalizedSegment);

const extractScopeAndCity = (rawAddress, explicitCity, explicitZip) => {
    const parts = rawAddress.split(',').map((part) => part.trim()).filter(Boolean);
    const normalizedParts = parts.map(normalizeCounterText);
    let end = parts.length;
    let extractedZip = String(explicitZip ?? '').replace(/\D/g, '');

    while (end > 1) {
        const tail = normalizedParts[end - 1];
        if (tail === 'brasil' || tail === 'brazil') {
            end -= 1;
            continue;
        }
        if (isZipSegment(tail)) {
            if (!extractedZip) extractedZip = tail.replace(/\D/g, '');
            end -= 1;
            continue;
        }
        if (/^[a-z]{2}$/.test(tail)) {
            end -= 1;
            continue;
        }
        break;
    }

    let city = normalizeCounterText(explicitCity || '');
    if (end >= 2) {
        const tailCity = normalizedParts[end - 1];
        if (!city) {
            city = tailCity;
            end -= 1;
        } else if (tailCity === city) {
            end -= 1;
        }
    }

    return {
        streetScopeParts: parts.slice(0, Math.max(1, end)),
        city,
        zipDigits: extractedZip
    };
};

const buildGeoCellKey = (item, city) => {
    const lat = Number(item?.coords?.lat);
    const lon = Number(item?.coords?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    // ~110m cell. Helps grouping addresses without useful number pattern.
    const latCell = Math.round(lat * 1000);
    const lonCell = Math.round(lon * 1000);
    return `geo:${latCell}:${lonCell}|${city}`;
};

const buildStopGroupKey = (item) => {
    const rawAddress = String(item?.displayAddress || item?.address || '').trim();
    if (!rawAddress) return `stop:${String(item?.id || 'sem-endereco')}`;

    const { streetScopeParts, city, zipDigits } = extractScopeAndCity(rawAddress, item?.city, item?.zipCode);
    const compactHead = normalizeCounterText(streetScopeParts.join(' ') || rawAddress).replace(/\s+/g, ' ').trim();
    const cleanContext = (text) => text
        .replace(/\b(?:lote|lt)\s*[a-z0-9-]+\b/gi, '')
        .replace(/\b(?:apto|apartamento|casa|bloco|bl|fundos|sala|loja|complemento|comp)\s*[a-z0-9-]*\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

    const quadraMatch = compactHead.match(/\b(?:quadra|qd)\s*([a-z0-9]+)\b/i);
    if (quadraMatch) {
        const quadra = quadraMatch[1];
        const context = cleanContext(compactHead.replace(/\b(?:quadra|qd)\s*[a-z0-9]+\b/gi, ''));
        return `quadra:${context}|${quadra}|${city}`;
    }

    const streetNumberMatch = compactHead.match(/\bn\s*(\d+)\s*[-/.]\s*(\d+)\b/i);
    if (streetNumberMatch) {
        const block = streetNumberMatch[1];
        const context = cleanContext(compactHead.replace(/\bn\s*\d+\s*[-/.]\s*\d+\b/gi, ''));
        return `numero:${context}|${block}|${city}`;
    }

    const bareStreetNumberMatch = compactHead.match(/\b(\d+)\s*[-/.]\s*(\d+)\b/i);
    if (bareStreetNumberMatch) {
        const block = bareStreetNumberMatch[1];
        const context = cleanContext(compactHead.replace(/\b\d+\s*[-/.]\s*\d+\b/gi, ''));
        return `numero:${context}|${block}|${city}`;
    }

    const packedNumberMatch = compactHead.match(/\bn\s*(\d{3,})\b/i);
    if (packedNumberMatch) {
        const block = normalizeStreetBlockToken(packedNumberMatch[1]);
        if (block) {
            const context = cleanContext(compactHead.replace(/\bn\s*\d{3,}\b/gi, ''));
            return `numero:${context}|${block}|${city}`;
        }
    }

    const barePackedNumberMatch = compactHead.match(/\b(\d{3,})\b/i);
    if (barePackedNumberMatch) {
        const block = normalizeStreetBlockToken(barePackedNumberMatch[1]);
        if (block) {
            const context = cleanContext(compactHead.replace(/\b\d{3,}\b/gi, ''));
            return `numero:${context}|${block}|${city}`;
        }
    }

    const geoCell = buildGeoCellKey(item, city);
    if (geoCell) return geoCell;

    return zipDigits
        ? `address:${compactHead}|${zipDigits}|${city}`
        : `address:${compactHead}|${city}`;
};

export const buildStopGroups = (routeItems) => {
    const groups = new Map();
    (routeItems || []).forEach((item, idx) => {
        if (idx === 0) return;
        const key = buildStopGroupKey(item);
        const existing = groups.get(key);
        if (existing) {
            existing.items.push(item);
            existing.indices.push(idx);
            if (idx < existing.firstIndex) existing.firstIndex = idx;
            return;
        }
        groups.set(key, { key, items: [item], indices: [idx], firstIndex: idx });
    });
    return Array.from(groups.values())
        .sort((a, b) => a.firstIndex - b.firstIndex)
        .map((group, index) => ({ ...group, stopOrder: index + 1 }));
};
