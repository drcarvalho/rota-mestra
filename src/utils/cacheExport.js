const PRECISION_LABELS = {
    manual: 'Manual (ajustado no mapa)',
    provided: 'Planilha (coordenada original)',
    exact: 'Exato (número)',
    street: 'Rua (sem número)',
    cep: 'CEP (aproximado)',
    neighborhood: 'Bairro (aproximado)',
    none: 'Não localizado'
};

const DELIVERY_STATUS_LABELS = {
    partida: 'Partida',
    done: 'Entregue',
    failed: 'Não entregue',
    pending: 'Pendente'
};

export const formatPrecisionLabel = (item) => {
    const precision = item?.geocodeMeta?.precision;
    if (precision && PRECISION_LABELS[precision]) return PRECISION_LABELS[precision];
    if (item?.coords && Number.isFinite(item.coords.lat) && Number.isFinite(item.coords.lon)) {
        return item.hasStreetNumber ? PRECISION_LABELS.exact : PRECISION_LABELS.street;
    }
    return PRECISION_LABELS.none;
};

export const sanitizeSpreadsheetCell = (value) => {
    if (typeof value !== 'string') return value;
    return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
};

const buildExportRow = (item, sequenceNumber, deliveryStatus, failureReason = '', proof = null) => {
    const base = item?.originalData && typeof item.originalData === 'object'
        ? { ...item.originalData }
        : {
            'Destination Address': item?.streetAddress || item?.address || '',
            Bairro: item?.neighborhood || '',
            City: item?.city || '',
            'Zipcode/Postal code': item?.zipCode || ''
        };

    const hasCoords = Boolean(item?.coords && Number.isFinite(item.coords.lat) && Number.isFinite(item.coords.lon));
    const latKey = Object.keys(base).find((k) => k.toLowerCase() === 'latitude') || 'Latitude';
    const lonKey = Object.keys(base).find((k) => k.toLowerCase() === 'longitude') || 'Longitude';
    const cacheKey = Object.keys(base).find((k) => k.toLowerCase().includes('cache status')) || 'Valkey Cache Status';
    const seqKey = Object.keys(base).find((k) => ['sequence', 'sequencia', 'sequência'].includes(k.toLowerCase()));

    if (seqKey && !('Original Sequence' in base)) {
        base['Original Sequence'] = base[seqKey];
    }
    base[seqKey || 'Sequence'] = sequenceNumber ?? '';
    base[latKey] = hasCoords ? Number(item.coords.lat.toFixed(6)) : '';
    base[lonKey] = hasCoords ? Number(item.coords.lon.toFixed(6)) : '';
    base[cacheKey] = item?.cacheStatus || (hasCoords ? 'GEOCODED' : 'NOT_FOUND');
    base['Precisão Geocoding'] = formatPrecisionLabel(item);
    base['Status Entrega'] = DELIVERY_STATUS_LABELS[deliveryStatus] || deliveryStatus || 'Pendente';
    base['Motivo Falha'] = sanitizeSpreadsheetCell(deliveryStatus === 'failed' ? (failureReason || '') : '');
    base['Horário Conclusão'] = proof?.resolvedAt ? String(proof.resolvedAt) : '';
    base['Comprovante / Recebedor'] = sanitizeSpreadsheetCell(
        [proof?.recipient, proof?.note].filter(Boolean).join(' · ')
    );

    Object.keys(base).forEach((key) => {
        if (typeof base[key] === 'string') {
            base[key] = sanitizeSpreadsheetCell(base[key]);
        }
    });

    return base;
};

// write-excel-file (MIT, maintained, lazy-loaded, no Blob worker so the CSP
// stays strict) replaces the vulnerable npm-abandoned xlsx@0.18.5. The
// universal-single-thread entry returns a Blob; the download is ours.
const downloadBlob = (blob, filename) => {
    if (typeof document === 'undefined') return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportEnrichedExcel = async (routeItems, stopStatuses = {}, { unresolvedItems = [], failureReasons = {}, deliveryProofs = {}, filename = 'rota_cache_atualizado.xlsx' } = {}) => {
    const { default: writeExcelFile } = await import('write-excel-file/universal-single-thread');
    const safeRoute = Array.isArray(routeItems) ? routeItems : [];
    const includedIds = new Set(safeRoute.map((item) => String(item.id)));
    const safeUnresolved = (Array.isArray(unresolvedItems) ? unresolvedItems : [])
        .filter((item) => !includedIds.has(String(item.id)));

    const rows = [
        ...safeRoute.map((item, idx) => {
            const st = idx === 0 ? 'partida' : (stopStatuses[String(item.id)] || 'pending');
            return buildExportRow(item, idx + 1, st, failureReasons[String(item.id)] || '', deliveryProofs[String(item.id)] || null);
        }),
        ...safeUnresolved.map((item) => buildExportRow(item, null, 'pending'))
    ];

    const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    const toCell = (value) => {
        if (value === null || value === undefined || value === '') return null;
        if (typeof value === 'number' && Number.isFinite(value)) return { value, type: Number };
        return { value: String(value), type: String };
    };
    const sheetData = [
        headers.map((header) => ({ value: header, type: String, fontWeight: 'bold' })),
        ...rows.map((row) => headers.map((header) => toCell(row[header])))
    ];
    const blob = await writeExcelFile(sheetData, { sheet: 'Rota_Cache_Master' }).toBlob();
    downloadBlob(blob, filename);
    return rows.length;
};
