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

// Load web fonts asynchronously after initial render so external font CDN never blocks First Paint.
if (typeof document !== 'undefined') {
  const loadFonts = () => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=Space+Grotesk:wght@600;700&display=swap';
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
    navigator.serviceWorker.register(swUrl).catch((err) => {
      console.error('Falha ao registrar service worker:', err);
    });
  });
}
