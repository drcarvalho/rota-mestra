import { solveOptimizationCore } from './optimizerCore.js';

self.onmessage = (event) => {
    const { id, payload } = event.data || {};
    try {
        const candidates = solveOptimizationCore(payload);
        self.postMessage({ id, ok: true, candidates });
    } catch (error) {
        self.postMessage({ id, ok: false, error: String(error?.message || error) });
    }
};
