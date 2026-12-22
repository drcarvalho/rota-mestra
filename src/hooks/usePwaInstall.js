import { useEffect, useRef, useState } from 'react';

const INSTALL_DISMISS_KEY = 'rota_mestra_install_dismissed_v1';
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

const readInstallDismissed = () => {
    if (typeof window === 'undefined') return false;
    try {
        const raw = localStorage.getItem(INSTALL_DISMISS_KEY);
        if (!raw) return false;
        const ts = Number(raw);
        if (!Number.isFinite(ts)) return false;
        return Date.now() - ts < DISMISS_COOLDOWN_MS;
    } catch {
        return false;
    }
};

export const usePwaInstall = (onFeedback) => {
    const onFeedbackRef = useRef(onFeedback);
    useEffect(() => {
        onFeedbackRef.current = onFeedback;
    }, [onFeedback]);

    const [installPromptEvent, setInstallPromptEvent] = useState(null);
    const [isInstallBannerDismissed, setIsInstallBannerDismissed] = useState(readInstallDismissed);
    const [isAppInstalled, setIsAppInstalled] = useState(() => {
        if (typeof window === 'undefined') return false;
        if (window.matchMedia('(display-mode: standalone)').matches) return true;
        return Boolean(window.navigator.standalone);
    });

    const isIos = typeof window !== 'undefined'
        && /iphone|ipad|ipod/.test(String(window.navigator.userAgent || '').toLowerCase());

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;

        const onBeforeInstallPrompt = (event) => {
            event.preventDefault();
            setInstallPromptEvent(event);
        };

        const onAppInstalled = () => {
            setIsAppInstalled(true);
            setInstallPromptEvent(null);
            onFeedbackRef.current?.('Atalho criado na tela inicial.', 'success');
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

    const dismissInstallBanner = () => {
        setIsInstallBannerDismissed(true);
        try {
            localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now()));
        } catch {
            // noop
        }
    };

    const handleInstallApp = async () => {
        if (isAppInstalled) {
            onFeedback?.('O atalho já está na sua tela inicial.', 'info');
            return;
        }
        if (installPromptEvent) {
            installPromptEvent.prompt();
            const choice = await installPromptEvent.userChoice;
            setInstallPromptEvent(null);
            onFeedback?.(
                choice?.outcome === 'accepted' ? 'Instalação iniciada!' : 'Instalação cancelada.',
                choice?.outcome === 'accepted' ? 'success' : 'info'
            );
            return;
        }
        onFeedback?.(
            isIos
                ? 'No Safari: toque em Compartilhar → Adicionar à Tela de Início.'
                : 'No menu do navegador (⋮), toque em Instalar app ou Adicionar à tela inicial.',
            'info'
        );
    };

    return {
        isAppInstalled,
        canNativeInstall: Boolean(installPromptEvent),
        isIos,
        isInstallBannerDismissed,
        dismissInstallBanner,
        handleInstallApp
    };
};
