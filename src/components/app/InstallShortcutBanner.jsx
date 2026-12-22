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
        ? 'Abra o RotaBoa com 1 toque, direto da tela inicial.'
        : isIos
            ? 'No Safari, toque em Compartilhar e depois em “Adicionar à Tela de Início”.'
            : 'Abra o menu do navegador (⋮) e toque em “Adicionar à tela inicial”.';

    return (
        <div className="install-shortcut-card no-print" role="region" aria-label="Instalar o RotaBoa na tela inicial">
            <div className="install-shortcut-head">
                <div className="install-shortcut-icon" aria-hidden="true">
                    <Smartphone size={16} />
                </div>
                <div className="install-shortcut-copy">
                    <p className="install-shortcut-title">Deixe o RotaBoa na tela inicial</p>
                    <p className="install-shortcut-text">{hintText}</p>
                </div>
                {canNativeInstall ? (
                    <Button variant="primary" size="sm" onClick={onInstall}>
                        <Download size={14} /> Instalar app
                    </Button>
                ) : (
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={isIos ? onDismiss : onInstall}
                        aria-label={isIos ? 'Entendi, fechar o aviso de instalação' : 'Ver como instalar na tela inicial'}
                    >
                        {isIos ? 'Entendi' : 'Ver como'}
                    </Button>
                )}
                {onCreateReminder && (
                    <button
                        type="button"
                        className="install-shortcut-close"
                        onClick={onCreateReminder}
                        aria-label="Baixar lembrete diário das 8h para o calendário"
                        title="Baixar lembrete diário das 8h para o calendário"
                    >
                        <Bell size={14} />
                    </button>
                )}
                <button
                    type="button"
                    className="install-shortcut-close"
                    onClick={onDismiss}
                    aria-label="Fechar aviso de instalação"
                    title="Fechar aviso de instalação"
                >
                    <X size={14} />
                </button>
            </div>
        </div>
    );
};

export default InstallShortcutBanner;
