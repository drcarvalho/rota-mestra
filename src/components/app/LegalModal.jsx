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
                        <p>Suas rotas, histórico e ajustes ficam salvos <strong>neste aparelho</strong> (guardados no próprio aparelho). Você pode baixar uma cópia ou apagar tudo em Configurações, na parte dos seus dados.</p>
                        <p>Para achar cada endereço no mapa, os endereços que você envia são passados ao serviço de localização configurado. Os pontos conferidos só são compartilhados com a equipe se você informar um código de equipe. Quem recebe um link de rota compartilhado vê os dados daquela rota.</p>
                        <p>Não vendemos seus dados. Antes do lançamento comercial, esta minuta precisa ser revisada por um advogado e indicar quem é o responsável pelos dados, o contato e os prazos, como pede a LGPD.</p>
                    </>
                ) : (
                    <>
                        <p>O RotaBoa ajuda a montar a rota na melhor ordem e a abrir a navegação no Google Maps ou Waze. A sequência sugerida não substitui seu julgamento no trânsito: respeite leis, sinalização e segurança.</p>
                        <p>Você é responsável pelos dados que envia (ex.: planilhas de clientes) e por ter base legal (permissão prevista em lei) para tratá-los, como pede a LGPD.</p>
                        <p>Planos pagos, quando existirem, terão preço e condições mostrados antes de qualquer cobrança. Esta minuta precisa ser revisada por um advogado antes do lançamento.</p>
                    </>
                )}
            </div>
        </Modal>
    );
};

export default LegalModal;
