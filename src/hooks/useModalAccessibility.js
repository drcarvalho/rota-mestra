import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])'
].join(', ');

export const useModalAccessibility = (isOpen, onClose, containerRef, closeDisabled = false) => {
    const onCloseRef = useRef(onClose);
    const closeDisabledRef = useRef(closeDisabled);

    useEffect(() => {
        onCloseRef.current = onClose;
        closeDisabledRef.current = closeDisabled;
    }, [onClose, closeDisabled]);

    useEffect(() => {
        if (!isOpen) return undefined;

        const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const container = containerRef?.current;

        const getFocusable = () => {
            if (!container) return [];
            return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR))
                .filter((el) => el instanceof HTMLElement && el.offsetParent !== null);
        };

        const focusTimer = setTimeout(() => {
            const focusables = getFocusable();
            if (focusables.length > 0) {
                focusables[0].focus();
            } else if (container instanceof HTMLElement) {
                container.focus();
            }
        }, 0);

        const onKeyDown = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                if (!closeDisabledRef.current) onCloseRef.current?.();
                return;
            }
            if (event.key !== 'Tab') return;
            const focusables = getFocusable();
            if (focusables.length === 0) return;

            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        };

        window.addEventListener('keydown', onKeyDown);
        return () => {
            clearTimeout(focusTimer);
            window.removeEventListener('keydown', onKeyDown);
            if (previousFocus && typeof previousFocus.focus === 'function') {
                previousFocus.focus();
            }
        };
    }, [isOpen, containerRef]);
};
