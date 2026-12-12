import { useEffect, useState } from 'react';

export const usePwaInstall = (onFeedback) => {
    const [installPromptEvent, setInstallPromptEvent] = useState(null);
    const [isAppInstalled, setIsAppInstalled] = useState(() => {
        if (typeof window === 'undefined') return false;
        if (window.matchMedia('(display-mode: standalone)').matches) return true;
        return Boolean(window.navigator.standalone);
    });

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;

        const onBeforeInstallPrompt = (event) => {
            event.preventDefault();
            setInstallPromptEvent(event);
        };

        const onAppInstalled = () => {
            setIsAppInstalled(true);
            setInstallPromptEvent(null);
            onFeedback?.('App instalado com sucesso.', 'success');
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
    }, [onFeedback]);

    const handleInstallApp = async () => {
        if (isAppInstalled) {
            onFeedback?.('Este app já está instalado.', 'info');
            return;
        }
        if (installPromptEvent) {
            installPromptEvent.prompt();
            const choice = await installPromptEvent.userChoice;
            setInstallPromptEvent(null);
            onFeedback?.(
                choice?.outcome === 'accepted' ? 'Instalação iniciada.' : 'Instalação cancelada.',
                choice?.outcome === 'accepted' ? 'success' : 'info'
            );
            return;
        }
        const isIos = /iphone|ipad|ipod/.test(String(window.navigator.userAgent || '').toLowerCase());
        onFeedback?.(
            isIos ? 'No Safari: Compartilhar → Adicionar à Tela de Início.' : 'No Chrome/Edge: menu do navegador → Instalar app.',
            'info'
        );
    };

    return { isAppInstalled, handleInstallApp };
};
