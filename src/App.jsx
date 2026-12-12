import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense, lazy } from 'react';
import {
  Play, RefreshCw, Navigation, Crosshair, Map as MapIcon,
  Truck, LayoutGrid, Settings as SettingsIcon, History,
  Sun, Moon, SkipForward, Check, X, RotateCcw,
  ChevronDown, ChevronUp, Bookmark, List, BarChart2, Clock
} from 'lucide-react';
import confetti from 'canvas-confetti';

import { parseFile, inspectFileColumns } from './utils/fileParser';
import { geocodeBatch, clearGeocodeCache, saveManualPin } from './utils/geocoding';
import { optimizeRoute } from './utils/optimizer';
import { cleanOptimizationItems } from './utils/routeCleanup';
import { buildStopGroups } from './utils/stopGrouping';
import { exportEnrichedExcel } from './utils/cacheExport';
import { hasValidCoords, buildSingleStopGoogleMapsUrl, buildSingleStopWazeUrl } from './utils/navigation';
import { removeIdbItem } from './utils/idbStorage';
import { handleTabListKeyDown } from './utils/a11y';

import FileUploader from './components/FileUploader';
import RouteDetails from './components/RouteDetails';
import Button from './components/ui/Button';
import HistoryPanel from './components/app/HistoryPanel';
import SettingsPanel from './components/app/SettingsPanel';
import PlannerPanel from './components/app/PlannerPanel';
import ActiveDeliveryCard from './components/app/ActiveDeliveryCard';
import DriverModeOverlay from './components/app/DriverModeOverlay';
import FailureReasonModal from './components/app/FailureReasonModal';
import ColumnMapperModal from './components/app/ColumnMapperModal';
import ConfirmDialog from './components/app/ConfirmDialog';
import { useWorkspacePersistence, useRouteHistory } from './hooks/useRoutePersistence';
import { usePwaInstall } from './hooks/usePwaInstall';

const MapView = lazy(() => import('./components/MapView'));

const WORKSPACE_KEY = 'rota_mestra_v4_elite';
const HISTORY_KEY = 'rota_mestra_v4_history';
const ACTION_QUEUE_KEY = 'rota_mestra_action_queue_v1';
const DRIVER_DETAIL_KEY = 'rota_mestra_driver_detail_mode_v1';
const GEOCODE_MODE_KEY = 'rota_mestra_geocode_mode_v1';
const FUEL_CONFIG_KEY = 'rota_mestra_fuel_config_v1';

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

const isStopResolved = (statusValue) => statusValue === 'done' || statusValue === 'failed';
const buildInitialStopStatuses = (routeItems) => routeItems.reduce((acc, item, idx) => {
  acc[String(item.id)] = idx === 0 ? 'done' : 'pending';
  return acc;
}, {});
const pluralize = (count, singular, plural = `${singular}s`) => `${count} ${count === 1 ? singular : plural}`;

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
  const undoSnapshotRef = useRef(null);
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
  const [stopStatuses, setStopStatuses] = useState({});
  const [failureReasons, setFailureReasons] = useState({});
  const [failureTarget, setFailureTarget] = useState(null);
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
  const [pendingActions, setPendingActions] = useState(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(ACTION_QUEUE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const { routeHistory, persistHistory } = useRouteHistory(HISTORY_KEY);
  const showToast = (message, type = 'info', options = {}) => {
    setToast({ message, type, canUndo: Boolean(options.canUndo), id: Date.now() });
  };
  const { isAppInstalled, handleInstallApp } = usePwaInstall((msg, type) => {
    setToast({ message: msg, type, canUndo: false, id: Date.now() });
  });

  const captureUndoSnapshot = () => {
    undoSnapshotRef.current = {
      items,
      stopStatuses,
      failureReasons,
      routeInfo
    };
  };

  const handleUndoLastAction = () => {
    const snap = undoSnapshotRef.current;
    if (!snap) return;
    reoptSeqRef.current += 1;
    undoSnapshotRef.current = null;
    setItems(snap.items);
    setStopStatuses(snap.stopStatuses);
    setFailureReasons(snap.failureReasons);
    setRouteInfo(snap.routeInfo);
    showToast('Alteração desfeita.', 'info');
  };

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

  useEffect(() => {
    try {
      localStorage.setItem(ACTION_QUEUE_KEY, JSON.stringify(pendingActions));
    } catch {
      // noop
    }
  }, [pendingActions]);

  useEffect(() => {
    if (!isOnline || pendingActions.length === 0) return;
    setPendingActions([]);
    setToast({ message: 'Conexão restaurada. Alterações mantidas localmente.', type: 'success', canUndo: false, id: Date.now() });
  }, [isOnline, pendingActions.length]);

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

  const performResetWorkspace = () => {
    reoptSeqRef.current += 1;
    undoSnapshotRef.current = null;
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
    setStopStatuses({});
    setFailureReasons({});
    setFailureTarget(null);
    setPendingActions([]);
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
      localStorage.removeItem(ACTION_QUEUE_KEY);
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
    undoSnapshotRef.current = null;
    setItems(entry.items || []);
    setRouteInfo(entry.routeInfo || null);
    setRoundTrip(Boolean(entry.roundTrip));
    setOptimizeBy(entry.optimizeBy === 'duration' ? 'duration' : 'distance');
    setRouteProfile(entry.routeProfile === 'shopee' || entry.routeProfile === 'mercado_livre' ? entry.routeProfile : 'neutral');
    setStartPointId(entry.startPointId ?? null);
    setDeliveryCountMode(entry.deliveryCountMode === 'packages' ? 'packages' : 'stops');
    setStopStatuses(buildInitialStopStatuses(entry.items || []));
    setFailureReasons(entry.failureReasons && typeof entry.failureReasons === 'object' ? entry.failureReasons : {});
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
    undoSnapshotRef.current = null;
    setItems(data);
    if (data.some((item) => item.platform === 'shopee')) setRouteProfile('shopee');
    setStartPointId(null);
    setStopStatuses({});
    setFailureReasons({});
    setFailureTarget(null);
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
    undoSnapshotRef.current = null;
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
      setStopStatuses(buildInitialStopStatuses(orderedItems));
      setFailureReasons({});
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
      confetti({ particleCount: 90, spread: 60, origin: { y: 0.72 } });
    } catch (err) {
      showToast(err.message, 'error');
      setStatus('idle');
    } finally {
      if (optimizeProgressTimer) clearInterval(optimizeProgressTimer);
    }
  };

  const triggerLiveReoptimize = (anchorIdx, nextStatuses) => {
    if (!autoReoptimize || status !== 'ready' || anchorIdx < 1 || !isOnline) return;
    const currentAnchor = items[anchorIdx];
    if (!hasValidCoords(currentAnchor)) return;
    const anchorId = String(currentAnchor.id);
    const fixedPart = items.filter((item, itemIdx) => (
      itemIdx === 0
      || String(item.id) === anchorId
      || (nextStatuses[String(item.id)] || 'pending') !== 'pending'
    ));
    const pendingTail = items.filter((item, itemIdx) => (
      itemIdx > 0
      && String(item.id) !== anchorId
      && (nextStatuses[String(item.id)] || 'pending') === 'pending'
      && hasValidCoords(item)
    ));
    if (pendingTail.length < 2) return;

    const seq = ++reoptSeqRef.current;
    setTimeout(async () => {
      try {
        const optimizedTail = await optimizeRoute([currentAnchor, ...pendingTail], {
          roundTrip: false,
          startIndex: 0,
          optimizeBy,
          routeProfile
        });
        if (seq !== reoptSeqRef.current) return;
        setItems([...fixedPart, ...optimizedTail.orderedItems.slice(1)]);
        setRouteInfo((prev) => ({
          ...prev,
          geometry: optimizedTail.geometry || prev?.geometry || null,
          distance: Number.isFinite(optimizedTail.distance) ? optimizedTail.distance : prev?.distance,
          duration: Number.isFinite(optimizedTail.duration) ? optimizedTail.duration : prev?.duration,
          meta: { ...(prev?.meta || {}), liveReoptimized: true }
        }));
      } catch {
        // noop
      }
    }, 150);
  };

  const markStatus = (idx, s, reason = '') => {
    if (!items[idx]) return;
    captureUndoSnapshot();
    const stopId = String(items[idx].id);
    const nextStatuses = { ...stopStatuses, [stopId]: s };
    setStopStatuses(nextStatuses);
    setFailureReasons((prev) => {
      const next = { ...prev };
      if (s === 'failed' && reason) next[stopId] = reason;
      else delete next[stopId];
      return next;
    });
    if (!isOnline) {
      reoptSeqRef.current += 1;
      setPendingActions((current) => [...current, { stopId, status: s, reason, timestamp: Date.now() }]);
      showToast('Salvo offline.', 'info', { canUndo: true });
      return;
    }
    showToast(
      s === 'done' ? 'Entrega concluída.' : (reason ? `Falha: ${reason}` : 'Marcado como não entregue.'),
      s === 'done' ? 'success' : 'error',
      { canUndo: true }
    );
    triggerLiveReoptimize(idx, nextStatuses);
  };

  const markStopByItemIds = (itemIds, s, reason = '') => {
    if (!Array.isArray(itemIds) || itemIds.length === 0) return;
    captureUndoSnapshot();
    const nextStatuses = { ...stopStatuses };
    itemIds.forEach((id) => { nextStatuses[String(id)] = s; });
    setStopStatuses(nextStatuses);
    setFailureReasons((prev) => {
      const next = { ...prev };
      itemIds.forEach((id) => {
        if (s === 'failed' && reason) next[String(id)] = reason;
        else delete next[String(id)];
      });
      return next;
    });
    if (!isOnline) {
      reoptSeqRef.current += 1;
      setPendingActions((current) => [...current, ...itemIds.map((id) => ({ stopId: String(id), status: s, reason, timestamp: Date.now() }))]);
      showToast('Parada salva offline.', 'info', { canUndo: true });
      return;
    }
    showToast(
      s === 'done' ? 'Parada concluída.' : 'Parada marcada como falha.',
      s === 'done' ? 'success' : 'error',
      { canUndo: true }
    );
    const lastId = String(itemIds[itemIds.length - 1]);
    const anchorIdx = items.findIndex((item) => String(item.id) === lastId);
    if (anchorIdx > 0) {
      triggerLiveReoptimize(anchorIdx, nextStatuses);
    }
  };

  const requestFailItem = (idx) => {
    const target = items[idx];
    if (!target) return;
    setFailureTarget({
      key: `item-${target.id}-${Date.now()}`,
      type: 'item',
      idx,
      address: target.displayAddress || target.address
    });
  };

  const requestFailStop = (itemIds) => {
    if (!Array.isArray(itemIds) || itemIds.length === 0) return;
    const first = items.find((item) => String(item.id) === String(itemIds[0]));
    setFailureTarget({
      key: `stop-${itemIds.join(',')}-${Date.now()}`,
      type: 'stop',
      itemIds,
      address: `${itemIds.length} pacote(s) · ${first?.displayAddress || first?.address || ''}`
    });
  };

  const confirmFailureReason = (reason) => {
    if (!failureTarget) return;
    const target = failureTarget;
    setFailureTarget(null);
    if (target.type === 'stop') markStopByItemIds(target.itemIds, 'failed', reason);
    else markStatus(target.idx, 'failed', reason);
  };

  const handleSkipToEnd = (idx) => {
    if (idx <= 0 || idx >= items.length - 1) return;
    captureUndoSnapshot();
    reoptSeqRef.current += 1;
    setItems((prev) => {
      if (idx <= 0 || idx >= prev.length - 1) return prev;
      const next = [...prev];
      const [skipped] = next.splice(idx, 1);
      next.push(skipped);
      return next;
    });
    showToast('Movida para o final da rota.', 'info', { canUndo: true });
  };

  const currentIdx = items.findIndex((it, i) => i > 0 && !isStopResolved(stopStatuses[String(it.id)]));
  const currentItem = currentIdx > 0 ? items[currentIdx] : null;
  const upcomingStops = items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item, idx }) => idx > 0 && (stopStatuses[String(item.id)] || 'pending') === 'pending')
    .slice(0, 5);
  const deliveryStats = items.reduce((acc, item, idx) => {
    if (idx === 0) return acc;
    acc.total += 1;
    const statusValue = stopStatuses[String(item.id)] || 'pending';
    if (statusValue === 'done') acc.done += 1;
    else if (statusValue === 'failed') acc.failed += 1;
    else acc.pending += 1;
    return acc;
  }, { total: 0, done: 0, failed: 0, pending: 0 });
  const deliveryProgressPercent = deliveryStats.total > 0 ? Math.round((deliveryStats.done / deliveryStats.total) * 100) : 0;
  const canSkipCurrent = deliveryStats.pending > 1 && currentIdx > 0 && currentIdx < items.length - 1;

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

  const openCurrentNavigation = () => {
    if (!currentItem) {
      showToast('Não há entrega pendente.', 'info');
      return;
    }
    window.open(buildSingleStopGoogleMapsUrl(currentItem), '_blank', 'noopener,noreferrer');
  };

  const openCurrentWaze = () => {
    if (!currentItem) {
      showToast('Não há entrega pendente.', 'info');
      return;
    }
    window.open(buildSingleStopWazeUrl(currentItem), '_blank', 'noopener,noreferrer');
  };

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
                <ol className="workflow-steps no-print" aria-label="Etapas do processo">
                  {WORKFLOW_STEPS.map(({ step, label }) => {
                    const state = step < currentStep ? 'done' : step === currentStep ? 'active' : 'todo';
                    const canReturnToStep1 = step === 1 && items.length > 0 && !isProcessing;
                    const canReturnToStep2 = step === 2 && status === 'ready' && !isProcessing;
                    const isInteractive = canReturnToStep1 || canReturnToStep2;
                    return (
                      <li key={step} className={`workflow-step workflow-step-${state}`}>
                        {isInteractive ? (
                          <button
                            type="button"
                            className="workflow-step-btn"
                            onClick={() => (canReturnToStep1 ? resetWorkspace() : setStatus('idle'))}
                            title={canReturnToStep1 ? 'Trocar planilha' : 'Voltar para configurar rota'}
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
                        <Clock size={14} aria-hidden="true" />
                        <span>Reabrir: <strong>{routeHistory[0].title}</strong></span>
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
                    onClearGeocodeIssues={() => { setGeocodeIssues([]); setGeocodeIssueEdits({}); }}
                    onExportDiagnosticExcel={handleExportDiagnosticExcel}
                  />
                )}

                {status === 'ready' && routeInfo && (
                  <div className="animate-fade-in panel-stack">
                    <div className="no-print panel-stack">
                      <ActiveDeliveryCard
                        currentItem={currentItem}
                        currentIdx={currentIdx}
                        deliveryStats={deliveryStats}
                        deliveryProgressPercent={deliveryProgressPercent}
                        optimizedKm={optimizedKm}
                        optimizedMin={optimizedMin}
                        routeObjectiveLabel={routeObjectiveLabel}
                        upcomingStops={upcomingStops}
                        isMobile={isMobile}
                        onMarkDone={(idx) => markStatus(idx, 'done')}
                        onRequestFail={requestFailItem}
                        onSkipToEnd={handleSkipToEnd}
                        onCopyText={handleCopyText}
                        onOpenDriverMode={() => { setOperationMode(true); setMobileView('map'); }}
                        onOpenNavigation={openCurrentNavigation}
                        onOpenWaze={openCurrentWaze}
                        onExportExcel={handleExportDiagnosticExcel}
                        onSaveHistory={saveCurrentRoute}
                        onResetWorkspace={resetWorkspace}
                      />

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
                          <section className="card summary-card no-print">
                            <h3 className="settings-group-label">Resumo operacional</h3>
                            <div className="metric-strip metric-strip-2">
                              <div className="metric-cell">
                                <span className="metric-value tabular-nums">
                                  {optimizedKm !== null ? `${optimizedKm.toFixed(1)} km` : '--'}
                                </span>
                                <span className="metric-label">Distância total</span>
                              </div>
                              <div className="metric-cell">
                                <span className="metric-value tabular-nums">
                                  {estimatedFuelCost !== null ? `R$ ${estimatedFuelCost.toFixed(2)}` : '--'}
                                </span>
                                <span className="metric-label">Combustível est.</span>
                              </div>
                            </div>
                            {baselineKm !== null && baselineMin !== null && optimizedMin !== null && (
                              <div className="summary-compare-box tabular-nums">
                                <p>
                                  Antes: <strong>{baselineKm.toFixed(1)} km · {baselineMin} min</strong>
                                </p>
                                <p>
                                  Depois: <strong>{optimizedKm?.toFixed(1)} km · {optimizedMin} min</strong>
                                </p>
                                <p className="summary-saving">
                                  Economia: {savedKm !== null ? `${savedKm.toFixed(1)} km` : '--'} e {savedMin !== null ? `${savedMin} min` : '--'}
                                </p>
                                {routeQuality && (
                                  <p className="clean-muted">Resultado: {routeQuality.label}</p>
                                )}
                              </div>
                            )}
                          </section>
                        )}

                        {showStopList && (
                          <RouteDetails
                            items={items}
                            unresolvedItems={geocodeIssues}
                            stopStatuses={stopStatuses}
                            failureReasons={failureReasons}
                            deliveryCountMode={deliveryCountMode}
                            onActionFeedback={showToast}
                            onMarkDone={(idx) => markStatus(idx, 'done')}
                            onMarkFailed={requestFailItem}
                            onCopyAddress={(address) => handleCopyText(address, 'Endereço copiado.')}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'history' && (
              <HistoryPanel
                routeHistory={routeHistory}
                onClear={requestClearHistory}
                onDeleteEntry={handleDeleteHistoryEntry}
                onLoad={loadHistoryEntry}
              />
            )}

            {activeTab === 'settings' && (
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
              />
            )}
          </div>
        </aside>

        <div className="map-viewport no-print">
          <Suspense fallback={<div className="map-loading"><div className="loading-spinner" /></div>}>
            <MapView
              items={items}
              routeGeometry={routeInfo?.geometry}
              stopStatuses={stopStatuses}
              nextStopIndex={currentIdx}
              deliveryCountMode={deliveryCountMode}
              isVisible={!(isMobile && mobileView === 'panel')}
              isDarkMode={isDarkMode}
              onUpdateCoords={!operationMode ? handleUpdateStopCoords : undefined}
            />
          </Suspense>

          {isMobile && !operationMode && mobileView === 'map' && status === 'ready' && currentItem && (
            <div className="hud-card">
              <div className="hud-head">
                <span className="hud-title tabular-nums">
                  Próxima{currentItem.trackingCode ? ` · ${currentItem.trackingCode}` : ''}
                </span>
                {deliveryCountMode === 'stops' && currentStopInfo && (
                  <span className="hud-meta tabular-nums">
                    Parada {currentStopInfo.stopOrder}
                    {currentStopProgress ? ` (${currentStopProgress.done}/${currentStopProgress.total})` : ''}
                  </span>
                )}
              </div>
              <h2 className="hud-address">{currentItem.displayAddress || currentItem.address}</h2>
              <div className="hud-action-grid">
                <button type="button" className="btn btn-primary btn-sm" onClick={openCurrentNavigation}>
                  <Navigation size={15} /> Maps
                </button>
                <button type="button" className="btn btn-success btn-sm" onClick={() => markStatus(currentIdx, 'done')}>
                  <Check size={15} /> Entregue
                </button>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => requestFailItem(currentIdx)}>
                  <X size={15} /> Falha
                </button>
              </div>
              {canSkipCurrent && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-full hud-skip-btn"
                  onClick={() => handleSkipToEnd(currentIdx)}
                >
                  <SkipForward size={14} /> Pular para o fim
                </button>
              )}
              {deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1 && (
                <div className="field-grid-2" style={{ marginTop: '0.4rem' }}>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm btn-full"
                    onClick={() => markStopByItemIds(currentStopInfo.itemIds, 'done')}
                  >
                    Entregue parada ({currentStopInfo.packageCount})
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm btn-full btn-danger-soft"
                    onClick={() => requestFailStop(currentStopInfo.itemIds)}
                  >
                    Falha parada
                  </button>
                </div>
              )}
            </div>
          )}

          {isMobile && operationMode && status === 'ready' && (
            <DriverModeOverlay
              activeFiltersLabel={activeFiltersLabel}
              driverDetailMode={driverDetailMode}
              onToggleDetailMode={() => setDriverDetailMode((mode) => (mode === 'detailed' ? 'compact' : 'detailed'))}
              onClose={() => setOperationMode(false)}
              currentItem={currentItem}
              currentIdx={currentIdx}
              canSkip={canSkipCurrent}
              deliveryCountMode={deliveryCountMode}
              currentStopInfo={currentStopInfo}
              currentStopProgress={currentStopProgress}
              onMarkDone={(idx) => markStatus(idx, 'done')}
              onRequestFail={requestFailItem}
              onSkipToEnd={handleSkipToEnd}
              onOpenNavigation={openCurrentNavigation}
              onMarkStopDone={(itemIds) => markStopByItemIds(itemIds, 'done')}
              onRequestStopFail={requestFailStop}
            />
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
            onClick={() => (currentItem ? openCurrentNavigation() : startOptimization())}
            disabled={!currentItem && (status !== 'idle' || items.length === 0)}
          >
            {status === 'ready' ? <Navigation size={16} /> : <Play size={16} />}
            <span>{status === 'ready' ? 'Navegar' : 'Otimizar'}</span>
          </button>
        </nav>
      )}

      {failureTarget && (
        <FailureReasonModal
          key={failureTarget.key}
          target={failureTarget}
          onConfirm={confirmFailureReason}
          onCancel={() => setFailureTarget(null)}
        />
      )}

      {columnInspection && (
        <ColumnMapperModal
          key={`${columnInspection.fileName}-${columnInspection.openedAt}`}
          inspection={columnInspection}
          onApply={handleApplyColumnMapping}
          onCancel={() => setColumnInspection(null)}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(confirmDialog)}
        title={confirmDialog?.title || ''}
        message={confirmDialog?.message || ''}
        confirmLabel={confirmDialog?.confirmLabel || 'Confirmar'}
        onConfirm={() => confirmDialog?.onConfirm?.()}
        onCancel={() => setConfirmDialog(null)}
      />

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
