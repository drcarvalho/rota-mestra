import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense, lazy } from 'react';
import {
  RefreshCw, Crosshair, Map as MapIcon,
  Truck, LayoutGrid, Settings as SettingsIcon, History,
  Sun, Moon, RotateCcw, ArrowDown, X, Check,
  ChevronRight, List, Clock, Search, Plus, ClipboardList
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
  formatStopAddressParts,
  buildSingleStopGoogleMapsUrl,
  buildSingleStopWazeUrl,
  buildPendingGoogleMapsBlocks,
  buildDaySummaryWhatsAppUrl,
  buildDailyReminderIcs
} from './utils/navigation';
import { removeIdbItem } from './utils/idbStorage';
import { handleTabListKeyDown } from './utils/a11y';

import FileUploader from './components/FileUploader';
import Button from './components/ui/Button';
import { useWorkspacePersistence, useRouteHistory } from './hooks/useRoutePersistence';
import { useDeliveryExecution, buildInitialStopStatuses } from './hooks/useDeliveryExecution';
import { usePwaInstall } from './hooks/usePwaInstall';
import { useWakeLock } from './hooks/useWakeLock';
import { useLiveDriverPosition } from './hooks/useLiveDriverPosition';

const MapView = lazy(() => import('./components/MapView'));
const RouteDetails = lazy(() => import('./components/RouteDetails'));
const HistoryPanel = lazy(() => import('./components/app/HistoryPanel'));
const SettingsPanel = lazy(() => import('./components/app/SettingsPanel'));
const PlannerPanel = lazy(() => import('./components/app/PlannerPanel'));
const ActiveDeliveryCard = lazy(() => import('./components/app/ActiveDeliveryCard'));
const FailureReasonModal = lazy(() => import('./components/app/FailureReasonModal'));
const ColumnMapperModal = lazy(() => import('./components/app/ColumnMapperModal'));
const ConfirmDialog = lazy(() => import('./components/app/ConfirmDialog'));
const MobileMapHud = lazy(() => import('./components/app/MobileMapHud'));
const PackageFinderModal = lazy(() => import('./components/app/PackageFinderModal'));
const AddStopModal = lazy(() => import('./components/app/AddStopModal'));
const InstallShortcutBanner = lazy(() => import('./components/app/InstallShortcutBanner'));
const RouteOptionsModal = lazy(() => import('./components/app/RouteOptionsModal'));
const PasteAddressesModal = lazy(() => import('./components/app/PasteAddressesModal'));

const WORKSPACE_KEY = 'rota_mestra_v4_elite';
const HISTORY_KEY = 'rota_mestra_v4_history';
const GEOCODE_MODE_KEY = 'rota_mestra_geocode_mode_v1';
const FUEL_CONFIG_KEY = 'rota_mestra_fuel_config_v1';
const NAV_APP_KEY = 'rota_mestra_nav_app_v1';
const MAPS_NAV_MODE_KEY = 'rota_mestra_maps_nav_mode_v1';
const CONFIRM_MODE_KEY = 'rota_mestra_confirm_mode_v2';
const KEEP_SCREEN_AWAKE_KEY = 'rota_mestra_keep_screen_awake_v1';

const PANEL_TABS = [
  { key: 'optimizer', label: 'Início', Icon: LayoutGrid },
  { key: 'history', label: 'Histórico', Icon: History },
  { key: 'settings', label: 'Configurações', Icon: SettingsIcon }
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
  const [showMapGuideAlert, setShowMapGuideAlert] = useState(false);
  const [toast, setToast] = useState(null);
  const [activeTab, setActiveTab] = useState(() => {
    if (typeof window === 'undefined') return 'optimizer';
    try {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      return tabParam === 'history' || tabParam === 'settings' ? tabParam : 'optimizer';
    } catch {
      return 'optimizer';
    }
  });
  const [showStopList, setShowStopList] = useState(false);
  const [showReadyMore, setShowReadyMore] = useState(false);
  const [showPackageFinder, setShowPackageFinder] = useState(false);
  const [showAddStopModal, setShowAddStopModal] = useState(false);
  const [isAddingStop, setIsAddingStop] = useState(false);
  const [showRouteOptions, setShowRouteOptions] = useState(false);
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [deliveryCountMode, setDeliveryCountMode] = useState('stops');
  const [autoReoptimize] = useState(true);
  const [geocodeMode] = useState(() => {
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
    if (typeof window === 'undefined') return 'tap';
    try {
      return localStorage.getItem(CONFIRM_MODE_KEY) === 'swipe' ? 'swipe' : 'tap';
    } catch {
      return 'tap';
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
  const {
    isAppInstalled,
    canNativeInstall,
    isIos,
    isInstallBannerDismissed,
    dismissInstallBanner,
    handleInstallApp
  } = usePwaInstall((msg, type) => {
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
    if (status !== 'ready') return undefined;
    const timer = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [status]);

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
    if (!toast) return undefined;
    const duration = toast.canUndo ? 4500 : toast.type === 'error' ? 4500 : 2800;
    const timer = setTimeout(() => setToast(null), duration);
    return () => clearTimeout(timer);
  }, [toast]);

  useWakeLock(
    keepScreenAwake && status === 'ready' && isMobile && mobileView === 'map'
  );
  const driverLocation = useLiveDriverPosition(
    status === 'ready' && (!isMobile || mobileView === 'map')
  );

  useEffect(() => {
    if (status !== 'ready') return undefined;
    const timer = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [status]);

  useEffect(() => {
    try {
      localStorage.setItem(NAV_APP_KEY, navApp);
    } catch {
      // noop
    }
  }, [navApp]);

  useEffect(() => {
    if (status !== 'ready') return undefined;
    const timer = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [status]);

  useEffect(() => {
    try {
      localStorage.setItem(MAPS_NAV_MODE_KEY, mapsNavMode);
    } catch {
      // noop
    }
  }, [mapsNavMode]);

  useEffect(() => {
    if (status !== 'ready') return undefined;
    const timer = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [status]);

  useEffect(() => {
    try {
      localStorage.setItem(CONFIRM_MODE_KEY, confirmMode);
    } catch {
      // noop
    }
  }, [confirmMode]);

  useEffect(() => {
    if (status !== 'ready') return undefined;
    const timer = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [status]);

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
    setShowStopList(false);
    setShowReadyMore(false);
    setShowPackageFinder(false);
    setShowAddStopModal(false);
    setShowRouteOptions(false);
    setShowPasteModal(false);
    setShowMapGuideAlert(false);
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
      title: 'Iniciar nova rota?',
      message: 'A rota atual será limpa deste aparelho. Suas rotas salvas continuam no Histórico.',
      confirmLabel: 'Limpar e recomeçar',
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
    setShowReadyMore(false);
    setShowPackageFinder(false);
    setShowAddStopModal(false);
    setShowRouteOptions(false);
    setShowPasteModal(false);
    setShowMapGuideAlert(false);
    setActiveTab('optimizer');
    if (isMobile) setMobileView(entry.routeInfo ? 'map' : 'panel');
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
    setShowStopList(false);
    setShowReadyMore(false);
    setShowPackageFinder(false);
    setShowAddStopModal(false);
    setShowRouteOptions(false);
    setShowPasteModal(false);
    setShowMapGuideAlert(false);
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

  const handleSetCargoZone = useCallback((itemId, zone) => {
    setItems((prev) => prev.map((item) => (
      String(item.id) === String(itemId)
        ? { ...item, cargoZone: item.cargoZone === zone ? '' : zone }
        : item
    )));
  }, []);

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
    setShowMapGuideAlert(false);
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

      const initialStatuses = buildInitialStopStatuses(orderedItems);
      setProgress(100);
      setItems(orderedItems);
      setRouteInfo(res);
      resetExecutionState(initialStatuses);
      setShowStopList(false);
      setShowReadyMore(false);
      setShowRouteOptions(false);
      setStatus('ready');
      if (isMobile) {
        setMobileView('panel');
        setShowMapGuideAlert(true);
      }
      const now = new Date();
      const autoHistoryEntry = {
        id: `route_${now.getTime()}`,
        createdAt: now.toISOString(),
        title: `Rota ${now.toLocaleDateString('pt-BR')} ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`,
        items: orderedItems,
        routeInfo: res,
        roundTrip,
        optimizeBy,
        routeProfile,
        startPointId,
        deliveryCountMode,
        stopStatuses: initialStatuses,
        failureReasons: {}
      };
      persistHistory([autoHistoryEntry, ...routeHistory].slice(0, 30));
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
  const optimizedMin = routeInfo?.duration ? Math.round(routeInfo.duration / 60) : null;
  const savedKm = baselineKm !== null && optimizedKm !== null ? Math.max(0, baselineKm - optimizedKm) : null;
  const estimatedFuelCost = optimizedKm !== null ? (optimizedKm / effectiveAutonomy) * effectiveFuelPrice : null;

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

  const shareDaySummary = () => {
    const url = buildDaySummaryWhatsAppUrl({
      deliveryStats,
      items,
      stopStatuses,
      failureReasons
    });
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleCreateDailyReminder = () => {
    try {
      const appUrl = typeof window !== 'undefined' ? window.location.origin : '';
      const icsContent = buildDailyReminderIcs({ hour: 8, minute: 0, appUrl });
      const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'rotaboa-lembrete-diario.ics';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Lembrete baixado. Abra o arquivo para salvar no calendário.', 'success');
    } catch {
      showToast('Não foi possível criar o lembrete.', 'error');
    }
  };

  const handleAddManualStop = async ({ address, observation, trackingCode }) => {
    if (!address || isAddingStop) return false;
    setIsAddingStop(true);
    try {
      const candidate = {
        id: `manual-${Date.now()}`,
        label: trackingCode || address,
        address,
        displayAddress: address,
        observation: observation || '',
        trackingCode: trackingCode || '',
        status: 'pending',
        priorityWeight: 1
      };
      const geo = await geocodeBatch([candidate], () => {}, { mode: geocodeMode });
      const resolved = geo?.[0];
      if (!resolved || resolved.status !== 'success' || !hasValidCoords(resolved)) {
        return false;
      }

      if (status === 'ready' && isOnline && items.length > 0) {
        const fixedPart = items.filter((item, idx) => (
          idx === 0 || (stopStatuses[String(item.id)] || 'pending') !== 'pending'
        ));
        const pendingTail = items.filter((item, idx) => (
          idx > 0 && (stopStatuses[String(item.id)] || 'pending') === 'pending' && hasValidCoords(item)
        ));
        const anchor = fixedPart[fixedPart.length - 1] || items[0];
        if (hasValidCoords(anchor)) {
          const optimized = await optimizeRoute([anchor, ...pendingTail, resolved], {
            roundTrip: false,
            startIndex: 0,
            optimizeBy,
            routeProfile
          });
          setItems([...fixedPart, ...optimized.orderedItems.slice(1)]);
          setRouteInfo((prev) => ({
            ...prev,
            geometry: optimized.geometry || prev?.geometry || null,
            distance: Number.isFinite(optimized.distance) ? optimized.distance : prev?.distance,
            duration: Number.isFinite(optimized.duration) ? optimized.duration : prev?.duration,
            meta: { ...(prev?.meta || {}), liveReoptimized: true }
          }));
        } else {
          setItems((prev) => [...prev, resolved]);
        }
      } else {
        setItems((prev) => [...prev, resolved]);
      }

      setStopStatuses((prev) => ({ ...prev, [String(resolved.id)]: 'pending' }));
      setShowAddStopModal(false);
      showToast('Parada adicionada na rota.', 'success');
      return true;
    } catch {
      return false;
    } finally {
      setIsAddingStop(false);
    }
  };

  const isProcessing = status === 'geocoding' || status === 'optimizing' || status === 'uploading';
  const processingLabel = status === 'uploading'
    ? 'Lendo planilha'
    : status === 'geocoding'
      ? 'Localizando endereços'
      : 'Montando melhor trajeto';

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

  const nextStopPreview = useMemo(() => {
    if (!currentItem || currentIdx <= 0) return '';
    const currentGroupIds = new Set(currentStopInfo?.itemIds || [String(currentItem.id)]);
    const nextItem = items.find((item, idx) => (
      idx > 0
      && !currentGroupIds.has(String(item.id))
      && (stopStatuses[String(item.id)] || 'pending') === 'pending'
    ));
    if (!nextItem) return '';
    const parts = formatStopAddressParts(nextItem);
    const nextInfo = stopInfoByItemId.get(String(nextItem.id));
    const prefix = deliveryCountMode === 'stops' && nextInfo ? `Parada ${nextInfo.stopOrder}` : '';
    const pkgSuffix = deliveryCountMode === 'stops' && nextInfo && nextInfo.packageCount > 1
      ? ` (${nextInfo.packageCount} pct)`
      : '';
    return `${[prefix, parts.primary].filter(Boolean).join(' · ')}${pkgSuffix}`;
  }, [currentItem, currentIdx, currentStopInfo, items, stopStatuses, stopInfoByItemId, deliveryCountMode]);

  const remainingRatio = deliveryStats.total > 0 ? deliveryStats.pending / deliveryStats.total : 0;
  const isLiveTailMetric = Boolean(routeInfo?.meta?.liveReoptimized);
  const remainingKm = optimizedKm !== null
    ? (isLiveTailMetric ? optimizedKm : (deliveryStats.pending < deliveryStats.total ? optimizedKm * remainingRatio : null))
    : null;
  const remainingMin = optimizedMin !== null
    ? (isLiveTailMetric ? optimizedMin : (deliveryStats.pending < deliveryStats.total ? Math.round(optimizedMin * remainingRatio) : null))
    : null;
  const routeSummaryLine = useMemo(() => {
    if (optimizedKm === null || optimizedMin === null) return '';
    const parts = [`${optimizedKm.toFixed(1)} km`, `${optimizedMin} min`];
    const etaMins = remainingMin !== null ? remainingMin : optimizedMin;
    if (etaMins > 0) {
      const finishDate = new Date(nowTick + etaMins * 60000);
      parts.push(`Fim ~${String(finishDate.getHours()).padStart(2, '0')}:${String(finishDate.getMinutes()).padStart(2, '0')}`);
    }
    if (savedKm !== null && savedKm >= 0.3 && baselineKm > 0) {
      const pct = Math.round((savedKm / baselineKm) * 100);
      parts.push(`−${savedKm.toFixed(1)} km (${pct}%)`);
    }
    if (estimatedFuelCost !== null) {
      parts.push(`~R$ ${estimatedFuelCost.toFixed(2)}`);
    }
    return parts.join(' · ');
  }, [optimizedKm, optimizedMin, remainingMin, nowTick, savedKm, baselineKm, estimatedFuelCost]);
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

  const headerStageLabel = status === 'ready'
    ? 'Em entrega'
    : isProcessing
      ? processingLabel
      : routeCount > 0
        ? 'Planilha pronta'
        : 'Pronto para começar';

  const switchToTab = (tabKey) => {
    setActiveTab(tabKey);
    if (isMobile) setMobileView('panel');
  };

  const openMapFromGuide = useCallback(() => {
    setShowMapGuideAlert(false);
    setActiveTab('optimizer');
    setMobileView('map');
  }, []);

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
            <Button variant="outline" size="sm" onClick={resetWorkspace}>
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
                {(() => {
                  const guideStep = status === 'ready' ? (currentItem ? 3 : 4) : (items.length > 0 || isProcessing) ? 2 : 1;
                  const steps = [
                    { num: 1, label: 'Planilha' },
                    { num: 2, label: 'Otimizar' },
                    { num: 3, label: 'Entregar' }
                  ];
                  return (
                    <ol className="step-guide-bar no-print" aria-label="Etapas da rota">
                      {steps.map(({ num, label }) => {
                        const state = num < guideStep ? 'done' : num === guideStep ? 'active' : 'todo';
                        const onStepClick = num === 1 && items.length > 0 && !isProcessing
                          ? resetWorkspace
                          : num === 2 && status === 'ready'
                            ? () => setStatus('idle')
                            : num === 3 && status === 'ready' && isMobile
                              ? openMapFromGuide
                              : null;
                        return (
                          <li key={num} className={`step-guide-item step-guide-${state}`}>
                            {onStepClick ? (
                              <button type="button" className="step-guide-btn" onClick={onStepClick}>
                                <span className="step-guide-dot tabular-nums" aria-hidden="true">
                                  {state === 'done' ? <Check size={11} strokeWidth={2.8} /> : num}
                                </span>
                                <span>{label}</span>
                              </button>
                            ) : (
                              <span className="step-guide-static">
                                <span className="step-guide-dot tabular-nums" aria-hidden="true">
                                  {state === 'done' ? <Check size={11} strokeWidth={2.8} /> : num}
                                </span>
                                <span>{label}</span>
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  );
                })()}

                {status === 'idle' && items.length === 0 && (
                  <section className="animate-fade-in onboarding-stack">
                    <FileUploader
                      onUpload={handleUpload}
                      onValidationError={(m) => showToast(m, 'error')}
                    />

                    <Button
                      variant="ghost"
                      size="sm"
                      fullWidth
                      onClick={() => setShowPasteModal(true)}
                    >
                      <ClipboardList size={14} /> Ou colar lista de endereços
                    </Button>

                    {routeHistory.length > 0 && (
                      <button
                        type="button"
                        className="last-route-shortcut"
                        onClick={() => loadHistoryEntry(routeHistory[0])}
                      >
                        <span className="last-route-copy">
                          <span className="last-route-icon-pill" aria-hidden="true">
                            <Clock size={14} />
                          </span>
                          <span>Retomar: <strong>{routeHistory[0].title}</strong></span>
                        </span>
                        <ChevronRight size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
                      </button>
                    )}

                    {!isAppInstalled && !isInstallBannerDismissed && (
                      <Suspense fallback={null}>
                        <InstallShortcutBanner
                          isAppInstalled={isAppInstalled}
                          canNativeInstall={canNativeInstall}
                          isIos={isIos}
                          isDismissed={isInstallBannerDismissed}
                          onInstall={handleInstallApp}
                          onDismiss={dismissInstallBanner}
                          onCreateReminder={handleCreateDailyReminder}
                        />
                      </Suspense>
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
                            ? `${geocodeMetrics.processed} de ${geocodeMetrics.total} endereços verificados`
                            : status === 'optimizing'
                              ? 'Calculando a sequência mais rápida'
                              : 'Lendo seus pacotes da planilha'}
                        </p>
                      </div>
                      <span className="processing-pct tabular-nums">{progress}%</span>
                    </div>

                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${progress}%` }} />
                    </div>
                  </section>
                )}

                {status === 'idle' && items.length > 0 && (
                  <Suspense fallback={<div className="card processing-card"><div className="loading-spinner" /></div>}>
                    <PlannerPanel
                      items={items}
                      routeCountLabel={routeCountLabel}
                      importStats={importStats}
                      detectedCity={detectedCity}
                      onResetWorkspace={resetWorkspace}
                      onUseGpsStart={handleUseGpsStart}
                      isLocatingGps={isLocatingGps}
                      roundTrip={roundTrip}
                      startPointId={startPointId}
                      deliveryCountMode={deliveryCountMode}
                      onOpenOptions={() => setShowRouteOptions(true)}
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
                    {isMobile && showMapGuideAlert && mobileView === 'panel' && (
                      <div className="map-guide-alert no-print" role="alert">
                        <div className="map-guide-alert-head">
                          <div className="map-guide-alert-icon" aria-hidden="true">
                            <MapIcon size={18} />
                          </div>
                          <div className="map-guide-alert-body">
                            <p className="map-guide-alert-title">Rota pronta! Abra o Mapa</p>
                            <p className="map-guide-alert-text">
                              Toque em <strong>Mapa</strong> no rodapé para ver o trajeto e começar.
                            </p>
                          </div>
                          <button
                            type="button"
                            className="map-guide-alert-close"
                            onClick={() => setShowMapGuideAlert(false)}
                            aria-label="Fechar alerta"
                            title="Fechar alerta"
                          >
                            <X size={15} />
                          </button>
                        </div>
                        <div className="map-guide-alert-footer">
                          <Button variant="primary" size="sm" fullWidth onClick={openMapFromGuide}>
                            <MapIcon size={15} /> Abrir Mapa agora
                          </Button>
                        </div>
                      </div>
                    )}
                    <div className="no-print panel-stack">
                      <Suspense fallback={<div className="card processing-card"><div className="loading-spinner" /></div>}>
                        <ActiveDeliveryCard
                          stopStatuses={stopStatuses}
                          currentItem={currentItem}
                          currentIdx={currentIdx}
                          deliveryStats={deliveryStats}
                          deliveryProgressPercent={deliveryProgressPercent}
                          remainingKm={remainingKm}
                          remainingMin={remainingMin}
                          routeSummaryLine={routeSummaryLine}
                          nextStopPreview={nextStopPreview}
                          navApp={navApp}
                          confirmMode={confirmMode}
                          deliveryCountMode={deliveryCountMode}
                          currentStopInfo={currentStopInfo}
                          currentStopItems={currentStopItems}
                          canUndo={canUndo}
                          isLocatingGps={isLocatingGps}
                          onUndo={handleUndoLastAction}
                          onMarkDone={(idx) => markStatus(idx, 'done')}
                          onRequestFail={requestFailItem}
                          onMarkItemByIdDone={handleMarkItemByIdDone}
                          onRequestItemByIdFail={handleRequestItemByIdFail}
                          onMarkStopDone={(itemIds) => markStopByItemIds(itemIds, 'done')}
                          onSkipToEnd={handleSkipToEnd}
                          onPostponeStop={handlePostponeStop}
                          onSnapStopToGps={handleSnapStopToCurrentGps}
                          onCopyText={handleCopyText}
                          onOpenNavigation={openPreferredNavigation}
                          onOpenAlternativeNav={openAlternativeNavigation}
                          onExportExcel={handleExportDiagnosticExcel}
                          onShareDaySummary={shareDaySummary}
                          onResetWorkspace={resetWorkspace}
                        />
                      </Suspense>

                      <div className="ready-tools-row-3">
                        <Button
                          variant={showStopList ? 'primary' : 'outline'}
                          size="sm"
                          fullWidth
                          onClick={() => setShowStopList((v) => !v)}
                        >
                          <List size={14} />
                          {showStopList ? 'Fechar lista' : `Lista (${routeCount})`}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          fullWidth
                          onClick={() => setShowPackageFinder(true)}
                        >
                          <Search size={14} /> Achar
                        </Button>
                        <Button
                          variant={showReadyMore ? 'primary' : 'outline'}
                          size="sm"
                          fullWidth
                          onClick={() => setShowReadyMore((v) => !v)}
                          aria-expanded={showReadyMore}
                        >
                          <Plus size={14} /> Mais
                        </Button>
                      </div>

                      {showReadyMore && (
                        <div className="delivery-more-drawer">
                          <div className="field-grid-2">
                            <Button
                              variant="outline"
                              size="sm"
                              fullWidth
                              onClick={() => {
                                setShowReadyMore(false);
                                setShowAddStopModal(true);
                              }}
                            >
                              <Plus size={14} /> Parada avulsa
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              fullWidth
                              onClick={handleReoptimizeFromGps}
                              disabled={isLocatingGps || deliveryStats.pending < 2}
                            >
                              <Crosshair size={14} />
                              {isLocatingGps ? 'GPS...' : 'Reotimizar GPS'}
                            </Button>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            fullWidth
                            onClick={() => {
                              setShowReadyMore(false);
                              setStatus('idle');
                            }}
                          >
                            <RefreshCw size={13} /> Voltar e editar opções
                          </Button>
                        </div>
                      )}

                      {!isAppInstalled && !isInstallBannerDismissed && !showMapGuideAlert && (
                        <Suspense fallback={null}>
                          <InstallShortcutBanner
                            isAppInstalled={isAppInstalled}
                            canNativeInstall={canNativeInstall}
                            isIos={isIos}
                            isDismissed={isInstallBannerDismissed}
                            onInstall={handleInstallApp}
                            onDismiss={dismissInstallBanner}
                          />
                        </Suspense>
                      )}
                    </div>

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
                          onMakeStopNext={handleMakeStopNext}
                          onNavigateStop={openNavigationForItem}
                          onSetCargoZone={handleSetCargoZone}
                        />
                      </Suspense>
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
                  onCreateDailyReminder={handleCreateDailyReminder}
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
                driverLocation={driverLocation}
                isRouteActive={status === 'ready'}
                hasBottomOverlay={isMobile && status === 'ready' && mobileView === 'map'}
                deliveryCountMode={deliveryCountMode}
                isVisible={!(isMobile && mobileView === 'panel')}
                isDarkMode={isDarkMode}
                onUpdateCoords={handleUpdateStopCoords}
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

          {isMobile && mobileView === 'map' && status === 'ready' && (
            <Suspense fallback={null}>
              <MobileMapHud
                currentItem={currentItem}
                currentIdx={currentIdx}
                deliveryStats={deliveryStats}
                stopStatuses={stopStatuses}
                onResetWorkspace={resetWorkspace}
                navApp={navApp}
                confirmMode={confirmMode}
                deliveryCountMode={deliveryCountMode}
                currentStopInfo={currentStopInfo}
                currentStopProgress={currentStopProgress}
                currentStopItems={currentStopItems}
                nextStopPreview={nextStopPreview}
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
                onOpenPackageFinder={() => setShowPackageFinder(true)}
                onShareDaySummary={shareDaySummary}
              />
            </Suspense>
          )}
        </div>
      </main>

      {isMobile && (items.length > 0 || isProcessing || activeTab !== 'optimizer') && (
        <nav className="mobile-bottom-bar no-print" aria-label="Navegação móvel">
          <button
            type="button"
            className={`mobile-nav-btn ${mobileView === 'panel' ? 'mobile-nav-btn-active' : ''}`}
            onClick={() => switchToTab('optimizer')}
          >
            <LayoutGrid size={18} />
            <span>Painel</span>
          </button>
          <div className="mobile-nav-slot">
            {showMapGuideAlert && mobileView === 'panel' && status === 'ready' && (
              <div className="mobile-map-callout" role="alert">
                <button
                  type="button"
                  className="mobile-map-callout-trigger"
                  onClick={openMapFromGuide}
                >
                  <span className="mobile-map-callout-dot" aria-hidden="true" />
                  <span>Veja no <strong>Mapa</strong></span>
                  <ArrowDown size={14} className="mobile-map-callout-arrow" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="mobile-map-callout-dismiss"
                  onClick={() => setShowMapGuideAlert(false)}
                  aria-label="Dispensar alerta do mapa"
                >
                  <X size={12} />
                </button>
              </div>
            )}
            <button
              type="button"
              className={[
                'mobile-nav-btn',
                mobileView === 'map' ? 'mobile-nav-btn-active' : '',
                showMapGuideAlert && mobileView === 'panel' && status === 'ready' ? 'mobile-nav-btn-alert' : ''
              ].filter(Boolean).join(' ')}
              onClick={openMapFromGuide}
            >
              <span className="mobile-nav-icon-wrap">
                <MapIcon size={18} />
                {showMapGuideAlert && mobileView === 'panel' && status === 'ready' && (
                  <span className="mobile-nav-alert-badge" aria-hidden="true" />
                )}
              </span>
              <span>Mapa</span>
            </button>
          </div>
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

      {showPackageFinder && (
        <Suspense fallback={null}>
          <PackageFinderModal
            isOpen={showPackageFinder}
            items={items}
            stopStatuses={stopStatuses}
            stopInfoByItemId={stopInfoByItemId}
            onMakeStopNext={handleMakeStopNext}
            onMarkDone={(idx) => markStatus(idx, 'done')}
            onClose={() => setShowPackageFinder(false)}
          />
        </Suspense>
      )}

      {showAddStopModal && (
        <Suspense fallback={null}>
          <AddStopModal
            isOpen={showAddStopModal}
            isSubmitting={isAddingStop}
            onAddStop={handleAddManualStop}
            onClose={() => setShowAddStopModal(false)}
          />
        </Suspense>
      )}

      {showRouteOptions && (
        <Suspense fallback={null}>
          <RouteOptionsModal
            isOpen={showRouteOptions}
            items={items}
            hasGpsOrigin={items.some((item) => String(item.id) === 'gps-origin')}
            isLocatingGps={isLocatingGps}
            onUseGpsStart={handleUseGpsStart}
            deliveryCountMode={deliveryCountMode}
            onChangeDeliveryCountMode={(val) => setDeliveryCountMode(val === 'stops' ? 'stops' : 'packages')}
            roundTrip={roundTrip}
            onChangeRoundTrip={setRoundTrip}
            startPointId={startPointId}
            onChangeStartPointId={setStartPointId}
            canMapColumns={Boolean(lastUploadedFile)}
            onOpenColumnMapper={handleOpenColumnMapper}
            onOpenSettings={() => switchToTab('settings')}
            onClose={() => setShowRouteOptions(false)}
          />
        </Suspense>
      )}

      {showPasteModal && (
        <Suspense fallback={null}>
          <PasteAddressesModal
            isOpen={showPasteModal}
            onApplyAddresses={(parsed) => {
              setShowPasteModal(false);
              applyParsedItems(parsed, `${parsed.length} endereço(s) carregado(s).`);
            }}
            onClose={() => setShowPasteModal(false)}
          />
        </Suspense>
      )}

      {toast && (
        <div
          className={[
            'app-toast',
            `app-toast-${toast.type}`,
            'no-print',
            isMobile && showMapGuideAlert && mobileView === 'panel' ? 'app-toast-above-callout' : ''
          ].filter(Boolean).join(' ')}
          role="status"
          aria-live="polite"
        >
          <span>{toast.message}</span>
          {toast.canUndo && (
            <button type="button" className="toast-undo-btn" onClick={handleUndoLastAction}>
              <RotateCcw size={12} /> Desfazer
            </button>
          )}
          {toast.type === 'error' && (
            <button
              type="button"
              className="toast-close-btn"
              onClick={() => setToast(null)}
              aria-label="Fechar aviso"
            >
              <X size={13} />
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
