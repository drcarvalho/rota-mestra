import React, { useState, useEffect, useMemo, useRef, Suspense, lazy } from 'react';
import {
  Play, RefreshCw, Navigation, Crosshair, Map as MapIcon,
  Truck, LayoutGrid, Settings as SettingsIcon, History,
  Sun, Moon, SkipForward
} from 'lucide-react';
import confetti from 'canvas-confetti';

import { parseFile, inspectFileColumns } from './utils/fileParser';
import { geocodeBatch, clearGeocodeCache, saveManualPin } from './utils/geocoding';
import { optimizeRoute } from './utils/optimizer';
import { cleanOptimizationItems } from './utils/routeCleanup';
import { buildStopGroups } from './utils/stopGrouping';
import { exportEnrichedExcel } from './utils/cacheExport';
import { hasValidCoords, buildSingleStopGoogleMapsUrl } from './utils/navigation';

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
import { useWorkspacePersistence, useRouteHistory } from './hooks/useRoutePersistence';

const MapView = lazy(() => import('./components/MapView'));

const WORKSPACE_KEY = 'rota_mestra_v4_elite';
const HISTORY_KEY = 'rota_mestra_v4_history';
const ACTION_QUEUE_KEY = 'rota_mestra_action_queue_v1';
const DRIVER_DETAIL_KEY = 'rota_mestra_driver_detail_mode_v1';
const GEOCODE_MODE_KEY = 'rota_mestra_geocode_mode_v1';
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

const isStopResolved = (statusValue) => statusValue === 'done' || statusValue === 'failed';
const buildInitialStopStatuses = (routeItems) => routeItems.reduce((acc, item, idx) => {
  acc[String(item.id)] = idx === 0 ? 'done' : 'pending';
  return acc;
}, {});
const pluralize = (count, singular, plural = `${singular}s`) => `${count} ${count === 1 ? singular : plural}`;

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
  const fuelPrice = 5.8;
  const autonomy = 12;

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
  const [installPromptEvent, setInstallPromptEvent] = useState(null);
  const [isAppInstalled, setIsAppInstalled] = useState(() => {
    if (typeof window === 'undefined') return false;
    if (window.matchMedia('(display-mode: standalone)').matches) return true;
    return Boolean(window.navigator.standalone);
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
  const showToast = (message, type = 'info') => setToast({ message, type });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', isDarkMode ? 'dark' : 'light');
  }, [isDarkMode]);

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
    showToast('Conexão restaurada. Alterações salvas localmente.', 'success');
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
    const timer = setTimeout(() => setToast(null), 2800);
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

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onBeforeInstallPrompt = (event) => {
      event.preventDefault();
      setInstallPromptEvent(event);
    };
    const onAppInstalled = () => {
      setIsAppInstalled(true);
      setInstallPromptEvent(null);
      setToast({ message: 'App instalado com sucesso.', type: 'success' });
    };
    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const onDisplayModeChange = (e) => {
      if (e.matches) {
        setIsAppInstalled(true);
        setInstallPromptEvent(null);
      }
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    if (mediaQuery.addEventListener) mediaQuery.addEventListener('change', onDisplayModeChange);
    else mediaQuery.addListener(onDisplayModeChange);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
      if (mediaQuery.removeEventListener) mediaQuery.removeEventListener('change', onDisplayModeChange);
      else mediaQuery.removeListener(onDisplayModeChange);
    };
  }, []);

  const handleInstallApp = async () => {
    if (isAppInstalled) {
      showToast('Este app já está instalado.', 'info');
      return;
    }
    if (installPromptEvent) {
      installPromptEvent.prompt();
      const choice = await installPromptEvent.userChoice;
      setInstallPromptEvent(null);
      showToast(choice?.outcome === 'accepted' ? 'Instalação iniciada.' : 'Instalação cancelada.', choice?.outcome === 'accepted' ? 'success' : 'info');
      return;
    }
    const isIos = /iphone|ipad|ipod/.test(String(window.navigator.userAgent || '').toLowerCase());
    showToast(
      isIos ? 'No Safari: Compartilhar -> Adicionar à Tela de Início.' : 'No Chrome/Edge: menu do navegador -> Instalar app.',
      'info'
    );
  };

  const resetWorkspace = () => {
    if (!window.confirm('Começar nova rota? Isso limpa a rota atual.')) return;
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
    showToast('Rota limpa.', 'info');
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

  const applyParsedItems = (data, message = 'Planilha carregada.') => {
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
      const reorderedPending = optimized.orderedItems.slice(1);
      setItems([...resolvedItems, ...reorderedPending]);
      setRouteInfo((prev) => ({
        ...prev,
        geometry: optimized.geometry || prev?.geometry || null,
        distance: optimized.distance,
        duration: optimized.duration,
        meta: { ...(prev?.meta || {}), liveReoptimized: true, reoptimizedFromGps: true }
      }));
      showToast('Entregas restantes reotimizadas a partir do seu GPS.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setIsLocatingGps(false);
    }
  };

  const handleUpdateStopCoords = (itemIds, nextCoords) => {
    const idSet = new Set((itemIds || []).map((id) => String(id)));
    if (idSet.size === 0 || !nextCoords) return;
    const affectedItems = items.filter((item) => idSet.has(String(item.id)));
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
          const synced = results.some(Boolean);
          showToast(
            synced
              ? 'Pino salvo localmente e compartilhado no cache da equipe.'
              : 'Posição ajustada e salva neste aparelho.',
            'info'
          );
        })
        .catch(() => {
          showToast('Posição do marcador ajustada.', 'info');
        });
    }
  };

  const applyGeocodeIssueEdits = () => {
    if (!geocodeIssues.length) return;
    const updates = new Map();
    geocodeIssues.forEach((issue) => {
      const nextAddress = String(geocodeIssueEdits[String(issue.id)] ?? issue.address).trim();
      if (nextAddress && nextAddress !== issue.address) {
        updates.set(String(issue.id), nextAddress);
      }
    });
    if (updates.size === 0) {
      showToast('Edite ao menos um endereço para atualizar.', 'info');
      return;
    }
    setItems((prev) => prev.map((item) => (updates.has(String(item.id)) ? { ...item, address: updates.get(String(item.id)) } : item)));
    setGeocodeIssues((prev) => prev.map((issue) => (updates.has(String(issue.id)) ? { ...issue, address: updates.get(String(issue.id)) } : issue)));
    showToast(`${updates.size} endereço(s) atualizado(s). Clique em "Otimizar rota" novamente.`, 'success');
  };

  const handleExportDiagnosticExcel = async () => {
    try {
      const count = await exportEnrichedExcel(items, stopStatuses, { unresolvedItems: geocodeIssues, failureReasons });
      showToast(`Excel de diagnóstico salvo (${count} registros).`, 'success');
    } catch {
      showToast('Não foi possível exportar o Excel.', 'error');
    }
  };

  const startOptimization = async () => {
    if (!items.length) return;
    if (status === 'geocoding' || status === 'optimizing' || status === 'uploading') return;
    reoptSeqRef.current += 1;
    setProgress(0);
    setStatus('geocoding');
    setGeocodeMetrics({ ...EMPTY_GEOCODE_METRICS, mode: geocodeMode, total: items.length });
    let optimizeProgressTimer = null;
    try {
      const geo = await geocodeBatch(items, (c, t) => {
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
      if (unresolvedItems.length > 0) {
        showToast(`${unresolvedItems.length} endereço(s) não localizado(s). Revise no painel e tente novamente.`, 'info');
      } else if (approximateCount > 0) {
        showToast(`${approximateCount} ponto(s) com pino aproximado (CEP/bairro). Arraste no mapa se precisar.`, 'info');
      }
      const validItemsRaw = geo.filter((item) => item.status === 'success' && hasValidCoords(item));
      if (!validItemsRaw.length) throw new Error('Não foi possível localizar os endereços da planilha.');
      const cleaned = cleanOptimizationItems(validItemsRaw);
      const validItems = cleaned.items;
      if (cleaned.removedDuplicates > 0) showToast(`${cleaned.removedDuplicates} duplicidade(s) removida(s).`, 'info');
      if (cleaned.removedOutliers > 0) showToast(`${cleaned.removedOutliers} ponto(s) distante(s) removido(s) por consistência.`, 'info');
      if (validItems.length < 2) throw new Error('Não há pontos suficientes para otimizar após validação.');

      setStatus('optimizing');
      setProgress((prev) => Math.max(prev, 82));
      optimizeProgressTimer = setInterval(() => {
        setProgress((prev) => (prev < 97 ? prev + 1 : prev));
      }, 120);

      let res;
      let orderedItems;
      if (deliveryCountMode === 'stops') {
        const startItem = validItems[0];
        const groups = buildStopGroups(validItems);
        const stopItems = [
          { ...startItem, id: 'stop-origin', label: 'Início', isOrigin: true },
          ...groups.map((group) => {
            const markerItem = group.items.find(hasValidCoords) || group.items[0];
            return { ...markerItem, id: `stop-${group.key}`, label: `Parada ${group.stopOrder}`, groupKey: group.key };
          })
        ];
        const matchedGroupIdx = startPointId && String(startPointId) !== String(startItem.id)
          ? groups.findIndex((group) => group.items.some((item) => String(item.id) === String(startPointId)))
          : -1;
        const startGroupIndex = matchedGroupIdx >= 0 ? matchedGroupIdx + 1 : 0;
        const stopResult = await optimizeRoute(stopItems, { roundTrip, startIndex: startGroupIndex, optimizeBy, routeProfile });
        const groupsByKey = new Map(groups.map((group) => [group.key, group]));
        orderedItems = stopResult.orderedItems.flatMap((stop, stopOrderIdx) => {
          if (stop.isOrigin) return [startItem];
          const groupItems = [...(groupsByKey.get(stop.groupKey)?.items || [])];
          if (stopOrderIdx === 0) {
            const preferredStartIdx = groupItems.findIndex((item) => String(item.id) === String(startPointId));
            if (preferredStartIdx > 0) {
              const [preferred] = groupItems.splice(preferredStartIdx, 1);
              groupItems.unshift(preferred);
            }
          }
          return groupItems;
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
      const optimizedDistanceKm = Number.isFinite(res?.distance) ? res.distance / 1000 : null;
      const optimizedDurationMin = Number.isFinite(res?.duration) ? Math.round(res.duration / 60) : null;
      if (optimizedDistanceKm !== null && optimizedDurationMin !== null) {
        showToast(`Rota otimizada: ${optimizedDistanceKm.toFixed(1)} km · ${optimizedDurationMin} min`, 'success');
      }
      confetti({ particleCount: 160, spread: 70, origin: { y: 0.7 } });
    } catch (err) {
      showToast(err.message, 'error');
      setStatus('idle');
    } finally {
      if (optimizeProgressTimer) clearInterval(optimizeProgressTimer);
    }
  };

  const markStatus = (idx, s, reason = '') => {
    if (!items[idx]) return;
    const stopId = String(items[idx].id);
    setStopStatuses((prev) => ({ ...prev, [stopId]: s }));
    setFailureReasons((prev) => {
      const next = { ...prev };
      if (s === 'failed' && reason) next[stopId] = reason;
      else delete next[stopId];
      return next;
    });
    if (!isOnline) {
      setPendingActions((current) => [...current, { stopId, status: s, reason, timestamp: Date.now() }]);
      showToast('Sem internet. Ação salva localmente.', 'info');
      return;
    }
    showToast(s === 'done' ? 'Entrega marcada.' : (reason ? `Falha: ${reason}` : 'Marcado como não entregue.'), s === 'done' ? 'success' : 'error');
    if (!autoReoptimize || status !== 'ready' || idx < 1) return;
    const currentAnchor = items[idx];
    const nextStatuses = { ...stopStatuses, [stopId]: s };
    const fixedPart = items.filter((item, itemIdx) => itemIdx <= idx || (nextStatuses[String(item.id)] || 'pending') !== 'pending');
    const pendingTail = items.filter((item, itemIdx) => itemIdx > idx && (nextStatuses[String(item.id)] || 'pending') === 'pending');
    if (pendingTail.length < 2 || !hasValidCoords(currentAnchor)) return;
    const seq = ++reoptSeqRef.current;
    setTimeout(async () => {
      try {
        const optimizedTail = await optimizeRoute([currentAnchor, ...pendingTail], { roundTrip: false, startIndex: 0, optimizeBy, routeProfile });
        if (seq !== reoptSeqRef.current) return;
        setItems([...fixedPart, ...optimizedTail.orderedItems.slice(1)]);
        setRouteInfo((prev) => ({
          ...prev,
          geometry: optimizedTail.geometry || prev?.geometry || null,
          meta: { ...(prev?.meta || {}), liveReoptimized: true }
        }));
      } catch {
        // noop
      }
    }, 150);
  };

  const markStopByItemIds = (itemIds, s, reason = '') => {
    if (!Array.isArray(itemIds) || itemIds.length === 0) return;
    setStopStatuses((prev) => {
      const next = { ...prev };
      itemIds.forEach((id) => { next[String(id)] = s; });
      return next;
    });
    setFailureReasons((prev) => {
      const next = { ...prev };
      itemIds.forEach((id) => {
        if (s === 'failed' && reason) next[String(id)] = reason;
        else delete next[String(id)];
      });
      return next;
    });
    if (!isOnline) {
      setPendingActions((current) => [...current, ...itemIds.map((id) => ({ stopId: String(id), status: s, reason, timestamp: Date.now() }))]);
      showToast('Sem internet. Ações da parada salvas localmente.', 'info');
      return;
    }
    showToast(s === 'done' ? 'Parada marcada como entregue.' : 'Parada marcada como não entregue.', s === 'done' ? 'success' : 'error');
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
    reoptSeqRef.current += 1;
    setItems((prev) => {
      if (idx <= 0 || idx >= prev.length - 1) return prev;
      const next = [...prev];
      const [skipped] = next.splice(idx, 1);
      next.push(skipped);
      return next;
    });
    showToast('Entrega movida para o final da rota.', 'info');
  };

  const currentIdx = items.findIndex((it, i) => i > 0 && !isStopResolved(stopStatuses[String(it.id)]));
  const currentItem = currentIdx > 0 ? items[currentIdx] : null;
  const upcomingStops = items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item, idx }) => idx > 0 && (stopStatuses[String(item.id)] || 'pending') === 'pending')
    .slice(0, 4);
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
  const estimatedFuelCost = optimizedKm !== null ? (optimizedKm / autonomy) * fuelPrice : null;
  const routeObjectiveLabel = optimizeBy === 'duration' ? 'Menor tempo' : 'Menor distância';
  const routeQuality = (() => {
    if (baselineKm === null || optimizedKm === null || baselineKm <= 0) return null;
    const reductionPercent = ((baselineKm - optimizedKm) / baselineKm) * 100;
    if (reductionPercent >= 20) return { label: 'Excelente', tone: 'success' };
    if (reductionPercent >= 10) return { label: 'Muito boa', tone: 'info' };
    if (reductionPercent >= 3) return { label: 'Boa', tone: 'warning' };
    return { label: 'Sem ganho relevante', tone: 'neutral' };
  })();

  const openCurrentNavigation = () => {
    if (!currentItem) {
      showToast('Não há entrega pendente.', 'info');
      return;
    }
    window.open(buildSingleStopGoogleMapsUrl(currentItem), '_blank', 'noopener,noreferrer');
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
    showToast('Rota guardada no histórico.', 'success');
  };

  const processingLabel = status === 'uploading'
    ? 'Importando planilha'
    : status === 'geocoding'
      ? 'Geocodificando endereços'
      : 'Calculando melhor rota';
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

  const activeFiltersLabel = `${deliveryCountMode === 'stops' ? 'Paradas' : 'Pacotes'} + ${routeObjectiveLabel}`;
  const headerStageLabel = status === 'ready'
    ? 'Rota otimizada'
    : (status === 'geocoding' || status === 'optimizing' || status === 'uploading')
      ? processingLabel
      : routeCount > 0
        ? 'Pronto para otimizar'
        : 'Novo planejamento';

  const switchToTab = (tabKey) => {
    setActiveTab(tabKey);
    if (isMobile) setMobileView('panel');
  };

  return (
    <div className="app-shell">
      <header className="top-glass">
        <div className="brand-elite">
          <div className="brand-icon-box"><Truck size={20} /></div>
          <div className="brand-copy">
            <span className="brand-text">RotaBoa</span>
            <span className="brand-caption hide-mobile">Operação de entregas</span>
          </div>
        </div>
        <div className="header-kpis hide-mobile">
          <div className="header-pill">
            <span className={`status-dot ${
              status === 'ready' ? 'status-dot-success'
                : (status === 'geocoding' || status === 'optimizing' || status === 'uploading') ? 'status-dot-processing' : ''
            }`} />
            {headerStageLabel}
          </div>
          <div className="header-pill">{routeCountLabel}</div>
          <div className={`header-pill ${isOnline ? 'header-pill-online' : 'header-pill-offline'}`}>
            {isOnline ? 'Online' : 'Offline'}
          </div>
        </div>
        <div className="top-glass-actions">
          <Button
            variant={activeTab === 'settings' ? 'primary' : 'outline'}
            className="top-glass-settings-btn"
            onClick={() => switchToTab('settings')}
            aria-label="Abrir ajustes"
            title="Configurações"
          >
            <SettingsIcon size={16} />
            <span className="hide-mobile">Configurações</span>
          </Button>
          {!isMobile && (
            <Button
              variant="o"
              className="top-glass-icon-btn"
              onClick={toggleTheme}
              aria-label={isDarkMode ? 'Ativar tema claro' : 'Ativar tema escuro'}
              title={isDarkMode ? 'Ativar tema claro' : 'Ativar tema escuro'}
            >
              {isDarkMode ? <Sun size={17} /> : <Moon size={17} />}
            </Button>
          )}
          {!isMobile && items.length > 0 && (
            <Button variant="o" className="top-glass-reset-btn" onClick={resetWorkspace}>
              Novo planejamento
            </Button>
          )}
        </div>
      </header>

      <main className="main-viewport">
        <aside className={`side-panel ${isMobile && mobileView === 'map' ? 'hidden' : ''}`}>
          <div className="panel-tabbar-wrapper">
            <div className="panel-tabbar">
              {PANEL_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className={`panel-tab ${activeTab === tab.key ? 'panel-tab-active' : ''}`}
                  onClick={() => switchToTab(tab.key)}
                >
                  <tab.Icon size={16} />
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="bento-scroll">
            {activeTab === 'optimizer' && (
              <div key="opt" className="panel-stack">
                {items.length > 1 && (
                  <div className="counter-mode-bar">
                    <span className="config-label">Contagem</span>
                    <select
                      value={deliveryCountMode}
                      onChange={(e) => setDeliveryCountMode(e.target.value === 'stops' ? 'stops' : 'packages')}
                    >
                      <option value="packages">Por pacotes</option>
                      <option value="stops">Por paradas (agrupando quadra)</option>
                    </select>
                  </div>
                )}

                {status === 'idle' && items.length === 0 && (
                  <div className="animate-slide-up hero-container">
                    <div className="hero-badge">RotaBoa 4.1</div>
                    <h1 className="hero-title">
                      Sua rota de entregas <span className="text-gradient">em poucos toques</span>
                    </h1>
                    <p className="hero-subtitle">
                      Envie a planilha e organize a ordem das entregas rapidamente.
                    </p>
                    <div className="hero-upload-section">
                      <FileUploader onUpload={handleUpload} onValidationError={(m) => showToast(m, 'error')} />
                    </div>
                    <div className="hero-stats-row">
                      <div className="hero-stat">
                        <span className="hero-stat-value">Até 20%</span>
                        <span className="hero-stat-label">Economia</span>
                      </div>
                      <div className="hero-divider" />
                      <div className="hero-stat">
                        <span className="hero-stat-value">Rota fácil</span>
                        <span className="hero-stat-label">Menos voltas</span>
                      </div>
                      <div className="hero-divider" />
                      <div className="hero-stat">
                        <span className="hero-stat-value">Cache</span>
                        <span className="hero-stat-label">Em equipe</span>
                      </div>
                    </div>
                    <div className="hero-platforms">
                      <span className="platform-tag">Shopee (SPX)</span>
                      <span className="platform-tag">Mercado Livre</span>
                      <span className="platform-tag">CSV / Excel</span>
                    </div>
                  </div>
                )}

                {(status === 'geocoding' || status === 'optimizing' || status === 'uploading') && (
                  <div className="bento-card text-center processing-card">
                    <div className="loading-spinner processing-spinner" />
                    <h3 className="processing-title">{processingLabel}</h3>
                    <div className="progress-bar-track processing-track">
                      <div className="progress-bar-fill processing-fill" style={{ width: `${progress}%` }} />
                    </div>
                    <p className="processing-percent">{progress}%</p>
                    {status === 'geocoding' && (
                      <p className="clean-muted" style={{ marginTop: '0.45rem', fontSize: '0.78rem' }}>
                        {geocodeMetrics.processed}/{geocodeMetrics.total} · únicos {geocodeMetrics.uniqueAddresses || 0} · cache {geocodeMetrics.cacheHits || 0} · req {geocodeMetrics.networkRequests} · {geocodeElapsedLabel}
                      </p>
                    )}
                  </div>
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
                    onStartOptimization={startOptimization}
                    geocodeIssues={geocodeIssues}
                    geocodeIssueEdits={geocodeIssueEdits}
                    onChangeIssueEdit={(id, value) => setGeocodeIssueEdits((prev) => ({ ...prev, [id]: value }))}
                    onApplyGeocodeIssueEdits={applyGeocodeIssueEdits}
                    onClearGeocodeIssues={() => { setGeocodeIssues([]); setGeocodeIssueEdits({}); }}
                    onExportDiagnosticExcel={handleExportDiagnosticExcel}
                  />
                )}

                {status === 'ready' && routeInfo && (
                  <div className="animate-slide-up ready-stack">
                    <ActiveDeliveryCard
                      currentItem={currentItem}
                      currentIdx={currentIdx}
                      deliveryStats={deliveryStats}
                      deliveryProgressPercent={deliveryProgressPercent}
                      routeObjectiveLabel={routeObjectiveLabel}
                      upcomingStops={upcomingStops}
                      isMobile={isMobile}
                      onMarkDone={(idx) => markStatus(idx, 'done')}
                      onRequestFail={requestFailItem}
                      onSkipToEnd={handleSkipToEnd}
                      onOpenDriverMode={() => { setOperationMode(true); setMobileView('map'); }}
                      onOpenNavigation={openCurrentNavigation}
                    />

                    <Button variant="outline" size="sm" fullWidth onClick={() => setShowMoreTools((v) => !v)}>
                      {showMoreTools ? 'Ocultar ferramentas' : 'Ferramentas e lista'}
                    </Button>

                    {showMoreTools && (
                      <>
                        <div className="secondary-actions-row">
                          <Button variant="o" size="sm" fullWidth onClick={() => setStatus('idle')}>
                            <RefreshCw size={15} /> Editar rota
                          </Button>
                          <Button variant="outline" size="sm" fullWidth onClick={saveCurrentRoute}>
                            Salvar histórico
                          </Button>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          fullWidth
                          onClick={handleReoptimizeFromGps}
                          disabled={isLocatingGps || deliveryStats.pending < 2}
                        >
                          <Crosshair size={14} /> {isLocatingGps ? 'Buscando GPS...' : 'Reotimizar restantes do meu GPS'}
                        </Button>
                        <Button variant="outline" size="sm" fullWidth onClick={() => setShowStopList((v) => !v)}>
                          {showStopList ? 'Ocultar lista completa' : 'Ver lista completa e blocos Maps'}
                        </Button>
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
                            onCopyAddress={async (address) => {
                              try {
                                await navigator.clipboard?.writeText(address || '');
                                showToast('Endereço copiado.', 'success');
                              } catch {
                                showToast('Não foi possível copiar.', 'error');
                              }
                            }}
                          />
                        )}
                        <Button variant="outline" size="sm" fullWidth onClick={() => setShowRouteSummary((v) => !v)}>
                          {showRouteSummary ? 'Ocultar resumo operacional' : 'Ver resumo operacional'}
                        </Button>
                      </>
                    )}

                    {isMobile && currentItem && (
                      <Button variant="primary" fullWidth onClick={openCurrentNavigation}>
                        <Navigation size={16} /> Abrir no Google Maps
                      </Button>
                    )}

                    {showMoreTools && showRouteSummary && (
                      <div className="bento-card summary-card">
                        <p className="config-label">Resumo</p>
                        <div className="summary-grid">
                          <div>
                            <p className="summary-label">Distância total</p>
                            <p className="summary-value">{optimizedKm !== null ? `${optimizedKm.toFixed(1)} km` : '--'}</p>
                          </div>
                          <div>
                            <p className="summary-label">Combustível (estimado)</p>
                            <p className="summary-value">{estimatedFuelCost !== null ? `R$ ${estimatedFuelCost.toFixed(2)}` : '--'}</p>
                          </div>
                        </div>
                        {baselineKm !== null && baselineMin !== null && optimizedMin !== null && (
                          <div className="summary-compare-wrap">
                            <p className="summary-compare">
                              Antes: <b>{baselineKm.toFixed(1)} km / {baselineMin} min</b> · Agora: <b>{optimizedKm?.toFixed(1)} km / {optimizedMin} min</b>
                            </p>
                            <p className="summary-saving">
                              Economia estimada: {savedKm !== null ? `${savedKm.toFixed(1)} km` : '--'} e {savedMin !== null ? `${savedMin} min` : '--'}
                            </p>
                            {routeQuality && (
                              <p className={`summary-quality ${routeQuality.tone === 'success' ? 'summary-quality-success' : ''}`}>
                                Qualidade da rota: {routeQuality.label}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'history' && (
              <div key="hist">
                <HistoryPanel
                  routeHistory={routeHistory}
                  onClear={() => persistHistory([])}
                  onLoad={(entry) => {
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
                    switchToTab('optimizer');
                  }}
                />
              </div>
            )}

            {activeTab === 'settings' && (
              <div key="set">
                <SettingsPanel
                  onClearWorkspace={resetWorkspace}
                  onClearHistory={() => persistHistory([])}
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
                    showToast('Cache local de geocodificação limpo.', 'success');
                  }}
                />
              </div>
            )}
          </div>
        </aside>

        <div className="map-viewport">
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
                <div className="status-glow" />
                <span className="hud-title">
                  PRÓXIMA ENTREGA{currentItem.trackingCode ? ` · ${currentItem.trackingCode}` : ''}
                </span>
              </div>
              {deliveryCountMode === 'stops' && currentStopInfo && (
                <p className="clean-muted" style={{ marginBottom: '0.2rem', fontWeight: 700 }}>
                  PARADA {currentStopInfo.stopOrder} · {pluralize(currentStopInfo.packageCount, 'pacote')}
                  {currentStopProgress ? ` (${currentStopProgress.done}/${currentStopProgress.total} entregues)` : ''}
                </p>
              )}
              <h2 className="hud-address">{currentItem.displayAddress || currentItem.address}</h2>
              <div className="hud-action-grid">
                <button type="button" className="btn-elite btn-p hud-action-btn" onClick={openCurrentNavigation}>
                  <Navigation size={17} fill="white" /> Maps
                </button>
                <button type="button" className="btn-elite btn-success hud-action-btn" onClick={() => markStatus(currentIdx, 'done')}>
                  Entregue
                </button>
                <button type="button" className="btn-elite btn-danger hud-action-btn" onClick={() => requestFailItem(currentIdx)}>
                  Falha
                </button>
              </div>
              {canSkipCurrent && (
                <button
                  type="button"
                  className="btn-elite btn-o hud-skip-btn"
                  onClick={() => handleSkipToEnd(currentIdx)}
                >
                  <SkipForward size={15} /> Pular para o fim
                </button>
              )}
              {deliveryCountMode === 'stops' && currentStopInfo?.itemIds?.length > 1 && (
                <div className="secondary-actions-row" style={{ marginTop: '0.45rem' }}>
                  <button type="button" className="btn-elite btn-success hud-action-btn" onClick={() => markStopByItemIds(currentStopInfo.itemIds, 'done')}>
                    Entregue parada
                  </button>
                  <button type="button" className="btn-elite btn-danger hud-action-btn" onClick={() => requestFailStop(currentStopInfo.itemIds)}>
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
        <nav className="mobile-nav-pill">
          <button
            type="button"
            className={`nav-item ${mobileView === 'panel' && activeTab === 'optimizer' ? 'active' : ''}`}
            onClick={() => switchToTab('optimizer')}
          >
            <LayoutGrid size={18} />
            Início
          </button>
          <button
            type="button"
            className={`nav-item ${mobileView === 'map' ? 'active' : ''}`}
            onClick={() => setMobileView('map')}
          >
            <MapIcon size={18} />
            Mapa
          </button>
          <button
            type="button"
            className="nav-action-center"
            onClick={() => (currentItem ? openCurrentNavigation() : startOptimization())}
            disabled={!currentItem && (status !== 'idle' || items.length === 0)}
          >
            {status === 'ready' ? <Navigation size={19} fill="white" /> : <Play size={19} fill="white" />}
            {status === 'ready' ? 'Navegar' : 'Otimizar'}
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

      {toast && (
        <div className={`app-toast app-toast-${toast.type}`}>
          {toast.message}
        </div>
      )}
      {isMobile && pendingActions.length > 0 && (
        <div className="app-toast app-toast-info app-toast-queue">
          {pendingActions.length} ação(ões) aguardando internet
        </div>
      )}
    </div>
  );
}

export default App;
