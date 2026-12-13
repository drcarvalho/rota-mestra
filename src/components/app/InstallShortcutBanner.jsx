import React from 'react';
import { Bell, Download, Smartphone, X } from 'lucide-react';
import Button from '../ui/Button';

const InstallShortcutBanner = ({
    isAppInstalled,
    canNativeInstall,
    isIos,
    isDismissed,
    onInstall,
    onDismiss,
    onCreateReminder
}) => {
    if (isAppInstalled || isDismissed) return null;

    const hintText = canNativeInstall
        ? 'Abra com 1 toque.'
        : isIos
            ? 'Compartilhar → Tela de Início.'
            : 'Menu (⋮) → Tela inicial.';

    return (
        <div className="install-shortcut-card no-print" role="region" aria-label="Atalho na tela inicial">
            <div className="install-shortcut-head">
                <div className="install-shortcut-icon" aria-hidden="true">
                    <Smartphone size={16} />
                </div>
                <div className="install-shortcut-copy">
                    <p className="install-shortcut-title">Atalho no celular</p>
                    <p className="install-shortcut-text">{hintText}</p>
                </div>
                {canNativeInstall ? (
                    <Button variant="primary" size="sm" onClick={onInstall}>
                        <Download size={14} /> Instalar
                    </Button>
                ) : (
                    <Button variant="outline" size="sm" onClick={isIos ? onDismiss : onInstall}>
                        {isIos ? 'OK' : 'Ver'}
                    </Button>
                )}
                {onCreateReminder && (
                    <button
                        type="button"
                        className="install-shortcut-close"
                        onClick={onCreateReminder}
                        aria-label="Lembrete diário às 08:00"
                        title="Lembrete diário às 08:00"
                    >
                        <Bell size={14} />
                    </button>
                )}
                <button
                    type="button"
                    className="install-shortcut-close"
                    onClick={onDismiss}
                    aria-label="Fechar"
                    title="Fechar"
                >
                    <X size={14} />
                </button>
            </div>
        </div>
    );
};

export default InstallShortcutBanner;
