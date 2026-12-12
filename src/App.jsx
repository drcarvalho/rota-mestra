import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense, lazy } from 'react';
import {
  Play, RefreshCw, Navigation, Crosshair, Map as MapIcon,
  Truck, LayoutGrid, Settings as SettingsIcon, History,
  Sun, Moon, Check, RotateCcw,
  ChevronDown, ChevronUp, ChevronRight, Bookmark, List, BarChart2, Clock
} from 'lucide-react';

import { parseFile, inspectFileColumns } from './utils/fileParser';
import { geocodeBatch, clearGeocodeCache, saveManualPin } from './utils/geocoding';
import { optimizeRoute } from './utils/optimizer';
import { cleanOptimizationItems } from './utils/routeCleanup';
import { buildStopGroups } from './utils/stopGrouping';
import { exportEnrichedExcel } from './utils/cacheExport';
import {
  hasValidCoords,
  pluralize,
  buildSingleStopGoogleMapsUrl,
  buildSingleStopWazeUrl,
  buildPendingGoogleMapsBlocks
} from './utils/navigation';
import { removeIdbItem } from './utils/idbStorage';
import { handleTabListKeyDown } from './utils/a11y';

import FileUploader from './components/FileUploader';
import Button from './components/ui/Button';
import { useWorkspacePersistence, useRouteHistory } from './hooks/useRoutePersistence';
import { useDeliveryExecution, buildInitialStopStatuses } from './hooks/useDeliveryExecution';
import { usePwaInstall } from './hooks/usePwaInstall';
import { useWakeLock } from './hooks/useWakeLock';

const MapView = lazy(() => import('./components/MapView'));
const RouteDetails = lazy(() => import('./components/RouteDetails'));
const HistoryPanel = lazy(() => import('./components/app/HistoryPanel'));
const SettingsPanel = lazy(() => import('./components/app/SettingsPanel'));
const PlannerPanel = lazy(() => import('./components/app/PlannerPanel'));
const ActiveDeliveryCard = lazy(() => import('./components/app/ActiveDeliveryCard'));
const DriverModeOverlay = lazy(() => import('./components/app/DriverModeOverlay'));
const FailureReasonModal = lazy(() => import('./components/app/FailureReasonModal'));
const ColumnMapperModal = lazy(() => import('./components/app/ColumnMapperModal'));
const ConfirmDialog = lazy(() => import('./components/app/ConfirmDialog'));
const MobileMapHud = lazy(() => import('./components/app/MobileMapHud'));
const RouteSummaryCard = lazy(() => import('./components/app/RouteSummaryCard'));

const WORKSPACE_KEY = 'rota_mestra_v4_elite';
const HISTORY_KEY = 'rota_mestra_v4_history';
const DRIVER_DETAIL_KEY = 'rota_mestra_driver_detail_mode_v1';
const GEOCODE_MODE_KEY = 'rota_mestra_geocode_mode_v1';
const FUEL_CONFIG_KEY = 'rota_mestra_fuel_config_v1';
const NAV_APP_KEY = 'rota_mestra_nav_app_v1';
const MAPS_NAV_MODE_KEY = 'rota_mestra_maps_nav_mode_v1';
const CONFIRM_MODE_KEY = 'rota_mestra_confirm_mode_v1';
const KEEP_SCREEN_AWAKE_KEY = 'rota_mestra_keep_screen_awake_v1';

const PANEL_TABS = [
  { key: 'optimizer', label: 'Início', Icon: LayoutGrid },
  { key: 'history', label: 'Histórico', Icon: History },
  { key: 'settings', label: 'Configurações', Icon: SettingsIcon }
];

const WORKFLOW_STEPS = [
  { step: 1, label: 'Planilha' },
  { step: 2, label: 'Configurar' },
  { step: 3, label: 'Entregar' }
];

const EMPTY_GEOCODE_METRICS = {
  mode: 'fast',
  total: 0,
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

const readFuelConfig = () => {
  if (typeof window === 'undefined') return { fuelPrice: '5.80', autonomy: '12' };
  try {
    const raw = localStorage.getItem(FUEL_CONFIG_KEY);
    if (!raw) return { fuelPrice: '5.80', autonomy: '12' };
    const parsed = JSON.parse(raw);
    return {
      fuelPrice: String(parsed?.fuelPrice ?? '5.80'),
      autonomy: String(parsed?.autonomy ?? '12')
    };
  } catch {
    return { fuelPrice: '5.80', autonomy: '12' };
  }
};

const requestCurrentPosition = () => new Promise((resolve, reject) => {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    reject(new Error('GPS indisponível neste navegador.'));
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (position) => resolve({
      lat: Number(position.coords.latitude.toFixed(6)),
      lon: Number(position.coords.longitude.toFixed(6))
    }),
    (error) => {
      if (error.code === error.PERMISSION_DENIED) {
        reject(new Error('Permissão de localização negada.'));
      } else if (error.code === error.TIMEOUT) {
        reject(new Error('Tempo esgotado ao buscar o GPS.'));
      } else {
        reject(new Error('Não foi possível obter sua localização atual.'));
      }
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
  );
});

function App() {
  const reoptSeqRef = useRef(0);
  const itemsRef = useRef([]);

  const [fuelConfig, setFuelConfig] = useState(readFuelConfig);
  const fuelPriceNum = Number.parseFloat(String(fuelConfig.fuelPrice).replace(',', '.'));
  const autonomyNum = Number.parseFloat(String(fuelConfig.autonomy).replace(',', '.'));
  const effectiveFuelPrice = Number.isFinite(fuelPriceNum) && fuelPriceNum > 0 ? fuelPriceNum : 5.8;
  const effectiveAutonomy = Number.isFinite(autonomyNum) && autonomyNum > 0 ? autonomyNum : 12;

  const [isDarkMode, setIsDarkMode] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState('idle');
  const [progress, setProgress] = useState(0);
  const [routeInfo, setRouteInfo] = useState(null);
  const [roundTrip, setRoundTrip] = useState(false);
  const [startPointId, setStartPointId] = useState(null);
  const [optimizeBy, setOptimizeBy] = useState('distance');
  const [routeProfile, setRouteProfile] = useState('neutral');
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [lastUploadedFile, setLastUploadedFile] = useState(null);
  const [columnInspection, setColumnInspection] = useState(null);
  const [isLocatingGps, setIsLocatingGps] = useState(false);
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth <= 1024 : false);
  const [isOnline, setIsOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [mobileView, setMobileView] = useState('panel');
  const [toast, setToast] = useState(null);
  const [activeTab, setActiveTab] = useState('optimizer');
  const [showRouteSummary, setShowRouteSummary] = useState(false);
  const [showStopList, setShowStopList] = useState(false);
  const [showMoreTools, setShowMoreTools] = useState(false);
  const [showAdvancedConfig, setShowAdvancedConfig] = useState(false);
  const [deliveryCountMode, setDeliveryCountMode] = useState('stops');
  const [operationMode, setOperationMode] = useState(false);
  const [autoReoptimize, setAutoReoptimize] = useState(true);
  const [geocodeMode, setGeocodeMode] = useState(() => {
    if (typeof window === 'undefined') return 'fast';
    try {
      return localStorage.getItem(GEOCODE_MODE_KEY) === 'accurate' ? 'accurate' : 'fast';
    } catch {
      return 'fast';
    }
  });
  const [geocodeMetrics, setGeocodeMetrics] = useState(EMPTY_GEOCODE_METRICS);
  const [geocodeIssues, setGeocodeIssues] = useState([]);
  const [geocodeIssueEdits, setGeocodeIssueEdits] = useState({});
  const [driverDetailMode, setDriverDetailMode] = useState(() => {
    if (typeof window === 'undefined') return 'detailed';
    try {
      return localStorage.getItem(DRIVER_DETAIL_KEY) === 'compact' ? 'compact' : 'detailed';
    } catch {
      return 'detailed';
    }
  });
  const [navApp, setNavApp] = useState(() => {
    if (typeof window === 'undefined') return 'maps';
    try {
      return localStorage.getItem(NAV_APP_KEY) === 'waze' ? 'waze' : 'maps';
    } catch {
      return 'maps';
    }
  });
  const [mapsNavMode, setMapsNavMode] = useState(() => {
    if (typeof window === 'undefined') return 'single';
    try {
      return localStorage.getItem(MAPS_NAV_MODE_KEY) === 'block' ? 'block' : 'single';
    } catch {
      return 'single';
    }
  });
  const [confirmMode, setConfirmMode] = useState(() => {
    if (typeof window === 'undefined') return 'swipe';
    try {
      return localStorage.getItem(CONFIRM_MODE_KEY) === 'tap' ? 'tap' : 'swipe';
    } catch {
      return 'swipe';
    }
  });
  const [keepScreenAwake, setKeepScreenAwake] = useState(() => {
    if (typeof window === 'undefined') return true;
    try {
      return localStorage.getItem(KEEP_SCREEN_AWAKE_KEY) !== 'false';
    } catch {
      return true;
    }
  });

  const { routeHistory, persistHistory } = useRouteHistory(HISTORY_KEY);
  const showToast = useCallback((message, type = 'info', options = {}) => {
    setToast({ message, type, canUndo: Boolean(options.canUndo), id: Date.now() });
  }, []);
  const { isAppInstalled, handleInstallApp } = usePwaInstall((msg, type) => {
    setToast({ message: msg, type, canUndo: false, id: Date.now() });
  });

  const {
    stopStatuses,
    setStopStatuses,
    failureReasons,
    setFailureReasons,
    failureTarget,
    setFailureTarget,
    pendingActions,
    canUndo,
    clearUndoSnapshot,
    handleUndoLastAction,
    resetExecutionState,
    markStatus,
    markStopByItemIds,
    requestFailItem,
    requestFailStop,
    confirmFailureReason,
    postponeFailureTarget,
    handleSkipToEnd,
    handlePostponeStop,
    handleMakeStopNext,
    currentIdx,
    currentItem,
    upcomingStops,
    deliveryStats,
    deliveryProgressPercent,
    canSkipCurrent
  } = useDeliveryExecution({
    items,
    setItems,
    routeInfo,
    setRouteInfo,
    status,
    isOnline,
    autoReoptimize,
    optimizeBy,
    routeProfile,
    reoptSeqRef,
    showToast
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', isDarkMode ? 'dark' : 'light');
  }, [isDarkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(FUEL_CONFIG_KEY, JSON.stringify(fuelConfig));
    } catch {
      // noop
    }
  }, [fuelConfig]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const resizer = () => setIsMobile(window.innerWidth <= 1024);
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('resize', resizer);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('resize', resizer);
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  useWorkspacePersistence({
    storageKey: WORKSPACE_KEY,
    items, routeInfo, roundTrip, startPointId, optimizeBy, routeProfile,
    stopStatuses, failureReasons, status, deliveryCountMode,
    setItems, setRouteInfo, setRoundTrip, setStartPointId, setOptimizeBy, setRouteProfile,
    setStopStatuses, setFailureReasons, setStatus, setDeliveryCountMode
  });

  useEffect(() => {
    if (!operationMode) return;
    if (status !== 'ready') {
      setOperationMode(false);
      return;
    }
    setMobileView('map');
  }, [operationMode, status]);

  useEffect(() => {
    if (!toast) return undefined;
    const duration = toast.canUndo ? 4500 : 2800;
    const timer = setTimeout(() => setToast(null), duration);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    try {
      localStorage.setItem(DRIVER_DETAIL_KEY, driverDetailMode);
    } catch {
      // noop
    }
  }, [driverDetailMode]);

  useEffect(() => {
    try {
      localStorage.setItem(GEOCODE_MODE_KEY, geocodeMode);
    } catch {
      // noop
    }
  }, [geocodeMode]);

  const wakeLockActive = useWakeLock(
    keepScreenAwake && status === 'ready' && (operationMode || (isMobile && mobileView === 'map'))
  );

  useEffect(() => {
    try {
      localStorage.setItem(NAV_APP_KEY, navApp);
    } catch {
      // noop
    }
  }, [navApp]);

  useEffect(() => {
    try {
      localStorage.setItem(MAPS_NAV_MODE_KEY, mapsNavMode);
    } catch {
      // noop
    }
  }, [mapsNavMode]);

  useEffect(() => {
    try {
      localStorage.setItem(CONFIRM_MODE_KEY, confirmMode);
    } catch {
      // noop
    }
  }, [confirmMode]);

  useEffect(() => {
    try {
      localStorage.setItem(KEEP_SCREEN_AWAKE_KEY, String(keepScreenAwake));
    } catch {
      // noop
    }
  }, [keepScreenAwake]);

  const performResetWorkspace = () => {
    reoptSeqRef.current += 1;
    setItems([]);
    setLastUploadedFile(null);
    setColumnInspection(null);
    setStatus('idle');
    setProgress(0);
    setRouteInfo(null);
    setRoundTrip(false);
    setStartPointId(null);
    setOptimizeBy('distance');
    setRouteProfile('neutral');
    setDeliveryCountMode('stops');
    resetExecutionState();
    setGeocodeIssues([]);
    setGeocodeIssueEdits({});
    setShowRouteSummary(false);
    setShowStopList(false);
    setShowMoreTools(false);
    setShowAdvancedConfig(false);
    setOperationMode(false);
    setMobileView('panel');
    try {
      localStorage.removeItem(WORKSPACE_KEY);
    } catch {
      // noop
    }
    void removeIdbItem(WORKSPACE_KEY);
    showToast('Rota limpa.', 'info');
  };

  const resetWorkspace = () => {
    setConfirmDialog({
      title: 'Começar nova rota?',
      message: 'Isso limpa a rota atual carregada neste aparelho.',
      confirmLabel: 'Limpar rota',
      onConfirm: () => {
        setConfirmDialog(null);
        performResetWorkspace();
      }
    });
  };

  const requestClearHistory = () => {
    if (routeHistory.length === 0) return;
    setConfirmDialog({
      title: 'Apagar histórico?',
      message: 'Todas as rotas salvas no histórico serão removidas.',
      confirmLabel: 'Apagar tudo',
      onConfirm: () => {
        setConfirmDialog(null);
        persistHistory([]);
        void removeIdbItem(HISTORY_KEY);
        showToast('Histórico apagado.', 'info');
      }
    });
  };

  const toggleTheme = () => {
    const nextTheme = !isDarkMode ? 'dark' : 'light';
    setIsDarkMode(!isDarkMode);
    try {
      localStorage.setItem('theme', nextTheme);
    } catch {
      // noop
    }
  };

  const handleCopyText = async (text, successMessage = 'Copiado.') => {
    try {
      await navigator.clipboard?.writeText(String(text || ''));
      showToast(successMessage, 'success');
    } catch {
      showToast('Não foi possível copiar.', 'error');
    }
  };

  const loadHistoryEntry = (entry) => {
    reoptSeqRef.current += 1;
    clearUndoSnapshot();
    setItems(entry.items || []);
    setRouteInfo(entry.routeInfo || null);
    setRoundTrip(Boolean(entry.roundTrip));
    setOptimizeBy(entry.optimizeBy === 'duration' ? 'duration' : 'distance');
    setRouteProfile(entry.routeProfile === 'shopee' || entry.routeProfile === 'mercado_livre' ? entry.routeProfile : 'neutral');
    setStartPointId(entry.startPointId ?? null);
    setDeliveryCountMode(entry.deliveryCountMode === 'packages' ? 'packages' : 'stops');
    const restoredStatuses = entry.stopStatuses && typeof entry.stopStatuses === 'object'
      ? entry.stopStatuses
      : buildInitialStopStatuses(entry.items || []);
    resetExecutionState(
      restoredStatuses,
      entry.failureReasons && typeof entry.failureReasons === 'object' ? entry.failureReasons : {}
    );
    setStatus(entry.routeInfo ? 'ready' : 'idle');
    setShowStopList(false);
    setShowMoreTools(false);
    setShowAdvancedConfig(false);
    setOperationMode(false);
    setActiveTab('optimizer');
    if (isMobile) setMobileView('panel');
  };

  const handleDeleteHistoryEntry = (entryId) => {
    persistHistory(routeHistory.filter((entry) => entry.id !== entryId));
    showToast('Rota removida do histórico.', 'info');
  };

  const applyParsedItems = (data, message = 'Planilha carregada.') => {
    clearUndoSnapshot();
    setItems(data);
    if (data.some((item) => item.platform === 'shopee')) setRouteProfile('shopee');
    setStartPointId(null);
    resetExecutionState();
    setRouteInfo(null);
    setShowRouteSummary(false);
    setShowStopList(false);
    setShowMoreTools(false);
    setShowAdvancedConfig(false);
    setOperationMode(false);
    setActiveTab('optimizer');
    setMobileView('panel');
    setGeocodeIssues([]);
    setGeocodeIssueEdits({});
    setStatus('idle');
    showToast(message, 'success');
  };

  const handleUpload = async (file) => {
    try {
      setStatus('uploading');
      setProgress(0);
      setLastUploadedFile(file);
      const data = await parseFile(file);
      if (!Array.isArray(data) || data.length === 0) {
        const inspection = await inspectFileColumns(file);
        setStatus('idle');
        if (inspection.headers.length > 0) {
          setColumnInspection({ ...inspection, fileName: file.name, openedAt: Date.now() });
          showToast('Selecione qual coluna contém o endereço.', 'info');
          return;
        }
        throw new Error('Arquivo sem dados válidos.');
      }
      applyParsedItems(data);
    } catch (err) {
      showToast(err.message, 'error');
      setStatus('idle');
    }
  };

  const handleOpenColumnMapper = async () => {
    if (!lastUploadedFile) return;
    try {
      const inspection = await inspectFileColumns(lastUploadedFile);
      if (inspection.headers.length === 0) {
        showToast('Não há colunas disponíveis para mapear.', 'info');
        return;
      }
      setColumnInspection({ ...inspection, fileName: lastUploadedFile.name, openedAt: Date.now() });
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleApplyColumnMapping = async (mapping) => {
    if (!lastUploadedFile) {
      setColumnInspection(null);
      return;
    }
    try {
      setColumnInspection(null);
      setStatus('uploading');
      const data = await parseFile(lastUploadedFile, mapping);
      if (!Array.isArray(data) || data.length === 0) {
        throw new Error('Nenhum endereço válido encontrado com esse mapeamento.');
      }
      applyParsedItems(data, `Colunas aplicadas (${data.length} registros).`);
    } catch (err) {
      showToast(err.message, 'error');
      setStatus('idle');
    }
  };

  const handleUseGpsStart = async () => {
    if (isLocatingGps) return;
    setIsLocatingGps(true);
    try {
      const coords = await requestCurrentPosition();
      const gpsItem = {
        id: 'gps-origin',
        label: 'Minha localização (GPS)',
        address: `Minha localização atual (${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)})`,
        displayAddress: 'Minha localização atual (GPS)',
        coords,
        status: 'success',
        cacheStatus: 'GPS',
        geocodeMeta: { strategy: 'gps', precision: 'exact', approximate: false },
        hasStreetNumber: true,
        priorityWeight: 1
      };
      setItems((prev) => [gpsItem, ...prev.filter((item) => String(item.id) !== 'gps-origin')]);
      setStartPointId('gps-origin');
      showToast('Partida definida pela sua localização GPS.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setIsLocatingGps(false);
    }
  };

  const handleReoptimizeFromGps = async () => {
    if (isLocatingGps || status !== 'ready') return;
    const pendingItems = items.filter((item, idx) => idx > 0 && !isStopResolved(stopStatuses[String(item.id)]) && hasValidCoords(item));
    if (pendingItems.length < 2) {
      showToast('É preciso ter pelo menos 2 entregas pendentes para reotimizar.', 'info');
      return;
    }
    setIsLocatingGps(true);
    const seq = ++reoptSeqRef.current;
    try {
      const coords = await requestCurrentPosition();
      const gpsAnchor = {
        id: 'gps-reopt-anchor',
        label: 'GPS atual',
        address: `GPS (${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)})`,
        displayAddress: 'Minha localização atual (GPS)',
        coords
      };
      const resolvedItems = items.filter((item, idx) => idx === 0 || isStopResolved(stopStatuses[String(item.id)]));
      const optimized = await optimizeRoute([gpsAnchor, ...pendingItems], {
        roundTrip,
        startIndex: 0,
        optimizeBy,
        routeProfile
      });
      if (seq !== reoptSeqRef.current) return;
      setItems([...resolvedItems, ...optimized.orderedItems.slice(1)]);
      setRouteInfo((prev) => ({
        ...prev,
        geometry: optimized.geometry || prev?.geometry || null,
        distance: optimized.distance,
        duration: optimized.duration,
        meta: { ...(prev?.meta || {}), liveReoptimized: true, reoptimizedFromGps: true }
      }));
      showToast('Restantes reotimizadas a partir do seu GPS.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setIsLocatingGps(false);
    }
  };

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const handleUpdateStopCoords = useCallback((itemIds, nextCoords) => {
    const idSet = new Set((itemIds || []).map((id) => String(id)));
    if (idSet.size === 0 || !nextCoords) return;
    const affectedItems = itemsRef.current.filter((item) => idSet.has(String(item.id)));
    setItems((prev) => prev.map((item) => (
      idSet.has(String(item.id))
        ? {
            ...item,
            coords: { lat: nextCoords.lat, lon: nextCoords.lon },
            cacheStatus: 'MANUAL',
            geocodeMeta: { ...(item.geocodeMeta || {}), strategy: 'manual', precision: 'manual', approximate: false },
            status: 'success'
          }
        : item
    )));
    if (affectedItems.length > 0) {
      Promise.all(affectedItems.map((item) => saveManualPin(item, nextCoords)))
        .then((results) => {
          setToast({
            message: results.some(Boolean)
              ? 'Pino salvo e compartilhado no cache da equipe.'
              : 'Posição ajustada neste aparelho.',
            type: 'info',
            canUndo: false,
            id: Date.now()
          });
        })
        .catch(() => {
          setToast({ message: 'Posição do marcador ajustada.', type: 'info', canUndo: false, id: Date.now() });
        });
    }
  }, []);

  const handleSnapStopToCurrentGps = useCallback(async (itemIds) => {
    if (isLocatingGps || !Array.isArray(itemIds) || itemIds.length === 0) return;
    setIsLocatingGps(true);
    try {
      const coords = await requestCurrentPosition();
      handleUpdateStopCoords(itemIds, coords);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setIsLocatingGps(false);
    }
  }, [isLocatingGps, handleUpdateStopCoords, showToast]);

  const handleRemoveGeocodeIssue = (issueId) => {
    const idStr = String(issueId);
    setItems((prev) => prev.filter((item) => String(item.id) !== idStr));
    setGeocodeIssues((prev) => prev.filter((issue) => String(issue.id) !== idStr));
    setGeocodeIssueEdits((prev) => {
      const next = { ...prev };
      delete next[idStr];
      return next;
    });
    showToast('Entrega removida da rota.', 'info');
  };

  const handleMarkItemByIdDone = (itemId) => {
    const idx = items.findIndex((item) => String(item.id) === String(itemId));
    if (idx > 0) markStatus(idx, 'done');
  };

  const handleRequestItemByIdFail = (itemId) => {
    const idx = items.findIndex((item) => String(item.id) === String(itemId));
    if (idx > 0) requestFailItem(idx);
  };

  const applyGeocodeIssueEdits = (shouldReoptimize = false) => {
    if (!geocodeIssues.length) return;
    const updates = new Map();
    geocodeIssues.forEach((issue) => {
      const nextAddress = String(geocodeIssueEdits[String(issue.id)] ?? issue.address).trim();
      if (nextAddress && nextAddress !== issue.address) {
        updates.set(String(issue.id), nextAddress);
      }
    });
    if (updates.size === 0) {
      if (shouldReoptimize) {
        void startOptimization();
      } else {
        showToast('Edite ao menos um endereço para atualizar.', 'info');
      }
      return;
    }
    const nextItems = items.map((item) => (
      updates.has(String(item.id))
        ? {
            ...item,
            address: updates.get(String(item.id)),
            displayAddress: updates.get(String(item.id)),
            streetAddress: null,
            neighborhood: null,
            city: null,
            state: null,
            zipCode: null,
            hasStreetNumber: undefined,
            isSpecialZip: false,
            isGenericZip: false,
            coords: null,
            status: 'pending'
          }
        : item
    ));
    setItems(nextItems);
    setGeocodeIssues((prev) => prev.map((issue) => (
      updates.has(String(issue.id))
        ? { ...issue, address: updates.get(String(issue.id)) }
        : issue
    )));
    if (shouldReoptimize) {
      void startOptimization(nextItems);
    } else {
      showToast(`${updates.size} endereço(s) atualizado(s). Otimize novamente.`, 'success');
    }
  };

  const handleExportDiagnosticExcel = async () => {
    try {
      const count = await exportEnrichedExcel(items, stopStatuses, { unresolvedItems: geocodeIssues, failureReasons });
      showToast(`Excel salvo (${count} registros).`, 'success');
    } catch {
      showToast('Não foi possível exportar o Excel.', 'error');
    }
  };

  const startOptimization = async (itemsOverride = null) => {
    const sourceItems = Array.isArray(itemsOverride) ? itemsOverride : items;
    if (!sourceItems.length) return;
    if (status === 'geocoding' || status === 'optimizing' || status === 'uploading') return;
    reoptSeqRef.current += 1;
    clearUndoSnapshot();
    setProgress(0);
    setStatus('geocoding');
    setGeocodeMetrics({ ...EMPTY_GEOCODE_METRICS, mode: geocodeMode, total: sourceItems.length });
    let optimizeProgressTimer = null;
    try {
      const geo = await geocodeBatch(sourceItems, (c, t) => {
        const geocodeProgress = t > 0 ? Math.round((c / t) * 80) : 0;
        setProgress(Math.max(0, Math.min(80, geocodeProgress)));
      }, {
        mode: geocodeMode,
        onMetrics: (metrics) => setGeocodeMetrics(metrics)
      });
      const unresolvedItems = geo.filter((item) => item.status === 'error').map((item) => ({
        ...item,
        observation: item.observation || ''
      }));
      setGeocodeIssues(unresolvedItems);
      setGeocodeIssueEdits(Object.fromEntries(unresolvedItems.map((issue) => [String(issue.id), issue.address])));
      const approximateCount = geo.filter((item) => item.status === 'success' && item.geocodeMeta?.approximate).length;
      const notices = [];
      if (unresolvedItems.length > 0) {
        notices.push(`${unresolvedItems.length} não localizado(s)`);
      } else if (approximateCount > 0) {
        notices.push(`${approximateCount} pino(s) aproximado(s)`);
      }
      const validItemsRaw = geo.filter((item) => item.status === 'success' && hasValidCoords(item));
      if (!validItemsRaw.length) throw new Error('Não foi possível localizar os endereços da planilha.');
      const cleaned = cleanOptimizationItems(validItemsRaw);
      const validItems = cleaned.items;
      if (cleaned.removedDuplicates > 0) notices.push(`${cleaned.removedDuplicates} duplicidade(s) removida(s)`);
      if (cleaned.removedOutliers > 0) notices.push(`${cleaned.removedOutliers} ponto(s) distante(s) removido(s)`);
      if (validItems.length < 2) throw new Error('Não há pontos suficientes para otimizar após validação.');

      setStatus('optimizing');
      setProgress((prev) => Math.max(prev, 82));
      optimizeProgressTimer = setInterval(() => {
        setProgress((prev) => (prev < 97 ? prev + 1 : prev));
      }, 120);

      let res;
      let orderedItems;
      if (deliveryCountMode === 'stops') {
        const chosenStartIdx = startPointId
          ? validItems.findIndex((item) => String(item.id) === String(startPointId))
          : -1;
        const stopSourceItems = chosenStartIdx > 0
          ? [validItems[chosenStartIdx], ...validItems.filter((_, i) => i !== chosenStartIdx)]
          : validItems;
        const startItem = stopSourceItems[0];
        const groups = buildStopGroups(stopSourceItems);
        const stopItems = [
          { ...startItem, id: 'stop-origin', label: 'Início', isOrigin: true },
          ...groups.map((group) => {
            const markerItem = group.items.find(hasValidCoords) || group.items[0];
            return { ...markerItem, id: `stop-${group.key}`, label: `Parada ${group.stopOrder}`, groupKey: group.key };
          })
        ];
        const stopResult = await optimizeRoute(stopItems, { roundTrip, startIndex: 0, optimizeBy, routeProfile });
        const groupsByKey = new Map(groups.map((group) => [group.key, group]));
        orderedItems = stopResult.orderedItems.flatMap((stop) => {
          if (stop.isOrigin) return [startItem];
          return [...(groupsByKey.get(stop.groupKey)?.items || [])];
        });
        res = { ...stopResult, orderedItems };
      } else {
        const sIdx = validItems.findIndex((i) => String(i.id) === String(startPointId));
        res = await optimizeRoute(validItems, { roundTrip, startIndex: sIdx >= 0 ? sIdx : -1, optimizeBy, routeProfile });
        orderedItems = res.orderedItems;
      }

      setProgress(100);
      setItems(orderedItems);
      setRouteInfo(res);
      resetExecutionState(buildInitialStopStatuses(orderedItems));
      setShowRouteSummary(false);
      setShowStopList(false);
      setShowMoreTools(false);
      setShowAdvancedConfig(false);
      setOperationMode(false);
      setStatus('ready');
      if (isMobile) setMobileView('panel');
      const km = Number.isFinite(res?.distance) ? res.distance / 1000 : null;
      const min = Number.isFinite(res?.duration) ? Math.round(res.duration / 60) : null;
      if (km !== null && min !== null) {
        const summaryPrefix = `Rota pronta: ${km.toFixed(1)} km · ${min} min`;
        showToast(notices.length > 0 ? `${summaryPrefix} (${notices.join(', ')})` : summaryPrefix, 'success');
      } else if (notices.length > 0) {
        showToast(notices.join(' · '), 'info');
      }
      void import('canvas-confetti')
        .then(({ default: confetti }) => confetti({ particleCount: 90, spread: 60, origin: { y: 0.72 } }))
        .catch(() => {});
    } catch (err) {
      showToast(err.message, 'error');
      setStatus('idle');
    } finally {
      if (optimizeProgressTimer) clearInterval(optimizeProgressTimer);
    }
  };

  const baselineKm = routeInfo?.baseline?.distance ? routeInfo.baseline.distance / 1000 : null;
  const optimizedKm = routeInfo?.distance ? routeInfo.distance / 1000 : null;
  const baselineMin = routeInfo?.baseline?.duration ? Math.round(routeInfo.baseline.duration / 60) : null;
  const optimizedMin = routeInfo?.duration ? Math.round(routeInfo.duration / 60) : null;
  const savedKm = baselineKm !== null && optimizedKm !== null ? Math.max(0, baselineKm - optimizedKm) : null;
  const savedMin = baselineMin !== null && optimizedMin !== null ? Math.max(0, baselineMin - optimizedMin) : null;
  const estimatedFuelCost = optimizedKm !== null ? (optimizedKm / effectiveAutonomy) * effectiveFuelPrice : null;
  const routeObjectiveLabel = optimizeBy === 'duration' ? 'Menor tempo' : 'Menor distância';
  const routeQuality = (() => {
    if (baselineKm === null || optimizedKm === null || baselineKm <= 0) return null;
    const reductionPercent = ((baselineKm - optimizedKm) / baselineKm) * 100;
    if (reductionPercent >= 20) return { label: `Excelente (−${Math.round(reductionPercent)}%)`, tone: 'success' };
    if (reductionPercent >= 10) return { label: `Muito boa (−${Math.round(reductionPercent)}%)`, tone: 'info' };
    if (reductionPercent >= 3) return { label: `Boa (−${Math.round(reductionPercent)}%)`, tone: 'warning' };
    return { label: 'Ordem original já eficiente', tone: 'neutral' };
  })();

  const pendingMapsBlocks = useMemo(
    () => buildPendingGoogleMapsBlocks(items, { stopStatuses, dedupeByPoint: true, omitOrigin: true }),
    [items, stopStatuses]
  );

  const openCurrentNavigation = () => {
    if (!currentItem) {
      showToast('Não há entrega pendente.', 'info');
      return;
    }
    const routeUrl = pendingMapsBlocks[0]?.url || buildSingleStopGoogleMapsUrl(currentItem);
    window.open(routeUrl, '_blank', 'noopener,noreferrer');
  };

  const openSingleStopMaps = () => {
    if (!currentItem) {
      showToast('Não há entrega pendente.', 'info');
      return;
    }
    window.open(buildSingleStopGoogleMapsUrl(currentItem), '_blank', 'noopener,noreferrer');
  };

  const openNavigationForItem = (item) => {
    if (!item) return;
    const url = navApp === 'waze'
      ? buildSingleStopWazeUrl(item)
      : buildSingleStopGoogleMapsUrl(item);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const openCurrentWaze = () => {
    if (!currentItem) {
      showToast('Não há entrega pendente.', 'info');
      return;
    }
    if ((pendingMapsBlocks[0]?.stopCount || 0) > 1 && mapsNavMode === 'block') {
      showToast('Waze navega 1 parada por vez. Para várias paradas, use o Google Maps.', 'info');
    }
    window.open(buildSingleStopWazeUrl(currentItem), '_blank', 'noopener,noreferrer');
  };

  const openPreferredNavigation = () => {
    if (navApp === 'waze') return openCurrentWaze();
    return mapsNavMode === 'block' ? openCurrentNavigation() : openSingleStopMaps();
  };

  const openAlternativeNavigation = () => (
    navApp === 'waze' ? openSingleStopMaps() : openCurrentWaze()
  );

  const saveCurrentRoute = () => {
    if (!items.length || !routeInfo) return;
    const now = new Date();
    const entry = {
      id: `route_${now.getTime()}`,
      createdAt: now.toISOString(),
      title: `Rota ${now.toLocaleDateString('pt-BR')} ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`,
      items,
      routeInfo,
      roundTrip,
      optimizeBy,
      routeProfile,
      startPointId,
      deliveryCountMode,
      stopStatuses,
      failureReasons
    };
    persistHistory([entry, ...routeHistory].slice(0, 30));
    showToast('Rota salva no histórico.', 'success');
  };

  const isProcessing = status === 'geocoding' || status === 'optimizing' || status === 'uploading';
  const currentStep = status === 'ready' ? 3 : items.length > 0 ? 2 : 1;
  const processingLabel = status === 'uploading'
    ? 'Lendo planilha'
    : status === 'geocoding'
      ? 'Localizando endereços'
      : 'Calculando melhor sequência';
  const geocodeElapsedLabel = `${Math.round((geocodeMetrics.durationMs || 0) / 1000)}s`;

  const packageCount = Math.max(0, items.length - 1);
  const stopGroups = useMemo(() => buildStopGroups(items), [items]);
  const routeCount = deliveryCountMode === 'stops' ? stopGroups.length : packageCount;
  const routeCountLabel = deliveryCountMode === 'stops' ? pluralize(routeCount, 'parada') : pluralize(routeCount, 'pacote');

  const stopInfoByItemId = useMemo(() => {
    const map = new Map();
    stopGroups.forEach((group) => {
      const itemIds = group.items.map((item) => String(item.id));
      group.items.forEach((item) => {
        map.set(String(item.id), { stopOrder: group.stopOrder, packageCount: group.items.length, itemIds });
      });
    });
    return map;
  }, [stopGroups]);

  const currentStopInfo = currentItem ? stopInfoByItemId.get(String(currentItem.id)) : null;
  const currentStopItems = useMemo(() => {
    if (!currentStopInfo?.itemIds) return [];
    const idSet = new Set(currentStopInfo.itemIds);
    return items.filter((item) => idSet.has(String(item.id)));
  }, [currentStopInfo, items]);

  const remainingRatio = deliveryStats.total > 0 ? deliveryStats.pending / deliveryStats.total : 0;
  const isLiveTailMetric = Boolean(routeInfo?.meta?.liveReoptimized);
  const remainingKm = optimizedKm !== null
    ? (isLiveTailMetric ? optimizedKm : (deliveryStats.pending < deliveryStats.total ? optimizedKm * remainingRatio : null))
    : null;
  const remainingMin = optimizedMin !== null
    ? (isLiveTailMetric ? optimizedMin : (deliveryStats.pending < deliveryStats.total ? Math.round(optimizedMin * remainingRatio) : null))
    : null;
  const currentStopProgress = useMemo(() => {
    if (!currentStopInfo?.itemIds) return null;
    const total = currentStopInfo.itemIds.length;
    let done = 0;
    let failed = 0;
    currentStopInfo.itemIds.forEach((id) => {
      const statusValue = stopStatuses[String(id)] || 'pending';
      if (statusValue === 'done') done += 1;
      if (statusValue === 'failed') failed += 1;
    });
    return { total, done, failed, pending: Math.max(0, total - done - failed) };
  }, [currentStopInfo, stopStatuses]);

  const detectedCity = useMemo(() => {
    const cityCounter = new Map();
    items.forEach((item) => {
      let city = item?.city ? String(item.city).trim() : null;
      if (!city) {
        const parts = String(item?.address || '').split(',').map((p) => p.trim()).filter(Boolean);
        let end = parts.length;
        while (end > 1) {
          const tail = parts[end - 1].toLowerCase();
          if (tail === 'brasil' || tail === 'brazil' || /^\d{5}-?\d{3}$/.test(tail) || /^[a-z]{2}$/.test(tail)) {
            end -= 1;
            continue;
          }
          break;
        }
        city = end >= 2 ? parts[end - 1] : null;
      }
      if (!city || city.toLowerCase() === 'brasil') return;
      cityCounter.set(city, (cityCounter.get(city) || 0) + 1);
    });
    let best = null;
    let bestCount = 0;
    cityCounter.forEach((count, city) => {
      if (count > bestCount) {
        best = city;
        bestCount = count;
      }
    });
    return best;
  }, [items]);

  const importStats = useMemo(() => {
    const total = items.length;
    const withCoords = items.filter(hasValidCoords).length;
    return {
      total,
      withCoords,
      pendingGeocode: Math.max(0, total - withCoords),
      withoutNumber: items.filter((item) => item.hasStreetNumber === false).length,
      specialZips: items.filter((item) => item.isSpecialZip).length,
      isSpx: items.some((item) => Boolean(item.trackingCode))
    };
  }, [items]);

  const activeFiltersLabel = `${deliveryCountMode === 'stops' ? 'Paradas' : 'Pacotes'} · ${routeObjectiveLabel}`;
  const headerStageLabel = status === 'ready'
    ? 'Em rota'
    : isProcessing
      ? processingLabel
      : routeCount > 0
        ? 'Pronto para otimizar'
        : 'Aguardando planilha';

  const switchToTab = (tabKey) => {
    setActiveTab(tabKey);
    if (isMobile) setMobileView('panel');
  };

  return (
    <div className="app-shell">
      <header className="topbar no-print">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><Truck size={17} /></span>
          <span className="brand-name">RotaBoa</span>
        </div>

        <div className="topbar-status hide-mobile">
          <span className={`status-dot ${status === 'ready' ? 'dot-success' : isProcessing ? 'dot-busy' : ''}`} />
          <span>{headerStageLabel}</span>
          {routeCount > 0 && (
            <>
              <span className="topbar-sep" aria-hidden="true">·</span>
              <span className="tabular-nums">{routeCountLabel}</span>
            </>
          )}
          {!isOnline && (
            <span className="offline-pill">Offline</span>
          )}
        </div>

        <div className="topbar-actions">
          {!isOnline && isMobile && <span className="offline-pill">Offline</span>}
          {items.length > 0 && (
            <Button variant="ghost" size="sm" onClick={resetWorkspace}>
              Nova rota
            </Button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            aria-label={isDarkMode ? 'Ativar tema claro' : 'Ativar tema escuro'}
            title={isDarkMode ? 'Ativar tema claro' : 'Ativar tema escuro'}
          >
            {isDarkMode ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>
      </header>

      <main className="main-viewport">
        <aside className={`side-panel ${isMobile && mobileView === 'map' ? 'hidden' : ''}`}>
          <nav className="panel-tabbar-wrapper no-print" aria-label="Seções principais">
            <div className="panel-tabbar" role="tablist">
              {PANEL_TABS.map((tab, tabIndex) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.key}
                  tabIndex={activeTab === tab.key ? 0 : -1}
                  className={`panel-tab ${activeTab === tab.key ? 'panel-tab-active' : ''}`}
                  onClick={() => switchToTab(tab.key)}
                  onKeyDown={(e) => handleTabListKeyDown(
                    e,
                    PANEL_TABS.map((item) => item.key),
                    tabIndex,
                    switchToTab
                  )}
                >
                  <tab.Icon size={15} aria-hidden="true" />
                  <span>{tab.label}</span>
                  {tab.key === 'history' && routeHistory.length > 0 && (
                    <span className="tab-count tabular-nums">{routeHistory.length}</span>
                  )}
                </button>
              ))}
            </div>
          </nav>

          <div className="panel-scroll">
            {activeTab === 'optimizer' && (
              <div className="panel-stack">
                {status !== 'ready' && (
                  <ol className="workflow-steps no-print" aria-label="Etapas do processo">
                    {WORKFLOW_STEPS.map(({ step, label }) => {
                      const state = step < currentStep ? 'done' : step === currentStep ? 'active' : 'todo';
                      const canReturnToStep1 = step === 1 && items.length > 0 && !isProcessing;
                      return (
                        <li key={step} className={`workflow-step workflow-step-${state}`}>
                          {canReturnToStep1 ? (
                            <button
                              type="button"
                              className="workflow-step-btn"
                              onClick={resetWorkspace}
                              title="Trocar planilha"
                            >
                              <span className="workflow-step-num tabular-nums">
                                {state === 'done' ? <Check size={11} /> : step}
                              </span>
                              <span>{label}</span>
                            </button>
                          ) : (
                            <div className="workflow-step-static">
                              <span className="workflow-step-num tabular-nums">
                                {state === 'done' ? <Check size={11} /> : step}
                              </span>
                              <span>{label}</span>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}

                {status === 'idle' && items.length === 0 && (
                  <section className="animate-fade-in onboarding-stack">
                    <div className="onboarding-head">
                      <span className="eyebrow-tag">Passo 1 de 3</span>
                      <h1 className="onboarding-title">Envie sua planilha de entregas</h1>
                      <p className="onboarding-subtitle">
                        Organizamos as paradas no menor trajeto e abrimos direto no Google Maps ou Waze.
                      </p>
                    </div>

                    <FileUploader
                      onUpload={handleUpload}
                      onValidationError={(m) => showToast(m, 'error')}
                    />

                    <p className="compat-line">
                      Compatível com <strong>Shopee (SPX)</strong>, <strong>Mercado Livre</strong> e planilhas CSV/Excel.
                    </p>

                    {routeHistory.length > 0 && (
                      <button
                        type="button"
                        className="last-route-shortcut"
                        onClick={() => loadHistoryEntry(routeHistory[0])}
                      >
                        <span className="last-route-copy">
                          <Clock size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
                          <span>Reabrir: <strong>{routeHistory[0].title}</strong></span>
                        </span>
                        <ChevronRight size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
                      </button>
                    )}
                  </section>
                )}

                {isProcessing && (
                  <section className="card processing-card" aria-live="polite">
                    <div className="processing-head">
                      <div className="loading-spinner" aria-hidden="true" />
                      <div>
                        <h2 className="panel-heading">{processingLabel}</h2>
                        <p className="clean-muted">
                          {status === 'geocoding'
                            ? 'Etapa 1 de 2 · Buscando coordenadas'
                            : status === 'optimizing'
                              ? 'Etapa 2 de 2 · Ordenando paradas'
                              : 'Lendo linhas e colunas'}
                        </p>
                      </div>
                      <span className="processing-pct tabular-nums">{progress}%</span>
                    </div>

                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${progress}%` }} />
                    </div>

                    {status === 'geocoding' && (
                      <div className="metric-strip metric-strip-3">
                        <div className="metric-cell">
                          <span className="metric-value tabular-nums">
                            {geocodeMetrics.processed}/{geocodeMetrics.total}
                          </span>
                          <span className="metric-label">Processados</span>
                        </div>
                        <div className="metric-cell">
                          <span className="metric-value tabular-nums">{geocodeMetrics.cacheHits || 0}</span>
                          <span className="metric-label">Do cache</span>
                        </div>
                        <div className="metric-cell">
                          <span className="metric-value tabular-nums">{geocodeElapsedLabel}</span>
                          <span className="metric-label">Tempo</span>
                        </div>
                      </div>
                    )}
                  </section>
                )}

                {status === 'idle' && items.length > 0 && (
                  <Suspense fallback={<div className="card processing-card"><div className="loading-spinner" /></div>}>
                    <PlannerPanel
                      items={items}
                      routeCountLabel={routeCountLabel}
                      importStats={importStats}
                      detectedCity={detectedCity}
                      showAdvancedConfig={showAdvancedConfig}
                      onToggleAdvancedConfig={() => setShowAdvancedConfig((v) => !v)}
                      onResetWorkspace={resetWorkspace}
                      onUseGpsStart={handleUseGpsStart}
                      isLocatingGps={isLocatingGps}
                      canMapColumns={Boolean(lastUploadedFile)}
                      onOpenColumnMapper={handleOpenColumnMapper}
                      optimizeBy={optimizeBy}
                      onChangeOptimizeBy={setOptimizeBy}
                      roundTrip={roundTrip}
                      onChangeRoundTrip={setRoundTrip}
                      startPointId={startPointId}
                      onChangeStartPointId={setStartPointId}
                      routeProfile={routeProfile}
                      onChangeRouteProfile={setRouteProfile}
                      autoReoptimize={autoReoptimize}
                      onChangeAutoReoptimize={setAutoReoptimize}
                      deliveryCountMode={deliveryCountMode}
                      onChangeDeliveryCountMode={(val) => setDeliveryCountMode(val === 'stops' ? 'stops' : 'packages')}
                      onStartOptimization={() => startOptimization()}
                      geocodeIssues={geocodeIssues}
                      geocodeIssueEdits={geocodeIssueEdits}
                      onChangeIssueEdit={(id, value) => setGeocodeIssueEdits((prev) => ({ ...prev, [id]: value }))}
                      onApplyGeocodeIssueEdits={() => applyGeocodeIssueEdits(true)}
                      onRemoveGeocodeIssue={handleRemoveGeocodeIssue}
                      onClearGeocodeIssues={() => { setGeocodeIssues([]); setGeocodeIssueEdits({}); }}
                      onExportDiagnosticExcel={handleExportDiagnosticExcel}
                    />
                  </Suspense>
                )}

                {status === 'ready' && routeInfo && (
                  <div className="animate-fade-in panel-stack">
                    <div className="no-print panel-stack">
                      <Suspense fallback={<div className="card processing-card"><div className="loading-spinner" /></div>}>
                        <ActiveDeliveryCard
                          allItems={items}
                          stopStatuses={stopStatuses}
                          currentItem={currentItem}
                          currentIdx={currentIdx}
                          deliveryStats={deliveryStats}
                          deliveryProgressPercent={deliveryProgressPercent}
                          optimizedKm={optimizedKm}
                          optimizedMin={optimizedMin}
                          remainingKm={remainingKm}
                          remainingMin={remainingMin}
                          routeObjectiveLabel={routeObjectiveLabel}
                          upcomingStops={upcomingStops}
                          isMobile={isMobile}
                          navApp={navApp}
                          mapsNavMode={mapsNavMode}
                          confirmMode={confirmMode}
                          deliveryCountMode={deliveryCountMode}
                          currentStopInfo={currentStopInfo}
                          currentStopProgress={currentStopProgress}
                          currentStopItems={currentStopItems}
                          canUndo={canUndo}
                          isLocatingGps={isLocatingGps}
                          onUndo={handleUndoLastAction}
                          onMarkDone={(idx) => markStatus(idx, 'done')}
                          onRequestFail={requestFailItem}
                          onMarkItemByIdDone={handleMarkItemByIdDone}
                          onRequestItemByIdFail={handleRequestItemByIdFail}
                          onMarkStopDone={(itemIds) => markStopByItemIds(itemIds, 'done')}
                          onRequestStopFail={requestFailStop}
                          onSkipToEnd={handleSkipToEnd}
                          onPostponeStop={handlePostponeStop}
                          onMakeStopNext={handleMakeStopNext}
                          onSnapStopToGps={handleSnapStopToCurrentGps}
                          onCopyText={handleCopyText}
                          onOpenDriverMode={() => { setOperationMode(true); setMobileView('map'); }}
                          onOpenNavigation={openPreferredNavigation}
                          onOpenAlternativeNav={openAlternativeNavigation}
                          onOpenSingleStopMaps={openSingleStopMaps}
                          onOpenBlockMaps={openCurrentNavigation}
                          pendingMapsBlocks={pendingMapsBlocks}
                          onOpenMapBlock={(url) => window.open(url, '_blank', 'noopener,noreferrer')}
                          onOpenStopList={() => { setShowMoreTools(true); setShowStopList(true); }}
                          onExportExcel={handleExportDiagnosticExcel}
                          onSaveHistory={saveCurrentRoute}
                          onResetWorkspace={resetWorkspace}
                        />
                      </Suspense>

                      <button
                        type="button"
                        className="disclosure-card-btn"
                        onClick={() => setShowMoreTools((v) => !v)}
                        aria-expanded={showMoreTools}
                      >
                        <span>Ferramentas e lista</span>
                        {showMoreTools ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </button>
                    </div>

                    {showMoreTools && (
                      <div className="panel-stack">
                        <div className="card tools-card no-print">
                          <div className="counter-mode-bar">
                            <span className="counter-mode-label">Agrupamento</span>
                            <select
                              aria-label="Modo de contagem"
                              value={deliveryCountMode}
                              onChange={(e) => setDeliveryCountMode(e.target.value === 'stops' ? 'stops' : 'packages')}
                            >
                              <option value="stops">Por paradas (quadra)</option>
                              <option value="packages">Por pacotes individuais</option>
                            </select>
                          </div>
                          <div className="field-grid-2">
                            <Button variant="outline" size="sm" fullWidth onClick={() => setStatus('idle')}>
                              <RefreshCw size={14} /> Ajustar rota
                            </Button>
                            <Button variant="outline" size="sm" fullWidth onClick={saveCurrentRoute}>
                              <Bookmark size={14} /> Salvar histórico
                            </Button>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            onClick={handleReoptimizeFromGps}
                            disabled={isLocatingGps || deliveryStats.pending < 2}
                          >
                            <Crosshair size={14} />
                            {isLocatingGps ? 'Buscando GPS...' : 'Reotimizar restantes do meu GPS'}
                          </Button>
                          <Button
                            variant={showStopList ? 'primary' : 'outline'}
                            size="sm"
                            fullWidth
                            onClick={() => setShowStopList((v) => !v)}
                          >
                            <List size={14} />
                            {showStopList ? 'Ocultar lista completa' : 'Ver lista completa e blocos Maps'}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            fullWidth
                            onClick={() => setShowRouteSummary((v) => !v)}
                          >
                            <BarChart2 size={14} />
                            {showRouteSummary ? 'Ocultar resumo de economia' : 'Ver resumo de economia'}
                          </Button>
                        </div>

                        {showRouteSummary && (
                          <Suspense fallback={null}>
                            <RouteSummaryCard
                              optimizedKm={optimizedKm}
                              optimizedMin={optimizedMin}
                              baselineKm={baselineKm}
                              baselineMin={baselineMin}
                              savedKm={savedKm}
                              savedMin={savedMin}
                              estimatedFuelCost={estimatedFuelCost}
                              routeQuality={routeQuality}
                            />
                          </Suspense>
                        )}

                        {showStopList && (
                          <Suspense fallback={<div className="card processing-card"><div className="loading-spinner" /></div>}>
                            <RouteDetails
                              items={items}
                              unresolvedItems={geocodeIssues}
                              stopStatuses={stopStatuses}
                              failureReasons={failureReasons}
                              nextStopIndex={currentIdx}
                              deliveryCountMode={deliveryCountMode}
                              onActionFeedback={showToast}
                              onMarkDone={(idx) => markStatus(idx, 'done')}
                              onMarkFailed={requestFailItem}
                              onMakeStopNext={handleMakeStopNext}
                              onNavigateStop={openNavigationForItem}
                              onCopyAddress={(address) => handleCopyText(address, 'Endereço copiado.')}
                            />
                          </Suspense>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'history' && (
              <Suspense fallback={<div className="card processing-card"><div className="loading-spinner" /></div>}>
                <HistoryPanel
                  routeHistory={routeHistory}
                  onClear={requestClearHistory}
                  onDeleteEntry={handleDeleteHistoryEntry}
                  onLoad={loadHistoryEntry}
                />
              </Suspense>
            )}

            {activeTab === 'settings' && (
              <Suspense fallback={<div className="card processing-card"><div className="loading-spinner" /></div>}>
                <SettingsPanel
                  onClearWorkspace={resetWorkspace}
                  onClearHistory={requestClearHistory}
                  onBackToOptimizer={() => switchToTab('optimizer')}
                  onToggleTheme={toggleTheme}
                  isDarkMode={isDarkMode}
                  onInstallApp={handleInstallApp}
                  isAppInstalled={isAppInstalled}
                  geocodeMode={geocodeMode}
                  onChangeGeocodeMode={(value) => setGeocodeMode(value === 'accurate' ? 'accurate' : 'fast')}
                  geocodeMetrics={geocodeMetrics}
                  onClearGeocodeCache={() => {
                    clearGeocodeCache();
                    showToast('Cache local de endereços limpo.', 'success');
                  }}
                  fuelPrice={fuelConfig.fuelPrice}
                  autonomy={fuelConfig.autonomy}
                  onChangeFuelPrice={(value) => setFuelConfig((prev) => ({ ...prev, fuelPrice: value }))}
                  onChangeAutonomy={(value) => setFuelConfig((prev) => ({ ...prev, autonomy: value }))}
                  navApp={navApp}
                  onChangeNavApp={(val) => setNavApp(val === 'waze' ? 'waze' : 'maps')}
                  mapsNavMode={mapsNavMode}
                  onChangeMapsNavMode={(val) => setMapsNavMode(val === 'block' ? 'block' : 'single')}
                  confirmMode={confirmMode}
                  onChangeConfirmMode={(val) => setConfirmMode(val === 'tap' ? 'tap' : 'swipe')}
                  keepScreenAwake={keepScreenAwake}
                  onChangeKeepScreenAwake={(val) => setKeepScreenAwake(Boolean(val))}
                />
              </Suspense>
            )}
          </div>
        </aside>

        <div className="map-viewport no-print">
          {(!isMobile || mobileView === 'map' || status === 'ready') && (
            <Suspense fallback={<div className="map-loading"><div className="loading-spinner" /></div>}>
              <MapView
                items={items}
                routeGeometry={routeInfo?.geometry}
                stopStatuses={stopStatuses}
                nextStopIndex={currentIdx}
                focusStop={currentItem}
                isRouteActive={status === 'ready'}
                hasBottomOverlay={isMobile && status === 'ready' && (operationMode || mobileView === 'map')}
                deliveryCountMode={deliveryCountMode}
                isVisible={!(isMobile && mobileView === 'panel')}
                isDarkMode={isDarkMode}
                onUpdateCoords={!operationMode ? handleUpdateStopCoords : undefined}
                onNavigateStop={openNavigationForItem}
                onMakeStopNext={handleMakeStopNext}
                onMarkDone={(idx) => markStatus(idx, 'done')}
                onRequestFail={requestFailItem}
                onMarkStopDone={(itemIds) => markStopByItemIds(itemIds, 'done')}
                onRequestStopFail={requestFailStop}
                onSnapStopToGps={status === 'ready' ? handleSnapStopToCurrentGps : undefined}
              />
            </Suspense>
          )}

          {isMobile && !operationMode && mobileView === 'map' && status === 'ready' && currentItem && (
            <Suspense fallback={null}>
              <MobileMapHud
                currentItem={currentItem}
                currentIdx={currentIdx}
                stopStatuses={stopStatuses}
                navApp={navApp}
                confirmMode={confirmMode}
                deliveryCountMode={deliveryCountMode}
                currentStopInfo={currentStopInfo}
                currentStopProgress={currentStopProgress}
                currentStopItems={currentStopItems}
                canSkipCurrent={canSkipCurrent}
                canUndo={canUndo}
                isLocatingGps={isLocatingGps}
                onUndo={handleUndoLastAction}
                onOpenNavigation={openPreferredNavigation}
                onMarkDone={(idx) => markStatus(idx, 'done')}
                onRequestFail={requestFailItem}
                onMarkItemByIdDone={handleMarkItemByIdDone}
                onRequestItemByIdFail={handleRequestItemByIdFail}
                onPostponeStop={handlePostponeStop}
                onSkipToEnd={handleSkipToEnd}
                onMarkStopDone={(itemIds) => markStopByItemIds(itemIds, 'done')}
                onRequestStopFail={requestFailStop}
                onSnapStopToGps={handleSnapStopToCurrentGps}
                onCopyText={handleCopyText}
              />
            </Suspense>
          )}

          {isMobile && operationMode && status === 'ready' && (
            <Suspense fallback={null}>
              <DriverModeOverlay
                activeFiltersLabel={activeFiltersLabel}
                driverDetailMode={driverDetailMode}
                onToggleDetailMode={() => setDriverDetailMode((mode) => (mode === 'detailed' ? 'compact' : 'detailed'))}
                onClose={() => setOperationMode(false)}
                currentItem={currentItem}
                currentIdx={currentIdx}
                stopStatuses={stopStatuses}
                canSkip={canSkipCurrent}
                canUndo={canUndo}
                wakeLockActive={wakeLockActive}
                isLocatingGps={isLocatingGps}
                navApp={navApp}
                confirmMode={confirmMode}
                deliveryCountMode={deliveryCountMode}
                deliveryStats={deliveryStats}
                deliveryProgressPercent={deliveryProgressPercent}
                currentStopInfo={currentStopInfo}
                currentStopProgress={currentStopProgress}
                currentStopItems={currentStopItems}
                onUndo={handleUndoLastAction}
                onMarkDone={(idx) => markStatus(idx, 'done')}
                onRequestFail={requestFailItem}
                onMarkItemByIdDone={handleMarkItemByIdDone}
                onRequestItemByIdFail={handleRequestItemByIdFail}
                onPostponeStop={handlePostponeStop}
                onSkipToEnd={handleSkipToEnd}
                onOpenNavigation={openPreferredNavigation}
                onMarkStopDone={(itemIds) => markStopByItemIds(itemIds, 'done')}
                onRequestStopFail={requestFailStop}
                onSnapStopToGps={handleSnapStopToCurrentGps}
                onCopyText={handleCopyText}
              />
            </Suspense>
          )}
        </div>
      </main>

      {isMobile && !operationMode && (
        <nav className="mobile-bottom-bar no-print" aria-label="Navegação móvel">
          <button
            type="button"
            className={`mobile-nav-btn ${mobileView === 'panel' ? 'mobile-nav-btn-active' : ''}`}
            onClick={() => switchToTab('optimizer')}
          >
            <LayoutGrid size={18} />
            <span>Painel</span>
          </button>
          <button
            type="button"
            className={`mobile-nav-btn ${mobileView === 'map' ? 'mobile-nav-btn-active' : ''}`}
            onClick={() => setMobileView('map')}
          >
            <MapIcon size={18} />
            <span>Mapa</span>
          </button>
          <button
            type="button"
            className="mobile-nav-cta"
            onClick={() => (currentItem ? openPreferredNavigation() : startOptimization())}
            disabled={!currentItem && (status !== 'idle' || items.length === 0)}
          >
            {status === 'ready' ? <Navigation size={16} /> : <Play size={16} />}
            <span>{status === 'ready' ? 'Navegar' : 'Otimizar'}</span>
          </button>
        </nav>
      )}

      {failureTarget && (
        <Suspense fallback={null}>
          <FailureReasonModal
            key={failureTarget.key}
            target={failureTarget}
            onConfirm={confirmFailureReason}
            onPostpone={postponeFailureTarget}
            onCancel={() => setFailureTarget(null)}
          />
        </Suspense>
      )}

      {columnInspection && (
        <Suspense fallback={null}>
          <ColumnMapperModal
            key={`${columnInspection.fileName}-${columnInspection.openedAt}`}
            inspection={columnInspection}
            onApply={handleApplyColumnMapping}
            onCancel={() => setColumnInspection(null)}
          />
        </Suspense>
      )}

      {confirmDialog && (
        <Suspense fallback={null}>
          <ConfirmDialog
            isOpen={Boolean(confirmDialog)}
            title={confirmDialog?.title || ''}
            message={confirmDialog?.message || ''}
            confirmLabel={confirmDialog?.confirmLabel || 'Confirmar'}
            onConfirm={() => confirmDialog?.onConfirm?.()}
            onCancel={() => setConfirmDialog(null)}
          />
        </Suspense>
      )}

      {toast && (
        <div className={`app-toast app-toast-${toast.type} no-print`} role="status" aria-live="polite">
          <span>{toast.message}</span>
          {toast.canUndo && (
            <button type="button" className="toast-undo-btn" onClick={handleUndoLastAction}>
              <RotateCcw size={12} /> Desfazer
            </button>
          )}
        </div>
      )}

      {isMobile && pendingActions.length > 0 && (
        <div className="app-toast app-toast-info app-toast-queue no-print tabular-nums">
          {pendingActions.length} ação(ões) salva(s) offline
        </div>
      )}
    </div>
  );
}

export default App;
