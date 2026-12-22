import React from 'react';
import { Check } from 'lucide-react';

const STEPS = [
  { num: 1, label: 'Enviar' },
  { num: 2, label: 'Montar' },
  { num: 3, label: 'Entregar' }
];

const RouteStepGuide = ({
  status,
  hasCurrentItem,
  hasItems,
  isProcessing,
  isMobile,
  onResetWorkspace,
  onBackToPlanner,
  onOpenMap
}) => {
  const guideStep = status === 'ready'
    ? (hasCurrentItem ? 3 : 4)
    : (hasItems || isProcessing) ? 2 : 1;

  return (
    <ol className="step-guide-bar no-print" aria-label="Etapas da rota">
      {STEPS.map(({ num, label }) => {
        const state = num < guideStep ? 'done' : num === guideStep ? 'active' : 'todo';
        const onStepClick = num === 1 && hasItems && !isProcessing
          ? onResetWorkspace
          : num === 2 && status === 'ready'
            ? onBackToPlanner
            : num === 3 && status === 'ready' && isMobile
              ? onOpenMap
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
};

export default RouteStepGuide;
