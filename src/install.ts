export type InstallPlatform = 'ios' | 'android' | 'desktop';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installed = false;
let initialized = false;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function handleBeforeInstallPrompt(event: Event): void {
  event.preventDefault();
  deferredPrompt = event as BeforeInstallPromptEvent;
  notifyListeners();
}

function handleAppInstalled(): void {
  deferredPrompt = null;
  installed = true;
  notifyListeners();
}

/** Register global PWA install lifecycle listeners once at app startup. */
export function initInstallListener(): void {
  if (initialized || typeof window === 'undefined') {
    return;
  }
  initialized = true;
  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  window.addEventListener('appinstalled', handleAppInstalled);
}

/** Detect whether the current device is iOS, Android, or desktop. */
export function detectInstallPlatform(
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0
): InstallPlatform {
  if (/iphone|ipad|ipod/i.test(userAgent)) {
    return 'ios';
  }
  if (maxTouchPoints > 1 && /macintosh/i.test(userAgent)) {
    return 'ios';
  }
  if (/android/i.test(userAgent)) {
    return 'android';
  }
  return 'desktop';
}

/** Detect iOS third-party browsers where Apple hides Add to Home Screen. */
export function isIosNonSafari(
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0
): boolean {
  if (detectInstallPlatform(userAgent, maxTouchPoints) !== 'ios') {
    return false;
  }
  return /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(userAgent);
}

/** Check if the app is already launched as an installed standalone PWA. */
export function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const mediaStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mediaStandalone || iosStandalone;
}

export function canPromptNativeInstall(): boolean {
  return deferredPrompt !== null;
}

export function isAppInstalled(): boolean {
  return installed || isRunningStandalone();
}

/** Trigger the browser's native install prompt when available. */
export async function triggerNativeInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) {
    return 'unavailable';
  }
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  notifyListeners();

  await promptEvent.prompt();
  const choice = await promptEvent.userChoice;
  if (choice.outcome === 'accepted') {
    installed = true;
  }
  notifyListeners();
  return choice.outcome;
}

export function subscribeInstallState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Reset internal state for isolated unit tests. */
export function resetInstallStateForTest(): void {
  if (initialized && typeof window !== 'undefined') {
    window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.removeEventListener('appinstalled', handleAppInstalled);
  }
  deferredPrompt = null;
  installed = false;
  initialized = false;
  listeners.clear();
}
