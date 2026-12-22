import React, { useRef, useState } from 'react';
import { ChevronsRight, Check } from 'lucide-react';

const CONFIRM_THRESHOLD = 0.78;
const THUMB_SIZE = 44;
const TRACK_PADDING = 4;

const SwipeConfirmButton = ({
    label = 'Deslize para confirmar a entrega',
    confirmedLabel = 'Confirmando…',
    onConfirm,
    disabled = false,
    compact = false,
    className = ''
}) => {
    const trackRef = useRef(null);
    const dragStateRef = useRef({ active: false, pointerId: null, startX: 0, maxTravel: 0 });
    const [offsetPx, setOffsetPx] = useState(0);
    const [maxTravelPx, setMaxTravelPx] = useState(180);
    const [isDragging, setIsDragging] = useState(false);
    const [isDone, setIsDone] = useState(false);

    const getMaxTravel = () => {
        const track = trackRef.current;
        if (!track) return 180;
        const thumbWidth = compact ? 40 : THUMB_SIZE;
        return Math.max(80, track.clientWidth - thumbWidth - TRACK_PADDING * 2);
    };

    const progress = isDone
        ? 1
        : (maxTravelPx > 0 ? Math.min(1, Math.max(0, offsetPx / maxTravelPx)) : 0);

    const resetThumb = () => {
        dragStateRef.current.active = false;
        dragStateRef.current.pointerId = null;
        setIsDragging(false);
        setOffsetPx(0);
    };

    const triggerConfirm = () => {
        setIsDone(true);
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            try {
                navigator.vibrate(18);
            } catch {
                // noop
            }
        }
        onConfirm?.();
        setTimeout(() => {
            setIsDone(false);
            setOffsetPx(0);
            setIsDragging(false);
        }, 280);
    };

    const handlePointerDown = (e) => {
        if (disabled || isDone) return;
        const maxTravel = getMaxTravel();
        setMaxTravelPx(maxTravel);
        dragStateRef.current = {
            active: true,
            pointerId: e.pointerId,
            startX: e.clientX,
            maxTravel
        };
        setIsDragging(true);
        try {
            e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
            // noop
        }
    };

    const handlePointerMove = (e) => {
        const drag = dragStateRef.current;
        if (!drag.active || drag.pointerId !== e.pointerId) return;
        const delta = Math.max(0, Math.min(drag.maxTravel, e.clientX - drag.startX));
        setOffsetPx(delta);
    };

    const handlePointerEnd = (e) => {
        const drag = dragStateRef.current;
        if (!drag.active || drag.pointerId !== e.pointerId) return;
        const rawDelta = e.type === 'pointercancel'
            ? 0
            : Math.max(offsetPx, Math.min(drag.maxTravel, (e.clientX ?? drag.startX) - drag.startX));
        const ratio = drag.maxTravel > 0 ? rawDelta / drag.maxTravel : 0;
        try {
            e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
            // noop
        }
        drag.active = false;
        drag.pointerId = null;
        setIsDragging(false);

        if (ratio >= CONFIRM_THRESHOLD) {
            setOffsetPx(drag.maxTravel);
            triggerConfirm();
        } else {
            resetThumb();
        }
    };

    const handleKeyDown = (e) => {
        if (disabled || isDone) return;
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            triggerConfirm();
        }
    };

    const thumbSize = compact ? 40 : THUMB_SIZE;
    const fillWidth = isDone ? '100%' : `${Math.round(offsetPx + thumbSize + TRACK_PADDING)}px`;

    return (
        <div
            ref={trackRef}
            role="button"
            tabIndex={disabled ? -1 : 0}
            aria-disabled={disabled}
            aria-label={`${label}. Arraste para a direita ou aperte Enter para confirmar.`}
            onKeyDown={handleKeyDown}
            className={[
                'swipe-confirm',
                compact ? 'swipe-confirm-compact' : '',
                isDragging ? 'swipe-confirm-dragging' : '',
                isDone ? 'swipe-confirm-done' : '',
                disabled ? 'swipe-confirm-disabled' : '',
                className
            ].filter(Boolean).join(' ')}
        >
            <div
                className="swipe-confirm-fill"
                style={{ width: offsetPx > 0 || isDone ? fillWidth : '0px' }}
                aria-hidden="true"
            />
            <span
                className="swipe-confirm-label"
                style={{ opacity: isDone ? 1 : Math.max(0.25, 1 - progress * 1.15) }}
            >
                {isDone ? confirmedLabel : label}
            </span>
            <div
                className="swipe-confirm-thumb"
                style={{ transform: `translateX(${offsetPx}px)` }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                aria-hidden="true"
            >
                {isDone ? <Check size={19} strokeWidth={2.6} /> : <ChevronsRight size={20} strokeWidth={2.4} />}
            </div>
        </div>
    );
};

export default SwipeConfirmButton;
