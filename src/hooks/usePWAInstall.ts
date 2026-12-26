import { appMemoryStore, sessionMemoryStore } from '../services/appMemoryStore';
import { useEffect, useState, useCallback } from 'react';
import {
  getHostCapabilities,
  isRunningInHostBridgeIframe,
  subscribeHostCapabilities,
} from '../services/serverBridgeService';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

const STORAGE_KEY_SESSION_DISMISSED = 'masterfx_pwa_modal_dismissed';

// Comprehensive check for standalone / installed PWA state
export function checkIsAppInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (isRunningInHostBridgeIframe()) {
      const caps = getHostCapabilities();
      if (caps) return Boolean(caps.isStandalonePwa);
    }

    // 1. Direct URL inspection for installed launcher shortcuts
    const search = window.location.search || '';
    const hash = window.location.hash || '';
    const isUrlPwa =
      search.includes('source=pwa') ||
      search.includes('mode=standalone') ||
      search.includes('pwa=1') ||
      search.includes('pwa=true') ||
      search.includes('utm_source=pwa') ||
      hash.includes('source=pwa') ||
      hash.includes('mode=standalone');

    // 2. Standard CSS display-mode media query for standalone PWA window
    const isStandaloneMQ = window.matchMedia('(display-mode: standalone)').matches;

    // 3. iOS Safari standalone property (window.navigator.standalone)
    const isIOSStandalone = (window.navigator as unknown as { standalone?: boolean })?.standalone === true;

    // 4. Desktop window controls overlay
    const isWindowControlsOverlayMQ = window.matchMedia('(display-mode: window-controls-overlay)').matches;

    // The app is running as an installed PWA ONLY if actively launched in standalone mode
    const isCurrentlyStandalone = isStandaloneMQ || isIOSStandalone || isWindowControlsOverlayMQ || isUrlPwa;

    if (!isCurrentlyStandalone) {
      // If user is in browser, never block with old stale flags (skip cleanup inside bridged server iframe)
      if (!isRunningInHostBridgeIframe()) {
        try {
          appMemoryStore.removeItem('masterfx_pwa_installed');
        } catch {}
      }
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() => {
    if (typeof window !== 'undefined' && (window as any).__deferredPrompt) {
      return (window as any).__deferredPrompt;
    }
    return null;
  });

  const [isInstalled, setIsInstalled] = useState<boolean>(() => checkIsAppInstalled());
  const [isIOS, setIsIOS] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [hasUpdate, setHasUpdate] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && ((window as any).__pwaNeedRefresh || (window as any).__pwaUpdateAvailable)) {
      return true;
    }
    return false;
  });

  useEffect(() => {
    // Initial check
    const installed = checkIsAppInstalled();
    setIsInstalled(installed);

    // Detect iOS environment
    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIOSDevice = /iphone|ipad|ipod/.test(userAgent) && !(window as unknown as { MSStream?: unknown }).MSStream;
    setIsIOS(isIOSDevice);

    // Pick up globally captured prompt if available
    if (typeof window !== 'undefined' && (window as any).__deferredPrompt) {
      setDeferredPrompt((window as any).__deferredPrompt);
    }

    // Handler for browser beforeinstallprompt event:
    // Browser only fires this when app is NOT installed!
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      (window as any).__deferredPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
      setIsInstalled(false);
    };

    // Handler for early capture custom event from index.html
    const handleEarlyPromptAvailable = (e: any) => {
      if (e.detail) {
        setDeferredPrompt(e.detail);
        setIsInstalled(false);
      }
    };

    // Native appinstalled event: ONLY fires when the user ACTUALLY finishes installing the app!
    const handleAppInstalled = () => {
      setIsInstalled(true);
      (window as any).__deferredPrompt = null;
      setDeferredPrompt(null);
      setIsModalOpen(false);
      try {
        appMemoryStore.setItem('masterfx_pwa_installed', 'true');
        appMemoryStore.setItem('pwa_apk_downloaded', 'true');
        sessionMemoryStore.setItem(STORAGE_KEY_SESSION_DISMISSED, 'true');
      } catch {}
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('pwa-prompt-available', handleEarlyPromptAvailable);
    window.addEventListener('appinstalled', handleAppInstalled);

    // Watch for standalone display mode changes
    let standaloneMedia: MediaQueryList | null = null;
    const handleDisplayModeChange = (e: MediaQueryListEvent | MediaQueryList) => {
      if (e.matches) {
        setIsInstalled(true);
        setIsModalOpen(false);
      } else {
        setIsInstalled(false);
      }
    };

    try {
      standaloneMedia = window.matchMedia('(display-mode: standalone)');
      if (typeof standaloneMedia.addEventListener === 'function') {
        standaloneMedia.addEventListener('change', handleDisplayModeChange as any);
      } else if (typeof (standaloneMedia as any).addListener === 'function') {
        (standaloneMedia as any).addListener(handleDisplayModeChange);
      }
    } catch {}

    // Auto-popup bottom drawer for web browser users
    // Pops up after 1500ms if app is not installed and not dismissed this session (suppressed inside host-bridged iframe)
    const isCurrentlyStandalone = checkIsAppInstalled();
    const sessionDismissed = sessionMemoryStore.getItem(STORAGE_KEY_SESSION_DISMISSED) === 'true';
    let autoPopupTimer: any = null;

    if (!isRunningInHostBridgeIframe() && !isCurrentlyStandalone && !sessionDismissed) {
      autoPopupTimer = setTimeout(() => {
        if (!checkIsAppInstalled()) {
          setIsModalOpen(true);
        }
      }, 1500);
    }

    const unsubHostCaps = isRunningInHostBridgeIframe()
      ? subscribeHostCapabilities((caps) => {
          if (caps) {
            setIsInstalled(Boolean(caps.isStandalonePwa));
            setIsModalOpen(false);
          }
        })
      : null;

    // Check if the app was downloaded or installed previously
    const checkIsDownloadedOrInstalled = () => {
      if (typeof window === 'undefined') return false;
      try {
        return (
          checkIsAppInstalled() ||
          appMemoryStore.getItem('masterfx_pwa_installed') === 'true' ||
          appMemoryStore.getItem('pwa_apk_downloaded') === 'true'
        );
      } catch {
        return false;
      }
    };

    // Handler for PWA update available events
    const handleUpdateDetected = () => {
      setHasUpdate(true);
      if (typeof window !== 'undefined') {
        (window as any).__pwaNeedRefresh = true;
        (window as any).__pwaUpdateAvailable = true;
      }
    };

    const handleNeedRefresh = () => {
      handleUpdateDetected();
    };
    window.addEventListener('pwa-need-refresh', handleNeedRefresh);
    window.addEventListener('pwa-update-available', handleNeedRefresh);

    // Watch ServiceWorker registration for updates
    let swInterval: any = null;
    let swCleanup: (() => void) | null = null;

    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      const setupSwWatch = (reg: ServiceWorkerRegistration) => {
        if (!reg) return;

        // Check if there is already a waiting worker
        if (reg.waiting) {
          handleUpdateDetected();
        }

        const handleUpdateFound = () => {
          const newWorker = reg.installing;
          if (!newWorker) return;

          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              handleUpdateDetected();
            }
          });
        };

        reg.addEventListener('updatefound', handleUpdateFound);

        const checkUpdate = () => {
          reg.update().catch(() => {});
        };

        window.addEventListener('focus', checkUpdate);
        window.addEventListener('online', checkUpdate);
        const handleVisibilityChange = () => {
          if (document.visibilityState === 'visible') {
            checkUpdate();
          }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);

        // Immediate check after 2 seconds of boot
        const bootTimer = setTimeout(checkUpdate, 2000);
        swInterval = setInterval(checkUpdate, 5 * 60 * 1000); // Check every 5 mins

        swCleanup = () => {
          clearTimeout(bootTimer);
          reg.removeEventListener('updatefound', handleUpdateFound);
          window.removeEventListener('focus', checkUpdate);
          window.removeEventListener('online', checkUpdate);
          document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
      };

      navigator.serviceWorker.getRegistration().then((reg) => {
        if (reg) setupSwWatch(reg);
      }).catch(() => {});

      navigator.serviceWorker.ready.then((reg) => {
        if (reg) setupSwWatch(reg);
      }).catch(() => {});

      const hadControllerOnMount = Boolean(navigator.serviceWorker.controller);
      const handleControllerChange = () => {
        if (hadControllerOnMount) {
          window.location.reload();
        }
      };
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    }

    return () => {
      if (autoPopupTimer) clearTimeout(autoPopupTimer);
      if (unsubHostCaps) unsubHostCaps();
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('pwa-prompt-available', handleEarlyPromptAvailable);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('pwa-need-refresh', handleNeedRefresh);
      window.removeEventListener('pwa-update-available', handleNeedRefresh);
      if (swInterval) clearInterval(swInterval);
      if (swCleanup) swCleanup();
      if (standaloneMedia) {
        try {
          if (typeof standaloneMedia.removeEventListener === 'function') {
            standaloneMedia.removeEventListener('change', handleDisplayModeChange as any);
          } else if (typeof (standaloneMedia as any).removeListener === 'function') {
            (standaloneMedia as any).removeListener(handleDisplayModeChange);
          }
        } catch {}
      }
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<boolean> => {
    if (checkIsAppInstalled()) {
      setIsInstalled(true);
      setIsModalOpen(false);
      return true;
    }

    const promptEvent = deferredPrompt || (typeof window !== 'undefined' ? (window as any).__deferredPrompt : null);

    if (!promptEvent) {
      // Native prompt not yet available -> signal caller to show step-by-step guide
      return false;
    }

    try {
      await promptEvent.prompt();
      const choiceResult = await promptEvent.userChoice;
      if (choiceResult.outcome === 'accepted') {
        // User accepted native prompt -> appinstalled event will fire to seal the state
        setIsInstalled(true);
        (window as any).__deferredPrompt = null;
        setDeferredPrompt(null);
        setIsModalOpen(false);
        try {
          appMemoryStore.setItem('masterfx_pwa_installed', 'true');
          appMemoryStore.setItem('pwa_apk_downloaded', 'true');
        } catch {}
        return true;
      } else {
        // User dismissed the browser prompt -> DO NOT hide the top button!
        // App is NOT installed!
        return false;
      }
    } catch (err) {
      console.warn('PWA prompt error:', err);
      return false;
    }
  }, [deferredPrompt]);

  const updateApp = useCallback(async () => {
    let reloaded = false;
    const doReload = () => {
      if (reloaded) return;
      reloaded = true;
      try {
        (window as any).__pwaNeedRefresh = false;
        (window as any).__pwaUpdateAvailable = false;
      } catch {}
      window.location.reload();
    };

    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', doReload, { once: true });

      try {
        const registrations = await navigator.serviceWorker.getRegistrations();
        for (const reg of registrations) {
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
          if (reg.installing) {
            reg.installing.addEventListener('statechange', (e: any) => {
              if (e.target.state === 'installed') {
                e.target.postMessage({ type: 'SKIP_WAITING' });
              }
            });
          }
          reg.update().catch(() => {});
        }
      } catch (err) {
        console.warn('SW update dispatch error:', err);
      }
    }

    try {
      if (typeof (window as any).__updateServiceWorker === 'function') {
        await (window as any).__updateServiceWorker(true);
      }
    } catch {}

    // Failsafe timer: forces refresh after 500ms so button never gets stuck on UPDATING...
    setTimeout(doReload, 500);
  }, []);

  const checkForUpdate = useCallback(async () => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update();
          if (reg.waiting) {
            setHasUpdate(true);
          }
        }
      } catch {}
    }
  }, []);

  const openModal = useCallback(() => {
    setIsModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    // Only close the modal dialog. NEVER mark the app as installed!
    setIsModalOpen(false);
    try {
      sessionMemoryStore.setItem(STORAGE_KEY_SESSION_DISMISSED, 'true');
    } catch {}
  }, []);

  return {
    isInstallable: !!deferredPrompt && !isInstalled,
    isInstalled,
    isIOS,
    isModalOpen: isModalOpen && !isInstalled,
    hasUpdate,
    updateApp,
    checkForUpdate,
    openModal,
    closeModal,
    promptInstall,
  };
}
