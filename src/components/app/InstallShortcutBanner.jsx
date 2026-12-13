import React from 'react';
import { Bell, Download, Share, Smartphone, X } from 'lucide-react';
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

    return (
        <div className="install-shortcut-card no-print" role="region" aria-label="Atalho na tela inicial">
            <div className="install-shortcut-head">
                <div className="install-shortcut-icon" aria-hidden="true">
                    <Smartphone size={18} />
                </div>
                <div className="install-shortcut-copy">
                    <p className="install-shortcut-title">Adicione o RotaBoa na tela inicial</p>
                    <p className="install-shortcut-text">
                        {canNativeInstall
                            ? 'Abra direto com 1 toque, como um aplicativo.'
                            : isIos
                                ? 'No Safari, toque em Compartilhar e depois em "Adicionar à Tela de Início".'
                                : 'Crie um atalho no celular para abrir mais rápido antes de sair.'}
                    </p>
                </div>
                <button
                    type="button"
                    className="install-shortcut-close"
                    onClick={onDismiss}
                    aria-label="Agora não"
                    title="Agora não"
                >
                    <X size={14} />
                </button>
            </div>

            <div className="install-shortcut-actions">
                {canNativeInstall ? (
                    <Button variant="primary" size="sm" fullWidth onClick={onInstall}>
                        <Download size={14} /> Instalar atalho agora
                    </Button>
                ) : isIos ? (
                    <Button variant="outline" size="sm" fullWidth onClick={onDismiss}>
                        <Share size={14} /> Entendi, fechar aviso
                    </Button>
                ) : (
                    <Button variant="outline" size="sm" fullWidth onClick={onInstall}>
                        <Download size={14} /> Ver como instalar
                    </Button>
                )}

                {onCreateReminder && (
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={onCreateReminder}
                        title="Adicionar lembrete diário às 08:00 no calendário"
                    >
                        <Bell size={14} /> Lembrete
                    </Button>
                )}
            </div>
        </div>
    );
};

export default InstallShortcutBanner;
