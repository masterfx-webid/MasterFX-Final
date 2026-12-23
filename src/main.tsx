import './utils/chartPolyfills';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  installChildStorageBridge,
  installHostStorageBridge,
  isRunningInHostBridgeIframe,
  waitForHostBridgeHandshake,
} from './services/serverBridgeService';
import { installCloudflareLimitFetchObserver } from './services/cloudflareAnalyticsService';
import './index.css';

// Register unified synchronous Service Worker (works in both DEV with hmr:false and PROD IIFE)
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const swUrl = import.meta.env.DEV ? '/dev-sw.js?dev-sw' : '/sw.js';
  const swType: WorkerType = import.meta.env.DEV ? 'module' : 'classic';
  const hadControllerOnBoot = Boolean(navigator.serviceWorker.controller);

  const registerUnifiedSw = async () => {
    try {
      const reg = await navigator.serviceWorker.register(swUrl, {
        scope: '/',
        type: swType,
        updateViaCache: 'none',
      });

      const triggerUpdateSignals = () => {
        (window as any).__pwaNeedRefresh = true;
        (window as any).__pwaUpdateAvailable = true;
        try {
          window.dispatchEvent(new CustomEvent('pwa-need-refresh'));
          window.dispatchEvent(new CustomEvent('pwa-update-available'));
        } catch {
          // ignore
        }
      };

      if (reg.waiting) {
        triggerUpdateSignals();
        try {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        } catch {
          // ignore
        }
      }

      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed') {
            if (navigator.serviceWorker.controller) {
              triggerUpdateSignals();
              try {
                installing.postMessage({ type: 'SKIP_WAITING' });
              } catch {
                // ignore
              }
            } else {
              console.log('MasterFX PWA siap digunakan secara offline & push background');
            }
          }
        });
      });

      // Always check for newer SW bundle (upgrades legacy AMD generateSW workers cleanly)
      void reg.update().catch(() => {});
    } catch (err) {
      console.warn('MasterFX Service Worker registration error:', err);
    }
  };

  void registerUnifiedSw();

  (window as any).__updateServiceWorker = async (reloadPage: boolean = true) => {
    let reloaded = false;
    const forceReload = () => {
      if (reloaded) return;
      reloaded = true;
      if (reloadPage) {
        window.location.reload();
      }
    };

    if (hadControllerOnBoot) {
      navigator.serviceWorker.addEventListener('controllerchange', forceReload, { once: true });
    }

    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.update().catch(() => {});
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      }
    } catch (err) {
      console.warn('updateServiceWorker error:', err);
    }

    if (reloadPage) {
      setTimeout(forceReload, 500);
    }
  };
}

async function bootstrap() {
  if (typeof window !== 'undefined') {
    installCloudflareLimitFetchObserver();
    if (isRunningInHostBridgeIframe()) {
      await waitForHostBridgeHandshake(1800);
      installChildStorageBridge();
    } else {
      installHostStorageBridge();
    }
  }

  const { default: App } = await import('./App.tsx');
  const { AuthProvider } = await import('./contexts/AuthContext.tsx');
  const { AuthGate } = await import('./components/AuthGateView.tsx');

  const rootElement = document.getElementById('root');
  if (rootElement) {
    (window as any).__mfxMounted = true;
    createRoot(rootElement).render(
      <StrictMode>
        <ErrorBoundary>
          <AuthProvider>
            <AuthGate>
              <App />
            </AuthGate>
          </AuthProvider>
        </ErrorBoundary>
      </StrictMode>,
    );
  }
}

void bootstrap();
