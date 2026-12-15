import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);

// Load web fonts asynchronously after initial render only when online so offline boot never stalls.
if (typeof document !== 'undefined' && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
  const loadFonts = () => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap';
    document.head.appendChild(link);
  };
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(loadFonts, { timeout: 1500 });
  } else {
    setTimeout(loadFonts, 0);
  }
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const swUrl = `${import.meta.env.BASE_URL}sw.js`;
    const notifyUpdate = (worker) => {
      if (!worker) return;
      window.dispatchEvent(new CustomEvent('rotaboa:sw-update', { detail: { worker } }));
    };

    navigator.serviceWorker.register(swUrl).then((registration) => {
      if (registration.waiting) {
        notifyUpdate(registration.waiting);
      }
      registration.addEventListener('updatefound', () => {
        const nextWorker = registration.installing;
        if (!nextWorker) return;
        nextWorker.addEventListener('statechange', () => {
          if (nextWorker.state === 'installed' && navigator.serviceWorker.controller) {
            notifyUpdate(nextWorker);
          }
        });
      });
    }).catch((err) => {
      console.error('Falha ao registrar service worker:', err);
    });
  });
}
