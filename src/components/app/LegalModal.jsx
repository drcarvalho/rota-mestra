import React, { useState } from 'react';
import Modal from '../ui/Modal';

const LegalModal = ({ isOpen, onClose }) => {
    const [tab, setTab] = useState('privacidade');
    return (
        <Modal isOpen={isOpen} onClose={onClose} title="Termos e privacidade" ariaLabel="Termos de uso e política de privacidade">
            <p className="sheet-modal-subtitle">
                <strong>Minuta para revisão jurídica</strong> — texto provisório, ainda não é o documento final.
            </p>
            <div className="segmented-control" role="group" aria-label="Documento">
                <button type="button" className={`segmented-btn ${tab === 'privacidade' ? 'segmented-btn-active' : ''}`} aria-pressed={tab === 'privacidade'} onClick={() => setTab('privacidade')}>
                    Privacidade
                </button>
                <button type="button" className={`segmented-btn ${tab === 'termos' ? 'segmented-btn-active' : ''}`} aria-pressed={tab === 'termos'} onClick={() => setTab('termos')}>
                    Termos de uso
                </button>
            </div>
            <div className="legal-body">
                {tab === 'privacidade' ? (
                    <>
                        <p>Suas rotas, histórico e ajustes ficam salvos <strong>neste aparelho</strong> (armazenamento local do navegador). Você pode exportar ou apagar tudo em Configurações → Meus dados.</p>
                        <p>Para localizar endereços, os endereços importados são enviados ao serviço de geocodificação configurado. Pins de equipe só são compartilhados se você informar um código de equipe. Links de rota compartilhados contêm os dados da rota para quem receber o link.</p>
                        <p>Não vendemos seus dados. Antes do lançamento comercial, esta minuta deve ser revisada por advogado e indicar controlador, contato e prazos (LGPD).</p>
                    </>
                ) : (
                    <>
                        <p>O RotaBoa ajuda a ordenar entregas e abrir a navegação no Google Maps ou Waze. A sequência sugerida não substitui seu julgamento no trânsito: respeite leis, sinalização e segurança.</p>
                        <p>Você é responsável pelos dados que importa (ex.: planilhas de clientes) e por ter base legal para tratá-los.</p>
                        <p>Planos pagos, quando existirem, terão preço e condições exibidos antes de qualquer cobrança. Esta minuta deve ser revisada por advogado antes do lançamento.</p>
                    </>
                )}
            </div>
        </Modal>
    );
};

export default LegalModal;
