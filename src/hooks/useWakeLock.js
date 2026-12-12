import { useEffect, useState } from 'react';

export const useWakeLock = (enabled) => {
    const [isActive, setIsActive] = useState(false);

    useEffect(() => {
        if (!enabled || typeof navigator === 'undefined' || !navigator.wakeLock) {
            setIsActive(false);
            return undefined;
        }

        let sentinel = null;
        let cancelled = false;

        const requestLock = async () => {
            if (cancelled || document.visibilityState !== 'visible') return;
            try {
                sentinel = await navigator.wakeLock.request('screen');
                if (cancelled) {
                    await sentinel.release().catch(() => {});
                    return;
                }
                setIsActive(true);
                sentinel.addEventListener('release', () => {
                    setIsActive(false);
                });
            } catch {
                setIsActive(false);
            }
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                void requestLock();
            }
        };

        void requestLock();
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            cancelled = true;
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            if (sentinel) {
                void sentinel.release().catch(() => {});
            }
            setIsActive(false);
        };
    }, [enabled]);

    return isActive;
};
