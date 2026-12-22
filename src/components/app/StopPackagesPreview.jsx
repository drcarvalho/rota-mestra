import React from 'react';
import { Check, X } from 'lucide-react';
import { splitTrackingCode } from '../../utils/navigation';

const StopPackagesPreview = ({
    items = [],
    stopStatuses = {},
    onMarkItemDone,
    onRequestItemFail,
    compact = false
}) => {
    if (!Array.isArray(items) || items.length <= 1) return null;

    return (
        <div className={`stop-pkg-list ${compact ? 'stop-pkg-list-compact' : ''}`} aria-label="Pacotes desta parada">
            {items.map((pkg) => {
                const st = stopStatuses[String(pkg.id)] || 'pending';
                const { prefix, highlight } = splitTrackingCode(pkg.trackingCode);
                const labelText = pkg.label && pkg.label !== pkg.trackingCode ? pkg.label : '';
                const titleText = pkg.trackingCode
                    ? (
                        <>
                            {prefix && <span className="code-chip-prefix">{prefix}</span>}
                            <strong>{highlight}</strong>
                        </>
                    )
                    : (labelText || pkg.displayAddress || pkg.address);

                return (
                    <div key={`stop-pkg-${pkg.id}`} className={`stop-pkg-row stop-pkg-row-${st}`}>
                        <div className="stop-pkg-copy">
                            <span className="stop-pkg-code tabular-nums">
                                {titleText}
                                {pkg.trackingCode && labelText ? ` · ${labelText}` : ''}
                            </span>
                            {pkg.observation && (
                                <span className="stop-pkg-obs">{pkg.observation}</span>
                            )}
                        </div>
                        {st === 'pending' ? (
                            <div className="stop-pkg-actions">
                                <button
                                    type="button"
                                    className="stop-pkg-btn stop-pkg-btn-done"
                                    onClick={() => onMarkItemDone?.(pkg.id)}
                                    title="Entreguei"
                                    aria-label={`Entreguei: ${pkg.trackingCode || labelText || 'pacote'}`}
                                >
                                    <Check size={13} aria-hidden="true" />
                                </button>
                                <button
                                    type="button"
                                    className="stop-pkg-btn stop-pkg-btn-fail"
                                    onClick={() => onRequestItemFail?.(pkg.id)}
                                    title="Não entreguei"
                                    aria-label={`Não entreguei: ${pkg.trackingCode || labelText || 'pacote'}`}
                                >
                                    <X size={13} aria-hidden="true" />
                                </button>
                            </div>
                        ) : (
                            <span className={`stop-pkg-status ${st === 'done' ? 'stop-pkg-status-done' : 'stop-pkg-status-fail'}`}>
                                {st === 'done' ? 'Entregue' : 'Não entregue'}
                            </span>
                        )}
                    </div>
                );
            })}
        </div>
    );
};

export default StopPackagesPreview;
