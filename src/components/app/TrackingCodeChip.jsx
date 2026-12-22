import React from 'react';
import { Copy } from 'lucide-react';
import { splitTrackingCode } from '../../utils/navigation';

const TrackingCodeChip = ({ code, onCopy, compact = false }) => {
    if (!code) return null;
    const { prefix, highlight } = splitTrackingCode(code);

    return (
        <button
            type="button"
            className="code-chip tabular-nums"
            onClick={() => onCopy?.(code, 'Código de rastreio copiado.')}
            title={`Copiar código de rastreio ${code}`}
            aria-label={`Copiar código de rastreio ${code}`}
        >
            <span>
                {prefix && <span className="code-chip-prefix">{prefix}</span>}
                <strong className="code-chip-tail">{highlight}</strong>
            </span>
            <Copy size={compact ? 10 : 11} aria-hidden="true" />
        </button>
    );
};

export default TrackingCodeChip;
