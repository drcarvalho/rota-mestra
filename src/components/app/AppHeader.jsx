import React from 'react';
import { Moon, Sun, Truck, X } from 'lucide-react';
import { FREE_BETA } from '../../utils/growth';

const AppHeader = ({
  status,
  isProcessing,
  routeCount,
  routeCountLabel,
  headerStageLabel,
  isOnline,
  isMobile,
  hasItems,
  isDarkMode,
  betaBannerDismissed,
  onResetWorkspace,
  onToggleTheme,
  onOpenPlans,
  onDismissBetaBanner
}) => (
  <>
    <header className="topbar no-print">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <Truck size={17} />
          <span className="brand-mark-accent" />
        </span>
        <div className="brand-text-wrap">
          <span className="brand-name">RotaBoa</span>
        </div>
        {FREE_BETA && <span className="brand-beta-chip">Beta grátis</span>}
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
        {!isOnline && (
          <span className="offline-pill">Sem internet</span>
        )}
      </div>

      <div className="topbar-actions">
        {!isOnline && isMobile && <span className="offline-pill">Sem internet</span>}
        {hasItems && (
          <button type="button" className="topbar-btn" onClick={onResetWorkspace}>
            <span className="topbar-btn-label-full">Começar nova rota</span>
            <span className="topbar-btn-label-short" aria-hidden="true">Nova rota</span>
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          onClick={onToggleTheme}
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
          <strong>Beta gratuito</strong> — tudo liberado, sem cartão.
        </span>
        <button type="button" className="beta-strip-link" onClick={onOpenPlans}>
          Ver recursos
        </button>
        <button
          type="button"
          className="beta-strip-close"
          aria-label="Fechar aviso do beta gratuito"
          onClick={onDismissBetaBanner}
        >
          <X size={13} aria-hidden="true" />
        </button>
      </div>
    )}
  </>
);

export default AppHeader;
