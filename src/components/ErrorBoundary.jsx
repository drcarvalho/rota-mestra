import React from 'react';
import { removeIdbItem } from '../utils/idbStorage';

class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, errorMessage: '', occurredAt: '', copiedDiag: false };
    }

    static getDerivedStateFromError(error) {
        return {
            hasError: true,
            errorMessage: String(error?.message || 'Erro desconhecido').slice(0, 200),
            occurredAt: new Date().toISOString()
        };
    }

    componentDidCatch(error, info) {
        console.error('Erro inesperado na interface:', error, info);
    }

    handleReload = () => {
        window.location.reload();
    };

    handleCopyDiagnostic = async () => {
        const report = [
            'RotaBoa — Diagnóstico de erro',
            `Data: ${this.state.occurredAt || new Date().toISOString()}`,
            `Erro: ${this.state.errorMessage || 'N/A'}`,
            `URL: ${typeof window !== 'undefined' ? window.location.pathname : ''}`
        ].join('\n');
        try {
            await navigator.clipboard?.writeText(report);
            this.setState({ copiedDiag: true });
        } catch {
            // noop
        }
    };

    handleResetWorkspace = () => {
        try {
            localStorage.removeItem('rota_mestra_v4_elite');
        } catch {
            // noop
        }
        void removeIdbItem('rota_mestra_v4_elite').finally(() => {
            window.location.reload();
        });
    };

    render() {
        if (this.state.hasError) {
            return (
                <div style={{
                    minHeight: '100vh',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '1.5rem',
                    fontFamily: 'system-ui, -apple-system, sans-serif',
                    background: 'var(--bg, #f3f5f9)',
                    color: 'var(--text, #0f172a)'
                }}>
                    <div style={{
                        maxWidth: '420px',
                        width: '100%',
                        background: 'var(--surface, #ffffff)',
                        border: '1px solid var(--border, #e2e8f0)',
                        borderRadius: '16px',
                        padding: '1.5rem',
                        boxShadow: 'var(--shadow-md, 0 10px 25px rgba(15, 23, 42, 0.08))',
                        textAlign: 'center'
                    }}>
                        <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.2rem' }}>Algo deu errado</h2>
                        <p style={{ margin: '0 0 1.25rem', fontSize: '0.9rem', color: 'var(--text-secondary, #475569)' }}>
                            Ocorreu um erro inesperado ao renderizar a rota. Você pode recarregar a página ou limpar a rota salva localmente.
                        </p>
                        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                onClick={this.handleReload}
                                className="btn btn-primary btn-sm"
                            >
                                Recarregar
                            </button>
                            <button
                                type="button"
                                onClick={this.handleResetWorkspace}
                                className="btn btn-outline btn-sm"
                            >
                                Limpar rota local
                            </button>
                            <button
                                type="button"
                                onClick={this.handleCopyDiagnostic}
                                className="btn btn-ghost btn-sm"
                            >
                                {this.state.copiedDiag ? 'Diagnóstico copiado' : 'Copiar diagnóstico'}
                            </button>
                        </div>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}

export default ErrorBoundary;
