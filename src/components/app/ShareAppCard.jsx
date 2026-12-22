import React, { useState } from 'react';
import { Check, Link2, MessageCircle, Send, Share2 } from 'lucide-react';
import Button from '../ui/Button';
import {
    appUrl,
    buildInviteText,
    buildTeamInviteText,
    shareText,
    telegramShareUrl,
    trackEvent,
    whatsAppShareUrl
} from '../../utils/growth';

// Convite honesto: quem envia é o usuário, pelo app que ele escolher.
// Nada é disparado sozinho. Com teamCode, a mensagem inclui o código da
// equipe (pinos compartilhados) — só quando o usuário toca em convidar.
const ShareAppCard = ({ teamCode = '', compact = false, onFeedback }) => {
    const [copied, setCopied] = useState(false);
    const url = appUrl();
    const text = teamCode.trim()
        ? buildTeamInviteText(teamCode.trim(), url)
        : buildInviteText(url);

    const handleShare = async () => {
        trackEvent('share_app_clicked');
        const result = await shareText({ text, url });
        if (result === 'copied') {
            setCopied(true);
            onFeedback?.('Convite copiado. Cole onde quiser enviar.', 'success');
            setTimeout(() => setCopied(false), 2500);
        } else if (result === 'failed') {
            onFeedback?.('Não consegui compartilhar agora. Tente pelo WhatsApp ou copie o link da barra do navegador.', 'error');
        }
    };

    if (compact) {
        return (
            <div className="share-invite-row">
                <span className="share-invite-copy">
                    Conhece outro entregador? <strong>Convide para o beta gratuito.</strong>
                </span>
                <div className="share-invite-actions">
                    <button type="button" className="chip-btn chip-btn-share" onClick={handleShare} aria-label="Compartilhar convite do RotaBoa">
                        {copied ? <Check size={13} aria-hidden="true" /> : <Share2 size={13} aria-hidden="true" />}
                        {copied ? 'Copiado' : 'Convidar'}
                    </button>
                    <a
                        className="chip-btn chip-btn-share"
                        href={whatsAppShareUrl(text)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => trackEvent('share_app_whatsapp')}
                        aria-label="Enviar convite pelo WhatsApp"
                    >
                        <MessageCircle size={13} aria-hidden="true" /> WhatsApp
                    </a>
                </div>
            </div>
        );
    }

    return (
        <div className="share-app-card">
            <p className="share-app-title">Chame outro entregador para o beta gratuito</p>
            <p className="field-hint">
                {teamCode.trim()
                    ? 'A mensagem leva o código da sua equipe para vocês usarem os mesmos pontos dos endereços no mapa.'
                    : 'Envie pelo WhatsApp ou Telegram, ou copie o link. Quem recebe entra grátis no beta, sem cartão.'}
            </p>
            <div className="field-grid-2">
                <Button variant="primary" size="sm" fullWidth onClick={handleShare}>
                    {copied ? <Check size={14} /> : <Share2 size={14} />}
                    {copied ? 'Convite copiado' : 'Compartilhar convite'}
                </Button>
                <a
                    className="btn btn-outline btn-sm btn-full"
                    href={whatsAppShareUrl(text)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackEvent('share_app_whatsapp')}
                    aria-label="Enviar convite pelo WhatsApp"
                >
                    <MessageCircle size={14} aria-hidden="true" /> WhatsApp
                </a>
                <a
                    className="btn btn-outline btn-sm btn-full"
                    href={telegramShareUrl(url, text)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackEvent('share_app_telegram')}
                    aria-label="Enviar convite pelo Telegram"
                >
                    <Send size={14} aria-hidden="true" /> Telegram
                </a>
                <Button
                    variant="outline"
                    size="sm"
                    fullWidth
                    onClick={async () => {
                        try {
                            await navigator.clipboard.writeText(url);
                            setCopied(true);
                            onFeedback?.('Link do convite copiado.', 'success');
                            setTimeout(() => setCopied(false), 2500);
                        } catch {
                            onFeedback?.('Não consegui copiar o link. Copie o endereço da barra do navegador.', 'error');
                        }
                    }}
                >
                    <Link2 size={14} /> Copiar link
                </Button>
            </div>
        </div>
    );
};

export default ShareAppCard;
