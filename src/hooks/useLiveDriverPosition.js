import { useEffect, useState } from 'react';

export const useLiveDriverPosition = (enabled) => {
    const [position, setPosition] = useState(null);

    useEffect(() => {
        if (!enabled || typeof navigator === 'undefined' || !navigator.geolocation) {
            return undefined;
        }

        const watchId = navigator.geolocation.watchPosition(
            (pos) => {
                const lat = Number(pos.coords.latitude);
                const lon = Number(pos.coords.longitude);
                const accuracy = Number(pos.coords.accuracy);
                if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
                setPosition({
                    lat: Number(lat.toFixed(6)),
                    lon: Number(lon.toFixed(6)),
                    accuracy: Number.isFinite(accuracy) ? Math.min(Math.round(accuracy), 250) : 30
                });
            },
            () => {
                // Keep last known position or silent fallback when GPS permission is denied/unavailable
            },
            {
                enableHighAccuracy: true,
                maximumAge: 10000,
                timeout: 15000
            }
        );

        return () => {
            navigator.geolocation.clearWatch(watchId);
        };
    }, [enabled]);

    return position;
};
