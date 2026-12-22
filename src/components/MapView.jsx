import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, Circle, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Check, Crosshair, ExternalLink, LocateFixed, MapPin, Maximize2, Navigation, Play, X } from 'lucide-react';
import { buildStopGroups } from '../utils/stopGrouping';
import { hasValidCoords } from '../utils/navigation';

function StopPopupActions({
    navItem,
    isNext,
    showStatusActions,
    onNavigateStop,
    onMakeStopNext,
    onMarkDone,
    onRequestFail,
    onSnapStopToGps
}) {
    const map = useMap();
    const runAndClose = (fn) => () => {
        try {
            map.closePopup();
        } catch {
            // noop
        }
        fn?.();
    };

    return (
        <div className="map-popup-actions">
            {onNavigateStop && navItem && (
                <button
                    type="button"
                    className="map-popup-btn map-popup-btn-primary"
                    onClick={runAndClose(() => onNavigateStop(navItem))}
                >
                    <Navigation size={12} aria-hidden="true" /> Navegar até aqui
                </button>
            )}
            {!isNext && onMakeStopNext && (
                <button
                    type="button"
                    className="map-popup-btn"
                    onClick={runAndClose(onMakeStopNext)}
                >
                    <Play size={12} aria-hidden="true" /> Fazer esta agora
                </button>
            )}
            {showStatusActions && onMarkDone && (
                <button
                    type="button"
                    className="map-popup-btn map-popup-btn-success"
                    onClick={runAndClose(onMarkDone)}
                >
                    <Check size={12} aria-hidden="true" /> Marcar entregue
                </button>
            )}
            {showStatusActions && onRequestFail && (
                <button
                    type="button"
                    className="map-popup-btn map-popup-btn-danger"
                    onClick={runAndClose(onRequestFail)}
                >
                    <X size={12} aria-hidden="true" /> Não consegui entregar
                </button>
            )}
            {onSnapStopToGps && (
                <button
                    type="button"
                    className="map-popup-btn map-popup-btn-full"
                    onClick={runAndClose(onSnapStopToGps)}
                >
                    <Crosshair size={12} aria-hidden="true" /> Ajustar o ponto pelo meu GPS
                </button>
            )}
        </div>
    );
}

function MapViewportController({
    bounds,
    focusStop,
    manualFocusStop,
    manualFocusNonce,
    driverLocation,
    followMode,
    hasBottomOverlay,
    recenterNonce,
    focusNonce,
    driverFocusNonce,
    isVisible,
    onUserDrag
}) {
    const map = useMap();
    const lastBoundsKeyRef = useRef('');
    const lastFocusKeyRef = useRef('');
    const lastDriverNonceRef = useRef(0);
    const lastManualNonceRef = useRef(0);

    useEffect(() => {
        if (!onUserDrag) return undefined;
        const handleDrag = () => onUserDrag();
        map.on('dragstart', handleDrag);
        return () => {
            map.off('dragstart', handleDrag);
        };
    }, [map, onUserDrag]);

    useEffect(() => {
        if (!isVisible || !manualFocusNonce || manualFocusNonce === lastManualNonceRef.current) return;
        if (!hasValidCoords(manualFocusStop)) return;
        lastManualNonceRef.current = manualFocusNonce;
        try {
            const zoom = 17;
            const targetLatLng = L.latLng(manualFocusStop.coords.lat, manualFocusStop.coords.lon);
            if (hasBottomOverlay) {
                const projected = map.project(targetLatLng, zoom);
                const shifted = map.unproject(projected.add([0, 140]), zoom);
                map.flyTo(shifted, zoom, { duration: 0.55 });
            } else {
                map.flyTo(targetLatLng, zoom, { duration: 0.55 });
            }
        } catch {
            // noop
        }
    }, [manualFocusNonce, manualFocusStop, hasBottomOverlay, isVisible, map]);

    useEffect(() => {
        if (!isVisible || !driverFocusNonce || driverFocusNonce === lastDriverNonceRef.current) return;
        if (!driverLocation || !Number.isFinite(driverLocation.lat) || !Number.isFinite(driverLocation.lon)) return;
        lastDriverNonceRef.current = driverFocusNonce;
        try {
            const zoom = 17;
            const targetLatLng = L.latLng(driverLocation.lat, driverLocation.lon);
            if (hasBottomOverlay) {
                const projected = map.project(targetLatLng, zoom);
                const shifted = map.unproject(projected.add([0, 140]), zoom);
                map.flyTo(shifted, zoom, { duration: 0.55 });
            } else {
                map.flyTo(targetLatLng, zoom, { duration: 0.55 });
            }
        } catch {
            // noop
        }
    }, [driverFocusNonce, driverLocation, hasBottomOverlay, isVisible, map]);

    useEffect(() => {
        if (!isVisible) return;
        const hasFocus = followMode === 'delivery' && hasValidCoords(focusStop);
        if (hasFocus) {
            const focusKey = `${focusStop.id}|${focusStop.coords.lat.toFixed(5)}|${focusStop.coords.lon.toFixed(5)}|${focusNonce}|${hasBottomOverlay ? 1 : 0}`;
            if (focusKey === lastFocusKeyRef.current) return;
            lastFocusKeyRef.current = focusKey;
            try {
                const zoom = 17;
                const targetLatLng = L.latLng(focusStop.coords.lat, focusStop.coords.lon);
                if (hasBottomOverlay) {
                    const projected = map.project(targetLatLng, zoom);
                    const shifted = map.unproject(projected.add([0, 150]), zoom);
                    map.flyTo(shifted, zoom, { duration: 0.55 });
                } else {
                    map.flyTo(targetLatLng, zoom, { duration: 0.55 });
                }
            } catch (err) {
                console.warn('Map flyTo error:', err);
            }
            return;
        }

        if (followMode === 'route' && bounds && bounds.length > 0) {
            const boundsKey = `${bounds.length}|${bounds[0][0].toFixed(4)},${bounds[0][1].toFixed(4)}|${recenterNonce}|${hasBottomOverlay ? 1 : 0}`;
            if (boundsKey === lastBoundsKeyRef.current && recenterNonce === 0) return;
            lastBoundsKeyRef.current = boundsKey;
            try {
                map.fitBounds(bounds, {
                    paddingTopLeft: [32, hasBottomOverlay ? 118 : 48],
                    paddingBottomRight: [hasBottomOverlay ? 64 : 42, hasBottomOverlay ? 268 : 48]
                });
            } catch (err) {
                console.warn('Map fitBounds error:', err);
            }
        }
    }, [bounds, focusStop, followMode, hasBottomOverlay, recenterNonce, focusNonce, isVisible, map]);

    return null;
}

function EnsureMapResize({ isVisible }) {
    const map = useMap();
    useEffect(() => {
        const runInvalidate = () => {
            try {
                map.invalidateSize();
            } catch {
                // noop
            }
        };

        const t1 = setTimeout(runInvalidate, 150);
        const t2 = setTimeout(runInvalidate, 600);

        window.addEventListener('resize', runInvalidate);
        window.addEventListener('orientationchange', runInvalidate);
        document.addEventListener('visibilitychange', runInvalidate);

        return () => {
            clearTimeout(t1);
            clearTimeout(t2);
            window.removeEventListener('resize', runInvalidate);
            window.removeEventListener('orientationchange', runInvalidate);
            document.removeEventListener('visibilitychange', runInvalidate);
        };
    }, [map]);

    useEffect(() => {
        if (!isVisible) return undefined;
        const timer = setTimeout(() => {
            try {
                map.invalidateSize();
            } catch {
                // noop
            }
        }, 120);
        return () => clearTimeout(timer);
    }, [isVisible, map]);

    return null;
}

const TILE_PROVIDERS = [
    {
        key: 'osm',
        name: 'OpenStreetMap',
        url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        attribution: '&copy; OpenStreetMap contributors',
        subdomains: 'abc'
    },
    {
        key: 'esri',
        name: 'Esri Street',
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
        attribution: 'Tiles &copy; Esri'
    }
];

const PIN_ICON_CACHE = new Map();
const PIN_ICON_CACHE_LIMIT = 500;

const createPinIcon = ({ label, color, size, isNext = false, isFocused = false, isDestination = false }) => {
    const safeLabel = String(label ?? '').replace(/[<>&"']/g, '').slice(0, 6);
    const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(String(color || '')) ? color : '#c2410c';
    const cacheKey = `${safeLabel}|${safeColor}|${size}|${isNext ? 1 : 0}|${isFocused ? 1 : 0}|${isDestination ? 1 : 0}`;
    if (PIN_ICON_CACHE.has(cacheKey)) {
        return PIN_ICON_CACHE.get(cacheKey);
    }
    const borderColor = isDestination ? '#201a17' : '#ffffff';
    const ring = isNext
        ? '0 0 0 5px rgba(217, 119, 6, 0.28), 0 4px 10px rgba(15, 23, 42, 0.34)'
        : isFocused
            ? '0 0 0 5px rgba(194, 65, 12, 0.34), 0 4px 12px rgba(28, 25, 23, 0.34)'
            : '0 2px 6px rgba(15, 23, 42, 0.28)';
    const icon = L.divIcon({
        className: 'custom-div-icon',
        html: `<div class="${isNext ? 'map-pin-next' : ''}" style="background:${safeColor};color:#fff;width:${size}px;height:${size}px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;font-weight:800;font-size:${isNext || isFocused ? 13 : 11}px;border:2.5px solid ${borderColor};box-shadow:${ring};">${safeLabel}</div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2]
    });
    if (PIN_ICON_CACHE.size >= PIN_ICON_CACHE_LIMIT) {
        PIN_ICON_CACHE.delete(PIN_ICON_CACHE.keys().next().value);
    }
    PIN_ICON_CACHE.set(cacheKey, icon);
    return icon;
};

const DRIVER_ICON = L.divIcon({
    className: 'custom-div-icon',
    html: '<div class="map-driver-dot"><span class="map-driver-dot-core"></span></div>',
    iconSize: [22, 22],
    iconAnchor: [11, 11]
});

const getMarkerColor = (status) => {
    if (status === 'start' || status === 'done') return '#15803d';
    if (status === 'failed') return '#dc2626';
    if (status === 'next') return '#b45309';
    return '#c2410c';
};

const renderPackageCard = (pkg, pkgIdx, stopStatuses, keyPrefix = '') => {
    const pkgStatus = stopStatuses[String(pkg.id)] || 'pending';
    const pkgLabel = pkgStatus === 'done' ? 'Entregue' : pkgStatus === 'failed' ? 'Não entregue' : 'Pendente';
    return (
        <div key={`${keyPrefix}${pkg.id}`} className="map-popup-pkg">
            <p className="map-popup-pkg-title tabular-nums">
                Entrega {pkgIdx}{pkg.trackingCode ? ` · ${pkg.trackingCode}` : ''}
            </p>
            <p className="map-popup-pkg-addr">{pkg.displayAddress || pkg.address}</p>
            {pkg.zipCode && <p className="map-popup-meta tabular-nums">CEP {pkg.zipCode}</p>}
            {pkg.observation && <p className="map-popup-meta">Referência: {pkg.observation}</p>}
            {pkg.geocodeMeta?.approximate && (
                <p className="map-popup-approx">Ponto aproximado — arraste para o lugar certo</p>
            )}
            <p className="map-popup-meta">Situação: {pkgLabel}</p>
        </div>
    );
};

const MapView = ({
    items,
    routeGeometry,
    routeSummary = null,
    routeSummaryShort = '',
    stopStatuses = {},
    nextStopIndex = -1,
    focusStop = null,
    manualFocusStop = null,
    manualFocusNonce = 0,
    driverLocation = null,
    isRouteActive = false,
    roundTrip = false,
    hasBottomOverlay = false,
    deliveryCountMode = 'packages',
    isVisible = true,
    isDarkMode = false,
    unresolvedCount = 0,
    onOpenAllPoints,
    onOpenIssuesFix,
    onUpdateCoords,
    onNavigateStop,
    onMakeStopNext,
    onMarkDone,
    onRequestFail,
    onMarkStopDone,
    onRequestStopFail,
    onSnapStopToGps
}) => {
    const canDragMarkers = typeof onUpdateCoords === 'function';
    const [providerIdx, setProviderIdx] = useState(0);
    const [loadedProviderIdx, setLoadedProviderIdx] = useState(-1);
    const [slowProviderIdx, setSlowProviderIdx] = useState(-1);

    useEffect(() => {
        if (loadedProviderIdx === providerIdx) return undefined;
        const timer = setTimeout(() => setSlowProviderIdx(providerIdx), 2500);
        return () => clearTimeout(timer);
    }, [loadedProviderIdx, providerIdx]);

    const hasLoadedTile = loadedProviderIdx === providerIdx;
    const showSlowTileHint = slowProviderIdx === providerIdx && !hasLoadedTile;

    const [recenterNonce, setRecenterNonce] = useState(0);
    const [focusNonce, setFocusNonce] = useState(0);
    const [driverFocusNonce, setDriverFocusNonce] = useState(0);
    const [manualModeState, setManualModeState] = useState({ mode: 'auto', forFocusId: null });
    const tileErrorCountRef = useRef(0);
    const autoCycledProvidersRef = useRef(0);

    const currentFocusId = isRouteActive && hasValidCoords(focusStop) ? String(focusStop.id) : null;
    const hasFocusTarget = Boolean(currentFocusId);
    // Mostra a rota INTEIRA ao terminar de importar (melhor visão geral para
    // conferir os pinos e o traçado). Só dá zoom 17 na parada atual depois que
    // o entregador começar a concluir/falhar entregas ou tocar em "Entrega atual".
    const hasResolvedDelivery = useMemo(
        () => items.some((item, idx) => idx > 0 && ['done', 'failed'].includes(stopStatuses[String(item.id)])),
        [items, stopStatuses]
    );
    const hasDriverLocation = Boolean(
        driverLocation && Number.isFinite(driverLocation.lat) && Number.isFinite(driverLocation.lon)
    );
    const followMode = manualModeState.forFocusId === currentFocusId && manualModeState.mode !== 'auto'
        ? manualModeState.mode
        : (hasFocusTarget && hasResolvedDelivery ? 'delivery' : 'route');
    const followDelivery = followMode === 'delivery';

    const handleUserDrag = useCallback(() => {
        if (!currentFocusId) return;
        setManualModeState({ mode: 'free', forFocusId: currentFocusId });
    }, [currentFocusId]);

    const provider = TILE_PROVIDERS[providerIdx % TILE_PROVIDERS.length];
    const providerDisplayName = isDarkMode ? `${provider.name} (Escuro)` : provider.name;

    const itemIndexById = useMemo(() => {
        const map = new Map();
        items.forEach((item, idx) => map.set(String(item.id), idx));
        return map;
    }, [items]);

    const groupedStops = useMemo(() => {
        const groups = buildStopGroups(items);
        return groups
            .map((group) => {
                const packagesWithCoords = group.items.filter(hasValidCoords);
                if (packagesWithCoords.length === 0) return null;
                const firstPackage = packagesWithCoords[0];
                const stats = group.items.reduce((acc, pkg) => {
                    const statusValue = stopStatuses[String(pkg.id)] || 'pending';
                    if (statusValue === 'done') acc.done += 1;
                    else if (statusValue === 'failed') acc.failed += 1;
                    else acc.pending += 1;
                    return acc;
                }, { done: 0, failed: 0, pending: 0 });
                const hasNext = group.items.some((pkg) => String(pkg.id) === String(items[nextStopIndex]?.id));
                let status = 'pending';
                if (stats.pending === 0 && stats.failed > 0) status = 'failed';
                if (stats.pending === 0 && stats.failed === 0) status = 'done';
                if (hasNext) status = 'next';
                return {
                    id: `stop-group-${group.key}`,
                    stopOrder: group.stopOrder,
                    markerItem: firstPackage,
                    packages: group.items,
                    indices: group.indices,
                    stats,
                    status
                };
            })
            .filter(Boolean);
    }, [items, nextStopIndex, stopStatuses]);

    const coords = useMemo(() => {
        if (deliveryCountMode === 'stops') {
            const stopCoords = groupedStops.map((stop) => [stop.markerItem.coords.lat, stop.markerItem.coords.lon]);
            if (hasValidCoords(items[0])) {
                return [[items[0].coords.lat, items[0].coords.lon], ...stopCoords];
            }
            return stopCoords;
        }
        return items.filter(hasValidCoords).map((item) => [item.coords.lat, item.coords.lon]);
    }, [deliveryCountMode, groupedStops, items]);

    const polyline = useMemo(() => {
        if (!routeGeometry || !routeGeometry.coordinates) return null;
        return routeGeometry.coordinates.map((c) => [c[1], c[0]]);
    }, [routeGeometry]);

    const handleCycleProvider = () => {
        tileErrorCountRef.current = 0;
        autoCycledProvidersRef.current = 0;
        setLoadedProviderIdx(-1);
        setSlowProviderIdx(-1);
        setProviderIdx((idx) => (idx + 1) % TILE_PROVIDERS.length);
    };

    const handleTileError = () => {
        tileErrorCountRef.current += 1;
        if (tileErrorCountRef.current < 8) return;
        if (autoCycledProvidersRef.current >= TILE_PROVIDERS.length - 1) return;
        autoCycledProvidersRef.current += 1;
        tileErrorCountRef.current = 0;
        setLoadedProviderIdx(-1);
        setSlowProviderIdx(-1);
        setProviderIdx((idx) => (idx + 1) % TILE_PROVIDERS.length);
    };

    const manualFocusId = manualFocusStop ? String(manualFocusStop.id) : null;

    return (
        <div className="map-canvas-wrap">
            <MapContainer
                center={[-22.3156, -49.0606]}
                zoom={12}
                style={{ height: '100%', width: '100%' }}
                scrollWheelZoom
            >
                <TileLayer
                    key={provider.key}
                    attribution={provider.attribution}
                    url={provider.url}
                    {...(provider.subdomains ? { subdomains: provider.subdomains } : {})}
                    eventHandlers={{
                        tileerror: handleTileError,
                        tileload: () => setLoadedProviderIdx(providerIdx)
                    }}
                />
                <EnsureMapResize isVisible={isVisible} />

                {deliveryCountMode === 'stops' ? (
                    <>
                        {hasValidCoords(items[0]) && (
                            <Marker
                                key={`stop-start-${items[0].id}`}
                                position={[items[0].coords.lat, items[0].coords.lon]}
                                draggable={canDragMarkers}
                                eventHandlers={canDragMarkers ? {
                                    dragend: (e) => {
                                        const pos = e.target.getLatLng();
                                        onUpdateCoords([items[0].id], { lat: pos.lat, lon: pos.lng });
                                    }
                                } : undefined}
                                icon={createPinIcon({
                                    label: 'P',
                                    color: getMarkerColor('start'),
                                    size: 30,
                                    isFocused: manualFocusId === String(items[0].id)
                                })}
                            >
                                <Popup>
                                    <div className="map-popup">
                                        <strong className="map-popup-title" style={{ color: getMarkerColor('start') }}>Ponto de partida</strong>
                                        <p className="map-popup-addr">{items[0].displayAddress || items[0].address}</p>
                                    </div>
                                </Popup>
                            </Marker>
                        )}
                        {groupedStops.map((stop, groupIdx) => {
                            const markerColor = getMarkerColor(stop.status);
                            const isNext = stop.status === 'next';
                            const isDestination = isRouteActive && !roundTrip && groupIdx === groupedStops.length - 1;
                            const isFocused = stop.packages.some((pkg) => String(pkg.id) === manualFocusId);
                            const pendingPackages = stop.packages.filter(
                                (pkg) => (stopStatuses[String(pkg.id)] || 'pending') === 'pending'
                            );
                            return (
                                <Marker
                                    key={stop.id}
                                    position={[stop.markerItem.coords.lat, stop.markerItem.coords.lon]}
                                    draggable={canDragMarkers}
                                    eventHandlers={canDragMarkers ? {
                                        dragend: (e) => {
                                            const pos = e.target.getLatLng();
                                            onUpdateCoords(stop.packages.map((pkg) => pkg.id), { lat: pos.lat, lon: pos.lng });
                                        }
                                    } : undefined}
                                    icon={createPinIcon({
                                        label: stop.stopOrder,
                                        color: markerColor,
                                        size: isNext || isFocused ? 36 : 30,
                                        isNext,
                                        isFocused,
                                        isDestination
                                    })}
                                >
                                    <Popup>
                                        <div className="map-popup map-popup-wide">
                                            <strong className="map-popup-title tabular-nums" style={{ color: markerColor }}>
                                                Parada {stop.stopOrder} · {stop.packages.length} {stop.packages.length === 1 ? 'pacote' : 'pacotes'}
                                                {isDestination ? ' · Última parada' : ''}
                                            </strong>
                                            <p className="map-popup-addr">{stop.markerItem.displayAddress || stop.markerItem.address}</p>
                                            <p className="map-popup-meta tabular-nums">{pendingPackages.length} {pendingPackages.length === 1 ? 'pacote pendente' : 'pacotes pendentes'}</p>
                                            <div className="map-popup-list">
                                                {(pendingPackages.length ? pendingPackages : stop.packages).map((pkg) =>
                                                    renderPackageCard(pkg, itemIndexById.get(String(pkg.id)) ?? -1, stopStatuses)
                                                )}
                                            </div>
                                            {pendingPackages.length > 0 && pendingPackages.length < stop.packages.length && (
                                                <details className="map-popup-details">
                                                    <summary>Ver todos os pacotes ({stop.packages.length})</summary>
                                                    <div className="map-popup-list">
                                                        {stop.packages.map((pkg) =>
                                                            renderPackageCard(pkg, itemIndexById.get(String(pkg.id)) ?? -1, stopStatuses, 'all-')
                                                        )}
                                                    </div>
                                                </details>
                                            )}
                                            <StopPopupActions
                                                navItem={stop.markerItem}
                                                isNext={stop.status === 'next'}
                                                showStatusActions={pendingPackages.length > 0}
                                                onNavigateStop={onNavigateStop}
                                                onMakeStopNext={onMakeStopNext ? () => onMakeStopNext(stop.packages.map((pkg) => pkg.id)) : undefined}
                                                onMarkDone={onMarkStopDone ? () => onMarkStopDone(pendingPackages.map((pkg) => pkg.id)) : undefined}
                                                onRequestFail={onRequestStopFail ? () => onRequestStopFail(pendingPackages.map((pkg) => pkg.id)) : undefined}
                                                onSnapStopToGps={onSnapStopToGps ? () => onSnapStopToGps(stop.packages.map((pkg) => pkg.id)) : undefined}
                                            />
                                        </div>
                                    </Popup>
                                </Marker>
                            );
                        })}
                    </>
                ) : (
                    items.map((item, idx) => {
                        if (!hasValidCoords(item)) return null;
                        const status = idx === 0 ? 'start' : (idx === nextStopIndex ? 'next' : (stopStatuses[String(item.id)] || 'pending'));
                        const isNext = status === 'next';
                        const isDestination = isRouteActive && !roundTrip && idx === items.length - 1 && idx > 0;
                        const isFocused = String(item.id) === manualFocusId;
                        const markerColor = getMarkerColor(status);

                        return (
                            <Marker
                                key={`stop-${item.id}-${idx}`}
                                position={[item.coords.lat, item.coords.lon]}
                                draggable={canDragMarkers}
                                eventHandlers={canDragMarkers ? {
                                    dragend: (e) => {
                                        const pos = e.target.getLatLng();
                                        onUpdateCoords([item.id], { lat: pos.lat, lon: pos.lng });
                                    }
                                } : undefined}
                                icon={createPinIcon({
                                    label: idx === 0 ? 'P' : idx,
                                    color: markerColor,
                                    size: isNext || isFocused ? 36 : 28,
                                    isNext,
                                    isFocused,
                                    isDestination
                                })}
                            >
                                <Popup>
                                    <div className="map-popup">
                                        <strong className="map-popup-title tabular-nums" style={{ color: markerColor }}>
                                            {idx === 0
                                                ? 'Ponto de partida'
                                                : isNext
                                                    ? `Próxima entrega · ${idx}`
                                                    : isDestination
                                                        ? `Última entrega · ${idx}`
                                                        : `Entrega ${idx}`}
                                        </strong>
                                        {item.trackingCode && (
                                            <p className="map-popup-pkg-title tabular-nums">{item.trackingCode}</p>
                                        )}
                                        <p className="map-popup-addr">{item.displayAddress || item.address}</p>
                                        {item.zipCode && <p className="map-popup-meta tabular-nums">CEP {item.zipCode}</p>}
                                        {item.geocodeMeta?.approximate && (
                                            <p className="map-popup-approx">Ponto aproximado — arraste para o lugar certo</p>
                                        )}
                                        {idx > 0 && (
                                            <StopPopupActions
                                                navItem={item}
                                                isNext={idx === nextStopIndex}
                                                showStatusActions={(stopStatuses[String(item.id)] || 'pending') === 'pending'}
                                                onNavigateStop={onNavigateStop}
                                                onMakeStopNext={onMakeStopNext ? () => onMakeStopNext(idx) : undefined}
                                                onMarkDone={onMarkDone ? () => onMarkDone(idx) : undefined}
                                                onRequestFail={onRequestFail ? () => onRequestFail(idx) : undefined}
                                                onSnapStopToGps={onSnapStopToGps ? () => onSnapStopToGps([item.id]) : undefined}
                                            />
                                        )}
                                    </div>
                                </Popup>
                            </Marker>
                        );
                    })
                )}

                {polyline && (
                    <>
                        <Polyline
                            positions={polyline}
                            color={isDarkMode ? '#171310' : '#ffffff'}
                            weight={9}
                            opacity={0.9}
                            lineCap="round"
                            lineJoin="round"
                        />
                        <Polyline
                            positions={polyline}
                            color={isDarkMode ? '#fb923c' : '#c2410c'}
                            weight={5}
                            opacity={0.96}
                            lineCap="round"
                            lineJoin="round"
                        />
                    </>
                )}

                {hasDriverLocation && (
                    <>
                        <Circle
                            center={[driverLocation.lat, driverLocation.lon]}
                            radius={Math.max(15, driverLocation.accuracy || 30)}
                            pathOptions={{
                                color: '#2563eb',
                                fillColor: '#3b82f6',
                                fillOpacity: 0.14,
                                weight: 1,
                                opacity: 0.35
                            }}
                        />
                        <Marker
                            position={[driverLocation.lat, driverLocation.lon]}
                            icon={DRIVER_ICON}
                            zIndexOffset={1000}
                        >
                            <Popup>
                                <div className="map-popup">
                                    <strong className="map-popup-title" style={{ color: '#2563eb' }}>Sua localização</strong>
                                    <p className="map-popup-meta tabular-nums">
                                        Sua posição pode variar uns {Math.round(driverLocation.accuracy || 30)} m
                                    </p>
                                </div>
                            </Popup>
                        </Marker>
                    </>
                )}

                <MapViewportController
                    bounds={coords}
                    focusStop={focusStop}
                    manualFocusStop={manualFocusStop}
                    manualFocusNonce={manualFocusNonce}
                    driverLocation={driverLocation}
                    followMode={followMode}
                    hasBottomOverlay={hasBottomOverlay}
                    recenterNonce={recenterNonce}
                    focusNonce={focusNonce}
                    driverFocusNonce={driverFocusNonce}
                    isVisible={isVisible}
                    onUserDrag={handleUserDrag}
                />
            </MapContainer>

            {items.length === 0 && (
                <div className="map-overlay-card map-overlay-empty">
                    <span className="map-overlay-empty-icon" aria-hidden="true">
                        <MapPin size={18} />
                    </span>
                    <div>
                        <p className="map-overlay-empty-title">Sua rota aparece aqui</p>
                        <p className="map-overlay-empty-sub">Envie a planilha para ver as paradas.</p>
                    </div>
                </div>
            )}

            {isRouteActive && coords.length > 0 && (
                <div className="map-overlay-card map-overlay-legend hide-mobile" aria-label="Resumo e legenda do mapa">
                    {routeSummary && (
                        <div className="map-legend-summary tabular-nums">
                            <strong>{routeSummary}</strong>
                        </div>
                    )}
                    <div className="map-legend-items">
                        <span className="map-legend-item"><i className="legend-dot legend-dot-start" /> Ponto de partida / Entregue</span>
                        <span className="map-legend-item"><i className="legend-dot legend-dot-next" /> Próxima</span>
                        <span className="map-legend-item"><i className="legend-dot legend-dot-pending" /> Pendente</span>
                        <span className="map-legend-item"><i className="legend-dot legend-dot-fail" /> Não entregue</span>
                    </div>
                    {(onOpenAllPoints || (unresolvedCount > 0 && onOpenIssuesFix)) && (
                        <div className="map-legend-actions">
                            {onOpenAllPoints && (
                                <button type="button" className="map-legend-action-btn" onClick={onOpenAllPoints}>
                                    <ExternalLink size={12} aria-hidden="true" /> Google Maps / KML
                                </button>
                            )}
                            {unresolvedCount > 0 && onOpenIssuesFix && (
                                <button type="button" className="map-legend-action-btn map-legend-action-warn" onClick={onOpenIssuesFix}>
                                    Corrigir {unresolvedCount}
                                </button>
                            )}
                        </div>
                    )}
                </div>
            )}

            {isRouteActive && coords.length > 0 && (routeSummary || routeSummaryShort || onOpenAllPoints || unresolvedCount > 0) && (
                <div className="map-mobile-top-bar" aria-label="Resumo rápido da rota no mapa">
                    {(routeSummaryShort || routeSummary) && (
                        <span
                            className="map-overlay-card map-mobile-summary-chip tabular-nums"
                            aria-label={`Faltam ${routeSummaryShort || routeSummary}`}
                        >
                            {routeSummaryShort || routeSummary}
                        </span>
                    )}
                    <div className="map-mobile-top-actions">
                        {unresolvedCount > 0 && onOpenIssuesFix && (
                            <button
                                type="button"
                                className="map-overlay-card map-overlay-ctrl-btn map-overlay-ctrl-warn"
                                onClick={onOpenIssuesFix}
                            >
                                Corrigir {unresolvedCount}
                            </button>
                        )}
                        {onOpenAllPoints && (
                            <button
                                type="button"
                                className="map-overlay-card map-overlay-ctrl-btn"
                                onClick={onOpenAllPoints}
                            >
                                <ExternalLink size={13} aria-hidden="true" />
                                <span>Maps / KML</span>
                            </button>
                        )}
                    </div>
                </div>
            )}

            {(coords.length > 0 || hasDriverLocation) && (
                <div className="map-overlay-controls">
                    {hasDriverLocation && (
                        <button
                            type="button"
                            className={`map-overlay-card map-overlay-ctrl-btn ${followMode === 'driver' ? 'map-overlay-ctrl-active' : ''}`}
                            onClick={() => {
                                setManualModeState({ mode: 'driver', forFocusId: currentFocusId });
                                setDriverFocusNonce((n) => n + 1);
                            }}
                            title="Mostrar onde eu estou"
                            aria-label="Mostrar onde eu estou"
                            aria-pressed={followMode === 'driver'}
                        >
                            <LocateFixed size={20} aria-hidden="true" />
                            <span className="map-ctrl-label">Onde estou</span>
                        </button>
                    )}
                    {hasFocusTarget && (
                        <button
                            type="button"
                            className={`map-overlay-card map-overlay-ctrl-btn ${followDelivery ? 'map-overlay-ctrl-active' : ''}`}
                            onClick={() => {
                                setManualModeState({ mode: 'delivery', forFocusId: currentFocusId });
                                setFocusNonce((n) => n + 1);
                            }}
                            title="Aproximar da entrega atual"
                            aria-label="Aproximar da entrega atual"
                            aria-pressed={followDelivery}
                        >
                            <Crosshair size={20} aria-hidden="true" />
                            <span className="map-ctrl-label">Entrega atual</span>
                        </button>
                    )}
                    {coords.length > 0 && (
                        <button
                            type="button"
                            className={`map-overlay-card map-overlay-ctrl-btn ${followMode === 'route' && hasFocusTarget ? 'map-overlay-ctrl-active' : ''}`}
                            onClick={() => {
                                setManualModeState({ mode: 'route', forFocusId: currentFocusId });
                                setRecenterNonce((n) => n + 1);
                            }}
                            title="Ver toda a rota no mapa"
                            aria-label="Ver toda a rota no mapa"
                            aria-pressed={followMode === 'route'}
                        >
                            {hasFocusTarget ? <Maximize2 size={20} aria-hidden="true" /> : <LocateFixed size={20} aria-hidden="true" />}
                            <span className="map-ctrl-label">{hasFocusTarget ? 'Rota toda' : 'Centralizar'}</span>
                        </button>
                    )}
                </div>
            )}

            <button
                type="button"
                className="map-overlay-card map-overlay-provider hide-mobile"
                onClick={handleCycleProvider}
                title="Trocar o mapa"
                aria-label={`Trocar o mapa (atual: ${providerDisplayName})`}
            >
                Mapa: {providerDisplayName} ↻
            </button>

            {showSlowTileHint && (
                <div className="map-overlay-card map-overlay-warning">
                    <p>O mapa está demorando para carregar.</p>
                    <button type="button" className="chip-btn" onClick={handleCycleProvider}>
                        Trocar de mapa
                    </button>
                </div>
            )}
        </div>
    );
};

export default React.memo(MapView);
