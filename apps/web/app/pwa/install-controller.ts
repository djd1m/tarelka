/** Browser observations only: pressing an install button never proves installation. */
export interface InstallObservation {
  readonly standalone: boolean;
  readonly ios: boolean;
  readonly telegram: boolean;
  readonly secure: boolean;
  readonly serviceWorker: boolean;
}

export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function observeInstallContext(input: {
  displayStandalone: boolean;
  navigatorStandalone?: boolean;
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  telegramInitData?: string;
  secure: boolean;
  hasServiceWorker: boolean;
}): InstallObservation {
  return {
    standalone: input.displayStandalone || input.navigatorStandalone === true,
    ios: /iPad|iPhone|iPod/.test(input.userAgent) || (input.platform === 'MacIntel' && input.maxTouchPoints > 1),
    telegram: Boolean(input.telegramInitData) || /Telegram/i.test(input.userAgent),
    secure: input.secure,
    serviceWorker: input.hasServiceWorker,
  };
}

export function readInstallContext(): InstallObservation {
  if (typeof window === 'undefined') return { standalone: false, ios: false, telegram: false, secure: false, serviceWorker: false };
  const browser = navigator as Navigator & { standalone?: boolean };
  const host = window as Window & { Telegram?: { WebApp?: { initData?: string } } };
  return observeInstallContext({
    displayStandalone: window.matchMedia('(display-mode: standalone)').matches,
    navigatorStandalone: browser.standalone,
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    telegramInitData: host.Telegram?.WebApp?.initData,
    secure: window.isSecureContext,
    hasServiceWorker: 'serviceWorker' in navigator,
  });
}

/** No notification permission, push subscribe or identity/API request. */
export async function registerPublicWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || typeof window === 'undefined' || !window.isSecureContext || !('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
}

export function watchWorkerUpdate(registration: ServiceWorkerRegistration, onWaiting: () => void): () => void {
  let installing: ServiceWorker | null = null;
  const inspect = () => {
    if (registration.waiting && navigator.serviceWorker.controller) onWaiting();
  };
  const onState = () => inspect();
  const onUpdate = () => {
    installing?.removeEventListener('statechange', onState);
    installing = registration.installing;
    installing?.addEventListener('statechange', onState);
    inspect();
  };
  registration.addEventListener('updatefound', onUpdate);
  onUpdate();
  return () => { registration.removeEventListener('updatefound', onUpdate); installing?.removeEventListener('statechange', onState); };
}

/** Called only by the explicit reload button when capture/auth is idle. */
export function reloadForWorkerUpdate(registration: ServiceWorkerRegistration, reload: () => void = () => window.location.reload()): () => void {
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    navigator.serviceWorker.removeEventListener('controllerchange', finish);
    reload();
  };
  const waiting = registration.waiting;
  if (!waiting) { finish(); return () => undefined; }
  navigator.serviceWorker.addEventListener('controllerchange', finish);
  try { waiting.postMessage({ type: 'N4_ACTIVATE_UPDATE', version: 1 }); }
  catch { finish(); } // A concurrently retired worker still permits the requested ordinary reload.
  return () => { done = true; navigator.serviceWorker.removeEventListener('controllerchange', finish); };
}
