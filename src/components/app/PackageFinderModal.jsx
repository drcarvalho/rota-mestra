import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, Play, Search } from 'lucide-react';
import Button from '../ui/Button';
import Modal from '../ui/Modal';
import StatusBadge from '../ui/StatusBadge';
import { formatStopAddressParts, splitTrackingCode } from '../../utils/navigation';

const PackageFinderBody = ({
    items = [],
    stopStatuses = {},
    stopInfoByItemId,
    onMakeStopNext,
    onMarkDone,
    onClose
}) => {
    const [query, setQuery] = useState('');
    const [cameraActive, setCameraActive] = useState(false);
    const [cameraError, setCameraError] = useState('');
    const videoRef = useRef(null);
    const streamRef = useRef(null);

    const canScanCamera = typeof window !== 'undefined'
        && 'BarcodeDetector' in window
        && Boolean(navigator?.mediaDevices?.getUserMedia);

    const releaseStream = () => {
        if (streamRef.current) {
            streamRef.current.getTracks().forEach((track) => track.stop());
            streamRef.current = null;
        }
    };

    const stopCamera = () => {
        releaseStream();
        setCameraActive(false);
    };

    useEffect(() => () => releaseStream(), []);

    useEffect(() => {
        if (!cameraActive || !canScanCamera) return undefined;
        let cancelled = false;
        let timerId = null;

        const startScanner = async () => {
            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: { ideal: 'environment' } },
                    audio: false
                });
                if (cancelled) {
                    stream.getTracks().forEach((t) => t.stop());
                    return;
                }
                streamRef.current = stream;
                if (videoRef.current) {
                    videoRef.current.srcObject = stream;
                    await videoRef.current.play().catch(() => {});
                }
                const detector = new window.BarcodeDetector();
                const scanFrame = async () => {
                    if (cancelled || !videoRef.current) return;
                    try {
                        if (videoRef.current.readyState >= 2) {
                            const codes = await detector.detect(videoRef.current);
                            const value = codes?.[0]?.rawValue ? String(codes[0].rawValue).trim() : '';
                            if (value) {
                                setQuery(value);
                                releaseStream();
                                setCameraActive(false);
                                return;
                            }
                        }
                    } catch {
                        // ignore single frame decode errors
                    }
                    timerId = setTimeout(scanFrame, 280);
                };
                timerId = setTimeout(scanFrame, 300);
            } catch {
                if (!cancelled) {
                    setCameraError('Não foi possível abrir a câmera. Confira a permissão da câmera ou busque pelo código.');
                    releaseStream();
                    setCameraActive(false);
                }
            }
        };

        void startScanner();
        return () => {
            cancelled = true;
            if (timerId) clearTimeout(timerId);
            releaseStream();
        };
    }, [cameraActive, canScanCamera]);

    const results = useMemo(() => {
        const term = query.trim().toLowerCase();
        const rows = items
            .map((item, idx) => ({ item, idx }))
            .filter(({ item, idx }) => idx > 0 && item)
            .filter(({ item, idx }) => {
                if (!term) return (stopStatuses[String(item.id)] || 'pending') === 'pending';
                return [
                    item.trackingCode,
                    item.taskId,
                    item.address,
                    item.displayAddress,
                    item.neighborhood,
                    item.zipCode,
                    item.observation,
                    item.label,
                    idx
                ].some((field) => String(field ?? '').toLowerCase().includes(term));
            });

        rows.sort((a, b) => {
            const stA = stopStatuses[String(a.item.id)] || 'pending';
            const stB = stopStatuses[String(b.item.id)] || 'pending';
            if (stA === 'pending' && stB !== 'pending') return -1;
            if (stA !== 'pending' && stB === 'pending') return 1;
            return a.idx - b.idx;
        });

        return rows.slice(0, 20);
    }, [items, query, stopStatuses]);

    return (
        <>
            <div className="finder-search-row">
                <div className="route-search-wrap" style={{ marginBottom: 0, flex: 1 }}>
                    <Search size={14} className="route-search-icon" aria-hidden="true" />
                    <input
                        type="text"
                        aria-label="Buscar pacote pelos 4 últimos dígitos, código de rastreio ou rua"
                        className="field-control route-search-input"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="4 últimos dígitos, código de rastreio ou rua"
                    />
                </div>
                {canScanCamera && (
                    <Button
                        variant={cameraActive ? 'danger-soft' : 'outline'}
                        size="sm"
                        onClick={() => {
                            setCameraError('');
                            if (cameraActive) stopCamera();
                            else setCameraActive(true);
                        }}
                        aria-label={cameraActive ? 'Parar a câmera' : 'Ler o código do pacote pela câmera'}
                    >
                        <Camera size={15} aria-hidden="true" /> {cameraActive ? 'Parar câmera' : 'Ler código'}
                    </Button>
                )}
            </div>

            {cameraError && (
                <p className="field-error" role="alert">{cameraError}</p>
            )}

            {cameraActive && (
                <div className="finder-camera-box">
                    <video ref={videoRef} playsInline muted className="finder-camera-video" />
                    <p className="clean-muted">Aponte a câmera para o código do pacote.</p>
                </div>
            )}

            <div className="finder-results-list">
                {results.length === 0 ? (
                    <p className="clean-muted route-empty-filter">
                        {query.trim()
                            ? `Nenhum pacote encontrado para “${query.trim()}”. Confira os dígitos ou tente buscar pela rua.`
                            : 'Nenhum pacote pendente nesta rota. Todos já foram marcados.'}
                    </p>
                ) : (
                    results.map(({ item, idx }) => {
                        const st = stopStatuses[String(item.id)] || 'pending';
                        const stopInfo = stopInfoByItemId?.get(String(item.id));
                        const parts = formatStopAddressParts(item);
                        const codeSplit = splitTrackingCode(item.trackingCode);
                        const statusTone = st === 'done' ? 'success' : st === 'failed' ? 'error' : 'info';
                        const statusLabel = st === 'done' ? 'Entregue' : st === 'failed' ? 'Não entregue' : 'Pendente';

                        return (
                            <div key={`finder-${item.id}`} className="finder-result-card">
                                <div className="finder-result-head">
                                    <span className="finder-stop-tag tabular-nums">
                                        {stopInfo ? `Parada ${stopInfo.stopOrder}` : `Entrega ${idx}`}
                                    </span>
                                    <StatusBadge tone={statusTone} label={statusLabel} />
                                </div>

                                {item.trackingCode && (
                                    <p className="finder-code tabular-nums">
                                        {codeSplit.prefix}<strong>{codeSplit.highlight}</strong>
                                    </p>
                                )}
                                <p className="finder-address">{parts.primary}</p>
                                {(parts.secondary || item.observation) && (
                                    <p className="clean-muted">
                                        {[parts.secondary, item.observation].filter(Boolean).join(' · ')}
                                    </p>
                                )}

                                <div className="finder-result-actions">
                                    {onMakeStopNext && (
                                        <Button
                                            variant="primary"
                                            size="sm"
                                            fullWidth
                                            onClick={() => {
                                                onMakeStopNext(idx);
                                                onClose();
                                            }}
                                        >
                                            <Play size={13} aria-hidden="true" /> Fazer esta agora
                                        </Button>
                                    )}
                                    {st === 'pending' && onMarkDone && (
                                        <Button
                                            variant="success-soft"
                                            size="sm"
                                            fullWidth
                                            onClick={() => onMarkDone(idx)}
                                        >
                                            <Check size={13} aria-hidden="true" /> Marcar entregue
                                        </Button>
                                    )}
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </>
    );
};

const PackageFinderModal = ({
    isOpen,
    items = [],
    stopStatuses = {},
    stopInfoByItemId,
    onMakeStopNext,
    onMarkDone,
    onClose
}) => {
    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Achar pacote"
            ariaLabel="Achar pacote na rota"
            size="lg"
        >
            {isOpen && (
                <PackageFinderBody
                    items={items}
                    stopStatuses={stopStatuses}
                    stopInfoByItemId={stopInfoByItemId}
                    onMakeStopNext={onMakeStopNext}
                    onMarkDone={onMarkDone}
                    onClose={onClose}
                />
            )}
        </Modal>
    );
};

export default PackageFinderModal;
