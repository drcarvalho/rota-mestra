import { useCallback, useMemo, useState } from 'react';
import {
    buildDailyReminderIcs,
    buildDaySummaryWhatsAppUrl,
    buildPendingGoogleMapsBlocks,
    buildSingleStopGoogleMapsUrl,
    buildSingleStopWazeUrl
} from '../utils/navigation';
import { shareRouteSnapshot } from '../utils/routeShare';
import { shareText, trackEvent } from '../utils/growth';

export const useRouteNavigation = ({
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
}) => {
    const [isSharingRoute, setIsSharingRoute] = useState(false);

    const pendingMapsBlocks = useMemo(
        () => buildPendingGoogleMapsBlocks(items, { stopStatuses, dedupeByPoint: true, omitOrigin: true }),
        [items, stopStatuses]
    );

    const handleCopyText = useCallback(async (text, successMessage = 'Copiado.') => {
        try {
            if (!navigator?.clipboard?.writeText) {
                throw new Error('clipboard_unavailable');
            }
            await navigator.clipboard.writeText(String(text || ''));
            showToast(successMessage, 'success');
        } catch {
            showToast('Não consegui copiar. Tente de novo.', 'error');
        }
    }, [showToast]);

    const openCurrentNavigation = () => {
        if (!currentItem) {
            showToast('Não há entrega pendente na rota.', 'info');
            return;
        }
        const routeUrl = pendingMapsBlocks[0]?.url || buildSingleStopGoogleMapsUrl(currentItem);
        window.open(routeUrl, '_blank', 'noopener,noreferrer');
    };

    const openSingleStopMaps = () => {
        if (!currentItem) {
            showToast('Não há entrega pendente na rota.', 'info');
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
            showToast('Não há entrega pendente na rota.', 'info');
            return;
        }
        if ((pendingMapsBlocks[0]?.stopCount || 0) > 1 && mapsNavMode === 'block') {
            showToast('O Waze abre 1 parada por vez. Para várias paradas, use o Google Maps.', 'info');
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
            failureReasons,
            routeInfo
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
            showToast('Não consegui criar o lembrete. Tente de novo.', 'error');
        }
    };

    const handleShareRouteLink = async () => {
        if (!Array.isArray(items) || items.length < 2 || isSharingRoute) return;
        setIsSharingRoute(true);
        try {
            const { code } = await shareRouteSnapshot({
                title: `Rota ${new Date().toLocaleDateString('pt-BR')}`,
                items,
                routeInfo,
                roundTrip,
                optimizeBy,
                routeProfile,
                deliveryCountMode,
                startPointId
            });
            const shareUrl = `${window.location.origin}/?route=${encodeURIComponent(code)}`;
            trackEvent('route_link_shared');
            const result = await shareText({
                title: 'Minha rota no RotaBoa',
                text: `Veja minha rota no RotaBoa (código ${code}): ${shareUrl}`,
                url: shareUrl
            });
            if (result === 'copied') {
                showToast(`Link da rota copiado (${code}). Envie para quem vai entregar.`, 'success');
            } else if (result === 'failed') {
                showToast(`Link da rota: ${shareUrl}`, 'info');
            }
        } catch (err) {
            showToast(err.message || 'Não consegui compartilhar a rota. Tente de novo.', 'error');
        } finally {
            setIsSharingRoute(false);
        }
    };

    return {
        pendingMapsBlocks,
        isSharingRoute,
        handleCopyText,
        openPreferredNavigation,
        openAlternativeNavigation,
        openNavigationForItem,
        shareDaySummary,
        handleCreateDailyReminder,
        handleShareRouteLink
    };
};
