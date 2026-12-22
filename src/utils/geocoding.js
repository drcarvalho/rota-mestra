import { planTokenHeaders } from './planToken.js';

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
import { buildPinKey, hasValidCoords } from './navigation.js';

const BACKEND_ENDPOINT = (import.meta?.env?.VITE_GEOCODE_API_URL || '/api/geocode').trim();
// Em produção, não furar o backend para chamar o Nominatim público direto do
// navegador (viola política de uso em escala). Ligado em dev local, em Node
// (testes) ou quando VITE_ALLOW_DIRECT_MAP_FALLBACK=true.
const ALLOW_DIRECT_GEOCODE_FALLBACK = typeof window === 'undefined'
    || Boolean(import.meta?.env?.DEV)
    || String(import.meta?.env?.VITE_ALLOW_DIRECT_MAP_FALLBACK ?? '').trim().toLowerCase() === 'true';
const PINS_ENDPOINT = (import.meta?.env?.VITE_PINS_API_URL || '/api/pins').trim();
const TEAM_CODE_KEY = 'rota_mestra_team_code_v1';
const CACHE_KEY = 'geocode_cache_v4';
const LEGACY_CACHE_KEY = 'geocode_cache_v3';
const MANUAL_PINS_KEY = 'manual_pins_v1';
const CACHE_LIMIT = 3000;
const DEFAULT_LOCALITY_HINT = (import.meta?.env?.VITE_DEFAULT_CITY_HINT || '').trim();
const DEFAULT_CITY_TOKEN = DEFAULT_LOCALITY_HINT.split(',')[0].trim().toLowerCase();

const createAbortError = () => {
    const err = new Error('Busca de endereços cancelada.');
    err.name = 'AbortError';
    return err;
};

const sleep = (ms, signal) => new Promise((resolve, reject) => {
    if (signal?.aborted) {
        reject(createAbortError());
        return;
    }
    const timer = setTimeout(() => {
        signal?.removeEventListener?.('abort', onAbort);
        resolve();
    }, ms);
    const onAbort = () => {
        clearTimeout(timer);
        reject(createAbortError());
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });
});

const readStoredTeamCode = () => {
    if (typeof localStorage === 'undefined') return '';
    try {
        return String(localStorage.getItem(TEAM_CODE_KEY) || '').trim();
    } catch {
        return '';
    }
};

const normalizeCacheKey = (value) =>
    String(value ?? '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');

const buildItemCacheKey = (item) => {
    const parts = [
        item?.address || '',
        item?.neighborhood || '',
        item?.zipCode || ''
    ].filter(Boolean);
    return normalizeCacheKey(parts.join(' | '));
};

const toSettings = (mode) => {
    if (mode === 'accurate') {
        return {
            timeoutMs: 8000,
            minRequestIntervalMs: 1050,
            maxNumberVariants: 4,
            maxCandidatesToTry: 8,
            allowWithoutZipFallback: true,
            allowWithoutNeighborhoodFallback: true,
            allowCepFallback: true,
            allowNeighborhoodFallback: true
        };
    }

    return {
        timeoutMs: 4500,
        minRequestIntervalMs: 1000,
        maxNumberVariants: 2,
        maxCandidatesToTry: 4,
        allowWithoutZipFallback: true,
        allowWithoutNeighborhoodFallback: true,
        allowCepFallback: true,
        allowNeighborhoodFallback: false
    };
};

const loadPersistentCache = () => {
    const merged = new Map();
    if (typeof localStorage === 'undefined') return merged;
    for (const key of [LEGACY_CACHE_KEY, CACHE_KEY]) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) continue;
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) continue;
            parsed.forEach(([entryKey, entryVal]) => {
                if (entryKey && entryVal && Number.isFinite(entryVal.lat) && Number.isFinite(entryVal.lon)) {
                    merged.set(entryKey, entryVal);
                }
            });
        } catch {
            // ignore corrupted storage
        }
    }
    return merged;
};

const savePersistentCache = (cache) => {
    try {
        if (typeof localStorage === 'undefined') return;
        const serialized = JSON.stringify(Array.from(cache.entries()).slice(-CACHE_LIMIT));
        localStorage.setItem(CACHE_KEY, serialized);
    } catch {
        // noop
    }
};

const loadLocalManualPins = () => {
    const pins = new Map();
    if (typeof localStorage === 'undefined') return pins;
    try {
        const raw = localStorage.getItem(MANUAL_PINS_KEY);
        if (!raw) return pins;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return pins;
        parsed.forEach(([entryKey, entryVal]) => {
            if (entryKey && entryVal && Number.isFinite(entryVal.lat) && Number.isFinite(entryVal.lon)) {
                pins.set(entryKey, entryVal);
            }
        });
    } catch {
        // ignore corrupted storage
    }
    return pins;
};

const saveLocalManualPins = (pins) => {
    try {
        if (typeof localStorage === 'undefined') return;
        const serialized = JSON.stringify(Array.from(pins.entries()).slice(-CACHE_LIMIT));
        localStorage.setItem(MANUAL_PINS_KEY, serialized);
    } catch {
        // noop
    }
};

export const clearGeocodeCache = () => {
    try {
        if (typeof localStorage === 'undefined') return;
        localStorage.removeItem(CACHE_KEY);
        localStorage.removeItem(LEGACY_CACHE_KEY);
    } catch {
        // noop
    }
};

export const lookupSharedManualPins = async (items, { teamCode = readStoredTeamCode(), signal } = {}) => {
    if (typeof window === 'undefined' || !Array.isArray(items) || items.length === 0) return {};
    const keys = [...new Set(items.map(buildPinKey).filter(Boolean))];
    if (keys.length === 0) return {};
    try {
        const res = await fetchJsonWithTimeout(PINS_ENDPOINT, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                ...planTokenHeaders()
            },
            body: JSON.stringify({ action: 'lookup', keys, ...(teamCode ? { teamCode } : {}) })
        }, 3000, signal);
        if (!res.ok) return {};
        const payload = await res.json().catch(() => null);
        return payload?.ok && payload.pins && typeof payload.pins === 'object' ? payload.pins : {};
    } catch (err) {
        if (err?.name === 'AbortError' && signal?.aborted) throw err;
        return {};
    }
};

const lookupSharedGeocodeCache = async (groups, signal) => {
    if (typeof window === 'undefined' || !Array.isArray(groups) || groups.length === 0) return {};
    const combined = {};
    const chunkSize = 80;
    for (let offset = 0; offset < groups.length; offset += chunkSize) {
        if (signal?.aborted) throw createAbortError();
        const chunk = groups.slice(offset, offset + chunkSize);
        const queries = chunk
            .map((group) => {
                const q = String(group?.sampleItem?.address || '').trim();
                if (!q) return null;
                return {
                    id: group.cacheKey,
                    q,
                    zip: group?.sampleItem?.zipCode || '',
                    limit: 3,
                    countrycodes: 'br'
                };
            })
            .filter(Boolean);
        if (queries.length === 0) continue;
        try {
            const res = await fetchJsonWithTimeout(BACKEND_ENDPOINT, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    ...planTokenHeaders()
                },
                body: JSON.stringify({ queries })
            }, 3500, signal);
            if (!res.ok) break;
            const payload = await res.json().catch(() => null);
            if (!payload?.ok || !payload.configured || !payload.results || typeof payload.results !== 'object') {
                break;
            }
            Object.assign(combined, payload.results);
        } catch (err) {
            if (err?.name === 'AbortError' && signal?.aborted) throw err;
            break;
        }
    }
    return combined;
};

export const saveManualPin = async (item, coords, { teamCode = readStoredTeamCode() } = {}) => {
    if (!item || !coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lon)) return false;
    const record = {
        lat: Number(coords.lat.toFixed(6)),
        lon: Number(coords.lon.toFixed(6)),
        display_name: item.displayAddress || item.address || '',
        query_used: item.address || '',
        strategy: 'manual',
        precision: 'manual',
        approximate: false,
        source: 'manual-pin'
    };
    const pinKey = buildPinKey(item);
    const itemKey = buildItemCacheKey(item);
    const localPins = loadLocalManualPins();
    if (pinKey) localPins.set(pinKey, record);
    if (itemKey) localPins.set(itemKey, record);
    saveLocalManualPins(localPins);

    if (!pinKey || typeof window === 'undefined') return false;
    try {
        const res = await fetchJsonWithTimeout(PINS_ENDPOINT, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                ...planTokenHeaders()
            },
            body: JSON.stringify({
                action: 'save',
                key: pinKey,
                lat: record.lat,
                lon: record.lon,
                address: item.address || '',
                zipCode: item.zipCode || '',
                ...(teamCode ? { teamCode } : {})
            })
        }, 3000);
        if (!res.ok) return false;
        const payload = await res.json().catch(() => null);
        return Boolean(payload?.ok && payload.configured);
    } catch {
        return false;
    }
};

const fetchJsonWithTimeout = async (url, options = {}, timeoutMs = 5000, externalSignal = null) => {
    if (externalSignal?.aborted) throw createAbortError();
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener?.('abort', onExternalAbort, { once: true });
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } catch (err) {
        if (externalSignal?.aborted) throw createAbortError();
        throw err;
    } finally {
        clearTimeout(timerId);
        externalSignal?.removeEventListener?.('abort', onExternalAbort);
    }
};

const buildNumberVariants = (token) => {
    const cleaned = String(token ?? '').trim();
    const digits = cleaned.replace(/\D/g, '');
    const variants = new Set();
    if (!digits) return [];

    variants.add(digits);
    if (/^\d+-\d+$/.test(cleaned)) variants.add(cleaned);

    if (digits.length === 3) {
        variants.add(`${digits[0]}-${digits.slice(1)}`);
        variants.add(`${digits.slice(0, 2)}-${digits[2]}`);
    } else if (digits.length === 4) {
        variants.add(`${digits.slice(0, 2)}-${digits.slice(2)}`);
        variants.add(`${digits[0]}-${digits.slice(1)}`);
    }

    return Array.from(variants);
};

const joinSegments = (segments) =>
    segments
        .map((part) => String(part ?? '').trim())
        .filter(Boolean)
        .join(', ')
        .replace(/\s{2,}/g, ' ')
        .trim();

const hasLocalityContext = (query) =>
    /\b([a-z]{2},\s*brasil|brasil|\d{5}-?\d{3})\b/i.test(String(query || ''))
    || (Boolean(DEFAULT_CITY_TOKEN) && String(query || '').toLowerCase().includes(DEFAULT_CITY_TOKEN));

const buildCandidatePlan = (item, settings) => {
    const rawAddress = String(item?.address ?? '').trim();
    if (!rawAddress) return [];

    const street = String(item?.streetAddress ?? '').trim();
    const neighborhood = String(item?.neighborhood ?? '').trim();
    const city = String(item?.city ?? '').trim();
    const state = String(item?.state ?? '').trim();
    const zipCode = String(item?.zipCode ?? '').trim();
    const hasNumber = typeof item?.hasStreetNumber === 'boolean'
        ? item.hasStreetNumber
        : /\b\d{1,5}(?:-\d{1,4})?\b/.test(rawAddress.replace(/\d{5}-?\d{3}/g, ''));
    const hasProblematicZip = Boolean(item?.isSpecialZip || item?.isGenericZip)
        || /-(?:9\d{2}|000|89\d)$/.test(zipCode);

    const plan = [];
    const seen = new Set();
    const pushCandidate = (query, strategy, precision, options = {}) => {
        const cleaned = String(query ?? '').replace(/,{2,}/g, ',').replace(/\s{2,}/g, ' ').trim();
        if (!cleaned) return;
        const key = cleaned.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        plan.push({
            query: cleaned,
            strategy,
            precision,
            approximate: Boolean(options.approximate),
            useCepFallback: Boolean(options.useCepFallback)
        });
    };

    const streetNeighborhoodCity = street && city
        ? joinSegments([street, neighborhood, city, state, 'Brasil'])
        : '';
    const streetCityOnly = street && city
        ? joinSegments([street, city, state, 'Brasil'])
        : '';
    const baseWithoutZip = rawAddress.replace(/,?\s*\d{5}-?\d{3}/g, '').replace(/,{2,}/g, ',').trim();
    const basePrecision = hasNumber ? 'exact' : 'street';

    // Special (-9xx) and generic/rural (-000, -89x) Brazilian CEPs often miss in OSM;
    // try street + neighborhood + city + UF before adding the CEP.
    if (hasProblematicZip && streetNeighborhoodCity) {
        pushCandidate(streetNeighborhoodCity, 'street-neighborhood', basePrecision);
    }

    pushCandidate(rawAddress, 'exact', basePrecision, { useCepFallback: settings.allowCepFallback && !hasNumber });

    if (hasNumber) {
        const numberMatch = rawAddress.match(/\bN\s*([0-9-]{2,6})\b/i) || rawAddress.match(/,\s*([0-9-]{2,6})\s*,/);
        if (numberMatch?.[1]) {
            const forms = buildNumberVariants(numberMatch[1]).slice(0, settings.maxNumberVariants);
            forms.forEach((form) => {
                const withN = rawAddress.replace(/\bN\s*[0-9-]{2,6}\b/i, `N ${form}`);
                pushCandidate(withN, 'number-variant', 'exact');
                const bare = rawAddress.replace(/,\s*[0-9-]{2,6}\s*,/, `, ${form},`);
                pushCandidate(bare, 'number-variant', 'exact');
            });
        }
    }

    if (settings.allowWithoutZipFallback) {
        if (streetNeighborhoodCity) {
            pushCandidate(streetNeighborhoodCity, 'without-zip', basePrecision, { useCepFallback: settings.allowCepFallback });
        }
        if (baseWithoutZip && baseWithoutZip !== rawAddress) {
            pushCandidate(baseWithoutZip, 'without-zip', basePrecision, { useCepFallback: settings.allowCepFallback });
        }
    }

    if (settings.allowWithoutNeighborhoodFallback && streetCityOnly && neighborhood) {
        pushCandidate(streetCityOnly, 'without-neighborhood', 'street');
    }

    if (!hasLocalityContext(rawAddress) && DEFAULT_LOCALITY_HINT) {
        pushCandidate(`${rawAddress}, ${DEFAULT_LOCALITY_HINT}`, 'locality-hint', basePrecision);
    }

    if (settings.allowNeighborhoodFallback) {
        if (neighborhood && city) {
            pushCandidate(joinSegments([neighborhood, city, state, 'Brasil']), 'neighborhood', 'neighborhood', {
                approximate: true,
                useCepFallback: settings.allowCepFallback
            });
        } else {
            const parts = baseWithoutZip.split(',').map((part) => part.trim()).filter(Boolean);
            if (parts.length > 2) {
                pushCandidate(`${parts[0]}, ${parts[parts.length - 2]}, Brasil`, 'broad', 'neighborhood', {
                    approximate: true
                });
            }
        }
    }

    return plan;
};

const scoreResult = (candidate, query, item) => {
    let score = Number(candidate?.importance || 0);
    const queryNumber = String(query).match(/\bN\s*([0-9-]{2,6})\b/i)?.[1] || String(query).match(/,\s*([0-9-]{2,6})\s*,/)?.[1];
    const responseNumber = candidate?.address?.house_number || '';
    if (queryNumber && responseNumber) {
        const qn = queryNumber.replace(/\D/g, '');
        const rn = String(responseNumber).replace(/\D/g, '');
        if (qn === rn) score += 0.28;
    }
    const displayLower = String(candidate?.display_name || '').toLowerCase();
    const expectedNeighborhood = String(item?.neighborhood || '').trim().toLowerCase();
    if (expectedNeighborhood && displayLower.includes(expectedNeighborhood)) {
        score += 0.14;
    }
    const expectedCity = String(item?.city || DEFAULT_CITY_TOKEN || '').trim().toLowerCase();
    if (expectedCity && displayLower.includes(expectedCity)) {
        score += 0.12;
    }
    const expectedZip = String(item?.zipCode || '').replace(/\D/g, '');
    const responseZip = String(candidate?.address?.postcode || '').replace(/\D/g, '');
    if (expectedZip && responseZip && expectedZip === responseZip) {
        score += 0.16;
    }
    return score;
};

const requestBackendGeocode = async (query, timeoutMs, { limit = 3, zipCode = '', cepFallback = false, signal } = {}) => {
    const params = new URLSearchParams({
        q: query,
        limit: String(limit),
        countrycodes: 'br'
    });
    const zipDigits = String(zipCode || '').replace(/\D/g, '');
    if (zipDigits.length === 8) {
        params.set('zip', zipDigits);
        if (cepFallback) params.set('cepFallback', '1');
    }
    const url = `${BACKEND_ENDPOINT}?${params.toString()}`;
    const response = await fetchJsonWithTimeout(url, {
        headers: { Accept: 'application/json', ...planTokenHeaders() }
    }, timeoutMs, signal);
    if (response.status === 403 || response.status === 429) {
        return { blocked: true, status: response.status, data: [], source: 'backend-blocked', cepHint: null };
    }
    if (!response.ok) return null;
    const payload = await response.json();
    if (!payload || !Array.isArray(payload.data)) return null;
    return {
        blocked: false,
        data: payload.data,
        source: payload.source || 'backend',
        cepHint: payload.cepHint || null
    };
};

const requestDirectGeocode = async (query, timeoutMs, limit = 3, signal = null) => {
    const url = `${NOMINATIM_URL}?format=json&q=${encodeURIComponent(query)}&limit=${limit}&addressdetails=1&countrycodes=br`;
    const response = await fetchJsonWithTimeout(url, {
        headers: { 'Accept-Language': 'pt-BR' }
    }, timeoutMs, signal);
    if (!response.ok) return null;
    const data = await response.json();
    if (!Array.isArray(data)) return null;
    return { data, source: 'nominatim-direct', cepHint: null };
};

const resolveCacheStatus = (geocoded, fromLocalCache) => {
    if (fromLocalCache) return 'HIT_LOCAL';
    if (!geocoded) return 'NOT_FOUND';
    if (geocoded.source === 'manual-pin') return 'MANUAL_SHARED';
    if (geocoded.source === 'upstash-cache') return 'HIT_UPSTASH';
    if (geocoded.source === 'here-geocode') return 'GEOCODED_HERE';
    if (geocoded.source === 'brasilapi-cep-v2' || geocoded.precision === 'cep') return 'GEOCODED_CEP';
    if (geocoded.approximate || geocoded.precision === 'neighborhood') return 'GEOCODED_APPROX';
    if (geocoded.precision === 'exact') return 'GEOCODED_EXACT';
    return 'GEOCODED_STREET';
};

const geocodeAddress = async (item, settings, runtime, triedQueries, signal) => {
    let lastCepHint = null;

    const requestAndSelectBest = async (entry) => {
        if (signal?.aborted) throw createAbortError();
        const dedupKey = `${entry.query.toLowerCase()}|cep:${entry.useCepFallback ? '1' : '0'}`;
        if (triedQueries.has(dedupKey)) return null;
        triedQueries.add(dedupKey);

        // Only throttle when the previous request actually hit Nominatim (not Upstash/Redis/HERE/CEP cache).
        if (runtime.lastNominatimAt > 0) {
            const waitMs = Math.max(0, settings.minRequestIntervalMs - (Date.now() - runtime.lastNominatimAt));
            if (waitMs > 0) await sleep(waitMs, signal);
        }

        runtime.networkRequests += 1;
        try {
            let response = await requestBackendGeocode(entry.query, settings.timeoutMs, {
                zipCode: item?.zipCode || '',
                cepFallback: entry.useCepFallback,
                signal
            });

            if (response?.blocked) {
                return null;
            }

            const backendHitNominatim = Boolean(
                response && (response.source === 'nominatim-api' || response.source === 'vite-proxy')
            );
            if (backendHitNominatim) {
                runtime.lastNominatimAt = Date.now();
            }

            if (!response && ALLOW_DIRECT_GEOCODE_FALLBACK) {
                const directWaitMs = Math.max(0, settings.minRequestIntervalMs - (Date.now() - runtime.lastNominatimAt));
                if (directWaitMs > 0) await sleep(directWaitMs, signal);
                runtime.networkRequests += 1;
                response = await requestDirectGeocode(entry.query, settings.timeoutMs, 3, signal);
                runtime.lastNominatimAt = Date.now();
            }

            if (response?.cepHint) lastCepHint = response.cepHint;
            const candidates = response?.data;
            if (!Array.isArray(candidates) || candidates.length === 0) return null;

            const isCepResult = response.source === 'brasilapi-cep-v2';
            const sorted = [...candidates]
                .map((candidate) => ({
                    candidate,
                    lat: Number.parseFloat(candidate?.lat),
                    lon: Number.parseFloat(candidate?.lon)
                }))
                .filter((entryCandidate) => Number.isFinite(entryCandidate.lat) && Number.isFinite(entryCandidate.lon)
                    && Math.abs(entryCandidate.lat) <= 90 && Math.abs(entryCandidate.lon) <= 180)
                .sort((a, b) => scoreResult(b.candidate, entry.query, item) - scoreResult(a.candidate, entry.query, item));
            if (sorted.length === 0) return null;
            const { candidate: best, lat, lon } = sorted[0];
            return {
                lat,
                lon,
                display_name: best.display_name,
                query_used: entry.query,
                strategy: isCepResult ? 'brasilapi-cep' : entry.strategy,
                precision: isCepResult ? 'cep' : entry.precision,
                approximate: isCepResult ? true : entry.approximate,
                source: response.source,
                score: scoreResult(best, entry.query, item)
            };
        } catch (err) {
            if (err?.name === 'AbortError' && signal?.aborted) throw err;
            runtime.lastNominatimAt = Date.now();
            return null;
        }
    };

    const plan = buildCandidatePlan(item, settings).slice(0, settings.maxCandidatesToTry);
    let bestResult = null;

    for (const entry of plan) {
        const found = await requestAndSelectBest(entry);
        if (!found) continue;
        if (!bestResult || Number(found.score || 0) > Number(bestResult.score || 0)) {
            bestResult = found;
        }
        if (!found.approximate && Number(found.score || 0) >= 0.5) break;
    }

    if (!bestResult && lastCepHint?.street && lastCepHint?.city) {
        const hintQuery = joinSegments([
            lastCepHint.street,
            lastCepHint.neighborhood,
            lastCepHint.city,
            lastCepHint.state,
            'Brasil'
        ]);
        bestResult = await requestAndSelectBest({
            query: hintQuery,
            strategy: 'cep-hint',
            precision: 'street',
            approximate: false,
            useCepFallback: false
        });
    }

    return bestResult;
};

export const geocodeBatch = async (items, onProgress, options = {}) => {
    const mode = options.mode === 'accurate' ? 'accurate' : 'fast';
    const signal = options.signal || null;
    const teamCode = options.teamCode ?? readStoredTeamCode();
    if (signal?.aborted) throw createAbortError();
    const phaseOneSettings = toSettings(mode === 'accurate' ? 'accurate' : 'fast');
    const phaseTwoSettings = mode === 'fast' ? toSettings('accurate') : null;
    const onMetrics = typeof options.onMetrics === 'function' ? options.onMetrics : null;
    const runtime = { networkRequests: 0, lastNominatimAt: 0 };
    const startedAt = Date.now();
    const runCache = loadPersistentCache();
    const localManualPins = loadLocalManualPins();
    let newCacheEntries = 0;
    const results = new Array(items.length);
    let completed = 0;
    const addressGroups = new Map();
    const metrics = {
        mode,
        total: items.length,
        processed: 0,
        successCount: 0,
        approximateCount: 0,
        errorCount: 0,
        cacheHits: 0,
        cacheMisses: 0,
        uniqueAddresses: 0,
        secondPassLookups: 0,
        networkRequests: 0,
        durationMs: 0
    };
    let lastUiEmitAt = 0;
    const emitMetrics = (force = false) => {
        const now = Date.now();
        if (!force && now - lastUiEmitAt < 80) return false;
        lastUiEmitAt = now;
        metrics.networkRequests = runtime.networkRequests;
        metrics.durationMs = now - startedAt;
        if (onMetrics) onMetrics({ ...metrics });
        if (onProgress) onProgress(completed, items.length);
        return true;
    };

    items.forEach((item, index) => {
        if (hasValidCoords(item)) {
            results[index] = {
                ...item,
                cacheStatus: item.cacheStatus && item.cacheStatus !== 'PENDING' ? item.cacheStatus : 'PROVIDED',
                geocodeMeta: item.geocodeMeta || { strategy: 'provided', precision: 'provided', approximate: false },
                status: 'success'
            };
            completed += 1;
            metrics.processed = completed;
            metrics.successCount += 1;
            emitMetrics(false);
            return;
        }

        const cacheKey = buildItemCacheKey(item);
        const existing = addressGroups.get(cacheKey);
        if (existing) {
            existing.indices.push(index);
            return;
        }
        addressGroups.set(cacheKey, {
            cacheKey,
            sampleItem: item,
            indices: [index]
        });
    });
    metrics.uniqueAddresses = addressGroups.size;
    emitMetrics(true);

    const pendingSamples = Array.from(addressGroups.values()).map((group) => group.sampleItem);
    const sharedPins = await lookupSharedManualPins(pendingSamples, { teamCode, signal });

    const unresolvedForBatchCache = [];
    for (const group of addressGroups.values()) {
        const pinKey = buildPinKey(group.sampleItem);
        const sharedPin = pinKey ? sharedPins[pinKey] : null;
        const localPin = (pinKey && localManualPins.get(pinKey)) || localManualPins.get(group.cacheKey) || null;
        const legacyKey = normalizeCacheKey(group.sampleItem.address);
        if (!sharedPin && !localPin && !runCache.has(group.cacheKey) && !runCache.has(legacyKey)) {
            unresolvedForBatchCache.push(group);
        }
    }
    const sharedGeocodeCache = await lookupSharedGeocodeCache(unresolvedForBatchCache, signal);

    for (const group of addressGroups.values()) {
        if (signal?.aborted) {
            savePersistentCache(runCache);
            throw createAbortError();
        }
        const pinKey = buildPinKey(group.sampleItem);
        const sharedPin = pinKey ? sharedPins[pinKey] : null;
        const localPin = (pinKey && localManualPins.get(pinKey)) || localManualPins.get(group.cacheKey) || null;
        const manualPin = sharedPin || localPin;
        const isSharedManual = Boolean(sharedPin);
        if (manualPin && Number.isFinite(manualPin.lat) && Number.isFinite(manualPin.lon)) {
            metrics.cacheHits += group.indices.length;
            const pinRecord = {
                lat: manualPin.lat,
                lon: manualPin.lon,
                display_name: manualPin.address || manualPin.display_name || group.sampleItem.address,
                query_used: group.sampleItem.address,
                strategy: 'manual',
                precision: 'manual',
                approximate: false,
                source: isSharedManual ? 'manual-pin' : 'manual-local'
            };
            group.indices.forEach((index) => {
                const original = items[index];
                results[index] = {
                    ...original,
                    coords: { lat: manualPin.lat, lon: manualPin.lon },
                    cacheStatus: isSharedManual ? 'MANUAL_SHARED' : 'MANUAL',
                    geocodeMeta: {
                        strategy: 'manual',
                        precision: 'manual',
                        approximate: false,
                        source: pinRecord.source,
                        displayName: pinRecord.display_name,
                        queryUsed: pinRecord.query_used
                    },
                    status: 'success'
                };
                metrics.successCount += 1;
                completed += 1;
                metrics.processed = completed;
                emitMetrics(false);
            });
            continue;
        }
        const legacyKey = normalizeCacheKey(group.sampleItem.address);
        const fromLocalCache = runCache.has(group.cacheKey) || runCache.has(legacyKey);
        const localCachedValue = runCache.has(group.cacheKey)
            ? runCache.get(group.cacheKey)
            : (runCache.has(legacyKey) ? runCache.get(legacyKey) : undefined);

        const batchCandidates = !fromLocalCache ? sharedGeocodeCache[group.cacheKey] : null;
        let batchGeocoded = null;
        if (Array.isArray(batchCandidates) && batchCandidates.length > 0) {
            const rawAddr = String(group.sampleItem?.address || '');
            const best = [...batchCandidates].sort((a, b) => scoreResult(b, rawAddr, group.sampleItem) - scoreResult(a, rawAddr, group.sampleItem))[0];
            if (best && Number.isFinite(Number.parseFloat(best.lat)) && Number.isFinite(Number.parseFloat(best.lon))) {
                batchGeocoded = {
                    lat: Number.parseFloat(best.lat),
                    lon: Number.parseFloat(best.lon),
                    display_name: best.display_name,
                    query_used: rawAddr,
                    strategy: 'exact',
                    precision: group.sampleItem?.hasStreetNumber ? 'exact' : 'street',
                    approximate: false,
                    source: 'upstash-cache',
                    score: scoreResult(best, rawAddr, group.sampleItem)
                };
            }
        }

        const fromCache = fromLocalCache || Boolean(batchGeocoded);
        if (fromCache) metrics.cacheHits += group.indices.length;
        else metrics.cacheMisses += group.indices.length;

        const triedQueries = new Set();
        let geocoded = fromLocalCache
            ? localCachedValue
            : (batchGeocoded || await geocodeAddress(group.sampleItem, phaseOneSettings, runtime, triedQueries, signal));

        if (!geocoded && phaseTwoSettings) {
            metrics.secondPassLookups += 1;
            geocoded = await geocodeAddress(group.sampleItem, phaseTwoSettings, runtime, triedQueries, signal);
        }

        if (!fromLocalCache && geocoded) {
            runCache.set(group.cacheKey, geocoded);
            newCacheEntries += 1;
            if (newCacheEntries % 5 === 0) savePersistentCache(runCache);
        }

        if (geocoded) {
            const cacheStatus = resolveCacheStatus(geocoded, fromLocalCache);
            const isApproximate = Boolean(geocoded.approximate || geocoded.precision === 'neighborhood' || geocoded.precision === 'cep');
            group.indices.forEach((index) => {
                const original = items[index];
                results[index] = {
                    ...original,
                    coords: { lat: geocoded.lat, lon: geocoded.lon },
                    cacheStatus,
                    geocodeMeta: {
                        strategy: geocoded.strategy || 'cached',
                        precision: geocoded.precision || (original.hasStreetNumber ? 'exact' : 'street'),
                        approximate: isApproximate,
                        source: fromLocalCache ? 'local-cache' : (geocoded.source || 'nominatim-api'),
                        displayName: geocoded.display_name,
                        queryUsed: geocoded.query_used
                    },
                    status: 'success'
                };
                metrics.successCount += 1;
                if (isApproximate) metrics.approximateCount += 1;
                completed += 1;
                metrics.processed = completed;
                emitMetrics(false);
            });
        } else {
            group.indices.forEach((index) => {
                const original = items[index];
                results[index] = {
                    ...original,
                    coords: null,
                    cacheStatus: 'NOT_FOUND',
                    geocodeMeta: { strategy: 'none', precision: 'none', approximate: false },
                    status: 'error'
                };
                metrics.errorCount += 1;
                completed += 1;
                metrics.processed = completed;
                emitMetrics(false);
            });
        }
    }

    savePersistentCache(runCache);
    emitMetrics(true);
    return results;
};
