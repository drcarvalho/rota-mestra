import React from 'react';
import Button from '../ui/Button';

// Endereços que não entraram na rota: corrigir inline, sem recomeçar.
// Usado no Planner (antes de montar) e na rota pronta (sem perder o que
// já foi entregue).
const GeocodeIssuesCard = ({
    issues = [],
    edits = {},
    onChangeEdit,
    onApply,
    applyLabel = 'Corrigir e montar a rota',
    isSubmitting = false,
    onRemoveIssue,
    onDismiss,
    dismissLabel = 'Deixar para depois',
    onExportDiagnosticExcel
}) => {
    if (!issues.length) return null;
    return (
        <div className="geocode-issues-card">
            <div className="geocode-issues-head">
                <p className="field-label">Não achei estes endereços ({issues.length})</p>
                <p className="field-hint">
                    Escreva rua, número, bairro e cidade por extenso.
                    {issues.some((issue) => issue.zipCode) && (
                        <> Ou toque em <strong>Usar só o CEP</strong>.</>
                    )}
                </p>
            </div>
            <div className="geocode-issues-list">
                {issues.map((issue) => (
                    <div key={`issue-${issue.id}`} className="geocode-issue-item">
                        <div className="geocode-issue-top">
                            {issue.trackingCode && (
                                <span className="code-tag tabular-nums">{issue.trackingCode}</span>
                            )}
                            <div className="geocode-issue-btns">
                                {issue.zipCode && (
                                    <button
                                        type="button"
                                        className="chip-btn"
                                        disabled={isSubmitting}
                                        onClick={() => {
                                            const zipOnly = [issue.zipCode, issue.city, issue.state, 'Brasil'].filter(Boolean).join(', ');
                                            onChangeEdit(String(issue.id), zipOnly);
                                        }}
                                    >
                                        Usar só o CEP
                                    </button>
                                )}
                                {onRemoveIssue && (
                                    <button
                                        type="button"
                                        className="chip-btn"
                                        disabled={isSubmitting}
                                        onClick={() => onRemoveIssue(issue.id)}
                                    >
                                        Remover
                                    </button>
                                )}
                            </div>
                        </div>
                        <input
                            className="field-control"
                            value={edits[String(issue.id)] ?? issue.address}
                            onChange={(e) => onChangeEdit(String(issue.id), e.target.value)}
                            disabled={isSubmitting}
                            placeholder="Ex.: Rua das Flores, 120, Centro, Campinas"
                            aria-label="Corrigir endereço não encontrado"
                        />
                    </div>
                ))}
            </div>
            <div className="field-grid-2">
                <Button variant="primary" size="sm" fullWidth onClick={onApply} disabled={isSubmitting}>
                    {isSubmitting ? 'Buscando endereços...' : applyLabel}
                </Button>
                {onDismiss && (
                    <Button variant="ghost" size="sm" fullWidth onClick={onDismiss} disabled={isSubmitting}>
                        {dismissLabel}
                    </Button>
                )}
            </div>
            {onExportDiagnosticExcel && (
                <Button variant="outline" size="sm" fullWidth onClick={onExportDiagnosticExcel} disabled={isSubmitting}>
                    Baixar endereços que faltaram (.xlsx)
                </Button>
            )}
        </div>
    );
};

export default GeocodeIssuesCard;
