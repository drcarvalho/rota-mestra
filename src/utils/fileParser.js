/**
 * Professional File Parser
 * Supports: CSV/TXT, XLSX (including Shopee Express / SPX, Mercado Livre and
 *           Valkey cache manifests) and pasted address lists.
 * Features: Auto-column detection, source-format detection, neighborhood/SPX
 *           TN extraction, UF inference from CEP, Roman numeral preservation,
 *           Lat/Lon validation, junk removal, descriptive pt-BR errors that
 *           teach how to fix the file. Nothing is invented: a missing
 *           address/coordinate stays missing.
 *
 * XLSX reading uses read-excel-file (MIT, maintained) instead of the
 * vulnerable, npm-abandoned xlsx@0.18.5 (GHSA-4r6h-8v6p-xvw6 prototype
 * pollution, GHSA-5pgg-2g8v-p4x9 ReDoS; fixes never reached npm). The
 * universal-single-thread entry is lazy-loaded and spawns no Blob worker,
 * so the CSP (worker-src 'self') stays strict and the initial bundle does
 * not grow. Legacy .xls (BIFF) is rejected with instructions to re-save as
 * .xlsx/CSV — Shopee/Mercado Livre both export .xlsx.
 */
export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 2000;

const SUPPORTED_HINT = 'Envie um arquivo .xlsx (Excel, Shopee ou Mercado Livre), .csv, ou cole os endereços, um por linha.';

const readRawRows = async (file) => {
    if (!file || typeof file.arrayBuffer !== 'function') {
        throw new Error(`Nenhum arquivo foi escolhido. ${SUPPORTED_HINT}`);
    }
    const name = String(file.name || '');
    const extension = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
    if (file.size === 0) {
        throw new Error(`O arquivo "${name || 'escolhido'}" está vazio. Gere a planilha de novo e tente outra vez.`);
    }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
        throw new Error(`O arquivo é grande demais (${(file.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB; o limite é ${MAX_IMPORT_FILE_BYTES / 1024 / 1024} MB). Divida a planilha em partes menores ou gere só as colunas de endereço.`);
    }

    const buffer = await file.arrayBuffer();
    const head = new Uint8Array(buffer.slice(0, 8));
    const isZip = head[0] === 0x50 && head[1] === 0x4b; // PK\x03\x04 — real .xlsx
    const isLegacyXls = head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0; // OLE/BIFF

    if (isLegacyXls || (extension === 'xls' && !isZip)) {
        throw new Error('Arquivos .xls antigos não abrem mais aqui. Abra no Excel, use "Salvar como", escolha .xlsx (ou .csv) e envie de novo.');
    }
    // Content wins over the extension: a .csv that is really a zip is an
    // .xlsx, and an .xlsx that is really text is parsed as CSV below.
    if (isZip) {
        return matrixToRowObjects(await readExcelMatrix(buffer));
    }
    if (['csv', 'txt', 'tsv', 'xlsx', ''].includes(extension)) {
        const text = decodeSpreadsheetText(buffer);
        if (extension === 'xlsx' && !looksLikeText(text)) {
            throw new Error('Não consegui abrir esse .xlsx: ele parece danificado ou protegido por senha. Tire a senha, salve de novo como .xlsx (ou .csv) e envie outra vez.');
        }
        return matrixToRowObjects(await readCsvMatrix(text));
    }
    throw new Error(`Arquivos ".${extension}" não entram aqui. ${SUPPORTED_HINT}`);
};

const buildInspectionFromRows = (rows) => {
    const firstRow = rows.find((row) => row && typeof row === 'object' && Object.keys(row).length > 0);
    const headers = firstRow ? Object.keys(firstRow) : [];
    const suggestedMapping = detectColumnMapping(firstRow || {});
    const warnings = [];
    const sampleRows = rows.slice(0, 5);
    const addrCol = suggestedMapping.address;
    const sampleAddrValues = addrCol
        ? sampleRows.map((row) => String(row?.[addrCol] ?? '').trim()).filter(Boolean)
        : [];
    const likelyCount = sampleAddrValues.filter(isLikelyAddressText).length;
    const hasLocationExtras = Boolean(
        suggestedMapping.city
        || suggestedMapping.neighborhood
        || suggestedMapping.zip
        || (suggestedMapping.lat && suggestedMapping.lon)
    );
    const hasCoords = Boolean(suggestedMapping.lat && suggestedMapping.lon);

    let confidence = 'low';
    if (addrCol && sampleAddrValues.length > 0) {
        if (likelyCount >= Math.ceil(sampleAddrValues.length / 2) || hasLocationExtras) {
            confidence = 'high';
        } else {
            confidence = 'medium';
        }
    } else if (!addrCol && hasCoords && rows.length > 0) {
        confidence = 'medium';
    } else if (rows.length === 0) {
        confidence = 'low';
    }

    if (!addrCol) {
        warnings.push(`Não reconheci a coluna de endereço${headers.length ? ` (colunas: ${headers.join(', ')})` : ''}. Escolha abaixo qual coluna tem o endereço de entrega.`);
    } else if (confidence === 'medium' && likelyCount === 0 && !hasLocationExtras) {
        warnings.push(`Selecionei "${addrCol}", mas os valores não parecem endereços completos. Confira se essa é a coluna certa.`);
    }
    if (rows.length === 0) {
        warnings.push('A planilha só tem o cabeçalho, sem entregas. Confira se baixou as entregas do dia certo.');
    }
    return {
        headers,
        sampleRows: rows.slice(0, 3),
        totalRows: rows.length,
        suggestedMapping,
        sourceFormat: detectImportFormat(headers),
        confidence,
        warnings
    };
};

export const inspectFileColumns = async (file) => buildInspectionFromRows(await readRawRows(file));

export const parseFile = async (file, columnOverrides = null) => {
    const rows = await readRawRows(file);
    // Empty result is NOT an error here: the UI opens the column mapper so
    // the user can point at the address column (see inspectFileColumns).
    return processData(rows, columnOverrides);
};

// Lê o arquivo uma única vez para importar e avaliar a confiança das colunas.
export const parseFileWithInspection = async (file, columnOverrides = null) => {
    const rows = await readRawRows(file);
    return {
        items: processData(rows, columnOverrides),
        inspection: buildInspectionFromRows(rows)
    };
};

/**
 * Pasted addresses: one per line, optionally numbered/bulleted, or columns
 * copied from a spreadsheet (tab/semicolon separated, with or without a
 * header line). Returns the same item shape as parseFile.
 */
export const parsePastedAddresses = (rawText) => {
    const lines = String(rawText ?? '')
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*(?:[-*•]+|\d+[.)-])\s*/, '').trim())
        .filter((line) => line.length >= 4);
    if (lines.length === 0) {
        throw new Error(String(rawText ?? '').trim()
            ? 'Nenhum endereço válido na lista colada. Cole um endereço completo por linha (rua, número, bairro/cidade). Exemplo: "Av. Paulista, 1000, São Paulo, SP".'
            : 'Cole pelo menos um endereço, um por linha. Exemplo: "Rua das Flores, 120, Centro, Bauru, SP".');
    }
    if (lines.length > 500) {
        throw new Error(`Você colou ${lines.length} linhas e o limite é 500 por vez. Divida a lista em partes e envie uma de cada vez.`);
    }
    const splitLine = (line) => line.split(/\t|;/).map((cell) => cell.trim());
    const matrix = lines.map(splitLine);
    const hasColumns = matrix.some((row) => row.length > 1);
    const rows = hasColumns
        ? matrixToRowObjects(matrix)
        : lines.map((line) => ({ endereco: line }));
    const items = processData(rows);
    if (items.length === 0) {
        throw new Error('Nenhum endereço válido na lista colada. Cole um endereço completo por linha (rua, número, bairro/cidade). Exemplo: "Av. Paulista, 1000, São Paulo, SP".');
    }
    return items;
};

/**
 * Which marketplace export is this, from the headers alone? Only claims a
 * format when the headers actually carry its fingerprints.
 */
export const detectImportFormat = (headersOrRows) => {
    const headers = Array.isArray(headersOrRows) && headersOrRows.length > 0 && typeof headersOrRows[0] === 'object'
        ? Object.keys(headersOrRows[0])
        : (Array.isArray(headersOrRows) ? headersOrRows : []);
    const keys = headers.map(normalizeKey);
    const has = (...needles) => needles.some((needle) => keys.some((key) => key.includes(needle)));
    if (has('spxtn', 'atid', 'destinationaddress', 'valkeycachestatus')
        || (has('zipcode') && has('bairro') && has('sequence'))) {
        return 'shopee';
    }
    if (has('mercadolivre', 'numerodavenda', 'iddavenda', 'codigodopacote', 'shipmentid', 'nomedocomprador')
        || (has('comprador') && has('endereco'))) {
        return 'mercado_livre';
    }
    return 'generic';
};

const looksLikeText = (text) => {
    if (!text) return false;
    const sample = text.slice(0, 512);
    const printable = [...sample].filter((ch) => ch >= ' ' || '\n\r\t'.includes(ch)).length;
    return printable / Math.max(1, sample.length) > 0.9;
};

const decodeSpreadsheetText = (buffer) => {
    const utf8 = new TextDecoder('utf-8').decode(buffer).replace(/^\uFEFF/, '');
    if (!utf8.includes('\uFFFD')) return utf8;
    // Shopee/ML CSVs exported from Excel-BR are often windows-1252; accented
    // street names must survive instead of becoming replacement characters.
    try {
        return new TextDecoder('windows-1252').decode(buffer).replace(/^\uFEFF/, '');
    } catch {
        return utf8;
    }
};

const readCsvMatrix = async (text) => {
    if (!text.trim()) {
        throw new Error('O arquivo está vazio. Gere a planilha de novo, com as entregas, e tente outra vez.');
    }
    const { default: Papa } = await import('papaparse');
    const results = Papa.parse(text, { header: false, skipEmptyLines: 'greedy' });
    const matrix = (results.data || []).filter((row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim()));
    if (matrix.length === 0) {
        throw new Error('Não achei nenhuma entrega nesse CSV. Confira se a primeira linha é o cabeçalho e se as colunas estão separadas por vírgula ou ponto e vírgula.');
    }
    return matrix;
};

const normalizeExcelCell = (value) => {
    if (value === null || value === undefined) return '';
    if (value instanceof Date) {
        // Excel time-only cells arrive as 1899-12-30 dates: surface HH:MM so
        // delivery windows parse; real dates become ISO dates.
        if (value.getFullYear() <= 1900) {
            const hh = String(value.getHours()).padStart(2, '0');
            const mm = String(value.getMinutes()).padStart(2, '0');
            return `${hh}:${mm}`;
        }
        return value.toISOString().slice(0, 10);
    }
    if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
    return value;
};

const readExcelMatrix = async (buffer) => {
    let matrix;
    try {
        const { readSheet } = await import('read-excel-file/universal-single-thread');
        matrix = await readSheet(new Blob([buffer]));
    } catch {
        throw new Error('Não consegui abrir esse Excel: ele pode estar danificado ou protegido por senha. Tire a senha, salve de novo como .xlsx (ou .csv) e envie outra vez.');
    }
    const rows = (matrix || [])
        .map((row) => (Array.isArray(row) ? row.map(normalizeExcelCell) : []))
        .filter((row) => row.some((cell) => String(cell ?? '').trim()));
    if (rows.length === 0) {
        throw new Error('A primeira aba da planilha está vazia. Confira se as entregas estão na primeira aba e gere o arquivo de novo.');
    }
    return rows;
};

const knownHeaderScore = (row) => {
    const known = new Set(Object.values(COLUMN_SYNONYMS).flat().map(normalizeKey));
    return row.filter((cell) => {
        const key = normalizeKey(cell);
        return key && (known.has(key) || [...known].some((candidate) => candidate.length >= 5 && key.includes(candidate)));
    }).length;
};

const matrixToRowObjects = (matrix) => {
    const rows = matrix
        .map((row) => {
            const cells = [...row];
            while (cells.length > 0 && !String(cells[cells.length - 1] ?? '').trim()) cells.pop();
            return cells;
        })
        .filter((row) => row.some((cell) => String(cell ?? '').trim()));
    if (rows.length === 0) {
        throw new Error('A planilha está sem entregas. Confira se baixou o dia certo.');
    }

    // Some exports carry title/preamble rows above the real header: adopt a
    // later row as header only when it clearly matches known columns better.
    let headerIndex = 0;
    const firstScore = knownHeaderScore(rows[0]);
    for (let i = 1; i < Math.min(rows.length, 10); i += 1) {
        if (knownHeaderScore(rows[i]) >= 2 && knownHeaderScore(rows[i]) > firstScore) {
            headerIndex = i;
            break;
        }
    }
    const headerRow = rows[headerIndex];
    const dataRows = rows.slice(headerIndex + 1);

    const singleColumn = rows.every((row) => row.length <= 1);
    if (singleColumn) {
        if (rows.length > MAX_IMPORT_ROWS) {
            throw new Error(`A planilha tem ${rows.length} linhas. O limite por vez é ${MAX_IMPORT_ROWS} entregas; divida o arquivo.`);
        }
        // A lone column is a pasted address list, with or without a header.
        return rows
            .map((row) => ({ endereco: String(row[0] ?? '').trim() }))
            .filter((row) => row.endereco && !isLikelyAddressHeader(row.endereco));
    }

    const headerLooksLikeData = headerIndex === 0
        && firstScore === 0
        && headerRow.some((cell) => isLikelyAddressText(cell));
    if (headerLooksLikeData) {
        if (rows.length > MAX_IMPORT_ROWS) {
            throw new Error(`A planilha tem ${rows.length} linhas. O limite por vez é ${MAX_IMPORT_ROWS} entregas; divida o arquivo.`);
        }
        // No header at all: each row's cells joined form the address.
        return rows.map((row) => ({
            endereco: row.map((cell) => String(cell ?? '').trim()).filter(Boolean).join(', ')
        }));
    }

    if (dataRows.length > MAX_IMPORT_ROWS) {
        throw new Error(`A planilha tem ${dataRows.length.toLocaleString('pt-BR')} linhas e o limite por envio é ${MAX_IMPORT_ROWS.toLocaleString('pt-BR')}. Divida em arquivos menores (ex.: por região ou por dia).`);
    }

    const seen = new Map();
    const headers = headerRow.map((cell, index) => {
        const base = String(cell ?? '').trim() || `Coluna ${index + 1}`;
        const count = (seen.get(base) || 0) + 1;
        seen.set(base, count);
        return count > 1 ? `${base} (${count})` : base;
    });
    return dataRows.map((row) => {
        const record = {};
        headers.forEach((header, index) => {
            record[header] = row[index] ?? '';
        });
        return record;
    });
};

const normalizeText = (value) =>
    String(value ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

const normalizeKey = (value) => normalizeText(value).replace(/[^a-z0-9]/g, '');

const normalizeStreetNumberToken = (value) => {
    const raw = String(value ?? '').trim();
    if (!raw) return '';

    const withoutPrefix = raw
        .replace(/^\s*(?:n(?:um(?:ero)?)?|n[º°o]?\.?)\s*/i, '')
        .trim();
    if (!withoutPrefix) return '';

    const withSeparator = withoutPrefix.match(/^(\d+)\s*[-/.]\s*(\d+)$/);
    if (withSeparator) return `${withSeparator[1]}-${withSeparator[2]}`;

    return withoutPrefix;
};

const normalizeAddressNumberNotation = (value) => {
    let text = String(value ?? '').trim();
    if (!text) return '';
    const hasQuadraHint = /\b(?:quadra|qd)\s*\d+/i.test(text);

    if (hasQuadraHint) {
        text = text.replace(
            /\b(?:n(?:um(?:ero)?)?|n[º°o]?\.?)\s*(\d{3,})\b/gi,
            (_, digits) => `N ${digits.length >= 3 ? `${digits.slice(0, digits.length - 2)}-${digits.slice(-2)}` : digits}`
        );
    }

    text = text.replace(
        /\b(?:n(?:um(?:ero)?)?|n[º°o]?\.?)\s*(\d+\s*[-/.]\s*\d+)\b/gi,
        (_, token) => `N ${normalizeStreetNumberToken(token)}`
    );

    return text.replace(/(\d+)\s*[/.]\s*(\d+)/g, '$1-$2');
};

const ROMAN_NUMERALS = new Set([
    'ii', 'iii', 'iv', 'vi', 'vii', 'viii', 'ix',
    'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx'
]);

const toTitleCase = (value) => {
    const smallWords = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
    return String(value ?? '')
        .split(' ')
        .filter(Boolean)
        .map((word, idx) => {
            const match = word.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}-]+)([^\p{L}\p{N}]*)$/u);
            if (!match) {
                const lower = word.toLowerCase();
                if (idx > 0 && smallWords.has(lower)) return lower;
                return lower.charAt(0).toUpperCase() + lower.slice(1);
            }
            const [, prefix, core, suffix] = match;
            const lower = core.toLowerCase();
            if (ROMAN_NUMERALS.has(lower)) {
                return `${prefix}${core.toUpperCase()}${suffix}`;
            }
            if (idx > 0 && smallWords.has(lower)) {
                return `${prefix}${lower}${suffix}`;
            }
            return `${prefix}${lower.charAt(0).toUpperCase()}${lower.slice(1)}${suffix}`;
        })
        .join(' ');
};

const normalizeZipCode = (value) => {
    const digits = String(value ?? '').replace(/\D/g, '');
    // Excel eats the leading zero of SP CEPs (01310-100 becomes 1310100):
    // a 7-digit CEP is that same CEP, restored — not an invented one.
    const padded = digits.length === 7 ? `0${digits}` : digits;
    if (padded.length === 8) return `${padded.slice(0, 5)}-${padded.slice(5)}`;
    return String(value ?? '').trim();
};

const BR_ZIP_PREFIX_RANGES = [
    [1000, 19999, 'SP'],
    [20000, 28999, 'RJ'],
    [29000, 29999, 'ES'],
    [30000, 39999, 'MG'],
    [40000, 48999, 'BA'],
    [49000, 49999, 'SE'],
    [50000, 56999, 'PE'],
    [57000, 57999, 'AL'],
    [58000, 58999, 'PB'],
    [59000, 59999, 'RN'],
    [60000, 63999, 'CE'],
    [64000, 64999, 'PI'],
    [65000, 65999, 'MA'],
    [66000, 68899, 'PA'],
    [68900, 68999, 'AP'],
    [69000, 69299, 'AM'],
    [69300, 69399, 'RR'],
    [69400, 69899, 'AM'],
    [69900, 69999, 'AC'],
    [70000, 72799, 'DF'],
    [72800, 72999, 'GO'],
    [73000, 73699, 'DF'],
    [73700, 76799, 'GO'],
    [76800, 76999, 'RO'],
    [77000, 77999, 'TO'],
    [78000, 78899, 'MT'],
    [78900, 78999, 'RO'],
    [79000, 79999, 'MS'],
    [80000, 87999, 'PR'],
    [88000, 89999, 'SC'],
    [90000, 99999, 'RS']
];

export const inferStateFromZip = (value) => {
    const digits = String(value ?? '').replace(/\D/g, '');
    if (digits.length !== 8) return '';
    const prefix = Number.parseInt(digits.slice(0, 5), 10);
    if (!Number.isFinite(prefix)) return '';
    const match = BR_ZIP_PREFIX_RANGES.find(([min, max]) => prefix >= min && prefix <= max);
    return match ? match[2] : '';
};

const BR_STATE_NAME_TO_UF = {
    acre: 'AC',
    alagoas: 'AL',
    amapa: 'AP',
    amazonas: 'AM',
    bahia: 'BA',
    ceara: 'CE',
    distritofederal: 'DF',
    espiritosanto: 'ES',
    goias: 'GO',
    maranhao: 'MA',
    matogrosso: 'MT',
    matogrossodosul: 'MS',
    minasgerais: 'MG',
    para: 'PA',
    paraiba: 'PB',
    parana: 'PR',
    pernambuco: 'PE',
    piaui: 'PI',
    riodejaneiro: 'RJ',
    riograndedonorte: 'RN',
    riograndedosul: 'RS',
    rondonia: 'RO',
    roraima: 'RR',
    santacatarina: 'SC',
    saopaulo: 'SP',
    sergipe: 'SE',
    tocantins: 'TO'
};

const normalizeStateCode = (value) => {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    const lettersOnly = raw.replace(/[^a-zA-Z]/g, '');
    if (lettersOnly.length === 2) return lettersOnly.toUpperCase();

    const normalizedName = normalizeText(raw).replace(/\s+/g, '');
    return BR_STATE_NAME_TO_UF[normalizedName] || '';
};

const detectStreetNumber = (streetText) => {
    const cleaned = String(streetText ?? '')
        .replace(/\b(?:br|sp|mg|rj|pr|sc|rs|ba|go|mt|ms)-?\d{2,3}\b/gi, '')
        .replace(/\bkm\s*\d+(?:[.,]\d+)?\b/gi, '')
        .replace(/\b\d{5}-?\d{3}\b/g, '');
    return /\b\d{1,5}(?:-\d{1,4})?\b/.test(cleaned);
};

export const sanitizeAddressSegment = (value) => {
    let text = String(value ?? '').trim();
    if (!text) return '';
    const hasQuadraHint = /\b(?:quadra|qd)\s*\d+/i.test(text);
    text = normalizeAddressNumberNotation(text);
    text = text.replace(/\b(\d{5})-(\d{3})\b/g, '$1__ZIP__$2');
    text = text
        .replace(/[;|]/g, ', ')
        .replace(/\s*-\s*/g, '-')
        .replace(/\s*,\s*/g, ', ')
        .replace(/\s{2,}/g, ' ')
        .replace(/\bav\.\s*/gi, 'Avenida ')
        .replace(/\bav\b/gi, 'Avenida')
        .replace(/\bavenida\b/gi, 'Avenida')
        .replace(/\br\.\s*/gi, 'Rua ')
        .replace(/\brua\b/gi, 'Rua')
        .replace(/\bp[cç]\.\s*/gi, 'Praça ')
        .replace(/\btrav\.\s*/gi, 'Travessa ')
        .replace(/\btravessa\b/gi, 'Travessa')
        .replace(/\best\.\s*/gi, 'Estrada ')
        .replace(/\bestrada\b/gi, 'Estrada')
        .replace(/\brod\.\s*/gi, 'Rodovia ')
        .replace(/\brod\b/gi, 'Rodovia')
        .replace(/\brodovia\b/gi, 'Rodovia')
        .replace(/\bqd(?:\.|ra)?\b/gi, 'Quadra')
        .replace(/\blt(?:\.|e)?\b/gi, 'Lote')
        .replace(/\bs\/?n\b/gi, 'S/N')
        .replace(/\bbr[-\s]?(\d{2,3})\b/gi, 'BR-$1')
        .replace(/\bn(?:um(?:ero)?)?\s+/gi, 'N ')
        .replace(/,\s*(\d{3,4})\s*(?=,|$)/g, (_, digits) => (hasQuadraHint ? `, N ${digits.length >= 3 ? `${digits.slice(0, digits.length - 2)}-${digits.slice(-2)}` : digits}` : `, ${digits}`))
        .replace(/\b(\d{3,4})\s*(?=,)/g, (_, digits) => (hasQuadraHint && digits.length >= 3 ? `${digits.slice(0, digits.length - 2)}-${digits.slice(-2)}` : digits))
        .replace(/\s+,/g, ',')
        .replace(/,+/g, ',')
        .replace(/^,\s*|\s*,\s*$/g, '')
        .trim();
    text = text.replace(/(\d{5})__ZIP__(\d{3})/g, '$1-$2');
    let formatted = toTitleCase(text);
    formatted = formatted
        .replace(/\bQuadra(\d+)\b/g, 'Quadra $1')
        .replace(/\bQuadra\s*(\d+)\s*(?:E|,|-|\/)\s*N?\s*(\d{1,3})(?!-)\b/gi, (_, q, n) => `Quadra ${q}, N ${q}-${n}`)
        .replace(/\bQuadra\s*(\d+)\s+N\s*(\d{1,3})(?!-)\b/gi, (_, q, n) => `Quadra ${q}, N ${q}-${n}`)
        .replace(/\bQuadra\s*(\d+)\s*,\s*N\s*(\d{1,3})(?!-)\b/gi, (_, q, n) => `Quadra ${q}, N ${q}-${n}`)
        .replace(/\bQuadra\s*(\d+)\s*,\s*(\d{1,3})(?!-)\b/gi, (_, q, n) => `Quadra ${q}, N ${q}-${n}`)
        .replace(/\bBr-(\d{2,3})\b/g, 'BR-$1')
        .replace(/\bS\/n\b/g, 'S/N');
    return formatted;
};

export const buildSanitizedAddress = ({ fullAddress, neighborhood, city, state, zip }) => {
    const parts = [];
    const sanitizedStreet = sanitizeAddressSegment(fullAddress);
    const sanitizedNeighborhood = sanitizeAddressSegment(neighborhood);
    const sanitizedCity = sanitizeAddressSegment(city);
    const sanitizedState = normalizeStateCode(state);
    const sanitizedZip = normalizeZipCode(zip);
    const hasPartSegment = (needle) => {
        const needleNorm = normalizeText(needle);
        return parts.some((part) => normalizeText(part)
            .split(',')
            .map((segment) => segment.trim())
            .includes(needleNorm));
    };

    if (sanitizedStreet) parts.push(sanitizedStreet);
    if (sanitizedNeighborhood && !hasPartSegment(sanitizedNeighborhood)) parts.push(sanitizedNeighborhood);
    if (sanitizedCity && !hasPartSegment(sanitizedCity)) parts.push(sanitizedCity);
    if (sanitizedState && !hasPartSegment(sanitizedState)) parts.push(sanitizedState);
    if (sanitizedZip && !parts.some((part) => part.includes(sanitizedZip))) parts.push(sanitizedZip);
    if (!hasPartSegment('Brasil')) parts.push('Brasil');

    return parts.join(', ').replace(/\s{2,}/g, ' ').replace(/^,\s*|\s*,\s*$/g, '').trim();
};

const isLikelyAddressText = (value) => {
    const text = normalizeText(value);
    if (text.length < 8) return false;
    const hasNumber = /\d/.test(text);
    const hasStreetHint = /(rua|avenida|av|alameda|travessa|rodovia|estrada|praca|logradouro|address|r\.)/.test(text);
    const hasSeparator = /,|-/.test(text);
    return (hasNumber && hasSeparator) || hasStreetHint;
};

const isLikelyAddressHeader = (value) => {
    const text = normalizeText(value);
    if (!text) return false;
    if (/\d/.test(text)) return false;
    return /(endereco|endereço|address|destino|logradouro|local)/.test(text);
};

const COLUMN_SYNONYMS = {
    address: ['destination address', 'destinationaddress', 'delivery address', 'endereco de entrega', 'endereco do destinatario', 'endereco completo', 'rua e numero', 'endereco', 'endereço', 'logradouro', 'address', 'rua', 'destino', 'local'],
    number: ['numero', 'número', 'num', 'nº', 'n'],
    neighborhood: ['bairro de destino', 'bairro', 'neighborhood', 'neighbourhood', 'district', 'suburb', 'setor', 'distrito'],
    city: ['cidade de destino', 'city', 'cidade', 'municipio', 'município', 'loc'],
    state: ['uf', 'estado', 'state'],
    zip: ['zipcode/postal code', 'cep de destino', 'cep destino', 'codigo postal', 'zipcode', 'postal code', 'cep', 'cod_postal', 'zip', 'postal'],
    lat: ['latitude', 'lat', 'y'],
    lon: ['longitude', 'long', 'lon', 'x'],
    name: ['nome do comprador', 'nome do destinatario', 'comprador', 'nome', 'cliente', 'razao_social', 'destinatario', 'recipient'],
    trackingCode: ['spx tn', 'spxtn', 'numero da venda', 'id da venda', 'codigo do pacote', 'shipment id', 'codigo de rastreio', 'tracking number', 'codigo rastreio', 'tracking', 'rastreio', 'waybill', 'awb', 'etiqueta', 'order id', 'pedido'],
    taskId: ['at id', 'atid', 'task id', 'taskid', 'romaneio', 'manifest'],
    sequence: ['sequence', 'sequencia', 'sequência', 'seq', 'ordem'],
    externalStop: ['stop', 'parada', 'stop number', 'stopno'],
    cacheStatus: ['valkey cache status', 'cache status', 'redis status', 'geocode status', 'geostatus'],
    priority: ['prioridade', 'priority', 'prio', 'urgencia', 'urgência'],
    windowStart: ['janela_inicio', 'janela inicio', 'inicio_janela', 'start_time', 'hora_inicio', 'inicio'],
    windowEnd: ['janela_fim', 'janela fim', 'fim_janela', 'end_time', 'hora_fim', 'fim'],
    windowRange: ['janela', 'time_window', 'horario', 'horário', 'sla'],
    platform: ['plataforma', 'marketplace', 'canal', 'origem'],
    observation: ['observacao', 'observação', 'obs', 'referencia', 'referência', 'complemento', 'nota', 'note'],
    phone: ['telefone', 'celular', 'whatsapp', 'fone', 'phone', 'tel', 'contato', 'mobile']
};

// Short/generic fields must match the whole header: substring matching made
// "Número da venda" (Mercado Livre) pose as the street number, and "lat"
// hide inside unrelated words.
const EXACT_ONLY_FIELDS = new Set(['number', 'lat', 'lon', 'sequence']);

const matchRowKey = (row, candidates, fieldName = '') => {
    const keys = Object.keys(row ?? {});
    const normalizedCandidates = candidates.map(normalizeKey);
    const exact = keys.find((key) => normalizedCandidates.includes(normalizeKey(key)));
    if (exact) return exact;
    if (EXACT_ONLY_FIELDS.has(fieldName)) return undefined;
    return keys.find((key) => {
        const keyNorm = normalizeKey(key);
        return normalizedCandidates.some((candidate) => candidate.length >= 3 && keyNorm.includes(candidate));
    });
};

const detectColumnMapping = (sampleRow) => {
    const mapping = {};
    Object.entries(COLUMN_SYNONYMS).forEach(([field, candidates]) => {
        mapping[field] = matchRowKey(sampleRow, candidates, field) || '';
    });
    return mapping;
};

export const processData = (data, columnOverrides = null) => {
    if (!data || data.length === 0) return [];
    const maps = COLUMN_SYNONYMS;
    const overrides = columnOverrides && typeof columnOverrides === 'object' ? columnOverrides : null;

    const parsePriorityWeight = (value) => {
        if (value === null || value === undefined || value === '') return 1;
        const text = String(value).trim().toLowerCase();
        if (!text) return 1;
        if (['alta', 'high', 'urgente', 'critica', 'crítica', 'p1'].includes(text)) return 3;
        if (['media', 'média', 'medium', 'normal', 'p2'].includes(text)) return 2;
        if (['baixa', 'low', 'p3'].includes(text)) return 1;
        const numeric = Number(text.replace(',', '.'));
        if (!Number.isFinite(numeric)) return 1;
        if (numeric >= 3) return 3;
        if (numeric >= 2) return 2;
        return 1;
    };

    const parseMinuteOfDay = (value) => {
        if (value === null || value === undefined || value === '') return null;
        const text = String(value).trim();
        if (!text) return null;
        const timeMatch = text.match(/^(\d{1,2}):(\d{2})$/);
        if (!timeMatch) return null;
        const hours = Number(timeMatch[1]);
        const minutes = Number(timeMatch[2]);
        if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
        if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
        return (hours * 60) + minutes;
    };

    const parseTimeWindowRange = (value) => {
        const text = String(value ?? '').trim();
        if (!text) return { start: null, end: null };
        const rangeMatch = text.match(/(\d{1,2}:\d{2})\s*[-aA]\s*(\d{1,2}:\d{2})/);
        if (!rangeMatch) return { start: null, end: null };
        return {
            start: parseMinuteOfDay(rangeMatch[1]),
            end: parseMinuteOfDay(rangeMatch[2])
        };
    };

    const findKey = (row, candidates, fieldName) => {
        if (overrides && fieldName && Object.prototype.hasOwnProperty.call(overrides, fieldName)) {
            const chosen = overrides[fieldName];
            return chosen && Object.prototype.hasOwnProperty.call(row ?? {}, chosen) ? chosen : undefined;
        }
        return matchRowKey(row, candidates, fieldName);
    };

    const extractAddressFromValues = (row, usedKeys) => {
        const candidates = Object.entries(row ?? {})
            .filter(([key, value]) => !usedKeys.has(key) && typeof value === 'string' && value.trim())
            .map(([, value]) => value.trim());
        if (candidates.length === 0) return '';
        const likely = candidates.find(isLikelyAddressText);
        return likely || candidates.sort((a, b) => b.length - a.length)[0] || '';
    };

    const batchStamp = Date.now();
    let explicitSequenceCount = 0;

    const mapped = data.map((row, index) => {
        const safeRow = row && typeof row === 'object' ? row : { endereco: String(row ?? '') };

        const addrKey = findKey(safeRow, maps.address, 'address');
        const numKey = findKey(safeRow, maps.number, 'number');
        const neighborhoodKey = findKey(safeRow, maps.neighborhood, 'neighborhood');
        const cityKey = findKey(safeRow, maps.city, 'city');
        const stateKey = findKey(safeRow, maps.state, 'state');
        const zipKey = findKey(safeRow, maps.zip, 'zip');
        const nameKey = findKey(safeRow, maps.name, 'name');
        const trackingKey = findKey(safeRow, maps.trackingCode, 'trackingCode');
        const taskKey = findKey(safeRow, maps.taskId, 'taskId');
        const sequenceKey = findKey(safeRow, maps.sequence, 'sequence');
        const externalStopKey = findKey(safeRow, maps.externalStop, 'externalStop');
        const cacheStatusKey = findKey(safeRow, maps.cacheStatus, 'cacheStatus');
        const priorityKey = findKey(safeRow, maps.priority, 'priority');
        const windowStartKey = findKey(safeRow, maps.windowStart, 'windowStart');
        const windowEndKey = findKey(safeRow, maps.windowEnd, 'windowEnd');
        const windowRangeKey = findKey(safeRow, maps.windowRange, 'windowRange');
        const platformKey = findKey(safeRow, maps.platform, 'platform');
        const observationKey = findKey(safeRow, maps.observation, 'observation');
        const phoneKey = findKey(safeRow, maps.phone, 'phone');

        const latK = findKey(safeRow, maps.lat, 'lat');
        const lonK = findKey(safeRow, maps.lon, 'lon');

        const normalizedNumber = numKey ? normalizeStreetNumberToken(safeRow[numKey]) : '';

        let fullAddress = '';
        if (addrKey && safeRow[addrKey]) {
            fullAddress = normalizeAddressNumberNotation(safeRow[addrKey]);
            const escapedNum = normalizedNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const alreadyHasNumber = normalizedNumber
                && new RegExp(`(?:^|[,\\s#nº-])${escapedNum}(?:$|[,\\s-])`, 'i').test(fullAddress);
            if (normalizedNumber && !alreadyHasNumber) {
                fullAddress += `, ${normalizedNumber}`;
            }
        }
        if (!fullAddress) {
            fullAddress = extractAddressFromValues(
                safeRow,
                new Set([numKey, neighborhoodKey, cityKey, stateKey, zipKey, nameKey, trackingKey, taskKey, sequenceKey, externalStopKey, cacheStatusKey, phoneKey, latK, lonK])
            );
        }
        fullAddress = normalizeAddressNumberNotation(fullAddress);

        const neighborhoodRaw = neighborhoodKey ? String(safeRow[neighborhoodKey] ?? '').trim() : '';
        const cityRaw = cityKey ? String(safeRow[cityKey] ?? '').trim() : '';
        const stateRaw = stateKey ? String(safeRow[stateKey] ?? '').trim() : '';
        const zipRaw = zipKey ? String(safeRow[zipKey] ?? '').trim() : '';
        const name = nameKey ? String(safeRow[nameKey] ?? '').trim() : '';
        const trackingCode = trackingKey ? String(safeRow[trackingKey] ?? '').trim() : '';
        const taskId = taskKey ? String(safeRow[taskKey] ?? '').trim() : '';
        const rawSequence = sequenceKey ? Number.parseInt(String(safeRow[sequenceKey] ?? '').trim(), 10) : NaN;
        if (Number.isFinite(rawSequence)) explicitSequenceCount += 1;
        const externalStop = externalStopKey ? String(safeRow[externalStopKey] ?? '').trim() : '';
        const cacheStatusRaw = cacheStatusKey ? String(safeRow[cacheStatusKey] ?? '').trim() : '';

        let latValue = latK ? Number.parseFloat(String(safeRow[latK]).replace(',', '.')) : NaN;
        let lonValue = lonK ? Number.parseFloat(String(safeRow[lonK]).replace(',', '.')) : NaN;
        // Swapped columns: only corrected when unambiguous — |lat| > 90 can
        // only be a longitude, and for Brazilian deliveries a "latitude" in
        // the longitude range (-74..-34) with a "longitude" in the latitude
        // range (-34..6) can only be a swap. Anything else stays as-is.
        if (Number.isFinite(latValue) && Number.isFinite(lonValue)
            && ((Math.abs(latValue) > 90 && Math.abs(latValue) <= 180 && Math.abs(lonValue) <= 90)
                || (latValue >= -74 && latValue < -34 && lonValue >= -34 && lonValue <= 6))) {
            [latValue, lonValue] = [lonValue, latValue];
        }
        const hasValidCoords = Number.isFinite(latValue)
            && Number.isFinite(lonValue)
            && Math.abs(latValue) <= 90
            && Math.abs(lonValue) <= 180
            && !(latValue === 0 && lonValue === 0);

        const sanitizedStreet = sanitizeAddressSegment(fullAddress);
        const sanitizedNeighborhood = sanitizeAddressSegment(neighborhoodRaw);
        const sanitizedCity = sanitizeAddressSegment(cityRaw);
        const sanitizedZip = normalizeZipCode(zipRaw);
        const effectiveState = normalizeStateCode(stateRaw) || inferStateFromZip(sanitizedZip);
        const hasStreetNumber = detectStreetNumber(sanitizedStreet);
        const isSpecialZip = /-9\d{2}$/.test(sanitizedZip);
        const isGenericZip = /-(?:000|89\d)$/.test(sanitizedZip);

        const rangeWindow = windowRangeKey ? parseTimeWindowRange(safeRow[windowRangeKey]) : { start: null, end: null };
        const timeWindowStart = windowStartKey ? parseMinuteOfDay(safeRow[windowStartKey]) : rangeWindow.start;
        const timeWindowEnd = windowEndKey ? parseMinuteOfDay(safeRow[windowEndKey]) : rangeWindow.end;

        const normalizedPlatformRaw = platformKey ? normalizeText(safeRow[platformKey]) : '';
        const isSpxHeader = trackingKey ? normalizeKey(trackingKey).includes('spx') : false;
        const isSpxTracking = Boolean(trackingCode) && (isSpxHeader || /^BR\d{2}/i.test(trackingCode));
        const headerFormat = detectImportFormat(Object.keys(safeRow));
        const platform = normalizedPlatformRaw.includes('mercado livre') || headerFormat === 'mercado_livre'
            ? 'mercado_livre'
            : (normalizedPlatformRaw.includes('shopee') || isSpxTracking || headerFormat === 'shopee')
                ? 'shopee'
                : null;

        const priorityWeight = priorityKey ? parsePriorityWeight(safeRow[priorityKey]) : 1;
        const observation = observationKey ? String(safeRow[observationKey] ?? '').trim() : '';
        const phoneFromColumn = phoneKey ? String(safeRow[phoneKey] ?? '').trim() : '';
        const phoneFromObs = !phoneFromColumn && observation
            ? (observation.match(/(?:(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)9\d{4}[-\s]?\d{4})/)?.[0] || '')
            : '';
        const rawPhoneDigits = (phoneFromColumn || phoneFromObs).replace(/\D/g, '');
        const normalizedPhone = (rawPhoneDigits.length >= 10 && rawPhoneDigits.length <= 13) ? rawPhoneDigits : null;

        const lookupString = buildSanitizedAddress({
            fullAddress,
            neighborhood: sanitizedNeighborhood,
            city: sanitizedCity,
            state: effectiveState,
            zip: sanitizedZip
        });
        const displayAddress = [sanitizedStreet, sanitizedNeighborhood, sanitizedCity]
            .filter(Boolean)
            .join(', ');

        return {
            id: `item-${index}-${batchStamp}`,
            label: name || trackingCode || `Entrega #${index + 1}`,
            address: lookupString,
            displayAddress: displayAddress || sanitizedStreet,
            streetAddress: sanitizedStreet || null,
            neighborhood: sanitizedNeighborhood || null,
            city: sanitizedCity || null,
            state: effectiveState || null,
            zipCode: sanitizedZip || null,
            hasStreetNumber,
            isSpecialZip,
            isGenericZip,
            trackingCode: trackingCode || null,
            taskId: taskId || null,
            originalSequence: Number.isFinite(rawSequence) ? rawSequence : index + 1,
            externalStop: externalStop || null,
            cacheStatus: hasValidCoords ? (cacheStatusRaw || 'PROVIDED') : (cacheStatusRaw || 'PENDING'),
            coords: hasValidCoords ? { lat: latValue, lon: lonValue } : null,
            status: hasValidCoords ? 'success' : 'pending',
            priorityWeight,
            platform,
            observation: observation || null,
            phone: normalizedPhone,
            timeWindowStartMin: Number.isFinite(timeWindowStart) ? timeWindowStart : null,
            timeWindowEndMin: Number.isFinite(timeWindowEnd) ? timeWindowEnd : null,
            originalData: safeRow
        };
    }).filter((item) => {
        const normalized = normalizeText(item.address).replace(/[,\s]/g, '');
        return item.address.length > 8 && normalized !== 'brasil';
    });

    if (mapped.length > 1 && explicitSequenceCount >= Math.ceil(mapped.length * 0.8)) {
        mapped.sort((a, b) => a.originalSequence - b.originalSequence);
    }

    return mapped;
};
