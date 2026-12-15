import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, Play, Search, X } from 'lucide-react';
import Button from '../ui/Button';
import StatusBadge from '../ui/StatusBadge';
import { useModalAccessibility } from '../../hooks/useModalAccessibility';
import { formatStopAddressParts, splitTrackingCode } from '../../utils/navigation';

const PackageFinderModal = ({
    isOpen,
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
    const modalRef = useRef(null);
    const videoRef = useRef(null);
    const streamRef = useRef(null);

    const canScanCamera = typeof window !== 'undefined'
        && 'BarcodeDetector' in window
        && Boolean(navigator?.mediaDevices?.getUserMedia);

    const stopCamera = () => {
        if (streamRef.current) {
            streamRef.current.getTracks().forEach((track) => track.stop());
            streamRef.current = null;
        }
        setCameraActive(false);
    };

    useEffect(() => {
        if (!isOpen) {
            stopCamera();
            setQuery('');
            setCameraError('');
        }
        return () => stopCamera();
    }, [isOpen]);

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
                                stopCamera();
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
                    setCameraError('Não foi possível acessar a câmera.');
                    stopCamera();
                }
            }
        };

        void startScanner();
        return () => {
            cancelled = true;
            if (timerId) clearTimeout(timerId);
            stopCamera();
        };
    }, [cameraActive, canScanCamera]);

    useModalAccessibility(Boolean(isOpen), onClose, modalRef);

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

    if (!isOpen) return null;

    return (
        <div
            className="sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Achar pacote na rota"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="sheet-modal sheet-modal-lg" ref={modalRef} tabIndex={-1}>
                <div className="sheet-handle" aria-hidden="true" />
                <div className="sheet-modal-head">
                    <h3 className="sheet-modal-title">Achar pacote</h3>
                    <button type="button" className="sheet-close-btn" onClick={onClose} aria-label="Fechar">
                        <X size={16} />
                    </button>
                </div>

                <div className="finder-search-row">
                    <div className="route-search-wrap" style={{ marginBottom: 0, flex: 1 }}>
                        <Search size={14} className="route-search-icon" aria-hidden="true" />
                        <input
                            type="text"
                            aria-label="Buscar pacote por código ou endereço"
                            className="field-control route-search-input"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="4 últimos dígitos, código ou rua..."
                        />
                    </div>
                    {canScanCamera && (
                        <Button
                            variant={cameraActive ? 'danger-soft' : 'outline'}
                            size="sm"
                            onClick={() => {
                                setCameraError('');
                                setCameraActive((v) => !v);
                            }}
                            title="Ler código pela câmera"
                        >
                            <Camera size={15} /> {cameraActive ? 'Parar' : 'Câmera'}
                        </Button>
                    )}
                </div>

                {cameraError && (
                    <p className="clean-muted" style={{ color: 'var(--danger-text)' }}>{cameraError}</p>
                )}

                {cameraActive && (
                    <div className="finder-camera-box">
                        <video ref={videoRef} playsInline muted className="finder-camera-video" />
                        <p className="clean-muted">Aponte para o código de barras ou QR do pacote.</p>
                    </div>
                )}

                <div className="finder-results-list">
                    {results.length === 0 ? (
                        <p className="clean-muted route-empty-filter">
                            Nenhum pacote encontrado para "{query.trim()}".
                        </p>
                    ) : (
                        results.map(({ item, idx }) => {
                            const st = stopStatuses[String(item.id)] || 'pending';
                            const stopInfo = stopInfoByItemId?.get(String(item.id));
                            const parts = formatStopAddressParts(item);
                            const codeSplit = splitTrackingCode(item.trackingCode);
                            const statusTone = st === 'done' ? 'success' : st === 'failed' ? 'error' : 'info';
                            const statusLabel = st === 'done' ? 'Entregue' : st === 'failed' ? 'Falha' : 'Pendente';

                            return (
                                <div key={`finder-${item.id}`} className="finder-result-card">
                                    <div className="finder-result-head">
                                        <span className="finder-stop-tag tabular-nums">
                                            {stopInfo ? `Parada ${stopInfo.stopOrder}` : `Entrega #${idx}`}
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
                                                <Play size={13} /> Ir agora
                                            </Button>
                                        )}
                                        {st === 'pending' && onMarkDone && (
                                            <Button
                                                variant="success-soft"
                                                size="sm"
                                                fullWidth
                                                onClick={() => onMarkDone(idx)}
                                            >
                                                <Check size={13} /> Entregue
                                            </Button>
                                        )}
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
            </div>
        </div>
    );
};

export default PackageFinderModal;
