import React from 'react';
import { removeIdbItem } from '../utils/idbStorage';

class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false };
    }

    static getDerivedStateFromError() {
        return { hasError: true };
    }

    componentDidCatch(error, info) {
        console.error('Erro inesperado na interface:', error, info);
    }

    handleReload = () => {
        window.location.reload();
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
                    background: '#f8fafc',
                    color: '#0f172a'
                }}>
                    <div style={{
                        maxWidth: '420px',
                        width: '100%',
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: '16px',
                        padding: '1.5rem',
                        boxShadow: '0 10px 25px rgba(15, 23, 42, 0.08)',
                        textAlign: 'center'
                    }}>
                        <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.2rem' }}>Algo deu errado</h2>
                        <p style={{ margin: '0 0 1.25rem', fontSize: '0.9rem', color: '#475569' }}>
                            Ocorreu um erro inesperado ao renderizar a rota. Você pode recarregar a página ou limpar a rota salva localmente.
                        </p>
                        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                onClick={this.handleReload}
                                style={{
                                    padding: '0.6rem 1rem',
                                    borderRadius: '10px',
                                    border: 'none',
                                    background: '#2563eb',
                                    color: '#ffffff',
                                    fontWeight: 700,
                                    cursor: 'pointer'
                                }}
                            >
                                Recarregar
                            </button>
                            <button
                                type="button"
                                onClick={this.handleResetWorkspace}
                                style={{
                                    padding: '0.6rem 1rem',
                                    borderRadius: '10px',
                                    border: '1px solid #cbd5e1',
                                    background: '#ffffff',
                                    color: '#334155',
                                    fontWeight: 600,
                                    cursor: 'pointer'
                                }}
                            >
                                Limpar rota local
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
