import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, Circle, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Check, Crosshair, LocateFixed, Maximize2, Navigation, Play, X } from 'lucide-react';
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
                    <Navigation size={12} /> Navegar
                </button>
            )}
            {!isNext && onMakeStopNext && (
                <button
                    type="button"
                    className="map-popup-btn"
                    onClick={runAndClose(onMakeStopNext)}
                >
                    <Play size={12} /> Ir agora
                </button>
            )}
            {showStatusActions && onMarkDone && (
                <button
                    type="button"
                    className="map-popup-btn map-popup-btn-success"
                    onClick={runAndClose(onMarkDone)}
                >
                    <Check size={12} /> Entregue
                </button>
            )}
            {showStatusActions && onRequestFail && (
                <button
                    type="button"
                    className="map-popup-btn map-popup-btn-danger"
                    onClick={runAndClose(onRequestFail)}
                >
                    <X size={12} /> Falha
                </button>
            )}
            {onSnapStopToGps && (
                <button
                    type="button"
                    className="map-popup-btn map-popup-btn-full"
                    onClick={runAndClose(onSnapStopToGps)}
                >
                    <Crosshair size={12} /> Corrigir pino pelo meu GPS
                </button>
            )}
        </div>
    );
}

function MapViewportController({
    bounds,
    focusStop,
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

    useEffect(() => {
        if (!onUserDrag) return undefined;
        const handleDrag = () => onUserDrag();
        map.on('dragstart', handleDrag);
        return () => {
            map.off('dragstart', handleDrag);
        };
    }, [map, onUserDrag]);

    useEffect(() => {
        if (!isVisible || !driverFocusNonce || driverFocusNonce === lastDriverNonceRef.current) return;
        if (!driverLocation || !Number.isFinite(driverLocation.lat) || !Number.isFinite(driverLocation.lon)) return;
        lastDriverNonceRef.current = driverFocusNonce;
        try {
            const zoom = 17;
            const targetLatLng = L.latLng(driverLocation.lat, driverLocation.lon);
            if (hasBottomOverlay) {
                const projected = map.project(targetLatLng, zoom);
                const shifted = map.unproject(projected.add([0, 95]), zoom);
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
                    const shifted = map.unproject(projected.add([0, 105]), zoom);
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
            const boundsKey = `${bounds.length}|${bounds[0][0].toFixed(4)},${bounds[0][1].toFixed(4)}|${recenterNonce}`;
            if (boundsKey === lastBoundsKeyRef.current && recenterNonce === 0) return;
            lastBoundsKeyRef.current = boundsKey;
            try {
                map.fitBounds(bounds, {
                    paddingTopLeft: [36, 36],
                    paddingBottomRight: [36, hasBottomOverlay ? 210 : 36]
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

const createPinIcon = ({ label, color, size, isNext = false }) => {
    const safeLabel = String(label ?? '').replace(/[<>&"']/g, '').slice(0, 6);
    const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(String(color || '')) ? color : '#1d4ed8';
    const cacheKey = `${safeLabel}|${safeColor}|${size}|${isNext ? 1 : 0}`;
    if (PIN_ICON_CACHE.has(cacheKey)) {
        return PIN_ICON_CACHE.get(cacheKey);
    }
    const ring = isNext
        ? '0 0 0 5px rgba(217, 119, 6, 0.28), 0 3px 8px rgba(0, 0, 0, 0.32)'
        : '0 2px 6px rgba(0, 0, 0, 0.28)';
    const icon = L.divIcon({
        className: 'custom-div-icon',
        html: `<div class="${isNext ? 'map-pin-next' : ''}" style="background:${safeColor};color:#fff;width:${size}px;height:${size}px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-family:Manrope,system-ui,sans-serif;font-variant-numeric:tabular-nums;font-weight:800;font-size:${isNext ? 13 : 11}px;border:2.5px solid #fff;box-shadow:${ring};">${safeLabel}</div>`,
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
    if (status === 'start' || status === 'done') return '#059669';
    if (status === 'failed') return '#dc2626';
    if (status === 'next') return '#d97706';
    return '#1d4ed8';
};

const renderPackageCard = (pkg, pkgIdx, stopStatuses, keyPrefix = '') => {
    const pkgStatus = stopStatuses[String(pkg.id)] || 'pending';
    const pkgLabel = pkgStatus === 'done' ? 'Entregue' : pkgStatus === 'failed' ? 'Não entregue' : 'Pendente';
    return (
        <div key={`${keyPrefix}${pkg.id}`} className="map-popup-pkg">
            <p className="map-popup-pkg-title tabular-nums">
                #{pkgIdx + 1}{pkg.trackingCode ? ` · ${pkg.trackingCode}` : ''}
            </p>
            <p className="map-popup-pkg-addr">{pkg.displayAddress || pkg.address}</p>
            {pkg.zipCode && <p className="map-popup-meta tabular-nums">CEP {pkg.zipCode}</p>}
            {pkg.observation && <p className="map-popup-meta">Ref.: {pkg.observation}</p>}
            {pkg.geocodeMeta?.approximate && (
                <p className="map-popup-approx">Pino aproximado — arraste para ajustar</p>
            )}
            <p className="map-popup-meta">Status: {pkgLabel}</p>
        </div>
    );
};

const MapView = ({
    items,
    routeGeometry,
    stopStatuses = {},
    nextStopIndex = -1,
    focusStop = null,
    driverLocation = null,
    isRouteActive = false,
    hasBottomOverlay = false,
    deliveryCountMode = 'packages',
    isVisible = true,
    isDarkMode = false,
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
    const [hasLoadedTile, setHasLoadedTile] = useState(false);
    const [showSlowTileHint, setShowSlowTileHint] = useState(false);

    useEffect(() => {
        if (hasLoadedTile) {
            setShowSlowTileHint(false);
            return undefined;
        }
        const timer = setTimeout(() => setShowSlowTileHint(true), 2500);
        return () => clearTimeout(timer);
    }, [hasLoadedTile, providerIdx]);
    const [recenterNonce, setRecenterNonce] = useState(0);
    const [focusNonce, setFocusNonce] = useState(0);
    const [driverFocusNonce, setDriverFocusNonce] = useState(0);
    const [manualModeState, setManualModeState] = useState({ mode: 'auto', forFocusId: null });
    const tileErrorCountRef = useRef(0);
    const autoCycledProvidersRef = useRef(0);

    const currentFocusId = isRouteActive && hasValidCoords(focusStop) ? String(focusStop.id) : null;
    const hasFocusTarget = Boolean(currentFocusId);
    const hasDriverLocation = Boolean(
        driverLocation && Number.isFinite(driverLocation.lat) && Number.isFinite(driverLocation.lon)
    );
    const followMode = manualModeState.forFocusId === currentFocusId && manualModeState.mode !== 'auto'
        ? manualModeState.mode
        : (hasFocusTarget ? 'delivery' : 'route');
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
        setHasLoadedTile(false);
        setProviderIdx((idx) => (idx + 1) % TILE_PROVIDERS.length);
    };

    const handleTileError = () => {
        tileErrorCountRef.current += 1;
        if (tileErrorCountRef.current < 8) return;
        if (autoCycledProvidersRef.current >= TILE_PROVIDERS.length - 1) return;
        autoCycledProvidersRef.current += 1;
        tileErrorCountRef.current = 0;
        setHasLoadedTile(false);
        setProviderIdx((idx) => (idx + 1) % TILE_PROVIDERS.length);
    };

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
                        tileload: () => setHasLoadedTile(true)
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
                                icon={createPinIcon({ label: 'S', color: getMarkerColor('start'), size: 28 })}
                            >
                                <Popup>
                                    <div className="map-popup">
                                        <strong className="map-popup-title" style={{ color: getMarkerColor('start') }}>Partida</strong>
                                        <p className="map-popup-addr">{items[0].displayAddress || items[0].address}</p>
                                    </div>
                                </Popup>
                            </Marker>
                        )}
                        {groupedStops.map((stop) => {
                            const markerColor = getMarkerColor(stop.status);
                            const isNext = stop.status === 'next';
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
                                        size: isNext ? 34 : 28,
                                        isNext
                                    })}
                                >
                                    <Popup>
                                        <div className="map-popup map-popup-wide">
                                            <strong className="map-popup-title tabular-nums" style={{ color: markerColor }}>
                                                Parada {stop.stopOrder} · {stop.packages.length} pacote(s)
                                            </strong>
                                            <p className="map-popup-addr">{stop.markerItem.displayAddress || stop.markerItem.address}</p>
                                            <p className="map-popup-meta tabular-nums">Pendentes: {pendingPackages.length}</p>
                                            <div className="map-popup-list">
                                                {(pendingPackages.length ? pendingPackages : stop.packages).map((pkg) =>
                                                    renderPackageCard(pkg, itemIndexById.get(String(pkg.id)) ?? -1, stopStatuses)
                                                )}
                                            </div>
                                            {pendingPackages.length > 0 && pendingPackages.length < stop.packages.length && (
                                                <details className="map-popup-details">
                                                    <summary>Ver todos ({stop.packages.length})</summary>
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
                                    label: idx + 1,
                                    color: markerColor,
                                    size: isNext ? 34 : 26,
                                    isNext
                                })}
                            >
                                <Popup>
                                    <div className="map-popup">
                                        <strong className="map-popup-title tabular-nums" style={{ color: markerColor }}>
                                            {idx === 0 ? 'Partida' : isNext ? `Próxima · #${idx + 1}` : `Entrega #${idx + 1}`}
                                        </strong>
                                        {item.trackingCode && (
                                            <p className="map-popup-pkg-title tabular-nums">{item.trackingCode}</p>
                                        )}
                                        <p className="map-popup-addr">{item.displayAddress || item.address}</p>
                                        {item.zipCode && <p className="map-popup-meta tabular-nums">CEP {item.zipCode}</p>}
                                        {item.geocodeMeta?.approximate && (
                                            <p className="map-popup-approx">Pino aproximado — arraste para ajustar</p>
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
                            color={isDarkMode ? '#0c0f14' : '#ffffff'}
                            weight={7}
                            opacity={0.85}
                            lineCap="round"
                            lineJoin="round"
                        />
                        <Polyline
                            positions={polyline}
                            color={isDarkMode ? '#60a5fa' : '#1d4ed8'}
                            weight={4}
                            opacity={0.95}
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
                                fillOpacity: 0.12,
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
                                    <strong className="map-popup-title" style={{ color: '#1d4ed8' }}>Sua localização</strong>
                                    <p className="map-popup-meta tabular-nums">
                                        Precisão ~{driverLocation.accuracy || 30} m
                                    </p>
                                </div>
                            </Popup>
                        </Marker>
                    </>
                )}

                <MapViewportController
                    bounds={coords}
                    focusStop={focusStop}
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
                    <p>O trajeto aparecerá aqui após importar a planilha.</p>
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
                            title="Centralizar na minha localização"
                            aria-label="Centralizar na minha localização"
                        >
                            <LocateFixed size={14} aria-hidden="true" />
                            <span>Eu</span>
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
                            title="Dar zoom na entrega atual"
                            aria-label="Dar zoom na entrega atual"
                        >
                            <Crosshair size={14} aria-hidden="true" />
                            <span>Entrega</span>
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
                        >
                            {hasFocusTarget ? <Maximize2 size={14} aria-hidden="true" /> : <LocateFixed size={14} aria-hidden="true" />}
                            <span>{hasFocusTarget ? 'Rota' : 'Centralizar'}</span>
                        </button>
                    )}
                </div>
            )}

            <button
                type="button"
                className="map-overlay-card map-overlay-provider hide-mobile"
                onClick={handleCycleProvider}
                title="Clique para trocar o mapa base"
                aria-label={`Mapa base atual: ${providerDisplayName}. Clique para trocar.`}
            >
                Mapa: {providerDisplayName} ↻
            </button>

            {!hasLoadedTile && showSlowTileHint && (
                <div className="map-overlay-card map-overlay-warning">
                    <p>Carregando mapa...</p>
                    <button type="button" className="chip-btn" onClick={handleCycleProvider}>
                        Trocar mapa
                    </button>
                </div>
            )}
        </div>
    );
};

export default React.memo(MapView);
