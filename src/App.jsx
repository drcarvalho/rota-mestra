import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense, lazy } from 'react';
import {
  RefreshCw, Crosshair, Map as MapIcon,
  Truck, LayoutGrid, Settings as SettingsIcon, History,
  Sun, Moon, RotateCcw, ArrowDown, X, Check,
  ChevronRight, List, Search, Plus, Share2, Navigation
} from 'lucide-react';

import { clearGeocodeCache } from './utils/geocoding';
import { buildStopGroups } from './utils/stopGrouping';
import { exportEnrichedExcel } from './utils/cacheExport';
import { fetchSharedRouteSnapshot } from './utils/routeShare';
import {
  hasValidCoords,
  pluralize,
  formatStopAddressParts
} from './utils/navigation';
import { removeIdbItem } from './utils/idbStorage';
import { exportLocalData, eraseLocalData } from './utils/localData';
import { handleTabListKeyDown } from './utils/a11y';
import {
  FREE_BETA, buildDemoRoute, isDemoItems, loadSavedStart,
  normalizeAddressKey, trackEvent
} from './utils/growth';

import Button from './components/ui/Button';
import OperationalDashboard from './components/app/OperationalDashboard';
import { useAppSettings } from './hooks/useAppSettings';
import { useWorkspacePersistence, useRouteHistory } from './hooks/useRoutePersistence';
import { useDeliveryExecution, buildInitialStopStatuses } from './hooks/useDeliveryExecution';
import { useRouteNavigation } from './hooks/useRouteNavigation';
import { useRoutePlanning } from './hooks/useRoutePlanning';
import { usePwaInstall } from './hooks/usePwaInstall';
import { useWakeLock } from './hooks/useWakeLock';
import { useLiveDriverPosition } from './hooks/useLiveDriverPosition';

const MapView = lazy(() => import('./components/MapView'));
const RouteDetails = lazy(() => import('./components/RouteDetails'));
const RouteSummaryDashboard = lazy(() => import('./components/app/RouteSummaryDashboard'));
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
const PlansModal = lazy(() => import('./components/app/PlansModal'));
const LegalModal = lazy(() => import('./components/app/LegalModal'));

const WORKSPACE_KEY = 'rota_mestra_v4_elite';
const HISTORY_KEY = 'rota_mestra_v4_history';

const PANEL_TABS = [
  { key: 'optimizer', label: 'Início', Icon: LayoutGrid },
  { key: 'history', label: 'Histórico', Icon: History },
  { key: 'settings', label: 'Configurações', Icon: SettingsIcon }
];

function App() {
  const reoptSeqRef = useRef(0);

  const {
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
  } = useAppSettings();

  const [items, setItems] = useState([]);
  const [status, setStatus] = useState('idle');
  const [progress, setProgress] = useState(0);
  const [routeInfo, setRouteInfo] = useState(null);
  const [roundTrip, setRoundTrip] = useState(false);
  const [startPointId, setStartPointId] = useState(null);
  const [optimizeBy, setOptimizeBy] = useState('distance');
  const [routeProfile, setRouteProfile] = useState('neutral');
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth <= 1024 : false);
  const [isOnline, setIsOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [mobileView, setMobileView] = useState('panel');
  const [showMapGuideAlert, setShowMapGuideAlert] = useState(false);
  const [toast, setToast] = useState(null);
  const [swWaitingWorker, setSwWaitingWorker] = useState(null);
  const [activeTab, setActiveTab] = useState(() => {
    if (typeof window === 'undefined') return 'optimizer';
    try {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      return tabParam === 'history' || tabParam === 'settings' ? tabParam : 'optimizer';
    } catch {
      return 'optimizer';
    }
  });
  const [readyView, setReadyView] = useState('active'); // 'active' | 'list' | 'export'
  const [focusedMapStop, setFocusedMapStop] = useState(null);
  const [manualFocusNonce, setManualFocusNonce] = useState(0);
  const [showReadyMore, setShowReadyMore] = useState(false);
  const [showPackageFinder, setShowPackageFinder] = useState(false);
  const [showAddStopModal, setShowAddStopModal] = useState(false);
  const [showRouteOptions, setShowRouteOptions] = useState(false);
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [showPlans, setShowPlans] = useState(false);
  const [betaBannerDismissed, setBetaBannerDismissed] = useState(() => {
    try { return localStorage.getItem('rota_mestra_beta_banner_dismissed_v1') === '1'; } catch { return false; }
  });
  const [showLegal, setShowLegal] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [deliveryCountMode, setDeliveryCountMode] = useState('stops');
  const [autoReoptimize] = useState(true);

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
    deliveryProofs,
    setDeliveryProofs,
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
    handleMoveStop,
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

  const {
    lastUploadedFile,
    columnInspection,
    setColumnInspection,
    isLocatingGps,
    isAddingStop,
    geocodeMetrics,
    geocodeIssues,
    setGeocodeIssues,
    geocodeIssueEdits,
    setGeocodeIssueEdits,
    clearPlanningAuxState,
    applyParsedItems,
    handleUpload,
    handleOpenColumnMapper,
    handleApplyColumnMapping,
    handleUseGpsStart,
    handleReoptimizeFromGps,
    handleUpdateStopCoords,
    handleSnapStopToCurrentGps,
    handleRemoveGeocodeIssue,
    applyGeocodeIssueEdits,
    startOptimization,
    cancelGeocoding,
    handleAddManualStop
  } = useRoutePlanning({
    items,
    setItems,
    status,
    setStatus,
    setProgress,
    setRouteInfo,
    roundTrip,
    startPointId,
    setStartPointId,
    optimizeBy,
    routeProfile,
    setRouteProfile,
    deliveryCountMode,
    geocodeMode,
    teamCode,
    isOnline,
    isMobile,
    setMobileView,
    setActiveTab,
    setShowMapGuideAlert,
    setShowStopList: (open) => setReadyView(open ? 'list' : 'active'),
    setShowReadyMore,
    setShowPackageFinder,
    setShowAddStopModal,
    setShowRouteOptions,
    setShowPasteModal,
    stopStatuses,
    setStopStatuses,
    clearUndoSnapshot,
    resetExecutionState,
    reoptSeqRef,
    routeHistory,
    persistHistory,
    showToast
  });

  const {
    handleCopyText,
    openPreferredNavigation,
    openAlternativeNavigation,
    openNavigationForItem,
    shareDaySummary,
    handleCreateDailyReminder,
    handleShareRouteLink
  } = useRouteNavigation({
    items,
    routeInfo,
    roundTrip,
    optimizeBy,
    routeProfile,
    deliveryCountMode,
    startPointId,
    stopStatuses,
    failureReasons,
    deliveryStats,
    currentItem,
    navApp,
    mapsNavMode,
    showToast
  });

  useEffect(() => {
    if (status !== 'ready') return undefined;
    const timer = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [status]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const resizer = () => setIsMobile(window.innerWidth <= 1024);
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    const onSwUpdate = (event) => {
      if (event?.detail?.worker) setSwWaitingWorker(event.detail.worker);
    };
    window.addEventListener('resize', resizer);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    window.addEventListener('rotaboa:sw-update', onSwUpdate);
    return () => {
      window.removeEventListener('resize', resizer);
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('rotaboa:sw-update', onSwUpdate);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    let code = '';
    try {
      code = String(new URLSearchParams(window.location.search).get('route') || '').trim();
    } catch {
      return undefined;
    }
    if (!code) return undefined;
    let active = true;
    fetchSharedRouteSnapshot(code)
      .then((shared) => {
        if (!active || !Array.isArray(shared?.items) || shared.items.length < 2) return;
        const initialStatuses = buildInitialStopStatuses(shared.items);
        reoptSeqRef.current += 1;
        clearUndoSnapshot();
        setItems(shared.items);
        setRouteInfo(shared.routeInfo || null);
        setRoundTrip(Boolean(shared.roundTrip));
        setOptimizeBy(shared.optimizeBy === 'duration' ? 'duration' : 'distance');
        setRouteProfile(shared.routeProfile || 'neutral');
        setStartPointId(shared.startPointId ?? null);
        setDeliveryCountMode(shared.deliveryCountMode === 'packages' ? 'packages' : 'stops');
        resetExecutionState(initialStatuses);
        setStatus(shared.routeInfo ? 'ready' : 'idle');
        setActiveTab('optimizer');
        if (isMobile && shared.routeInfo) setMobileView('map');
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.delete('route');
        window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}`);
        showToast(`Rota compartilhada aberta (código ${code}). Confira as paradas e comece.`, 'success');
      })
      .catch((err) => {
        if (active) showToast(err.message || 'Não consegui abrir a rota compartilhada. Peça um link novo para quem enviou.', 'error');
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useWorkspacePersistence({
    storageKey: WORKSPACE_KEY,
    items, routeInfo, roundTrip, startPointId, optimizeBy, routeProfile,
    stopStatuses, failureReasons, deliveryProofs, status, deliveryCountMode,
    setItems, setRouteInfo, setRoundTrip, setStartPointId, setOptimizeBy, setRouteProfile,
    setStopStatuses, setFailureReasons, setDeliveryProofs, setStatus, setDeliveryCountMode
  });

  // Partida salva entra sozinha quando uma planilha nova é importada:
  // se ela já é uma parada da lista, vira o início; se tem coordenadas
  // salvas, entra como origem (igual à partida por GPS).
  const savedStartAppliedRef = useRef('');
  useEffect(() => {
    if (status !== 'idle' || items.length < 2 || isDemoItems(items)) return;
    const savedStart = loadSavedStart();
    if (!savedStart?.address) return;
    if (items.some((item) => ['gps-origin', 'saved-origin'].includes(String(item.id)))) return;
    const signature = `${items.length}:${items[0]?.id}:${items[items.length - 1]?.id}`;
    if (savedStartAppliedRef.current === signature) return;
    const savedKey = normalizeAddressKey(savedStart.address);
    const match = items.find((item) => (
      normalizeAddressKey(item.streetAddress || item.address) === savedKey
      || normalizeAddressKey(item.address) === savedKey
    ));
    savedStartAppliedRef.current = signature;
    if (match) {
      setStartPointId(String(match.id));
      showToast('Ponto de partida salvo aplicado ao início da rota.', 'info');
    } else if (savedStart.coords
      && Number.isFinite(savedStart.coords.lat) && Number.isFinite(savedStart.coords.lon)) {
      setItems((prev) => [{
        id: 'saved-origin',
        label: 'Ponto de partida salvo',
        address: savedStart.address,
        displayAddress: savedStart.address,
        streetAddress: savedStart.address,
        coords: savedStart.coords,
        status: 'success',
        cacheStatus: 'SAVED_START',
        geocodeMeta: { strategy: 'saved-start', precision: 'saved', approximate: false },
        hasStreetNumber: true,
        priorityWeight: 1
      }, ...prev]);
      setStartPointId('saved-origin');
      showToast('Ponto de partida salvo entrou no início da rota.', 'info');
    }
  }, [status, items, showToast]);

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

  const performResetWorkspace = () => {
    reoptSeqRef.current += 1;
    setItems([]);
    clearPlanningAuxState();
    setStatus('idle');
    setProgress(0);
    setRouteInfo(null);
    setRoundTrip(false);
    setStartPointId(null);
    setOptimizeBy('distance');
    setRouteProfile('neutral');
    setDeliveryCountMode('stops');
    resetExecutionState();
    setReadyView('active');
    setFocusedMapStop(null);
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
    showToast('Rota apagada deste aparelho. Envie a planilha para montar outra.', 'info');
  };

  const resetWorkspace = () => {
    setConfirmDialog({
      title: 'Iniciar nova rota?',
      message: 'A rota atual será apagada deste aparelho. As rotas salvas continuam no Histórico.',
      confirmLabel: 'Apagar rota atual e recomeçar',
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
      message: 'Todas as rotas salvas serão apagadas deste aparelho. Não dá para desfazer.',
      confirmLabel: 'Apagar todo o histórico',
      onConfirm: () => {
        setConfirmDialog(null);
        persistHistory([]);
        void removeIdbItem(HISTORY_KEY);
        showToast('Histórico apagado.', 'info');
      }
    });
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
      entry.failureReasons && typeof entry.failureReasons === 'object' ? entry.failureReasons : {},
      entry.deliveryProofs && typeof entry.deliveryProofs === 'object' ? entry.deliveryProofs : {}
    );
    setStatus(entry.routeInfo ? 'ready' : 'idle');
    setReadyView('active');
    setFocusedMapStop(null);
    setShowReadyMore(false);
    setShowPackageFinder(false);
    setShowAddStopModal(false);
    setShowRouteOptions(false);
    setShowPasteModal(false);
    setShowMapGuideAlert(false);
    setActiveTab('optimizer');
    if (isMobile) setMobileView(entry.routeInfo ? 'map' : 'panel');
  };

  const isDemo = isDemoItems(items);

  // Rota de exemplo em 1 toque: dados fictícios com coordenadas embutidas,
  // sem geocoding/roteamento externos e sem entrar no histórico/resumo.
  const startDemoRoute = () => {
    const demo = buildDemoRoute();
    reoptSeqRef.current += 1;
    clearUndoSnapshot();
    setItems(demo.items);
    setRouteInfo(demo.routeInfo);
    setRoundTrip(false);
    setOptimizeBy('distance');
    setRouteProfile('neutral');
    setStartPointId(null);
    setDeliveryCountMode('stops');
    resetExecutionState(buildInitialStopStatuses(demo.items));
    setGeocodeIssues([]);
    setGeocodeIssueEdits({});
    setStatus('ready');
    setReadyView('active');
    setActiveTab('optimizer');
    setShowMapGuideAlert(false);
    if (isMobile) setMobileView('map');
    trackEvent('demo_started');
    showToast('Rota de exemplo aberta. Pode testar à vontade: nada aqui é entrega de verdade.', 'info');
  };

  // Link de convite com ?demo=1 abre direto na rota de exemplo.
  const demoLinkHandledRef = useRef(false);
  useEffect(() => {
    if (demoLinkHandledRef.current || typeof window === 'undefined') return undefined;
    let wantsDemo = false;
    try {
      wantsDemo = new URLSearchParams(window.location.search).get('demo') === '1';
    } catch {
      wantsDemo = false;
    }
    if (!wantsDemo) return undefined;
    demoLinkHandledRef.current = true;
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.delete('demo');
    window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}`);
    // Espera a restauração da rota salva terminar para a demo não ser
    // sobrescrita por ela.
    const timer = setTimeout(startDemoRoute, 700);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDeleteHistoryEntry = (entryId) => {
    persistHistory(routeHistory.filter((entry) => entry.id !== entryId));
    showToast('Rota apagada do histórico.', 'info');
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

  const handleFocusStopOnMap = useCallback((stopItem) => {
    if (!stopItem || !hasValidCoords(stopItem)) return;
    setFocusedMapStop(stopItem);
    setManualFocusNonce((n) => n + 1);
    if (isMobile) {
      setActiveTab('optimizer');
      setMobileView('map');
    }
  }, [isMobile]);

  const handleEditStop = useCallback((itemId, { address, observation }) => {
    const idStr = String(itemId);
    const trimmedAddr = String(address || '').trim();
    if (!trimmedAddr) return;
    setItems((prev) => prev.map((item) => {
      if (String(item.id) !== idStr) return item;
      const addrChanged = trimmedAddr !== String(item.address || '').trim();
      return {
        ...item,
        address: trimmedAddr,
        displayAddress: trimmedAddr,
        streetAddress: addrChanged ? trimmedAddr : item.streetAddress,
        observation: observation !== undefined ? observation : item.observation,
        ...(addrChanged && status === 'idle' ? { coords: null, status: 'pending' } : {})
      };
    }));
    showToast('Endereço da parada atualizado.', 'success');
  }, [status, showToast]);

  const handleRemoveStop = useCallback((itemId) => {
    const idStr = String(itemId);
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((item) => String(item.id) !== idStr));
    setStopStatuses((prev) => {
      const next = { ...prev };
      delete next[idStr];
      return next;
    });
    setGeocodeIssues((prev) => prev.filter((issue) => String(issue.id) !== idStr));
    if (String(startPointId) === idStr) {
      setStartPointId(null);
    }
    if (focusedMapStop && String(focusedMapStop.id) === idStr) {
      setFocusedMapStop(null);
    }
    showToast('Parada removida da rota.', 'info');
  }, [items.length, startPointId, focusedMapStop, setStopStatuses, setGeocodeIssues, showToast]);

  const handleExportDiagnosticExcel = async () => {
    try {
      const count = await exportEnrichedExcel(items, stopStatuses, {
        unresolvedItems: geocodeIssues,
        failureReasons,
        deliveryProofs
      });
      showToast(`Planilha baixada com ${count} ${count === 1 ? 'registro' : 'registros'}.`, 'success');
    } catch {
      showToast('Não consegui baixar a planilha. Tente de novo.', 'error');
    }
  };

  const handleApplySwUpdate = () => {
    if (!swWaitingWorker) return;
    navigator.serviceWorker?.addEventListener('controllerchange', () => {
      window.location.reload();
    }, { once: true });
    swWaitingWorker.postMessage({ type: 'SKIP_WAITING' });
    setSwWaitingWorker(null);
  };

  const baselineKm = routeInfo?.baseline?.distance ? routeInfo.baseline.distance / 1000 : null;
  const optimizedKm = routeInfo?.distance ? routeInfo.distance / 1000 : null;
  const optimizedMin = routeInfo?.duration ? Math.round(routeInfo.duration / 60) : null;
  const savedKm = baselineKm !== null && optimizedKm !== null ? Math.max(0, baselineKm - optimizedKm) : null;
  const estimatedFuelCost = optimizedKm !== null ? (optimizedKm / effectiveAutonomy) * effectiveFuelPrice : null;

  const isProcessing = status === 'geocoding' || status === 'optimizing' || status === 'uploading';
  const processingLabel = status === 'uploading'
    ? 'Lendo sua planilha'
    : status === 'geocoding'
      ? 'Procurando os endereços no mapa'
      : 'Montando a rota na melhor ordem';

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

  const pendingStopsCount = useMemo(() => {
    if (deliveryCountMode === 'stops') {
      return stopGroups.filter((group) => (
        group.items.some((pkg) => (stopStatuses[String(pkg.id)] || 'pending') === 'pending')
      )).length;
    }
    return deliveryStats.pending;
  }, [deliveryCountMode, stopGroups, stopStatuses, deliveryStats.pending]);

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
  const baseDriveRemainingMin = optimizedMin !== null
    ? (isLiveTailMetric ? optimizedMin : Math.round(optimizedMin * remainingRatio))
    : null;
  const serviceExtraMin = pendingStopsCount * serviceMinutesPerStop;
  const remainingMin = baseDriveRemainingMin !== null && (isLiveTailMetric || deliveryStats.pending < deliveryStats.total || serviceExtraMin > 0)
    ? baseDriveRemainingMin + serviceExtraMin
    : null;

  const etaClock = useMemo(() => {
    if (optimizedKm === null || optimizedMin === null) return null;
    const totalWithServiceMin = optimizedMin + (routeCount * serviceMinutesPerStop);
    const etaMins = remainingMin !== null ? remainingMin : totalWithServiceMin;
    if (etaMins <= 0) return null;
    const finishDate = new Date(nowTick + etaMins * 60000);
    return `${String(finishDate.getHours()).padStart(2, '0')}:${String(finishDate.getMinutes()).padStart(2, '0')}`;
  }, [optimizedKm, optimizedMin, routeCount, serviceMinutesPerStop, remainingMin, nowTick]);

  const totalWithServiceMin = optimizedMin !== null ? optimizedMin + (routeCount * serviceMinutesPerStop) : null;
  const savedPct = baselineKm > 0 && savedKm !== null ? Math.round((savedKm / baselineKm) * 100) : 0;

  const routeSummaryLine = useMemo(() => {
    if (optimizedKm === null || optimizedMin === null) return '';
    const parts = [`${optimizedKm.toFixed(1)} km`, `${totalWithServiceMin} min`];
    if (etaClock) parts.push(`Fim ~${etaClock}`);
    if (savedKm !== null && savedKm >= 0.3 && savedPct > 0) {
      parts.push(`−${savedKm.toFixed(1)} km (${savedPct}%)`);
    }
    if (estimatedFuelCost !== null) {
      parts.push(`~R$ ${estimatedFuelCost.toFixed(2)}`);
    }
    return parts.join(' · ');
  }, [optimizedKm, optimizedMin, totalWithServiceMin, etaClock, savedKm, savedPct, estimatedFuelCost]);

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
        ? 'Confira as paradas'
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
    <div className={`app-shell ${FREE_BETA && !betaBannerDismissed ? 'has-beta-strip' : ''}`}>
      <header className="topbar no-print">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Truck size={17} />
            <span className="brand-mark-accent" />
          </span>
          <div className="brand-text-wrap">
            <span className="brand-name">RotaBoa</span>
            <span className="brand-tagline hide-mobile">Sua rota do dia, na melhor ordem</span>
          </div>
        </div>

        <div className="topbar-status hide-mobile">
          <span className={`status-dot ${status === 'ready' ? 'dot-success' : isProcessing ? 'dot-busy' : routeCount > 0 ? 'dot-ready' : ''}`} />
          <span>{headerStageLabel}</span>
          {routeCount > 0 && (
            <>
              <span className="topbar-sep" aria-hidden="true">·</span>
              <span className="tabular-nums">{routeCountLabel}</span>
            </>
          )}
          {detectedCity && (
            <>
              <span className="topbar-sep" aria-hidden="true">·</span>
              <span>{detectedCity}</span>
            </>
          )}
          {!isOnline && (
            <span className="offline-pill">Sem internet</span>
          )}
        </div>

        <div className="topbar-actions">
          {!isOnline && isMobile && <span className="offline-pill">Sem internet</span>}
          {items.length > 0 && (
            <button type="button" className="topbar-btn" onClick={resetWorkspace}>
              Começar nova rota
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            aria-label={isDarkMode ? 'Ativar tema claro' : 'Ativar tema escuro'}
            title={isDarkMode ? 'Ativar tema claro' : 'Ativar tema escuro'}
          >
            {isDarkMode ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>
      </header>

      {FREE_BETA && !betaBannerDismissed && (
        <div className="beta-strip no-print" role="note">
          <span>
            <strong>Beta gratuito</strong> — tudo liberado por tempo limitado, sem cartão.
          </span>
          <button type="button" className="beta-strip-link" onClick={() => setShowPlans(true)}>
            Ver o que está liberado
          </button>
          <button
            type="button"
            className="beta-strip-close"
            aria-label="Fechar aviso do beta gratuito"
            onClick={() => {
              try { localStorage.setItem('rota_mestra_beta_banner_dismissed_v1', '1'); } catch { /* noop */ }
              setBetaBannerDismissed(true);
            }}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      )}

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
                    { num: 1, label: 'Enviar' },
                    { num: 2, label: 'Montar' },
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
                              <button
                                type="button"
                                className="step-guide-btn"
                                onClick={onStepClick}
                                aria-label={num === 1
                                  ? 'Voltar e enviar outra planilha'
                                  : num === 2
                                    ? 'Voltar e mudar a rota antes de montar'
                                    : 'Abrir o mapa para entregar'}
                              >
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
                  <div className="panel-stack">
                    <OperationalDashboard
                      routeHistory={routeHistory}
                      onUpload={handleUpload}
                      onValidationError={(m) => showToast(m, 'error')}
                      onOpenPasteModal={() => setShowPasteModal(true)}
                      onOpenAddStopModal={() => setShowAddStopModal(true)}
                      onLoadHistoryEntry={loadHistoryEntry}
                      onOpenHistoryTab={() => switchToTab('history')}
                      onStartDemo={startDemoRoute}
                      onFeedback={showToast}
                    />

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
                  </div>
                )}

                {isProcessing && (
                  <section className="card processing-card" aria-live="polite">
                    <div className="processing-head">
                      <div className="loading-spinner" aria-hidden="true" />
                      <div>
                        <h2 className="panel-heading">{processingLabel}</h2>
                        <p className="clean-muted">
                          {status === 'geocoding'
                            ? `${geocodeMetrics.processed} de ${geocodeMetrics.total} endereços conferidos`
                            : status === 'optimizing'
                              ? 'Colocando as paradas na melhor ordem'
                              : 'Lendo as entregas da planilha'}
                        </p>
                      </div>
                      <span className="processing-pct tabular-nums">{progress}%</span>
                    </div>

                    <div
                      className="progress-track"
                      role="progressbar"
                      aria-label={processingLabel}
                      aria-valuenow={progress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div className="progress-fill" style={{ width: `${progress}%` }} />
                    </div>

                    {status === 'geocoding' && (
                      <Button variant="outline" size="sm" fullWidth onClick={cancelGeocoding}>
                        <X size={14} /> Cancelar a busca de endereços
                      </Button>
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
                      onResetWorkspace={resetWorkspace}
                      onUseGpsStart={handleUseGpsStart}
                      isLocatingGps={isLocatingGps}
                      roundTrip={roundTrip}
                      startPointId={startPointId}
                      onChangeStartPointId={setStartPointId}
                      deliveryCountMode={deliveryCountMode}
                      onOpenOptions={() => setShowRouteOptions(true)}
                      onOpenAddStop={() => setShowAddStopModal(true)}
                      onEditStop={handleEditStop}
                      onRemoveStop={handleRemoveStop}
                      onFocusStopOnMap={handleFocusStopOnMap}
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
                    {isDemo && (
                      <div className="demo-banner no-print" role="note">
                        <p>
                          <strong>Rota de exemplo (dados fictícios).</strong>{' '}
                          Teste Navegar, Entregue e Não entregue.
                          Quando quiser, monte a sua rota com a planilha do dia.
                        </p>
                        <Button variant="primary" size="sm" fullWidth onClick={performResetWorkspace}>
                          Enviar minha planilha
                        </Button>
                      </div>
                    )}
                    {isMobile && showMapGuideAlert && mobileView === 'panel' && (
                      <div className="map-guide-alert no-print" role="alert">
                        <div className="map-guide-alert-head">
                          <div className="map-guide-alert-icon" aria-hidden="true">
                            <MapIcon size={18} />
                          </div>
                          <div className="map-guide-alert-body">
                            <p className="map-guide-alert-title">Rota pronta! Veja no mapa</p>
                            <p className="map-guide-alert-text">
                              Toque em <strong>Mapa</strong> no rodapé para ver o trajeto e começar.
                            </p>
                          </div>
                          <button
                            type="button"
                            className="map-guide-alert-close"
                            onClick={() => setShowMapGuideAlert(false)}
                            aria-label="Fechar aviso do mapa"
                            title="Fechar aviso do mapa"
                          >
                            <X size={15} />
                          </button>
                        </div>
                        <div className="map-guide-alert-footer">
                          <Button variant="primary" size="sm" fullWidth onClick={openMapFromGuide}>
                            <MapIcon size={15} /> Abrir o mapa agora
                          </Button>
                        </div>
                      </div>
                    )}

                    <div className="no-print panel-stack">
                      <Suspense fallback={null}>
                        <RouteSummaryDashboard
                          deliveryStats={deliveryStats}
                          deliveryProgressPercent={deliveryProgressPercent}
                          optimizedKm={optimizedKm}
                          remainingKm={remainingKm}
                          totalWithServiceMin={totalWithServiceMin}
                          remainingMin={remainingMin}
                          etaClock={etaClock}
                          savedKm={savedKm}
                          savedPct={savedPct}
                          estimatedFuelCost={estimatedFuelCost}
                          routeCountLabel={routeCountLabel}
                        />
                      </Suspense>

                      <div className="workspace-subtabs" role="tablist" aria-label="Modo de trabalho da rota">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={readyView === 'active'}
                          className={`subtab-btn ${readyView === 'active' ? 'subtab-btn-active' : ''}`}
                          onClick={() => setReadyView('active')}
                        >
                          <Navigation size={13} aria-hidden="true" />
                          <span>Em entrega</span>
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={readyView === 'list'}
                          className={`subtab-btn ${readyView === 'list' ? 'subtab-btn-active' : ''}`}
                          onClick={() => setReadyView('list')}
                        >
                          <List size={13} aria-hidden="true" />
                          <span className="tabular-nums">Paradas ({routeCount})</span>
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={readyView === 'export'}
                          className={`subtab-btn ${readyView === 'export' ? 'subtab-btn-active' : ''}`}
                          onClick={() => setReadyView('export')}
                        >
                          <Share2 size={13} aria-hidden="true" />
                          <span>Compartilhar</span>
                        </button>
                      </div>

                      {readyView === 'active' && (
                        <>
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
                              onMarkDone={(idx, proof) => markStatus(idx, 'done', proof)}
                              onRequestFail={requestFailItem}
                              onMarkItemByIdDone={handleMarkItemByIdDone}
                              onRequestItemByIdFail={handleRequestItemByIdFail}
                              onMarkStopDone={(itemIds) => markStopByItemIds(itemIds, 'done')}
                              onSkipToEnd={handleSkipToEnd}
                              onPostponeStop={handlePostponeStop}
                              onSnapStopToGps={handleSnapStopToCurrentGps}
                              onFocusStopOnMap={handleFocusStopOnMap}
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
                              variant="outline"
                              size="sm"
                              fullWidth
                              onClick={() => setShowAddStopModal(true)}
                            >
                              <Plus size={14} /> Adicionar parada
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              fullWidth
                              onClick={() => setShowPackageFinder(true)}
                            >
                              <Search size={14} /> Achar pacote
                            </Button>
                            <Button
                              variant={showReadyMore ? 'primary' : 'outline'}
                              size="sm"
                              fullWidth
                              onClick={() => setShowReadyMore((v) => !v)}
                              aria-expanded={showReadyMore}
                            >
                              <RefreshCw size={13} /> Mais ações
                            </Button>
                          </div>

                          {showReadyMore && (
                            <div className="delivery-more-drawer">
                              <div className="field-grid-2">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  fullWidth
                                  onClick={handleReoptimizeFromGps}
                                  disabled={isLocatingGps || deliveryStats.pending < 2}
                                >
                                  <Crosshair size={14} />
                                  {isLocatingGps ? 'Buscando GPS...' : 'Remontar a rota daqui'}
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  fullWidth
                                  onClick={() => {
                                    setShowReadyMore(false);
                                    void handleShareRouteLink();
                                  }}
                                >
                                  <ChevronRight size={14} /> Compartilhar rota por link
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
                                <RefreshCw size={13} /> Voltar e mudar a rota
                              </Button>
                            </div>
                          )}
                        </>
                      )}

                      {!isAppInstalled && !isInstallBannerDismissed && !showMapGuideAlert && readyView === 'active' && (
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

                    {(readyView === 'list' || readyView === 'export') && (
                      <Suspense fallback={<div className="card processing-card"><div className="loading-spinner" /></div>}>
                        <RouteDetails
                          key={`route-details-${readyView}`}
                          items={items}
                          unresolvedItems={geocodeIssues}
                          stopStatuses={stopStatuses}
                          failureReasons={failureReasons}
                          deliveryProofs={deliveryProofs}
                          nextStopIndex={currentIdx}
                          deliveryCountMode={deliveryCountMode}
                          focusedStopId={focusedMapStop?.id ?? null}
                          defaultExportOpen={readyView === 'export'}
                          onActionFeedback={showToast}
                          onMarkDone={(idx) => markStatus(idx, 'done')}
                          onMakeStopNext={handleMakeStopNext}
                          onMoveStop={handleMoveStop}
                          onEditStop={handleEditStop}
                          onRemoveStop={handleRemoveStop}
                          onFocusStopOnMap={handleFocusStopOnMap}
                          onNavigateStop={openNavigationForItem}
                          onSetCargoZone={handleSetCargoZone}
                          onShareRouteLink={handleShareRouteLink}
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
                    showToast('Endereços guardados apagados deste aparelho.', 'success');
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
                  geocodeMode={geocodeMode}
                  onChangeGeocodeMode={(val) => setGeocodeMode(val === 'accurate' ? 'accurate' : 'fast')}
                  serviceMinutesPerStop={serviceMinutesPerStop}
                  onChangeServiceMinutesPerStop={setServiceMinutesPerStop}
                  teamCode={teamCode}
                  onChangeTeamCode={setTeamCode}
                  onOpenPlans={() => setShowPlans(true)}
                  onFeedback={showToast}
                  onOpenLegal={() => setShowLegal(true)}
                  onExportLocalData={async () => {
                    await exportLocalData();
                    showToast('Cópia dos seus dados baixada.', 'success');
                  }}
                  onEraseLocalData={async () => {
                    await eraseLocalData();
                    window.location.reload();
                  }}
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
                routeSummary={routeSummaryLine}
                stopStatuses={stopStatuses}
                nextStopIndex={currentIdx}
                focusStop={currentItem}
                manualFocusStop={focusedMapStop}
                manualFocusNonce={manualFocusNonce}
                driverLocation={driverLocation}
                isRouteActive={status === 'ready'}
                roundTrip={roundTrip}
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
        <nav className="mobile-bottom-bar no-print" aria-label="Alternar entre rota e mapa">
          <button
            type="button"
            className={`mobile-nav-btn ${mobileView === 'panel' ? 'mobile-nav-btn-active' : ''}`}
            onClick={() => switchToTab('optimizer')}
          >
            <LayoutGrid size={18} />
            <span>Rota</span>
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
                  <span>Veja a rota no <strong>mapa</strong></span>
                  <ArrowDown size={14} className="mobile-map-callout-arrow" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="mobile-map-callout-dismiss"
                  onClick={() => setShowMapGuideAlert(false)}
                  aria-label="Fechar aviso do mapa"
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
            confirmLabel={confirmDialog?.confirmLabel || 'Continuar'}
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
            optimizeBy={optimizeBy}
            onChangeOptimizeBy={(val) => setOptimizeBy(val === 'duration' ? 'duration' : 'distance')}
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
              applyParsedItems(parsed, `${parsed.length} ${parsed.length === 1 ? 'endereço carregado' : 'endereços carregados'}. Confira e monte a rota.`);
            }}
            onClose={() => setShowPasteModal(false)}
          />
        </Suspense>
      )}

      {showPlans && (
        <Suspense fallback={null}>
          <PlansModal isOpen={showPlans} onClose={() => setShowPlans(false)} teamCode={teamCode} onFeedback={showToast} />
        </Suspense>
      )}

      {showLegal && (
        <Suspense fallback={null}>
          <LegalModal isOpen={showLegal} onClose={() => setShowLegal(false)} />
        </Suspense>
      )}

      {swWaitingWorker && !toast && (
        <div className="app-toast app-toast-info no-print" role="status" aria-live="polite">
          <span>Tem uma versão nova do RotaBoa.</span>
          <button type="button" className="toast-undo-btn" onClick={handleApplySwUpdate}>
            Atualizar agora
          </button>
          <button
            type="button"
            className="toast-close-btn"
            onClick={() => setSwWaitingWorker(null)}
            aria-label="Deixar a atualização para depois"
          >
            <X size={13} />
          </button>
        </div>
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
          {pendingActions.length} {pendingActions.length === 1 ? 'ação guardada' : 'ações guardadas'} neste aparelho, sem internet
        </div>
      )}
    </div>
  );
}

export default App;
