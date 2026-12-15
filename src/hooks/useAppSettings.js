import { useEffect, useState } from 'react';

const GEOCODE_MODE_KEY = 'rota_mestra_geocode_mode_v1';
const FUEL_CONFIG_KEY = 'rota_mestra_fuel_config_v1';
const NAV_APP_KEY = 'rota_mestra_nav_app_v1';
const MAPS_NAV_MODE_KEY = 'rota_mestra_maps_nav_mode_v1';
const CONFIRM_MODE_KEY = 'rota_mestra_confirm_mode_v2';
const KEEP_SCREEN_AWAKE_KEY = 'rota_mestra_keep_screen_awake_v1';
const SERVICE_MINUTES_KEY = 'rota_mestra_service_min_v1';
const TEAM_CODE_KEY = 'rota_mestra_team_code_v1';

const readStorage = (key, fallback = null) => {
    if (typeof window === 'undefined') return fallback;
    try {
        const val = localStorage.getItem(key);
        return val === null ? fallback : val;
    } catch {
        return fallback;
    }
};

const writeStorage = (key, value) => {
    try {
        localStorage.setItem(key, String(value));
    } catch {
        // noop
    }
};

const readFuelConfig = () => {
    const raw = readStorage(FUEL_CONFIG_KEY, '');
    if (!raw) return { fuelPrice: '5.80', autonomy: '12' };
    try {
        const parsed = JSON.parse(raw);
        return {
            fuelPrice: String(parsed?.fuelPrice ?? '5.80'),
            autonomy: String(parsed?.autonomy ?? '12')
        };
    } catch {
        return { fuelPrice: '5.80', autonomy: '12' };
    }
};

export const useAppSettings = () => {
    const [fuelConfig, setFuelConfig] = useState(readFuelConfig);
    const [isDarkMode, setIsDarkMode] = useState(() => readStorage('theme') === 'dark');
    const [geocodeMode, setGeocodeMode] = useState(() => (readStorage(GEOCODE_MODE_KEY) === 'accurate' ? 'accurate' : 'fast'));
    const [navApp, setNavApp] = useState(() => (readStorage(NAV_APP_KEY) === 'waze' ? 'waze' : 'maps'));
    const [mapsNavMode, setMapsNavMode] = useState(() => (readStorage(MAPS_NAV_MODE_KEY) === 'block' ? 'block' : 'single'));
    const [confirmMode, setConfirmMode] = useState(() => (readStorage(CONFIRM_MODE_KEY) === 'swipe' ? 'swipe' : 'tap'));
    const [keepScreenAwake, setKeepScreenAwake] = useState(() => readStorage(KEEP_SCREEN_AWAKE_KEY) !== 'false');
    const [serviceMinutesPerStop, setServiceMinutesPerStop] = useState(() => {
        const parsed = Number.parseInt(String(readStorage(SERVICE_MINUTES_KEY, '2')), 10);
        return Number.isFinite(parsed) && parsed >= 0 && parsed <= 20 ? parsed : 2;
    });
    const [teamCode, setTeamCode] = useState(() => String(readStorage(TEAM_CODE_KEY, '') || ''));

    const fuelPriceNum = Number.parseFloat(String(fuelConfig.fuelPrice).replace(',', '.'));
    const autonomyNum = Number.parseFloat(String(fuelConfig.autonomy).replace(',', '.'));
    const effectiveFuelPrice = Number.isFinite(fuelPriceNum) && fuelPriceNum > 0 ? fuelPriceNum : 5.8;
    const effectiveAutonomy = Number.isFinite(autonomyNum) && autonomyNum > 0 ? autonomyNum : 12;

    useEffect(() => {
        document.documentElement.setAttribute('data-theme', isDarkMode ? 'dark' : 'light');
    }, [isDarkMode]);

    useEffect(() => { writeStorage(FUEL_CONFIG_KEY, JSON.stringify(fuelConfig)); }, [fuelConfig]);
    useEffect(() => { writeStorage(NAV_APP_KEY, navApp); }, [navApp]);
    useEffect(() => { writeStorage(MAPS_NAV_MODE_KEY, mapsNavMode); }, [mapsNavMode]);
    useEffect(() => { writeStorage(CONFIRM_MODE_KEY, confirmMode); }, [confirmMode]);
    useEffect(() => { writeStorage(KEEP_SCREEN_AWAKE_KEY, keepScreenAwake); }, [keepScreenAwake]);
    useEffect(() => { writeStorage(GEOCODE_MODE_KEY, geocodeMode); }, [geocodeMode]);
    useEffect(() => { writeStorage(SERVICE_MINUTES_KEY, serviceMinutesPerStop); }, [serviceMinutesPerStop]);
    useEffect(() => { writeStorage(TEAM_CODE_KEY, teamCode.trim()); }, [teamCode]);

    const toggleTheme = () => {
        setIsDarkMode((prev) => {
            const next = !prev;
            writeStorage('theme', next ? 'dark' : 'light');
            return next;
        });
    };

    return {
        fuelConfig,
        setFuelConfig,
        effectiveFuelPrice,
        effectiveAutonomy,
        isDarkMode,
        toggleTheme,
        geocodeMode,
        setGeocodeMode,
        navApp,
        setNavApp,
        mapsNavMode,
        setMapsNavMode,
        confirmMode,
        setConfirmMode,
        keepScreenAwake,
        setKeepScreenAwake,
        serviceMinutesPerStop,
        setServiceMinutesPerStop,
        teamCode,
        setTeamCode
    };
};
